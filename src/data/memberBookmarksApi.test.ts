import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBookmarksApi } from './memberBookmarksApi';

test('list maps only current safe metadata; unavailable rows drop any stale extra content', async () => {
  const api = createBookmarksApi(async () => ({ data: [
    { kind: 'message', target_id: 'm', saved_at: '2026-12-02T01:00:00Z', target: null, old_body: 'Never retain this' },
    { kind: 'route', target_id: 'r', saved_at: '2026-12-01T01:00:00Z', target: { title: 'Spur', excerpt: null, conversation_id: null, archived: true } },
  ], error: null }));
  assert.deepEqual(await api.list(), [
    { kind: 'message', targetId: 'm', savedAt: '2026-12-02T01:00:00Z', target: null },
    { kind: 'route', targetId: 'r', savedAt: '2026-12-01T01:00:00Z', target: { kind: 'route', targetId: 'r', title: 'Spur', excerpt: null, conversationId: null, archived: true } },
  ]);
});

test('set sends desired state without a member id; open resolves afresh', async () => {
  const calls: unknown[] = [];
  const api = createBookmarksApi(async (name, args) => { calls.push([name, args]); return { data: null, error: null }; });
  await api.set({ kind: 'message', targetId: 'm' }, false);
  assert.equal(await api.resolve({ kind: 'message', targetId: 'm' }), null);
  assert.deepEqual(calls, [
    ['set_member_bookmark', { p_kind: 'message', p_target: 'm', p_saved: false }],
    ['member_bookmark_target', { p_kind: 'message', p_target: 'm' }],
  ]);
});

test('errors and malformed rows fail closed instead of restoring copied content', async () => {
  await assert.rejects(createBookmarksApi(async () => ({ data: null, error: { message: 'Connection lost' } })).list(), /Connection lost/);
  await assert.rejects(createBookmarksApi(async () => ({ data: [{ kind: 'unexpected' }], error: null })).list(), /Saved items/);
});
