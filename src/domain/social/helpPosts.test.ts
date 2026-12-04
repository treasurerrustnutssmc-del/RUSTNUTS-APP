import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../dates';
import type { Member } from '../types';
import { AGREE_FIRST } from '../postingRules';
import {
  canReadHelpPost, cleanHelpPost, defaultHelpExpiry, helpPostProblem, helpPostStatus,
  helpPostTransitionProblem, transitionHelpPost, helpPostsPage,
  type HelpPost, type HelpPostInput,
} from './helpPosts';

const now = '2026-12-02T01:00:00.000Z';
const member = (id: string, over: Partial<Member> = {}): Member => ({
  id, chapterId: 'west', fullName: id, roadName: null, status: 'full', approval: 'approved',
  joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false,
  appliedOn: null, onHiatus: false, ...over,
});
const me = member('owner');
const input = (over: Partial<HelpPostInput> = {}): HelpPostInput => ({
  id: null, kind: 'request', category: 'tools', skill: null, title: 'Torque wrench for Saturday',
  details: 'A small job on the bike.', area: 'Sunshine', audienceChapterId: 'west', expiresOn: '2026-12-09', ...over,
});
const post = (over: Partial<HelpPost> = {}): HelpPost => ({
  ...cleanHelpPost(input()), id: 'p1', ownerId: me.id, status: 'open', createdAt: now, openedAt: now,
  updatedAt: now, answeredAt: null, closedAt: null, takenDownAt: null, ...over,
});

test('expiry follows Melbourne calendar days at summer and winter midnight', () => {
  assert.equal(defaultHelpExpiry(now), '2026-12-09');
  const p = post({ expiresOn: '2026-12-02' });
  assert.equal(helpPostStatus(p, '2026-12-02T12:59:59.999Z'), 'open');
  assert.equal(helpPostStatus(p, '2026-12-02T13:00:00.000Z'), 'expired');
  assert.equal(helpPostStatus(post({ expiresOn: '2026-07-02' }), '2026-07-02T13:59:59Z'), 'open');
  assert.equal(helpPostStatus(post({ expiresOn: '2026-07-02' }), '2026-07-02T14:00:00Z'), 'expired');
  assert.equal(helpPostStatus(post({ expiresOn: '2026-01-01', status: 'answered' }), now), 'answered');
  assert.equal(helpPostStatus(post({ takenDownAt: now }), now), 'removed');
});

test('new posts validate dates, audience, skill, Unicode and current consent', () => {
  assert.equal(helpPostProblem(me, input({ expiresOn: '2026-12-02' }), undefined, now), null);
  assert.equal(helpPostProblem(me, input({ expiresOn: addDays('2026-12-02', 90) }), undefined, now), null);
  for (const expiresOn of ['2026-12-01', addDays('2026-12-02', 91), '2026-02-30', 'nope']) {
    assert.match(helpPostProblem(me, input({ expiresOn }), undefined, now)!, /90 days/);
  }
  assert.match(helpPostProblem(me, input({ audienceChapterId: 'north' }), undefined, now)!, /your chapter/);
  assert.match(helpPostProblem(me, input({ skill: 'electrics' }), undefined, now)!, /skill/);
  assert.equal(helpPostProblem(me, input({ category: 'skill', skill: 'electrics' }), undefined, now), null);
  assert.equal(helpPostProblem(me, input({ title: '🔧'.repeat(80) }), undefined, now), null);
  assert.match(helpPostProblem(me, input({ title: '🔧'.repeat(81) }), undefined, now)!, /80/);
  assert.match(helpPostProblem(me, input({ title: ' \n ' }), undefined, now)!, /title/);
  assert.equal(helpPostProblem(member('owner', { postingRulesAcceptedOn: null }), input(), undefined, now), AGREE_FIRST);
  for (const m of [null, member('x', { status: 'family' }), member('x', { approval: 'pending' })]) {
    assert.ok(helpPostProblem(m, input(), undefined, now));
  }
  assert.equal(cleanHelpPost(input({ title: '  A job  ', area: '  ' })).area, null);
});

