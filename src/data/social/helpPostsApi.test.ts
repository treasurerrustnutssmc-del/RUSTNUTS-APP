import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpPostFromRow, helpPostPageFromJson, helpPostSaveArgs, helpPostStatusArgs, helpPostQueryArgs } from './helpPostsApi';

const row = {
  id: 'p', owner_id: 'owner', kind: 'offer', category: 'tools', skill: null, title: 'Tools', details: '', area: null,
  audience_chapter_id: null, expires_on: '2026-12-09', status: 'open', created_at: '2026-12-01T00:00:00.000123+00:00',
  opened_at: '2026-12-02T01:00:00.000123+00:00', updated_at: '2026-12-02T01:00:00.000123+00:00',
  answered_at: '2026-12-01T01:00:00+00:00', closed_at: null, taken_down_at: null,
};
test('live mapping retains exact cursor precision, local expiry and outcome history', () => {
  const post = helpPostFromRow(row)!;
  assert.equal(post.openedAt, row.opened_at);
  assert.equal(post.expiresOn, '2026-12-09');
  assert.equal(post.answeredAt, row.answered_at);
  assert.equal(post.audienceChapterId, null);
  assert.equal(helpPostFromRow(null), null);
  assert.throws(() => helpPostFromRow({ ...row, status: 'mystery' }), /could not be read/);
  const cursor = JSON.stringify({ openedAt: row.opened_at, id: row.id });
  assert.deepEqual(helpPostPageFromJson({ items: [row], total: 8, next_cursor: cursor }), { items: [post], total: 8, nextCursor: cursor });
  assert.throws(() => helpPostPageFromJson(null), /could not be read/);
});
test('request arguments carry only editable content; omitted and whole-club reopening scopes stay distinct', () => {
  const post = helpPostFromRow(row)!;
  const args = helpPostSaveArgs(post);
  assert.equal(args.p_input.owner_id, undefined);
  assert.equal(args.p_input.status, undefined);
  assert.equal(args.p_input.expires_on, '2026-12-09');
  assert.deepEqual(helpPostStatusArgs('p', 'reopen', '2026-12-09'), { p_id: 'p', p_change: { action: 'reopen', expires_on: '2026-12-09' } });
  assert.deepEqual(helpPostStatusArgs('p', 'reopen', '2026-12-09', null), { p_id: 'p', p_change: { action: 'reopen', expires_on: '2026-12-09', audience_chapter_id: null } });
  assert.deepEqual(helpPostQueryArgs({ scope: 'mine', category: 'lift', cursor: 'opaque', limit: 12 }), { p_scope: 'mine', p_category: 'lift', p_cursor: 'opaque', p_limit: 12 });
});
