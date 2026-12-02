import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority, createGallerySession, type GalleryDraft } from '../domain/gallerySubmission';
import { galleryUiAction } from './galleryAsync';

const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
test('permission loss after session confirmation but before the form continuation suppresses navigation', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true); const commit = deferred<{ count: number }>(); let navigated = 0;
  const draft: GalleryDraft = { rideId: null, albumChosen: true, caption: '', websiteOk: false, consent: false, requireRecentAlbum: false,
    files: [{ id: 'file', label: 'Photo', media: { kind: 'photo', uri: 'file:///photo.jpg', width: 10, height: 10, durationMs: null, mimeType: 'image/jpeg', fileSize: 10 } }] };
  const session = createGallerySession('a', draft, () => ({ begin: owner => authority.capture(owner), validate: async () => {},
    stage: async () => ({ kind: 'photo', path: 'gallery/a/photo.jpg', poster_path: null, width: 10, height: 10, duration_ms: null }), publish: () => commit.promise }));
  const pending = galleryUiAction(authority.capture('a'), () => session.submit(), result => { if (result) navigated++; });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  commit.resolve({ count: 1 }); queueMicrotask(() => { authority.update('a', false); authority.update('a', true); });
  await assert.rejects(pending, /account or access/); assert.equal(navigated, 0); assert.deepEqual(session.snapshot().receipt, { count: 1 });
});
test('late album and picker results cannot populate the old form after generation loss and restoration', async () => {
  for (const kind of ['albums', 'picker']) {
    const authority = createGalleryAuthority(); authority.update('a', true); const work = deferred<string[]>(); let accepted = 0;
    const pending = galleryUiAction(authority.capture('a'), async () => await work.promise, () => { accepted++; });
    work.resolve([kind]); queueMicrotask(() => { authority.update('a', false); authority.update('a', true); });
    await assert.rejects(pending, /account or access/); assert.equal(accepted, 0);
  }
});
