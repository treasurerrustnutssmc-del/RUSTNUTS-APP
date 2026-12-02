import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBookmarksState } from './memberBookmarksState';
import type { BookmarkEntry } from '../domain/memberBookmarks';

const ref = { kind: 'message' as const, targetId: 'm' };
const entry: BookmarkEntry = { ...ref, savedAt: '2026-12-02T00:00:00Z', target: { ...ref, title: 'Club', excerpt: 'Current', conversationId: 'c', archived: false } };
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

test('account reset clears previews and late old-account responses cannot restore them', async () => {
  const state = createBookmarksState();
  const first = deferred<BookmarkEntry[]>();
  const run = state.refresh(() => first.promise);
  state.reset();
  await state.refresh(async () => []);
  first.resolve([entry]); await run;
  assert.deepEqual(state.get().entries, []);
  assert.equal(state.get().loading, false);
});

test('a stale read cannot put a removed reference back after a successful mutation', async () => {
  const state = createBookmarksState();
  await state.refresh(async () => [entry]);
  const old = deferred<BookmarkEntry[]>();
  const run = state.refresh(() => old.promise);
  await state.set(ref, false, async () => {}, async () => []);
  old.resolve([entry]); await run;
  assert.deepEqual(state.get().entries, []);
});

test('same-reference mutation is single-flight and failure is visible without stale previews', async () => {
  const state = createBookmarksState();
  await state.refresh(async () => [entry]);
  const writing = deferred<void>(); let writes = 0;
  const write = async () => { writes++; await writing.promise; };
  const first = state.set(ref, true, write, async () => [entry]);
  const second = state.set(ref, true, write, async () => [entry]);
  assert.deepEqual(state.get().pending, ['message:m']);
  writing.reject(new Error('Offline'));
  await Promise.all([first, second]);
  assert.equal(writes, 1);
  assert.equal(state.get().error, 'Offline');
  assert.equal(state.get().entries, null);
  assert.deepEqual(state.get().pending, []);
  await state.refresh(async () => []);
  assert.equal(state.get().error, null);
});

test('failed list clears previously resolved source text and reset invalidates old errors', async () => {
  const state = createBookmarksState();
  await state.refresh(async () => [entry]);
  await state.refresh(async () => { throw new Error('Connect again'); });
  assert.equal(state.get().entries, null);
  assert.equal(state.get().error, 'Connect again');
  const old = deferred<BookmarkEntry[]>(); const run = state.refresh(() => old.promise);
  state.reset(); old.reject(new Error('Old account error')); await run;
  assert.equal(state.get().error, null);
});

test('a synchronous write failure releases the key so the member can retry', async () => {
  const state = createBookmarksState();
  assert.equal(await state.set(ref, true, () => { throw new Error('No connection'); }, async () => []), false);
  let retries = 0;
  assert.equal(await state.set(ref, true, async () => { retries++; }, async () => [entry]), true);
  assert.equal(retries, 1);
  assert.deepEqual(state.get().entries, [entry]);
});
