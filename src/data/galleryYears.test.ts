import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArchiveSession } from './archiveRepository';
import type { FeedItem } from './chat/chatContext';
import type { PhotoCursor } from './chat/photoCursor';
import { loadGalleryYears, type GalleryYearSource } from './galleryYears';

const at = '2026-12-06T03:00:00Z';
function photo(id: string, rideId: string | null = null): FeedItem {
  return { id, messageId: '', kind: 'photo', path: id + '.jpg', posterPath: null,
    position: 0, durationMs: null, width: 10, height: 10, conversationId: null, authorId: 'rider',
    createdAt: at, gallery: { rideId, caption: null } };
}
const noAlbum = { items: [], total: 0, nextCursor: null };
const cursor: PhotoCursor = { id: 'page1', gallery: true, createdAt: at };
const signal = new AbortController().signal;
function source(over: Partial<GalleryYearSource> = {}): GalleryYearSource {
  return {
    photos: async () => ({ items: [], total: 0, nextCursor: null }),
    rides: async () => [{ id: 'r1', startsAt: '2018-12-31T14:00:00Z' }],
    albums: async () => noAlbum,
    rideForChat: () => undefined, reported: async () => [], history: [], archive: async () => ({ rows: [], next: null }),
    guard() {}, ...over,
  };
}
test('older pages contribute to event years, with Melbourne ride dates and unknown distinct from the upload year', async () => {
  const pages: (PhotoCursor | undefined)[] = [];
  const items = Array.from({ length: 211 }, (_, i) => photo('unknown-' + i));
  const older = photo('older', 'r1');
  const chat = { ...photo('older'), gallery: null, conversationId: 'ride-chat', messageId: 'm1' };
  const blocked = { ...chat, id: 'reported', messageId: 'reported' };
  const result = await loadGalleryYears(source({
    photos: async before => { pages.push(before); return before
      ? { total: 214, items: [older, chat, blocked], nextCursor: null }
      : { total: 214, items, nextCursor: cursor }; },
    rideForChat: id => id === 'ride-chat' ? 'r1' : undefined, reported: async () => ['reported'],
  }), signal);
  assert.deepEqual(pages, [undefined, cursor]);
  assert.deepEqual(result.get('2019')?.map(row => row.id), ['older', 'older']);
  assert.equal(result.get('unknown')?.length, 211);
  assert.ok(!result.has('2026'));
});
test('only published Archive projections contribute a date, all pages are read, and history placements can supply an event year', async () => {
  const queries: string[] = [];
  const rows = [
    { detail: { scope: 'ride', rideId: 'r1', galleryId: 'confirmed', date: { on: '2021-01-01', precision: 'year' } } },
    { detail: { scope: 'entry', historyId: 'event', galleryId: 'placed', date: null } },
    { detail: { scope: 'own', galleryId: 'private', input: { date: { on: '2020-01-01' } } } },
    { detail: { scope: 'entry', historyId: 'event', galleryId: 'absent', date: { on: '2024-01-01' } } },
  ];
  const archive: ArchiveSession['page'] = async (q, after) => {
    queries.push(q.scope + '/' + q.target);
    if (q.scope === 'ride' && !after) return { rows: [], next: { scope: 'ride', target: 'r1', year: null, query: null, key: [1] } };
    return { rows: (q.scope === 'ride' ? rows.slice(0,1) : rows.slice(1)) as Awaited<ReturnType<ArchiveSession['page']>>['rows'], next: null };
  };
  const result = await loadGalleryYears(source({ photos: async () => ({
      total: 3, items: [photo('confirmed','r1'), photo('placed'),photo('private')], nextCursor: null }),
    archive, history: [{ id:'event', happenedOn:'2022-07-03', archivedAt: null },{ id:'old', happenedOn:'2023-01-01', archivedAt: at }],
  }), signal);
  assert.deepEqual(queries, ['ride/r1','ride/r1','entry/event']);
  assert.deepEqual([...result].map(([year, items]) => [year, items.map(item => item.id)]),
    [['2021',['confirmed']],['2022',['placed']],['unknown',['private']]]);
});
test('a readable historical ride chat absent from the current conversation list uses its older album page', async () => {
  const old = { ...photo('photo'), gallery: null, messageId: 'm', conversationId: 'old-chat' };
  const other = { ...old, id: 'unrelated', conversationId: 'general-chat' };
  let reads = 0;
  const result = await loadGalleryYears(source({
    photos: async () => ({ items: [old, other], total: 2, nextCursor: null }),
    rideForChat: () => undefined,
    albums: async after => {
      reads++;
      return after ? { items: [{ chatId: 'old-chat', ride: { id: 'old-ride', startsAt: '2019-03-04T05:30:00Z' } }], total: 2, nextCursor: null }
        : { items: [{ chatId: 'new-chat', ride: { id: 'new', startsAt: at } }], total: 2, nextCursor: { id: 'new', startsAt: at } };
    },
  }), signal);
  assert.equal(reads, 2);
  assert.deepEqual(result.get('2019')?.map(item => item.id), ['photo']);
  assert.deepEqual(result.get('unknown')?.map(item => item.id), ['unrelated']);
});
test('year totals wait for the authoritative report read, and failed evidence produces no results', async () => {
  const chat = { ...photo('media'), gallery:null, conversationId:'general', messageId:'reported' };
  let release!: (rows: string[]) => void;
  const reports = new Promise<string[]>(resolve => { release = resolve; });
  const changes = { photos:async () => ({ items:[chat], total:1, nextCursor:null }), rideForChat:() => null };
  let settled = false;
  const loading = loadGalleryYears(source({ ...changes, reported:() => reports }), signal).then(groups => {
    settled = true;
    return groups;
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  release(['reported']);
  assert.equal((await loading).size, 0);
  await assert.rejects(loadGalleryYears(source({ ...changes, reported: async () => { throw Error('No evidence'); } }), signal), /No evidence/);
});
test('changed or stalled pagination fails without presenting partial totals', async () => {
  await assert.rejects(loadGalleryYears(source({ photos: async before => ({
    items: [photo(before ? 'two' : 'one')], total: before ? 4 : 3, nextCursor: cursor,
  }) }), signal), /changed/i);
  await assert.rejects(loadGalleryYears(source({ photos: async () => ({
    items: [photo('one')], total: 3, nextCursor: cursor,
  }) }), signal), /changed/i);
});
test('leaving the year browser stops later reads, including archive metadata', async () => {
  const abort = new AbortController();
  let reads = 0;
  await assert.rejects(loadGalleryYears(source({ photos: async () => {
    reads++; abort.abort(); return { items:[photo('first')], total:2, nextCursor:cursor };
  }, archive:async () => { throw new Error('must never run'); } }), abort.signal));
  assert.equal(reads, 1);
});
