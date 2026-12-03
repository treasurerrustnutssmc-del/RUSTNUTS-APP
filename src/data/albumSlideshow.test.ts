import assert from 'node:assert/strict';
import test from 'node:test';
import { albumSlideshowPhotos, albumSlideshowMatches } from '../domain/albumSlideshow';
import { createAlbumSlideshow, createAlbumSlideshowLifetime, ALBUM_SLIDESHOW_LEASE_MS, type AlbumSlideshowImagePort } from './albumSlideshow';
import type { FeedItem } from './chat/chatContext';
import type { GalleryPhotoPage } from './chat/gallerySearch';

const photo = (id: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id, messageId: id, conversationId: null, authorId: 'author', kind: 'photo', position: 0,
  path: `gallery/author/${id}.jpg`, posterPath: null, width: 800, height: 600, durationMs: null,
  createdAt: '2026-12-01T10:00:00Z', gallery: { rideId: 'ride', caption: 'Private words' }, ...extra,
});
const edge = { id: 'last', createdAt: '2026-12-01T10:00:00Z', gallery: true };
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; };
function setup(items = [photo('one'), photo('two')], image?: AlbumSlideshowImagePort) {
  let now = 1_000; let current = true; let owner = true;
  let rows = items; let lookup = async (id: string): Promise<FeedItem | null> => rows.find(row => row.id === id) ?? null;
  let url = async (path: string): Promise<string | number> => `signed:${path}`;
  const cursors: unknown[] = [];
  let page = async (): Promise<GalleryPhotoPage> => ({ items: rows, total: 250, nextCursor: edge });
  const controller = createAlbumSlideshow('ride', {
    image,
    current: () => current, owner: async () => owner,
    page: async before => { cursors.push(before); return page(); }, lookup: ref => lookup(ref.targetId), url: path => url(path),
  }, () => now);
  return { controller, cursors, setRows: (value: FeedItem[]) => { rows = value; }, setCurrent: (value: boolean) => { current = value; },
    setOwner: (value: boolean) => { owner = value; }, setLookup: (value: typeof lookup) => { lookup = value; },
    setUrl: (value: typeof url) => { url = value; }, setPage: (value: typeof page) => { page = value; }, advance: (ms: number) => { now += ms; } };
}

test('page projection keeps photo references only, separates ID namespaces and removes duplicates', () => {
  const refs = albumSlideshowPhotos([photo('same'), photo('same'), photo('same', { gallery: null, conversationId: 'chat' }), photo('video', { kind: 'video' })]);
  assert.equal(refs.length, 2);
  assert.deepEqual(refs.map(ref => ref.kind), ['gallery_media', 'chat_media']);
  assert.equal(JSON.stringify(refs).includes('Private words'), false);
  assert.equal(JSON.stringify(refs).includes('.jpg'), false);
  assert.equal(albumSlideshowMatches(refs[0], photo('same', { gallery: { rideId: 'other', caption: null } }), 'ride'), false);
  assert.equal(albumSlideshowMatches(refs[1], photo('same', { gallery: null, conversationId: 'other' }), 'ride'), false);
});

test('starts paused, counts only this page, manual movement pauses and play stops at last photo', async () => {
  const s = setup(); await s.controller.loadPage();
  assert.equal(s.controller.snapshot().playing, false);
  assert.equal(s.controller.snapshot().refs.length, 2);
  assert.equal(s.controller.visible()?.item.id, 'one');
  s.controller.play(); assert.equal(s.controller.snapshot().playing, true);
  await s.controller.tick();
  assert.equal(s.controller.visible()?.item.id, 'two');
  assert.equal(s.controller.snapshot().playing, false);
  await s.controller.move(-1); s.controller.play(); await s.controller.move(1);
  assert.equal(s.controller.snapshot().playing, false);
  await s.controller.move(1); assert.equal(s.controller.visible()?.item.id, 'two');
});

test('clears image and caption synchronously before pending selection and ignores late completion', async () => {
  const s = setup(); await s.controller.loadPage();
  const waiting = deferred<FeedItem | null>(); s.setLookup(() => waiting.promise);
  const moving = s.controller.move(1);
  assert.equal(s.controller.visible(), null);
  assert.equal(s.controller.snapshot().photo, null);
  s.controller.invalidate(); waiting.resolve(photo('two')); await moving;
  assert.equal(s.controller.snapshot().photo, null);
  assert.equal(s.controller.snapshot().refs.length, 0);
});

test('removed or blocked source never reaches URL resolution and manual next remains possible', async () => {
  const s = setup(); let urls = 0; s.setUrl(async () => { urls++; return 'url'; });
  s.setLookup(async id => id === 'one' ? null : photo(id)); await s.controller.loadPage();
  assert.equal(s.controller.snapshot().phase, 'unavailable'); assert.equal(urls, 0);
  await s.controller.move(1); assert.equal(s.controller.visible()?.item.id, 'two');
});

test('removal or path replacement while URL resolves cannot expose cached image', async () => {
  for (const replacement of [null, photo('one', { path: 'changed.jpg' })]) {
    const s = setup(); let reads = 0; s.setLookup(async () => ++reads === 1 ? photo('one') : replacement);
    await s.controller.loadPage(); assert.equal(s.controller.visible(), null); assert.equal(s.controller.snapshot().playing, false);
  }
});

