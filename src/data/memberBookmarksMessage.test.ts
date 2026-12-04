import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Message } from '../domain/chat';
import type { BookmarkTarget } from '../domain/memberBookmarks';
import { readPinnedSavedMessageRow, readSavedMessage } from './memberBookmarksMessage';

const target: BookmarkTarget = { kind: 'message', targetId: 'old', title: 'Whole club', excerpt: 'Current words', conversationId: 'club', archived: false };
const message: Message = { id: 'old', conversationId: 'club', authorId: 'rider', body: 'Current words', media: [], reactions: [],
  createdAt: '2026-01-01T00:00:00Z', removedAt: null, replyToId: null };

test('pinned message read guards the exact table query before and after, and returns only an exact nonremoved row', async () => {
  let guards = 0;
  let row: unknown = { id: 'old', conversation_id: 'club', author_id: 'rider', body: 'Current words',
    created_at: '2026-01-01T00:00:00Z', removed_at: null, reply_to_id: null, message_media: [], message_reactions: [] };
  const calls: unknown[] = [];
  const q = { select(fields:string) { calls.push(fields); return q; }, eq(key:string,value:string) { calls.push([key,value]); return q; },
    maybeSingle:async()=>({data:row,error:null}) };
  const sdk = {from(table:string) {calls.push(table); return q;}} as unknown as import('@supabase/supabase-js').SupabaseClient;
  const read = () => readPinnedSavedMessageRow(sdk,'old',()=>{ guards++; });
  assert.equal((await read())?.body,'Current words');
  assert.equal(calls[0],'messages'); assert.match(String(calls[1]),/message_poll_votes/); assert.deepEqual(calls[2],['id','old']); assert.ok(guards>=2);
  row={id:'wrong'}; assert.equal(await read(),null);
  row={id:'old',removed_at:'2026-01-01'}; assert.equal(await read(),null);
});

test('an old saved message loads directly by ID without changing chat history', async () => {
  const lookedUp: string[] = [];
  const result = await readSavedMessage('old', async () => target, async id => { lookedUp.push(id); return message; });
  assert.deepEqual(lookedUp, ['old']);
  assert.deepEqual(result, { target, message });
});
test('an unavailable or unsaved item never asks for full private content', async () => {
  let reads = 0;
  assert.equal(await readSavedMessage('old', async () => null, async () => { reads++; return message; }), null);
  assert.equal(reads, 0);
});
test('access or ownership lost while loading discards the full message', async () => {
  let resolves = 0;
  assert.equal(await readSavedMessage('old', async () => ++resolves === 1 ? target : null, async () => message), null);
  assert.equal(resolves, 2);
});
test('deleted, removed or mismatched source results cannot become a saved detail', async () => {
  for (const result of [null, { ...message, removedAt: '2026-12-02T00:00:00Z' }, { ...message, id: 'wrong' }, { ...message, conversationId: 'private' }]) {
    assert.equal(await readSavedMessage('old', async () => target, async () => result), null);
  }
});
