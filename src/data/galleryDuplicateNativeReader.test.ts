import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { createGalleryDuplicateNativeReader, type GalleryDuplicateLocalFile } from './galleryDuplicateNativeReader';

const empty = { bytesRead: 0, fingerprint: null };
const guard = () => {};
const local = (size = 400): GalleryDuplicateLocalFile => ({ info: () => ({ exists: true, size, modificationTime: 42 }), digest: async () => 'a'.repeat(64) });

test('only absolute local files reach native I/O; remote/blob/content sources are never downloaded', async () => {
  const opened: string[] = []; const reader = createGalleryDuplicateNativeReader(uri => { opened.push(uri); return local(); });
  for (const uri of ['https://example.test/a', 'http://example.test/a', 'blob:a', 'content://a', 'file://host/a', 'file:///', 'a.jpg']) assert.deepEqual(await reader(uri, 1000, guard), empty);
  assert.deepEqual(opened, []);
  assert.deepEqual(await reader('file:///a.jpg', 1000, guard), { bytesRead: 400, fingerprint: { size: 400, sha256: 'a'.repeat(64) } });
  assert.deepEqual(opened, ['file:///a.jpg']);
});

test('actual native size, not picker metadata, enforces per-file and remaining batch bounds', async () => {
  let digests = 0;
  const reader = createGalleryDuplicateNativeReader(() => ({ info: () => ({ exists: true, size: 21 * 1024 * 1024, modificationTime: 42 }), digest: async () => { digests++; return 'a'.repeat(64); } }));
  assert.deepEqual(await reader('file:///a', 80 * 1024 * 1024, guard), empty);
  const small = createGalleryDuplicateNativeReader(() => ({ ...local(), digest: async () => { digests++; return 'a'.repeat(64); } }));
  assert.deepEqual(await small('file:///a', 399, guard), empty); assert.equal(digests, 0);
});

test('missing, zero, unknown or invalid size never starts a digest', async () => {
  for (const info of [{ exists: false, size: 400 }, { exists: true }, { exists: true, size: 0 }, { exists: true, size: NaN }, { exists: true, size: -1 }]) {
    const reader = createGalleryDuplicateNativeReader(() => ({ info: () => info, digest: async () => { assert.fail('should not read'); } }));
    assert.deepEqual(await reader('file:///a', 1000, guard), empty);
  }
});

test('changed size or modification date rejects the fingerprint and still charges attempted bytes', async () => {
  for (const after of [{ exists: true, size: 401, modificationTime: 42 }, { exists: true, size: 400, modificationTime: 43 }, { exists: false, size: 400, modificationTime: 42 }]) {
    let calls = 0;
    const reader = createGalleryDuplicateNativeReader(() => ({ info: () => calls++ ? after : { exists: true, size: 400, modificationTime: 42 }, digest: async () => 'a'.repeat(64) }));
    assert.deepEqual(await reader('file:///a', 1000, guard), { bytesRead: 400, fingerprint: null });
  }
});

test('unknown modification date is unverified and never becomes a stable content claim', async () => {
  const reader = createGalleryDuplicateNativeReader(() => ({ info: () => ({ exists: true, size: 400 }), digest: async () => { assert.fail('unknown date must skip'); } }));
  assert.deepEqual(await reader('file:///a', 1000, guard), empty);
});

test('read errors and malformed digests do not expose filesystem errors or refund attempted bytes', async () => {
  for (const digest of [async () => { throw new Error('private file path'); }, async () => 'invalid']) {
    const reader = createGalleryDuplicateNativeReader(() => ({ ...local(), digest }));
    assert.deepEqual(await reader('file:///a', 1000, guard), { bytesRead: 400, fingerprint: null });
  }
});

test('account guard is checked after awaited native read even when it throws', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true);
  const reader = createGalleryDuplicateNativeReader(() => ({ ...local(), digest: async () => { authority.update(null, false); throw new Error('not readable'); } }));
  await assert.rejects(reader('file:///a', 1000, authority.capture('a')), /account or access changed/);
});

test('cancelled selections cannot overlap native hashes and queued stale reads never open a file', async () => {
  let resolve!: () => void; const waiting = new Promise<void>(r => { resolve = r; });
  const opened: string[] = []; const authority = createGalleryAuthority(); authority.update('a', true);
  const reader = createGalleryDuplicateNativeReader(uri => {
    opened.push(uri); return { ...local(), digest: async () => { await waiting; return 'a'.repeat(64); } };
  });
  const first = reader('file:///a', 1000, guard);
  const second = reader('file:///b', 1000, authority.capture('a'));
  const rejected = assert.rejects(second, /account or access changed/);
  await Promise.resolve(); assert.deepEqual(opened, ['file:///a']);
  authority.update(null, false); resolve(); await first; await rejected;
  assert.deepEqual(opened, ['file:///a']);
});