test('audience and both block directions gate reads, including suspended and missing owners', () => {
  const p = post();
  assert.equal(canReadHelpPost(member('reader'), p, me, []), true);
  assert.equal(canReadHelpPost(member('reader', { chapterId: 'north' }), p, me, []), false);
  assert.equal(canReadHelpPost(member('reader', { chapterId: 'north' }), post({ audienceChapterId: null }), me, []), true);
  for (const status of ['introduced', 'legacy'] as const) assert.equal(canReadHelpPost(member('reader', { status }), p, me, []), true);
  for (const m of [null, member('reader', { status: 'family' }), member('reader', { approval: 'suspended' })]) assert.equal(canReadHelpPost(m, p, me, []), false);
  assert.equal(canReadHelpPost(member('reader'), p, undefined, []), false);
  assert.equal(canReadHelpPost(member('reader'), p, member('owner', { approval: 'suspended' }), []), false);
  assert.equal(canReadHelpPost(member('reader'), p, member('owner', { status: 'family' }), []), false);
  for (const b of [{ blockerId: 'reader', blockedId: 'owner' }, { blockerId: 'owner', blockedId: 'reader' }]) assert.equal(canReadHelpPost(member('reader'), p, me, [b]), false);
  assert.equal(canReadHelpPost(member('owner', { chapterId: 'north' }), p, me, []), true);
  assert.equal(canReadHelpPost(member('reader'), post({ takenDownAt: now }), me, []), false);
  assert.equal(canReadHelpPost(me, post({ takenDownAt: now }), me, []), true);
});

test('owner lifecycle keeps the record and last outcomes; reopening requires current scope and expiry', () => {
  const p = post();
  assert.ok(helpPostTransitionProblem(member('other'), p, 'answered', undefined, undefined, now));
  assert.ok(helpPostTransitionProblem(me, post({ takenDownAt: now }), 'reopen', '2026-12-09', null, now));
  const answered = transitionHelpPost(p, 'answered', undefined, undefined, now);
  const reopened = transitionHelpPost(answered, 'reopen', '2026-12-16', null, '2026-12-03T01:00:00Z');
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.createdAt, p.createdAt);
  assert.equal(reopened.answeredAt, now);
  assert.equal(reopened.audienceChapterId, null);
  assert.equal(reopened.openedAt, '2026-12-03T01:00:00Z');
  assert.ok(helpPostTransitionProblem(me, answered, 'reopen', '2026-12-01', undefined, now));
  const moved = member('owner', { chapterId: 'north' });
  assert.ok(helpPostTransitionProblem(moved, answered, 'reopen', '2026-12-09', undefined, now));
  assert.equal(helpPostTransitionProblem(moved, answered, 'reopen', '2026-12-09', 'north', now), null);
  assert.equal(helpPostTransitionProblem(me, post({ expiresOn: '2026-12-01' }), 'answered', undefined, undefined, now), null);
  const expired = post({ expiresOn: '2026-12-01' });
  assert.equal(helpPostProblem(me, input({ id: expired.id, expiresOn: expired.expiresOn }), expired, now), null);
  assert.match(helpPostProblem(me, input({ id: expired.id }), expired, now)!, /Reopen/);
});

test('page totals and composite cursors respect access before paging; My posts retains outcomes', () => {
  const reader = member('reader');
  const posts = [post({ id: 'p1' }), post({ id: 'p2' }), post({ id: 'p3' }), post({ id: 'hidden', audienceChapterId: 'north' }), post({ id: 'old', status: 'closed' })];
  const first = helpPostsPage(reader, posts, [reader, me], [], [], { scope: 'open', limit: 2 }, now);
  assert.deepEqual(first.items.map(p => p.id), ['p3', 'p2']);
  assert.equal(first.total, 3);
  const next = helpPostsPage(reader, posts, [reader, me], [], [], { scope: 'open', limit: 2, cursor: first.nextCursor }, now);
  assert.deepEqual(next.items.map(p => p.id), ['p1']);
  assert.equal(next.total, 3);
  assert.equal(next.nextCursor, null);
  assert.throws(() => helpPostsPage(reader, posts, [reader, me], [], [], { scope: 'open', cursor: 'bad' }, now), /page/);
  assert.equal(helpPostsPage(reader, posts, [reader, me], [{ blockerId: 'owner', blockedId: 'reader' }], [], { scope: 'open' }, now).total, 0);
  assert.equal(helpPostsPage(reader, posts, [reader, me], [], [{ kind: 'help_post', targetId: 'p1' }], { scope: 'open' }, now).total, 2);
  assert.equal(helpPostsPage(me, posts, [me], [], [], { scope: 'mine' }, now).total, 5);
});
