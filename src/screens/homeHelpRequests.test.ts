import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HelpPost } from '../domain/social/helpPosts';
import * as helpModel from './helpPostsModel';

const now = '2026-12-05T01:00:00Z';
const request = (id: string, changes: Partial<HelpPost> = {}): HelpPost => ({
  id, kind: 'request', ownerId: 'another', status: 'open', takenDownAt: null,
  expiresOn: '2026-12-06', ...changes,
} as HelpPost);

test('Home shows at most three current requests by other people in feed order', () => {
  const posts = [
    request('mine', { ownerId: 'me' }), request('offer', { kind: 'offer' }),
    request('answered', { status: 'answered' }), request('old', { expiresOn: '2026-12-04' }),
    request('removed', { takenDownAt: now }), ...['a', 'b', 'c', 'd'].map(id => request(id)),
  ];
  assert.equal(typeof helpModel.recentHomeHelpRequests, 'function');
  assert.deepEqual(helpModel.recentHomeHelpRequests(posts, 'me', now).map(p => p.id), ['a', 'b', 'c']);
});

test('Home can find requests past a full page of offers and stops after three', async () => {
  const cursors: (string | null | undefined)[] = [];
  const hits = await helpModel.loadHomeHelpRequests(async query => {
    cursors.push(query.cursor);
    return query.cursor ? { items: ['a','b','c'].map(id => request(id)), total: 45, nextCursor: 'later' }
      : { items: [request('offer', { kind: 'offer' })], total: 45, nextCursor: 'more' };
  }, 'me', now, () => true);
  assert.deepEqual(cursors, [null, 'more']);
  assert.deepEqual(hits.map(p => p.id), ['a', 'b', 'c']);
});
