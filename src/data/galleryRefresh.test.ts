import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGalleryRefresh } from './galleryRefresh';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function screen(read: () => Promise<string[]>) {
  const state = { items: [] as string[], error: null as unknown, busy: false, updates: 0 };
  const requests = createGalleryRefresh<string[]>({
    loaded: (items) => { state.items = items; state.updates++; },
    error: (error) => { state.error = error; },
    busy: (busy) => { state.busy = busy; },
  });
  return { state, requests: { ...requests, refresh: () => requests.refresh(read) } };
}

test('returning to the gallery replaces its snapshot after take-down and addition', async () => {
  let server = ['kept', 'taken-down'];
  const { state, requests } = screen(async () => [...server]);
  await requests.refresh();
  assert.deepEqual(state.items, ['kept', 'taken-down']);
  requests.cancel(); // The viewer is focused instead of the gallery.
  server = ['added', 'kept'];
  await requests.refresh(); // Return focus reads the permitted source again.
  assert.deepEqual(state.items, ['added', 'kept']);
  assert.equal(state.busy, false);
});

test('an older refresh cannot restore removed content or finish the latest loading state', async () => {
  const old = deferred<string[]>();
  const fresh = deferred<string[]>();
  let calls = 0;
  const { state, requests } = screen(() => ++calls === 1 ? old.promise : fresh.promise);
  const before = requests.refresh();
  const after = requests.refresh();
  old.resolve(['taken-down']);
  await before;
  assert.deepEqual(state.items, []);
  assert.equal(state.busy, true, 'the newer refresh is still pending');
  fresh.resolve(['kept']);
  await after;
  assert.deepEqual(state.items, ['kept']);
  assert.equal(state.busy, false);
});

test('a response from a screen that lost focus cannot publish data or an error', async () => {
  for (const fail of [false, true]) {
    const pending = deferred<string[]>();
    const { state, requests } = screen(() => pending.promise);
    const loading = requests.refresh();
    requests.cancel();
    if (fail) pending.reject(new Error('old request failed'));
    else pending.resolve(['old']);
    await loading;
    assert.equal(state.updates, 0);
    assert.equal(state.error, null);
  }
});

test('a failed refresh gives a retryable error and the next successful load clears it', async () => {
  const failure = new Error('No signal');
  let online = false;
  const { state, requests } = screen(async () => {
    if (!online) throw failure;
    return ['fresh'];
  });
  await requests.refresh();
  assert.equal(state.error, failure);
  assert.equal(state.busy, false);
  online = true;
  await requests.refresh();
  assert.equal(state.error, null);
  assert.deepEqual(state.items, ['fresh']);
  assert.equal(state.busy, false);
});

test('a stale failure cannot replace a newer successful refresh with an error', async () => {
  const old = deferred<string[]>();
  let calls = 0;
  const { state, requests } = screen(() => ++calls === 1 ? old.promise : Promise.resolve(['fresh']));
  const before = requests.refresh();
  await requests.refresh();
  old.reject(new Error('late failure'));
  await before;
  assert.deepEqual(state.items, ['fresh']);
  assert.equal(state.error, null);
});

test('an older-page response cannot append stale items after a focus refresh', async () => {
  const older = deferred<string[]>();
  const { state, requests } = screen(async () => ['fresh']);
  const page = requests.run(() => older.promise, (items) => { state.items.push(...items); });
  await requests.refresh();
  older.resolve(['taken-down']);
  await page;
  assert.deepEqual(state.items, ['fresh']);
});
