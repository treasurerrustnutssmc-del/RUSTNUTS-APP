import assert from 'node:assert/strict';
import test from 'node:test';
import { createBookmarksApi } from './memberBookmarksApi';
import { createLiveSessionIdentity } from './liveSessionIdentity';
import { bindSavedClient, createSavedCollectionsApi, SavedCollectionError, type SavedRpc } from './savedCollectionsApi';

const id = (n: number) => n.toString(16).padStart(8, '0') + '-0000-4000-8000-000000000000';
const command = { op: 'create' as const, requestId: id(1), collectionId: id(1), name: 'Sunday ride' };
const collection = { id: id(1), name: 'Sunday ride', revision: 1 };
const ref = { kind: 'route', targetId: id(2), instanceId: id(3) };
const link = { kind: ref.kind, targetId: ref.targetId, collectionId: collection.id };
const index = { collections: [collection], refs: [ref], links: [link] };
test('ordinary list accepts the old absent instance but rejects every malformed present instance', async () => {
  const row = { kind: 'route', target_id: id(2), saved_at: '2026-12-03', target: null };
  const list = (fields: object) => createBookmarksApi(async () => ({ data: [{ ...row, ...fields }], error: null })).list();
  assert.equal((await list({}))[0].instanceId, undefined);
  assert.equal((await list({ instance_id: ref.instanceId }))[0].instanceId, ref.instanceId);
  for (const malformed of [null, false, ' ', [], undefined]) await assert.rejects(list({ instance_id: malformed }));
});
test('metadata strictly decodes complete arrays, unique collections, refs, instances and edges before publishing', async () => {
  const read = (raw: unknown) => createSavedCollectionsApi(async () => ({ data: raw, error: null })).index();
  assert.deepEqual(await read(index), index);
  const later = { id: id(4), name: 'Z', revision: 1 };
  assert.deepEqual((await read({ ...index, collections: [later, collection] })).collections, [collection, later]);
  for (const bad of [
    null, [], { ...index, refs: null }, { ...index, links: null }, { ...index, collections: null },
    { ...index, collections: [collection, collection] }, { ...index, collections: [collection, { ...collection, id: id(4) }] },
    { ...index, collections: [{ ...collection, name: ' trim ' }] }, { ...index, collections: [{ ...collection, revision: 0 }] },
    { ...index, links: [link, link] }, { ...index, links: [{ ...link, targetId: id(8) }] },
    { ...index, links: [{ ...link, collectionId: id(8) }] }, { ...index, refs: [ref, ref] },
    { ...index, refs: [ref, { ...ref, targetId: id(4) }] }, { ...index, refs: [{ ...ref, instanceId: '?' }] },
    { ...index, refs: [{ ...ref, kind: 'pdf' }] }, { ...index, refs: [{ ...ref, title: 'private' }] },
  ]) await assert.rejects(read(bad), { kind: 'invalid-read' });
});
test('command adapter admits only exact replies and database refusals and Check uses its own read RPC', async () => {
  let data: unknown = { requestId: id(1), collectionId: id(1), outcome: 'applied' }, error: unknown = null;
  const calls: Parameters<SavedRpc>[] = [];
  const api = createSavedCollectionsApi(async (...args) => {
    calls.push(args);
    return { data, error };
  });
  await api.apply(command);
  data = { requestId: id(1), collectionId: id(1), outcome: 'unconfirmed' };
  assert.equal((await api.check(command)).outcome, 'unconfirmed');
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  data = { requestId: id(7), collectionId: id(1), outcome: 'applied' };
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  assert.deepEqual(calls.map(c => c[0]), ['apply_saved_collection', 'check_saved_collection', 'apply_saved_collection', 'apply_saved_collection']);
  for (const [, args] of calls) assert.deepEqual(args, { p_command: command });
  for (const message of ['D08_BAD_COMMAND', 'D08_ACCOUNT', 'D08_NAME', 'D08_NAME_TAKEN', 'D08_NO_COLLECTION', 'D08_STALE', 'D08_NO_ITEM', 'D08_KEY_REUSED', 'D08_REV_LIMIT']) {
    error = { code: 'P0001', message };
    await assert.rejects(api.apply(command), { kind: 'first-refusal', reason: message });
    await assert.rejects(api.check(command), { kind: 'inconclusive' });
  }
  for (error of [{ code: 'P0002', message: 'D08_ACCOUNT' }, { code: 'P0001', message: 'Proxy D08_ACCOUNT' }, 'D08_ACCOUNT']) {
    await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  }
  let called = false;
  const retired = createSavedCollectionsApi(async () => {
    called = true;
    return { data, error };
  }, () => { throw Object.assign(Error(), { kind: 'retired' }); });
  await assert.rejects(retired.index(), { kind: 'retired' });
  assert.equal(called, false);
});

test('review failed SDK credentials leave the captured actor intact; a verified missing session retires it', async () => {
  const identity = createLiveSessionIdentity();
  identity.observe(id(1), id(2));
  let retired = 0;
  let failure: unknown;
  let session: { user: { id: string }; access_token: string } | null = null;
  const make = () => bindSavedClient({
    ownerId: id(1), url: 'https://synthetic.invalid', key: 'local-only', guard() {},
    storage: { sessionIdentity: identity, capture: () => () => {}, assertBearer() {} },
    getSession: async () => ({ data: { session }, error: failure }),
    onRetire: () => { retired++; },
  });
  for (failure of [{ status: 401 }, { status: 403 }, { name: 'AuthSessionMissingError' }]) {
    const binding = make();
    await assert.rejects(binding.client(), { kind: 'invalid-read' });
    binding.guard();
  }
  assert.equal(retired, 0);
  failure = null;
  session = { user: { id: id(1) }, access_token: 'incomplete-credential' };
  const incomplete = make();
  await assert.rejects(incomplete.client(), { kind: 'invalid-read' });
  incomplete.guard();
  assert.equal(retired, 0);
  session = null;
  const signedOut = make();
  await assert.rejects(signedOut.client(), { kind: 'retired' });
  assert.throws(signedOut.guard, { kind: 'retired' });
  assert.equal(retired, 1);
});

test('review a failed credential read is an inconclusive Check or Apply and a retryable index read', async () => {
  const api = createSavedCollectionsApi(async () => { throw new SavedCollectionError('invalid-read'); });
  await assert.rejects(api.index(), { kind: 'invalid-read' });
  await assert.rejects(api.check(command), { kind: 'inconclusive' });
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
});
