import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGallerySearchApi, readGalleryReportedMessages } from './gallerySearchApi';

test('live search sends every filter and the exact composite cursor, without a caller-supplied identity', async () => {
  const calls: unknown[] = [];
  const cursor = { createdAt: '2024-01-01T00:00:00.000123+00:00', id: 'same', gallery: true };
  const api = createGallerySearchApi(async (name, args) => {
    calls.push([name, args]);
    return { items: [], total: 63, next_cursor: { created_at: cursor.createdAt, id: cursor.id, gallery: true } };
  });
  const page = await api.searchPhotos({ query: ' coffee   coast ', year: 2024, rideId: 'ride', authorId: 'author' }, cursor);
  assert.deepEqual(page, { items: [], total: 63, nextCursor: cursor });
  assert.deepEqual(calls, [['club_photos_search', { p_query: 'coffee coast', p_year: 2024, p_ride: 'ride', p_author: 'author',
    p_before: cursor.createdAt, p_before_id: 'same', p_before_gallery: true, p_limit: 60 }]]);
});

test('album pagination preserves exact server date while option identities contain IDs only', async () => {
  const calls: unknown[] = [];
  const at = '2019-01-01T00:00:00.000456+00:00';
  const api = createGallerySearchApi(async (name, args) => {
    calls.push([name,args]);
    return name === 'gallery_search_options' ? { posted_years: [2024], ride_years: [2019], rides: [], author_ids: ['author'] }
      : { items: [], total: 42, next_cursor: { starts_at: at, id: 'ride' } };
  });
  assert.deepEqual((await api.searchAlbums({ query: ' coast ', year: 2019 }, { startsAt: at, id: 'edge' })).nextCursor, { startsAt: at, id: 'ride' });
  assert.deepEqual(await api.searchOptions(), { postedYears: [2024], rideYears: [2019], rides: [], authorIds: ['author'] });
  assert.deepEqual(calls[0], ['ride_albums_page', { p_query: 'coast', p_year: 2019, p_before: at, p_before_id: 'edge', p_limit: 30 }]);
});

test('gallery report evidence must belong to the current owner and be a complete report list', async () => {
  const id = '4a327431-1868-4ff8-9980-74168a0e6f66';
  const guard = () => {};
  assert.deepEqual(await readGalleryReportedMessages(async () => [], guard), []);
  assert.deepEqual(await readGalleryReportedMessages(async () => [
    { kind: 'message', target_id: id }, { kind: 'gallery_media', target_id: id },
  ], guard), [id]);
  for (const invalid of [null, {}, [null], [{ kind: 'message' }], [{ target_id: id }]]) {
    await assert.rejects(readGalleryReportedMessages(async () => invalid, guard));
  }
  let current = true;
  await assert.rejects(readGalleryReportedMessages(async () => {
    current = false;
    return [];
  }, () => { if (!current) throw new Error('owner changed'); }), /owner changed/);
});

test('malformed pages and failed searches fail instead of being misrepresented as no results', async () => {
  await assert.rejects(createGallerySearchApi(async () => null).searchPhotos({}), /couldn’t be loaded/);
  await assert.rejects(createGallerySearchApi(async () => { throw new Error('Offline'); }).searchAlbums({}), /Offline/);
});
