import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../../domain/gallerySubmission';
import { galleryTransport } from './galleryTransport';

test('actual SDK dispatch uses the captured token and rechecks generation after its internal awaits', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true, 'live'); let dispatches = 0; let token = '';
  const fetcher: typeof fetch = async (_url, init) => { dispatches++; token = new Headers(init?.headers).get('Authorization')!; return new Response('{"count":1}', { headers: { 'content-type': 'application/json' } }); };
  const client = galleryTransport('https://synthetic.invalid', 'sb_publishable_synthetic', 'token-A', authority.capture('a'), fetcher);
  assert.equal((await client.rpc('submit_gallery_batch', {})).error, null); assert.equal(token, 'Bearer token-A'); assert.equal(dispatches, 1);
  const stale = galleryTransport('https://synthetic.invalid', 'sb_publishable_synthetic', 'token-A', authority.capture('a'), fetcher);
  const pending = stale.rpc('submit_gallery_batch', {}).then(result => result);
  // PostgREST has started; fetchWithAuth is still awaiting its token callback.
  queueMicrotask(() => { authority.update('a', false, 'live'); authority.update('a', true, 'live'); });
  const result = await pending;
  assert.notEqual(result.error, null); assert.equal(dispatches, 1, 'no stale RPC may reach fetch');
});

test('actual SDK storage upload and cleanup cannot dispatch after their initiating generation changes', async () => {
  for (const operation of ['upload', 'remove'] as const) {
    const authority = createGalleryAuthority(); authority.update('a', true); let dispatches = 0;
    const fetcher: typeof fetch = async () => { dispatches++; return new Response('{}', { headers: { 'content-type': 'application/json' } }); };
    const client = galleryTransport('https://synthetic.invalid', 'sb_publishable_synthetic', 'token-A', authority.capture('a'), fetcher);
    const bucket = client.storage.from('chat-media');
    const pending = operation === 'upload' ? bucket.upload('gallery/a/photo.jpg', new ArrayBuffer(1)) : bucket.remove(['gallery/a/photo.jpg']);
    authority.update('b', true);
    try { await pending; } catch { /* Storage forwards non-storage errors from the guarded transport. */ }
    assert.equal(dispatches, 0, operation);
  }
});
