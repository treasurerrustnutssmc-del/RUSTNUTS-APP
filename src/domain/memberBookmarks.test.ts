import { test } from 'node:test';
import assert from 'node:assert/strict';
import { member, planningClub, ROUTE, who } from './planning.testkit';
import type { Conversation, Message } from './chat';
import { bookmarkTarget, listBookmarks, setBookmark, BOOKMARK_UNAVAILABLE, type BookmarkRef, type BookmarkSources } from './memberBookmarks';

const now = '2026-12-02T01:00:00.000Z';
const conversation = (id: string, over: Partial<Conversation> = {}): Conversation => ({ id, kind: 'club', chapterId: null, rideId: null,
  committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null, ...over });
const message = (id: string, conversationId: string, over: Partial<Message> = {}): Message => ({ id, conversationId, authorId: 'rider',
  body: 'Meet at the bakery, not the old car park.', createdAt: now, removedAt: null, replyToId: null, media: [], reactions: [], ...over });
const sources = (over: Partial<BookmarkSources> = {}): BookmarkSources => ({
  club: planningClub({ routes: [ROUTE] }),
  conversations: [conversation('club'), conversation('board', { kind: 'board', chapterId: 'west' }),
    conversation('family', { kind: 'family' }), conversation('group', { kind: 'group', name: 'Camping', memberIds: ['sec'] }),
    conversation('topic', { kind: 'topic', parentId: 'group', name: 'Food' })],
  messages: [message('m-club', 'club'), message('m-board', 'board'), message('m-family', 'family'), message('m-topic', 'topic')],
  blocks: [], reportedMessageIds: [], ...over,
});
const ref: BookmarkRef = { kind: 'message', targetId: 'm-club' };

test('save/remove is idempotent, private, and stores no content snapshots', () => {
  const data = sources();
  const me = who(data.club, 'sec');
  const once = setBookmark(me, [], ref, true, data, now);
  const twice = setBookmark(me, once, ref, true, data, '2026-12-03T01:00:00.000Z');
  assert.deepEqual(twice, [{ memberId: me.id, kind: 'message', targetId: 'm-club', savedAt: now }]);
  assert.deepEqual(listBookmarks(who(data.club, 'rider'), twice, data), []);
  assert.deepEqual(setBookmark(who(data.club, 'rider'), twice, ref, false, data, now), twice, 'cannot remove another member’s row');
  const removed = setBookmark(me, twice, ref, false, data, now);
  assert.deepEqual(setBookmark(me, removed, ref, false, data, now), []);
});

test('routes follow member access and archived routes remain readable', () => {
  const data = sources();
  const routeRef: BookmarkRef = { kind: 'route', targetId: ROUTE.id };
  assert.equal(bookmarkTarget(who(data.club, 'rider'), routeRef, data)?.title, ROUTE.name);
  assert.equal(bookmarkTarget(member('f', { status: 'family' }), routeRef, data), null);
  assert.equal(bookmarkTarget(member('p', { approval: 'pending' }), routeRef, data), null);
  const archived = { ...data, club: { ...data.club, routes: [{ ...ROUTE, archivedAt: now }] } };
  assert.equal(bookmarkTarget(who(data.club, 'rider'), routeRef, archived)?.archived, true);
});

test('Family keeps only Family message access; board/group/topic authority is unchanged', () => {
  const data = sources();
  const family = member('f', { status: 'family' });
  assert.ok(bookmarkTarget(family, { kind: 'message', targetId: 'm-family' }, data));
  assert.equal(bookmarkTarget(family, ref, data), null);
  assert.equal(bookmarkTarget(who(data.club, 'rider'), { kind: 'message', targetId: 'm-board' }, data), null);
  assert.ok(bookmarkTarget(who(data.club, 'sec'), { kind: 'message', targetId: 'm-topic' }, data));
  assert.equal(bookmarkTarget(who(data.club, 'rider'), { kind: 'message', targetId: 'm-topic' }, data), null);
});

test('removed, blocked and reported messages resolve to no private metadata', () => {
  const data = sources();
  const me = who(data.club, 'sec');
  for (const hidden of [
    { ...data, messages: [message('m-club', 'club', { removedAt: now })] },
    { ...data, blocks: [{ blockerId: me.id, blockedId: 'rider' }] },
    { ...data, reportedMessageIds: ['m-club'] },
  ]) {
    assert.equal(bookmarkTarget(me, ref, hidden), null);
    assert.throws(() => setBookmark(me, [], ref, true, hidden, now), { message: BOOKMARK_UNAVAILABLE });
  }
});

test('permission revocation yields removable unavailable references without stale text', () => {
  const data = sources();
  const me = who(data.club, 'sec');
  const boardRef: BookmarkRef = { kind: 'message', targetId: 'm-board' };
  const saved = setBookmark(me, [], boardRef, true, data, now);
  const revoked = { ...data, club: { ...data.club, positions: [] } };
  assert.deepEqual(listBookmarks(me, saved, revoked), [{ kind: 'message', targetId: 'm-board', savedAt: now, target: null }]);
  assert.equal(JSON.stringify(saved).includes('bakery'), false);
  assert.deepEqual(setBookmark(me, saved, boardRef, false, revoked, now), []);
  assert.deepEqual(setBookmark({ ...me, approval: 'pending' }, saved, boardRef, false, revoked, now), [], 'owner can remove after approval loss');
});

test('resolution follows current source text and exact message identity', () => {
  const data = sources();
  const me = who(data.club, 'sec');
  const saved = setBookmark(me, [], ref, true, data, now);
  const edited = { ...data, messages: [message('m-club', 'club', { body: 'Now meet at the servo.' })] };
  const target = listBookmarks(me, saved, edited)[0].target;
  assert.equal(target?.excerpt, 'Now meet at the servo.');
  assert.equal(target?.conversationId, 'club');
  assert.equal(target?.targetId, 'm-club');
  assert.deepEqual(listBookmarks(null, saved, data), []);
});
