import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GalleryItem } from '../../domain/gallery';
import type { Message } from '../../domain/chat';
import { fixtureChat, fixtureData } from '../parityFixture.testkit';
import { feedFrom } from './chatList';
import type { FeedItem } from './chatContext';
import { toFeedItem, type FeedJson } from './liveChat';
import { appendPhotoPage, photoCursorFor, photoItemKey, photoPageRequest } from './photoCursor';

const club = fixtureData();
const me = club.members.find((m) => m.id === 'torque')!;
const AT = '2026-12-02T02:00:00.000Z';
const gallery = (id: string, createdAt = AT, extra: Partial<GalleryItem> = {}): GalleryItem => ({
  id, uploadedBy: 'rusty', rideId: null, kind: 'photo', path: `gallery/${id}.jpg`, posterPath: null,
  width: 4, height: 3, durationMs: null, caption: null, websiteOk: false, websiteDeclinedAt: null,
  onWebsite: false, createdAt, removedAt: null, ...extra,
});
const message = (id: string, count: number): Message => ({
  id, conversationId: 'club', authorId: 'rusty', body: null, createdAt: AT, removedAt: null,
  replyToId: null, reactions: [], media: Array.from({ length: count }, (_, position) => ({
    id: position ? `${id}-${position}` : id, messageId: id, kind: 'photo', path: `chat/${id}-${position}.jpg`,
    posterPath: null, width: 4, height: 3, durationMs: null, position,
  })),
});
const chatWith = (items: GalleryItem[], messages: Message[] = []) => ({ ...fixtureChat(), blocks: [], gallery: items, messages });
const key = (item: FeedItem) => `${item.gallery ? 'gallery' : 'chat'}:${item.id}`;
const boundary = (item: FeedItem) => ({ createdAt: item.createdAt, id: item.gallery ? item.id : item.messageId, gallery: !!item.gallery });

test('Show older reaches the remaining five photos when a ten-photo batch straddles page 60', () => {
  const chat = chatWith([
    ...Array.from({ length: 55 }, (_, n) => gallery(`new-${String(n).padStart(2, '0')}`, '2026-12-02T03:00:00.000Z')),
    ...Array.from({ length: 10 }, (_, n) => gallery(`batch-${n}`)),
  ]);
  const first = feedFrom(chat, club, me);
  const second = feedFrom(chat, club, me, photoCursorFor(first.at(-1)!));
  assert.equal(first.length, 60);
  assert.equal(second.length, 5);
  assert.equal(new Set([...first, ...second].map(key)).size, 65);
  assert.deepEqual(feedFrom(chat, club, me, photoCursorFor(second.at(-1)!)), []);
});

test('mixed-source ties have a total order and never split a multi-photo message', () => {
  const chat = chatWith([gallery('same'), gallery('after')], [message('same', 3), message('middle', 2)]);
  const all: FeedItem[] = [];
  let before: ReturnType<typeof boundary> | undefined;
  for (let page = 0; page < 6; page++) {
    const items = feedFrom(chat, club, me, before, 1);
    if (!items.length) break;
    all.push(...items);
    before = boundary(items.at(-1)!);
  }
  assert.deepEqual(all.map(key), ['gallery:same', 'chat:same', 'chat:same-1', 'chat:same-2', 'chat:middle', 'chat:middle-1', 'gallery:after']);
  assert.equal(new Set(all.map(key)).size, 7, 'source namespaces retain distinct items with an identical ID');
});

test('removing the page boundary and inserting a newer item cannot skip remaining older groups', () => {
  const chat = chatWith(['z', 'y', 'x', 'w'].map((id) => gallery(id)));
  const first = feedFrom(chat, club, me, undefined, 2);
  const changed = { ...chat, gallery: [gallery('new', '2026-12-02T03:00:00.000Z'), ...chat.gallery.filter((g) => g.id !== 'y')] };
  const second = feedFrom(changed, club, me, boundary(first.at(-1)!), 2);
  assert.deepEqual(second.map((item) => item.id), ['x', 'w']);
});

test('live feed keeps its exact server cursor even when display time rounds microseconds', () => {
  const exact = '2026-12-02T02:00:00.123456+00:00';
  const raw = {
    id: 'media-id', message_id: 'message-id', conversation_id: 'club', author_id: 'rusty', created_at: exact,
    kind: 'photo', path: 'chat/photo.jpg', poster_path: null, width: 4, height: 3, duration_ms: null, position: 2,
    cursor: { created_at: exact, id: 'message-id', gallery: false },
  } as FeedJson;
  const item = toFeedItem(raw);
  assert.equal(item.createdAt, '2026-12-02T02:00:00.123Z');
  assert.deepEqual(photoCursorFor(item), { createdAt: exact, id: 'message-id', gallery: false });
  assert.deepEqual(photoPageRequest(photoCursorFor(item)), {
    name: 'club_photos_page', args: { p_before: exact, p_before_id: 'message-id', p_before_gallery: false, p_limit: 60 },
  });
});

test('demo ordering retains microseconds and compares equivalent timezone offsets', () => {
  const chat = chatWith([
    gallery('a', '2026-12-02T02:00:00.123457Z'), gallery('z', '2026-12-02T13:00:00.123456+11:00'),
    gallery('middle', '2026-12-02T02:00:00.123455Z'),
  ]);
  const first = feedFrom(chat, club, me, undefined, 1);
  assert.deepEqual(first.map((item) => item.id), ['a']);
  const second = feedFrom(chat, club, me, photoCursorFor(first[0]), 1);
  assert.deepEqual(second.map((item) => item.id), ['z']);
  assert.deepEqual(feedFrom(chat, club, me, photoCursorFor(second[0]), 1).map((item) => item.id), ['middle']);
});

test('appending pages deduplicates within each source and retains cross-source ID collisions', () => {
  const chat = chatWith([gallery('same')], [message('same', 1)]);
  const page = feedFrom(chat, club, me);
  assert.deepEqual(appendPhotoPage(page.slice(0, 1), [...page, ...page]).map(photoItemKey), ['gallery:same', 'chat:same']);
});

test('a complete cursor keeps the same visibility exclusions and old timestamp API', () => {
  const chat = chatWith([gallery('visible'), gallery('removed', AT, { removedAt: AT }), gallery('blocked', AT, { uploadedBy: 'gravel' })], [
    { ...message('private', 1), conversationId: 'direct:rusty:torque' },
    { ...message('other-chapter', 1), conversationId: 'chapter:north' },
  ]);
  chat.blocks = [{ blockerId: me.id, blockedId: 'gravel' }];
  assert.deepEqual(feedFrom(chat, club, me, { createdAt: AT, id: 'zzzz', gallery: true }).map((item) => item.id), ['visible']);
  assert.deepEqual(feedFrom(chat, club, me, AT), [], 'timestamp callers retain strict older-than semantics');
  assert.deepEqual(photoPageRequest(AT), { name: 'club_photos', args: { p_before: AT, p_limit: 60 } });
  assert.deepEqual(photoPageRequest(), { name: 'club_photos_page', args: { p_before: null, p_before_id: null, p_before_gallery: null, p_limit: 60 } });
  assert.deepEqual(feedFrom(chat, club, null), []);
});
