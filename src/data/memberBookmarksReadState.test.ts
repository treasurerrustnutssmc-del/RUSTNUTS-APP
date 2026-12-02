import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedReadState, savedContentPresence } from './memberBookmarksReadState';
test('focus reset and newer reads discard late Saved content', async () => {
  const states: unknown[] = [];
  const reader = createSavedReadState<string>(value => states.push(value));
  let finish!: (value: string) => void;
  const old = reader.read(() => new Promise(resolve => { finish = resolve; }));
  reader.reset();
  await reader.read(async () => 'current');
  finish('private old account'); await old;
  assert.deepEqual(states.at(-1), { loading: false, value: 'current', error: null });
});
test('Saved read clears displayed content before refresh and after failure', async () => {
  const states: unknown[] = [];
  const reader = createSavedReadState<string>(value => states.push(value));
  await reader.read(async () => 'old');
  await reader.read(async () => { throw new Error('Offline'); });
  assert.deepEqual(states.at(-2), { loading: true, value: null, error: null });
  assert.deepEqual(states.at(-1), { loading: false, value: null, error: 'Offline' });
});

test('successful removal confirms absence while an inaccessible saved reference remains removable', () => {
  const ref = { kind: 'listing' as const, targetId: 'listing' };
  assert.equal(savedContentPresence(ref, [{ ...ref, savedAt: '2026-12-02T00:00:00Z', target: null }]), 'saved');
  assert.equal(savedContentPresence(ref, []), 'removed');
  assert.equal(savedContentPresence(ref, null), 'unknown', 'a failed list is not evidence of removal');
});
