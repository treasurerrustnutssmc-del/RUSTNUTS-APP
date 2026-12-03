import assert from 'node:assert/strict';
import test from 'node:test';
import { createAlbumSlideshowWebMedia } from './albumSlideshowWebMedia';

const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; };
function fixture() {
  const calls: RequestInit[] = []; const revoked: string[] = []; let created = 0;
  let response = async () => ({ ok: true, blob: async () => new Blob(['test'], { type: 'image/jpeg' }) });
  const media = createAlbumSlideshowWebMedia(source => typeof source === 'string' ? source : 'bundled-demo-asset', {
    fetch: async (_uri, init) => { calls.push(init); return response(); },
    create: () => `blob:private-${++created}`, revoke: uri => { revoked.push(uri); },
  });
  return { media, calls, revoked, created: () => created, response: (value: typeof response) => { response = value; } };
}

test('web bytes use no-store without credentials, and only a blob URL is returned', async () => {
  const f = fixture(); const value = await f.media.load('private-signed-address', () => true);
  assert.equal(value, 'blob:private-1'); assert.equal(f.calls[0].cache, 'no-store');
  assert.equal(f.calls[0].credentials, 'omit'); assert.equal(f.calls[0].referrerPolicy, 'no-referrer');
  assert.equal(f.calls[0].redirect, 'error'); f.media.clear();
  assert.deepEqual(f.revoked, ['blob:private-1']); assert.equal(f.calls[0].signal?.aborted, true);
  f.media.clear(); assert.equal(f.revoked.length, 1);
});

test('switching a photo revokes its old blob before starting the next fetch', async () => {
  const f = fixture(); await f.media.load('one', () => true);
  const waiting = deferred<Blob>(); f.response(async () => ({ ok: true, blob: () => waiting.promise }));
  const next = f.media.load('two', () => true); assert.deepEqual(f.revoked, ['blob:private-1']);
  f.media.clear(); waiting.resolve(new Blob(['late'])); await assert.rejects(next);
  assert.equal(f.created(), 1);
});

test('cleanup aborts a pending fetch and ignores a transport that still delivers its response', async () => {
  const f = fixture(); const waiting = deferred<{ ok: boolean; blob(): Promise<Blob> }>();
  f.response(() => waiting.promise); const loading = f.media.load('private', () => true);
  f.media.clear(); assert.equal(f.calls[0].signal?.aborted, true);
  waiting.resolve({ ok: true, blob: async () => new Blob(['late']) }); await assert.rejects(loading);
  assert.equal(f.created(), 0);
});

test('account/focus guard is checked after blob loading and never exposes a late object URL', async () => {
  const f = fixture(); let current = true; const waiting = deferred<Blob>();
  f.response(async () => ({ ok: true, blob: () => waiting.promise }));
  const loading = f.media.load('private', () => current); await Promise.resolve();
  current = false; waiting.resolve(new Blob(['late'])); await assert.rejects(loading);
  assert.equal(f.created(), 0); f.media.clear();
});

test('a failed web fetch never falls back to its private remote URL', async () => {
  const f = fixture(); f.response(async () => ({ ok: false, blob: async () => new Blob() }));
  await assert.rejects(f.media.load('private-address-must-not-appear', () => true), error =>
    error instanceof Error && !error.message.includes('private-address-must-not-appear'));
  assert.equal(f.created(), 0); f.media.clear();
});