test('ownership and current-lifetime changes suppress page and late URL results', async () => {
  const denied = setup(); denied.setOwner(false); await denied.controller.loadPage();
  assert.equal(denied.controller.snapshot().photo, null); assert.equal(denied.cursors.length, 0);
  const s = setup(); const waiting = deferred<string | number>(); s.setUrl(() => waiting.promise);
  const loading = s.controller.loadPage();
  await new Promise(resolve => setImmediate(resolve)); s.setCurrent(false); waiting.resolve('old-url'); await loading;
  assert.equal(s.controller.visible(), null); assert.equal(s.controller.snapshot().photo, null);
});

test('expired paused photo is hidden before revalidation; error never restores it', async () => {
  const s = setup(); await s.controller.loadPage(); s.advance(ALBUM_SLIDESHOW_LEASE_MS);
  assert.equal(s.controller.visible(), null);
  s.setLookup(async () => { throw new Error('offline'); }); await s.controller.tick();
  assert.equal(s.controller.snapshot().photo, null); assert.equal(s.controller.snapshot().phase, 'error');
});

test('older page is deliberate, can be video-only and latest uses no old cursor', async () => {
  const s = setup(); await s.controller.loadPage(); s.setRows([photo('video', { kind: 'video' })]);
  await s.controller.older(); assert.deepEqual(s.cursors, [undefined, edge]);
  assert.equal(s.controller.snapshot().phase, 'empty'); assert.equal(s.controller.snapshot().playing, false);
  await s.controller.loadPage(); assert.equal(s.cursors.at(-1), undefined);
});

test('a superseded page cannot replace the later page or publish its caption', async () => {
  const s = setup(); const waiting = deferred<GalleryPhotoPage>(); s.setPage(() => waiting.promise);
  const first = s.controller.loadPage(); await new Promise(resolve => setImmediate(resolve));
  s.setPage(async () => ({ items: [photo('new')], total: 1, nextCursor: null })); s.setRows([photo('new')]);
  await s.controller.loadPage(); waiting.resolve({ items: [photo('old')], total: 1, nextCursor: null }); await first;
  assert.equal(s.controller.visible()?.item.id, 'new');
});

test('lifecycle invalidation synchronously clears active content and an old cleanup cannot clear a replacement', () => {
  const lifetime = createAlbumSlideshowLifetime(); const first = {}; const second = {}; let clears = 0;
  lifetime.activate(first, () => { clears++; }); assert.equal(lifetime.current(first), true);
  lifetime.clear(); assert.equal(lifetime.current(first), false); assert.equal(clears, 1);
  lifetime.activate(second, () => { clears++; }); lifetime.clear(first);
  assert.equal(lifetime.current(second), true); assert.equal(clears, 1);
  lifetime.clear(second); assert.equal(clears, 2); assert.equal(lifetime.current(second), false);
});

test('pause during a slow automatic transition remains paused after its photo arrives', async () => {
  const s = setup([photo('one'), photo('two'), photo('three')]); await s.controller.loadPage();
  s.controller.play(); const waiting = deferred<FeedItem | null>(); s.setLookup(() => waiting.promise);
  const moving = s.controller.tick();
  assert.equal(s.controller.snapshot().playing, true, 'Pause remains available while checking the next photo');
  s.controller.pause(); waiting.resolve(photo('two')); await moving;
  assert.equal(s.controller.visible()?.item.id, 'two'); assert.equal(s.controller.snapshot().playing, false);
});

test('a 40-second-old final authorization response cannot receive a fresh display lease', async () => {
  const s = setup(); const waiting = deferred<FeedItem | null>(); let lookups = 0;
  s.setLookup(async () => ++lookups === 1 ? photo('one') : waiting.promise);
  const loading = s.controller.loadPage(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(lookups, 2); s.advance(40_000); waiting.resolve(photo('one')); await loading;
  assert.equal(s.controller.visible(), null); assert.equal(s.controller.snapshot().photo, null);
});

test('network time consumes the original lease instead of extending it on arrival', async () => {
  const s = setup(); let lookups = 0;
  s.setLookup(async () => { if (++lookups === 2) s.advance(20_000); return photo('one'); });
  await s.controller.loadPage(); assert.equal(s.controller.visible()?.expiresAt, 1_000 + ALBUM_SLIDESHOW_LEASE_MS);
  s.advance(10_000); assert.equal(s.controller.visible(), null);
});

test('pending final authorization cannot retain materialized bytes past the operation deadline', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let retained = false;
  const s = setup([photo('one')], { load: async () => { retained = true; return 'blob:temporary'; }, clear: () => { retained = false; } });
  const waiting = deferred<FeedItem | null>(); let lookups = 0;
  s.setLookup(async () => ++lookups === 1 ? photo('one') : waiting.promise);
  const loading = s.controller.loadPage(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(retained, true); context.mock.timers.tick(ALBUM_SLIDESHOW_LEASE_MS);
  assert.equal(retained, false); assert.equal(s.controller.snapshot().phase, 'error');
  waiting.resolve(photo('one')); await loading; assert.equal(s.controller.snapshot().photo, null);
});

test('pausing a pending automatic web download does not clear its current image request', async () => {
  const waiting = deferred<string>(); let downloads = 0; let clears = 0;
  const s = setup([photo('one'), photo('two'), photo('three')], {
    load: async () => ++downloads === 1 ? 'blob:first' : waiting.promise, clear: () => { clears++; },
  });
  await s.controller.loadPage(); s.controller.play(); const moving = s.controller.tick();
  await new Promise(resolve => setImmediate(resolve)); assert.equal(downloads, 2);
  const beforePause = clears; s.controller.pause(); assert.equal(clears, beforePause);
  waiting.resolve('blob:second'); await moving;
  assert.equal(s.controller.visible()?.item.id, 'two'); assert.equal(s.controller.snapshot().playing, false);
});
