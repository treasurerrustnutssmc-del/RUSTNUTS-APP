import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority, type GalleryFile } from '../domain/gallerySubmission';
import { inspectGalleryDuplicates, type GalleryDuplicateReader } from './galleryDuplicateInspector';

const file = (id: string): GalleryFile => ({ id, label: `Photo ${id}`, media: { uri: `file:///${id}.jpg`, kind: 'photo', width: 10, height: 10, durationMs: null, fileSize: null, mimeType: null } });
const guard = () => {};

test('content matches are checked serially and never change the selected files', async () => {
  const files = [file('a'), file('b')]; const before = structuredClone(files); let active = 0;
  const reader: GalleryDuplicateReader = async () => { assert.equal(active++, 0); await Promise.resolve(); active--; return { bytesRead: 400, fingerprint: { sha256: 'a'.repeat(64), size: 400 } }; };
  const report = await inspectGalleryDuplicates(files, guard, reader);
  assert.deepEqual(report.groups, [{ ids: ['a', 'b'], evidence: 'matching-content' }]);
  assert.equal(report.checkedContentFiles, 2); assert.deepEqual(files, before);
});

test('inspection stops charging work at eighty MiB and passes a decreasing budget', async () => {
  const budgets: number[] = [];
  const report = await inspectGalleryDuplicates(Array.from({ length: 10 }, (_, i) => file(String(i))), guard, async (_uri, budget) => {
    budgets.push(budget); return { bytesRead: 20 * 1024 * 1024, fingerprint: null };
  });
  assert.deepEqual(budgets, [80, 60, 40, 20].map(n => n * 1024 * 1024));
  assert.equal(report.selectedFiles, 10); assert.equal(report.checkedContentFiles, 0);
});

test('an oversize batch is not inspected or silently sliced into a checked batch', async () => {
  let reads = 0; const files = Array.from({ length: 11 }, (_, i) => file(String(i)));
  const report = await inspectGalleryDuplicates(files, guard, async () => { reads++; return { bytesRead: 0, fingerprint: null }; });
  assert.equal(reads, 0); assert.equal(report.selectedFiles, 11); assert.equal(report.checkedContentFiles, 0);
});

test('missing readers leave a source-only hint and never claim all contents were checked', async () => {
  const files = [file('a'), file('b')]; files[1].media!.uri = files[0].media!.uri;
  const report = await inspectGalleryDuplicates(files, guard, async () => ({ bytesRead: 0, fingerprint: null }));
  assert.deepEqual(report.groups, [{ ids: ['a', 'b'], evidence: 'same-source' }]); assert.equal(report.checkedContentFiles, 0);
});

test('account lost and restored while hashing rejects the old report and stops later reads', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true);
  let resolve!: () => void; const waiting = new Promise<void>(r => { resolve = r; }); let reads = 0;
  const checking = inspectGalleryDuplicates([file('a'), file('b')], authority.capture('a'), async () => { reads++; await waiting; return { bytesRead: 400, fingerprint: { sha256: 'a'.repeat(64), size: 400 } }; });
  authority.update(null, false); authority.update('a', true); resolve();
  await assert.rejects(checking, /account or access changed/); assert.equal(reads, 1);
});
