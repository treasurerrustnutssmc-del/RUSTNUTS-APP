import assert from 'node:assert/strict';
import test from 'node:test';
import type { SavedCollectionCommand, SavedCollectionIndex, SavedCollectionsApi } from '../domain/savedCollections';
import { createSavedCollectionsSession } from './savedCollectionsSession';

const id = 'aaaaaaaa-0000-4000-8000-000000000001';
const request = (): SavedCollectionCommand => ({ op: 'create', requestId: id, collectionId: id, name: 'Sunday' });
const known: SavedCollectionIndex = { collections: [{ id, name: 'Sunday', revision: 1 }], links: [], refs: [] };
function fixture() {
  const calls: string[] = [];
  let read = async () => known;
  let reply: 'applied' | 'unconfirmed' = 'applied';
  let failure: unknown;
  const command = async (verb: string, c: SavedCollectionCommand) => {
    calls.push(verb + JSON.stringify(c));
    if (failure) throw failure;
    return { requestId: c.requestId, collectionId: c.collectionId, outcome: reply };
  };
  const api: SavedCollectionsApi = { index: () => read(), apply: c => command('apply', c), check: c => command('check', c) };
  const s = createSavedCollectionsSession({ mode: 'demo', bind: () => ({ api, list: async () => [], current: () => true }), changed: () => { } });
  return { s, calls, fail: (e: unknown) => { failure = e; }, reply: (outcome: typeof reply) => { reply = outcome; }, read: (fn: typeof read) => { read = fn; } };
}
test('ambiguous acceptance blocks other commands and uses only the frozen key for Check and Retry', async () => {
  const { s, calls, fail, reply } = fixture(), c = request();
  fail(Error('reply lost'));
  await Promise.all([s.apply(c), s.apply(c)]);
  assert.equal(calls.length, 1);
  assert.equal(s.get().outcome, 'uncertain');
  if (c.op === 'create') c.name = 'Edited';
  for (const message of ['D08_ACCOUNT', 'D08_BAD_COMMAND', 'D08_KEY_REUSED']) {
    fail({ code: 'P0001', message });
    await s.retry();
    assert.equal(s.get().outcome, 'uncertain');
    assert.deepEqual(s.get().pending, request());
  }
  await s.check();
  assert.equal(s.get().outcome, 'uncertain');
  fail(null);
  reply('unconfirmed');
  await s.check();
  assert.equal(s.get().outcome, 'unconfirmed');
  reply('applied');
  await s.retry();
  assert.equal(s.get().outcome, 'idle');
  assert.equal(s.get().pending, null);
  assert.ok(calls.every(call => call.endsWith(JSON.stringify(request()))));
  assert.ok(s.consumeConfirmed(id, id));
  assert.equal(s.consumeConfirmed(id, id), null);
});
test('once acknowledged, a failed refresh permits read-only recovery and racing reads cannot resurrect stale names', async () => {
  const { s, calls, read } = fixture();
  let release!: (v: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const old = s.refresh();
  read(async () => { throw Error('list unavailable'); });
  await s.apply(request());
  assert.equal(s.get().outcome, 'accepted-refresh-failed');
  assert.equal(s.get().index, null);
  await s.retry();
  await s.check();
  assert.equal(calls.length, 1);
  release({ collections: [], links: [], refs: [] });
  await old;
  assert.equal(s.get().index, null);
  read(async () => known);
  await s.refresh();
  assert.equal(s.get().outcome, 'idle');
  assert.deepEqual(s.get().index, known);
  assert.equal(calls.length, 1);
});

test('review current joined deletion retires a create destination, even if an earlier pair completes later', async () => {
  const { s, read } = fixture();
  await s.apply(request());
  assert.equal(s.get().confirmed?.requestId, id);
  let release!: (v: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const older = s.refreshJoined();
  read(async () => ({ collections: [], links: [], refs: [] }));
  await s.refreshJoined();
  release(known);
  await older;
  assert.equal(s.get().index?.collections[0]?.id, id);
  assert.deepEqual(s.get().joined.collections, []);
  assert.equal(s.consumeConfirmed(id, id)?.destination, 'index');
  assert.equal(s.consumeConfirmed(id, id), null);
});

test('review pending feedback distinguishes Check and Retry and survives competing shell reads', async () => {
  const { s, fail, read } = fixture();
  fail(Error('Lost receipt'));
  await s.apply(request());
  assert.equal(s.get().error, 'Couldn’t confirm this change.');
  await s.check();
  assert.equal(s.get().error, 'Couldn’t check this change.');
  await s.refresh();
  assert.equal(s.get().error, 'Couldn’t check this change.');
  let release!: (v: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const shell = s.refresh();
  await s.retry();
  release(known); await shell;
  assert.equal(s.get().error, 'Still couldn’t confirm this change.');
  assert.deepEqual(s.get().pending, request());
});

test('review first refusal survives a shell failure and its read-only retry', async () => {
  const { s, fail, read } = fixture();
  fail({ code: 'P0001', message: 'D08_NAME_TAKEN' });
  read(async () => { throw Error('Offline'); });
  await s.apply(request());
  assert.equal(s.get().outcome, 'refused');
  assert.equal(s.get().error, 'You already have a collection with that name.');
  assert.equal(s.get().readError, 'Couldn’t refresh collections. Try again.');
  read(async () => known);
  await s.refresh();
  assert.equal(s.get().error, 'You already have a collection with that name.');
  assert.equal(s.get().readError, null);
});

test('review a still-running shell cannot restore a destination a newer joined read found missing', async () => {
  const { s, read } = fixture();
  await s.apply(request());
  let release!: (v: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const shell = s.refresh();
  read(async () => ({ collections: [], links: [], refs: [] }));
  await s.refreshJoined();
  assert.equal(s.consumeConfirmed(id, id), null);
  release(known);
  await shell;
  assert.equal(s.consumeConfirmed(id, id)?.destination, 'index');
  assert.equal(s.consumeConfirmed(id, id), null);
});

test('review a pending joined read cannot navigate before it confirms the created collection', async () => {
  const { s, read } = fixture();
  await s.apply(request());
  let release!: (v: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const loading = s.refreshJoined();
  assert.equal(s.consumeConfirmed(id, id), null);
  release(known);
  await loading;
  assert.equal(s.consumeConfirmed(id, id)?.destination, 'collection');
  assert.equal(s.consumeConfirmed(id, id), null);
});

test('final review a retired paired visit cannot hold acceptance after the current metadata arrives', async () => {
  const { s, read } = fixture();
  const leave = s.retainJoined();
  let releasePair!: (value: SavedCollectionIndex) => void, releaseShell!: (value: SavedCollectionIndex) => void;
  let started!: () => void, count = 0;
  const bothStarted = new Promise<void>(r => { started = r; });
  read(() => new Promise(resolve => {
    if (++count === 1) releasePair = resolve;
    else { releaseShell = resolve; started(); }
  }));
  const applying = s.apply(request());
  await bothStarted;
  leave();
  releaseShell(known);
  await new Promise<void>(r => setImmediate(r));
  assert.equal(s.get().pending, null);
  assert.equal(s.consumeConfirmed(id, id)?.destination, 'collection');
  releasePair({ collections: [], links: [], refs: [] });
  await applying;
  assert.equal(s.get().joined.rows, null);
  assert.equal(s.consumeConfirmed(id, id), null);
});

test('final review releasing an older focus cannot retire a current pair which observes a deleted create', async () => {
  const { s, read } = fixture();
  await s.apply(request());
  const leaveOld = s.retainJoined(), leaveCurrent = s.retainJoined();
  let release!: (value: SavedCollectionIndex) => void;
  read(() => new Promise(r => { release = r; }));
  const reading = s.refreshJoined();
  leaveOld();
  assert.equal(s.consumeConfirmed(id, id), null);
  release({ collections: [], links: [], refs: [] });
  await reading;
  assert.equal(s.consumeConfirmed(id, id)?.destination, 'index');
  leaveCurrent();
  assert.equal(s.consumeConfirmed(id, id), null);
});
