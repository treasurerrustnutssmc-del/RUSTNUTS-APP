import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureChat, fixtureData } from '../parityFixture.testkit';
import type { Message, MessageMedia } from '../../domain/chat';
import type { GalleryItem } from '../../domain/gallery';
import type { Ride } from '../../domain/types';
import { gallerySearchFrom, galleryOptionsFrom, rideAlbumsFrom } from './gallerySearch';

const at = '2023-12-31T13:00:00.000123Z'; // 2024 in Melbourne; cursor retains microseconds.
const ride = (id: string, startsAt = '2020-06-01T00:00:00Z', cancelledAt: string | null = null): Ride => ({
  id, title: `Coast ${id}`, startsAt, endsAt: null, allDay: false, location: 'Lorne', notes: null, category: 'club', cancelledAt,
});
const media = (id: string, messageId: string, position = 0): MessageMedia => ({
  id, messageId, position, kind: 'photo', path: `${id}.jpg`, posterPath: null, width: 4, height: 3, durationMs: null,
});
const message = (id: string, conversationId: string, authorId = 'rusty', body = 'Coffee 100%'): Message => ({
  id, conversationId, authorId, body, createdAt: at, removedAt: null, replyToId: null, reactions: [], media: [media(id, id)],
});
const gallery = (id: string, over: Partial<GalleryItem> = {}): GalleryItem => ({
  id, uploadedBy: 'rusty', rideId: 'old', kind: 'photo', path: `${id}.jpg`, posterPath: null, width: 4, height: 3,
  durationMs: null, caption: 'Coffee 100%', createdAt: at, removedAt: null, websiteOk: false,
  websiteDeclinedAt: null, onWebsite: false, ...over,
});
function fixture() {
  const club = fixtureData();
  club.rides = [ride('old'), ride('empty', '2019-01-01T00:00:00Z'), ride('cancelled', '2018-01-01T00:00:00Z', at),
    ride('cancelled-empty', '2017-01-01T00:00:00Z', at), ride('future', '2099-01-01T00:00:00Z')];
  const chat = fixtureChat();
  chat.conversations.push({ id: 'old-chat', kind: 'ride', rideId: 'old', chapterId: null, committee: null, memberIds: [], pinnedMessageId: null });
  chat.messages = [message('same', 'old-chat'), message('private', 'direct:gravel:spanner'), message('board', 'board:west')];
  chat.messages[0].media.push(media('second', 'same', 1));
  chat.gallery = [gallery('same'), gallery('blocked', { uploadedBy: 'crank' }), gallery('gone', { removedAt: at }),
    gallery('anonymous', { uploadedBy: null, rideId: null, caption: 'Club life', createdAt: '2023-01-01T00:00:00Z' }),
    gallery('cancelled-photo', { rideId: 'cancelled', caption: 'A keepsake', createdAt: '2018-01-01T00:00:00Z' })];
  chat.blocks = [{ blockerId: 'spanner', blockedId: 'crank' }];
  const me = club.members.find((m) => m.id === 'spanner')!;
  return { chat, club, me };
}

test('search filters eligible groups before totals and paging; caption, ride/place, author and posted year combine', () => {
  const { chat, club, me } = fixture();
  const page = gallerySearchFrom(chat, club, me, { query: 'coast coffee lorne', year: 2024, rideId: 'old', authorId: 'rusty' });
  assert.equal(page.total, 3);
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, null);
  assert.equal(gallerySearchFrom(chat, club, me, { query: '%', year: 2024 }).total, 3);
  assert.equal(gallerySearchFrom(chat, club, me, { year: 2023, rideId: 'old' }).total, 0);
  assert.equal(gallerySearchFrom(chat, club, me, { query: 'private' }).total, 0);
});

test('equal timestamp and group UUID across sources page once, preserve whole messages and exact cursors', () => {
  const { chat, club, me } = fixture();
  const first = gallerySearchFrom(chat, club, me, { query: 'coffee' }, undefined, 1);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].gallery?.rideId, 'old');
  assert.deepEqual(first.nextCursor, { createdAt: at, id: 'same', gallery: true });
  const second = gallerySearchFrom(chat, club, me, { query: 'coffee' }, first.nextCursor!, 1);
  assert.equal(second.items.length, 2);
  assert.equal(second.nextCursor, null);
  assert.equal(second.total, 3);
  assert.deepEqual(second.items.map((item) => item.position), [0, 1]);
});

test('search finds older matches beyond the first unfiltered page', () => {
  const { chat, club, me } = fixture();
  chat.gallery!.push(...Array.from({ length: 70 }, (_, i) => gallery(`new-${i}`, {
    rideId: null, caption: 'Different day', createdAt: '2025-01-01T00:00:00Z',
  })));
  assert.equal(gallerySearchFrom(chat, club, me, { query: 'coffee' }).total, 3);
  const first = gallerySearchFrom(chat, club, me, {});
  const second = gallerySearchFrom(chat, club, me, {}, first.nextCursor!);
  assert.equal(first.total, 75);
  assert.equal(first.items.length, 60);
  assert.equal(second.items.length, 15);
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.items, ...second.items].map((item) => `${!!item.gallery}:${item.id}`)).size, 75);
});

test('options/counts reveal no blocked/direct/board/removed content; anonymous authors remain visible', () => {
  const { chat, club, me } = fixture();
  chat.messages[1].authorId = 'gravel';
  chat.messages[2].authorId = 'torque';
  const options = galleryOptionsFrom(chat, club, me, '2026-12-02');
  assert.deepEqual(options.authorIds, ['rusty']);
  assert.deepEqual(options.postedYears, [2024, 2023, 2018]);
  assert.equal(gallerySearchFrom(chat, club, me, {}).total, 5);
  assert.equal(gallerySearchFrom(chat, club, me, { query: 'Club life' }).items[0].authorId, '');
  assert.equal(gallerySearchFrom(chat, club, { ...me, status: 'family' }, {}).total, 0);
  assert.equal(gallerySearchFrom(chat, club, { ...me, approval: 'pending' }, {}).total, 0);
  assert.deepEqual(galleryOptionsFrom(chat, club, null, '2026-12-02').authorIds, []);
});

test('older empty albums and cancelled albums with visible media remain findable, with stable ride-year pages', () => {
  const { chat, club, me } = fixture();
  const first = rideAlbumsFrom(chat, club, me, {}, '2026-12-02', undefined, 1);
  assert.equal(first.total, 3);
  assert.equal(first.items[0].ride.id, 'old');
  assert.equal(first.items[0].count, 3);
  const second = rideAlbumsFrom(chat, club, me, {}, '2026-12-02', first.nextCursor!, 1);
  assert.equal(second.items[0].ride.id, 'empty');
  assert.equal(second.items[0].count, 0);
  assert.equal(second.items[0].cover, null);
  assert.equal(rideAlbumsFrom(chat, club, me, { year: 2020, query: 'Lorne' }, '2026-12-02').total, 1);
  assert.equal(rideAlbumsFrom(chat, club, me, { year: 2024 }, '2026-12-02').total, 0);
  assert.equal(rideAlbumsFrom(chat, club, null, {}, '2026-12-02').total, 0);
});
