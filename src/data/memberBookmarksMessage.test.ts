import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Message } from '../domain/chat';
import type { BookmarkTarget } from '../domain/memberBookmarks';
import { readSavedMessage } from './memberBookmarksMessage';

const target: BookmarkTarget = { kind: 'message', targetId: 'old', title: 'Whole club', excerpt: 'Current words', conversationId: 'club', archived: false };
const message: Message = { id: 'old', conversationId: 'club', authorId: 'rider', body: 'Current words', media: [], reactions: [],
  createdAt: '2026-01-01T00:00:00Z', removedAt: null, replyToId: null };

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
