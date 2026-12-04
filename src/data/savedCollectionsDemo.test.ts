import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import vectors from '../../supabase/tests/savedCollectionCommandVectors.json';
import type { Conversation, Message } from '../domain/chat';
import { bookmarkKey, bookmarkTarget, setBookmark, type BookmarkRecord, type BookmarkRef, type BookmarkSources } from '../domain/memberBookmarks';
import { member, planningClub, ROUTE, who } from '../domain/planning.testkit';
import { decodeSavedCollectionReply, encodeSavedCollectionCommand, type SavedCollectionCommand } from '../domain/savedCollections';
import type { Member } from '../domain/types';
import { createSavedCollectionsDemo } from './savedCollectionsDemo';

const NOW = '2026-12-04T00:00:00.000Z';
const uuid = (serial: number) => '00000000-0000-4000-8000-' + serial.toString(16).padStart(12, '0');
const sha256 = async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const frozen = vectors.valid.map(({ input }) => encodeSavedCollectionCommand(input, 'demo').command);
const [createVector, , addVector] = frozen;
assert.ok(addVector.op === 'setItem' && addVector.present && addVector.instanceId);
const { ref: vectorRef, instanceId: vectorInstance } = addVector;
const routeRef: BookmarkRef = { kind: 'route', targetId: ROUTE.id };
const familyRef: BookmarkRef = { kind: 'message', targetId: 'm-spanner' };
const archivedRoute = { ...ROUTE, archivedAt: NOW };
const familyConversation: Conversation = { id: 'family', kind: 'family', chapterId: null, rideId: null,
  committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null };
const familyMessage: Message = { id: familyRef.targetId, conversationId: familyConversation.id, authorId: 'rider',
  body: 'Ride photos at the club.', createdAt: NOW, removedAt: null, replyToId: null, media: [], reactions: [] };

function latch() {
  let open!: () => void;
  const ready = new Promise<void>(resolve => { open = resolve; });
  return { ready, open };
}

function fixture(digest = sha256, firstInstanceId?: string) {
  const family = member('family-demo', { status: 'family' });
  const club = planningClub({ routes: [archivedRoute, { ...ROUTE, id: vectorRef.targetId }] });
  club.members.push(family);
  const a = who(club, 'rider');
  const b = who(club, 'sec');
  let records: BookmarkRecord[] = [];
  let serial = 100;
  const store = createSavedCollectionsDemo({
    newId: () => ++serial === 101 && firstInstanceId ? firstInstanceId : uuid(serial),
    digest,
  });
  const sources: BookmarkSources = { club, conversations: [familyConversation], messages: [familyMessage],
    blocks: [], reportedMessageIds: [] };
  function session(owner: Member) {
    const state: { actor: Member | null; sources: BookmarkSources; guard: () => void;
      read: (refs: BookmarkRef[]) => Promise<void> } = {
      actor: owner, sources, guard: () => {}, read: async () => {},
    };
    const reads: BookmarkRef[][] = [];
    const api = store.bind({
      ownerId: owner.id,
      guard: () => state.guard(),
      records: () => records,
      readSources: async refs => {
        reads.push(refs);
        await state.read(refs);
        return { me: state.actor, sources: state.sources };
      },
    });
    return { api, state, reads };
  }
  function save(owner: Member, ref: BookmarkRef, present: boolean) {
    records = setBookmark(owner, records, ref, present, sources, NOW);
    if (!present) store.unbookmark(owner.id, ref);
  }
  function erase(owner: Member) {
    records = records.filter(record => record.memberId !== owner.id);
    store.eraseOwner(owner.id);
  }
  function record(owner: Member, ref: BookmarkRef) {
    const current = records.find(item => item.memberId === owner.id && bookmarkKey(item) === bookmarkKey(ref));
    assert.ok(current);
    return current;
  }
  const create = (serial: number, name: string): SavedCollectionCommand =>
    ({ op: 'create', requestId: uuid(serial), collectionId: uuid(serial), name });
  const item = (serial: number, collectionId: string, expectedRevision: number, ref: BookmarkRef, instanceId: string | null): SavedCollectionCommand =>
    ({ op: 'setItem', requestId: uuid(serial), collectionId, expectedRevision, ref, present: instanceId !== null, instanceId });
  const rename = (serial: number, collectionId: string, expectedRevision: number, name: string): SavedCollectionCommand =>
    ({ op: 'rename', requestId: uuid(serial), collectionId, expectedRevision, name });
  const remove = (serial: number, collectionId: string, expectedRevision: number): SavedCollectionCommand =>
    ({ op: 'delete', requestId: uuid(serial), collectionId, expectedRevision });
  return { a, b, family, save, erase, record, sources, session, store, create, item, rename, remove };
}

const reply = ({ requestId, collectionId }: SavedCollectionCommand, outcome: 'applied' | 'unconfirmed' = 'applied') =>
  ({ requestId, collectionId, outcome });
const refusal = (message: string) => ({ code: 'P0001', message });

test('the frozen command sequence reports historical acceptance after later edits and deletion', async () => {
  const f = fixture(sha256, vectorInstance);
  const { api, reads } = f.session(f.a);
  f.save(f.a, addVector.ref, true);
  assert.deepEqual(await api.index(), { collections: [], links: [],
    refs: [{ ...addVector.ref, instanceId: addVector.instanceId }] });
  for (const [i, { input }] of vectors.valid.entries()) {
    const command = frozen[i];
    assert.deepEqual(await api.check(command), reply(command, 'unconfirmed'));
    assert.deepEqual(await api.apply(command), reply(command));

    const reordered = Object.fromEntries(Object.entries(input).reverse()) as SavedCollectionCommand;
    if (reordered.op === 'create') reordered.name = '\t' + reordered.name + ' ';
    if (reordered.op === 'setItem') reordered.ref = { targetId: reordered.ref.targetId, kind: reordered.ref.kind };
    const start = reads.length;
    assert.deepEqual(await api.apply(reordered), reply(command));
    assert.deepEqual(await api.check(command), reply(command));
    assert.ok(reads.slice(start).every(refs => !refs.length));

    const index = await api.index();
    assert.deepEqual(index.collections.map(row => row.revision), i === 4 ? [] : [i + 1]);
    assert.deepEqual(index.links, i === 2 ? [{ ...addVector.ref, collectionId: command.collectionId }] : []);
    assert.equal(index.refs.length, 1);
  }
  for (const command of frozen) {
    const start = reads.length;
    assert.deepEqual(await api.apply(command), reply(command));
    assert.deepEqual(await api.check(command), reply(command));
    assert.ok(reads.slice(start).every(refs => !refs.length));
  }
  assert.deepEqual((await api.index()).collections, []);
});

test('both demo operations refuse invalid commands and changed payloads using the shared corpus', async () => {
  const f = fixture(sha256, vectorInstance);
  const { api } = f.session(f.a);
  f.save(f.a, addVector.ref, true);
  for (const command of frozen) await api.apply(command);
  for (const { input, code, modes } of vectors.invalid) {
    if (!modes.includes('demo')) continue;
    await assert.rejects(api.apply(input as SavedCollectionCommand), refusal(code));
    await assert.rejects(api.check(input as SavedCollectionCommand), refusal(code));
  }
  for (const { input, code } of vectors.reused) {
    const { command } = encodeSavedCollectionCommand(input, 'demo');
    await assert.rejects(api.apply(command), refusal(code));
    await assert.rejects(api.check(command), refusal(code));
  }
  const actual = await api.check(addVector);
  const fallback = { ...actual, outcome: 'unconfirmed' };
  assert.deepEqual(decodeSavedCollectionReply(actual, addVector, 'check'), reply(addVector));
  assert.equal(decodeSavedCollectionReply(fallback, addVector, 'apply'), null);
  assert.deepEqual((await api.index()).collections, []);
});

test('same Saved ref can belong to two collections while owners, names and receipts remain private', async () => {
  const f = fixture();
  const a = f.session(f.a).api;
  const b = f.session(f.b).api;
  f.save(f.a, routeRef, true);
  f.save(f.b, routeRef, true);
  const aInstance = f.store.instanceFor(f.record(f.a, routeRef));
  const bInstance = f.store.instanceFor(f.record(f.b, routeRef));
  assert.notEqual(aInstance, bInstance);
  assert.equal(bookmarkTarget(f.a, routeRef, f.sources)?.archived, true);

  const first = f.create(1, ' Sunday ride ');
  const second = f.create(2, 'Sunday Ride');
  const other = f.create(3, 'Sunday ride');
  await a.apply(first);
  await a.apply(second);
  await b.apply(other);
  await assert.rejects(a.apply(f.create(4, 'Sunday ride')), refusal('D08_NAME_TAKEN'));
  await assert.rejects(a.apply(f.rename(5, second.collectionId, 1, 'Sunday ride')), refusal('D08_NAME_TAKEN'));
  const index = await a.index();
  assert.deepEqual(index.collections.map(row => row.name), ['Sunday Ride', 'Sunday ride']);
  assert.equal(index.collections.find(row => row.id === other.collectionId), undefined);
  await assert.rejects(a.apply(f.rename(6, other.collectionId, 1, 'Other')), refusal('D08_NO_COLLECTION'));
  await assert.rejects(a.apply(f.rename(6, uuid(99), 1, 'Other')), refusal('D08_NO_COLLECTION'));
  assert.deepEqual(await b.check(first), reply(first, 'unconfirmed'));

  await a.apply(f.item(7, first.collectionId, 1, routeRef, aInstance));
  f.save(f.a, routeRef, true);
  assert.equal(f.store.instanceFor(f.record(f.a, routeRef)), aInstance);
  await a.apply(f.item(8, first.collectionId, 2, routeRef, aInstance));
  assert.deepEqual((await a.index()).links, [{ ...routeRef, collectionId: first.collectionId }]);
  assert.equal((await a.index()).collections.find(row => row.id === first.collectionId)?.revision, 2);
  await a.apply(f.item(9, second.collectionId, 1, routeRef, aInstance));
  await b.apply(f.item(7, other.collectionId, 1, routeRef, bInstance));

  await a.apply(f.item(10, first.collectionId, 2, routeRef, null));
  assert.deepEqual((await a.index()).links, [{ ...routeRef, collectionId: second.collectionId }]);
  await a.apply(f.remove(11, second.collectionId, 2));
  assert.deepEqual((await a.index()).refs, [{ ...routeRef, instanceId: aInstance }]);
  assert.deepEqual((await a.index()).links, []);
  const bBeforeErase = await b.index();
  f.erase(f.a);
  await assert.rejects(a.index(), { kind: 'retired' });
  const aReplacement = f.session(f.a).api;
  assert.deepEqual(await aReplacement.index(), { collections: [], links: [], refs: [] });
  assert.deepEqual(await aReplacement.check(first), reply(first, 'unconfirmed'));
  assert.deepEqual(await b.index(), bBeforeErase);
});

test('a repeated name or absent membership accepts without incrementing the revision', async () => {
  const f = fixture();
  const { api } = f.session(f.a);
  const create = f.create(1, 'Sunday');
  const rename = f.rename(2, create.collectionId, 1, ' Sunday ');
  const remove = f.item(3, create.collectionId, 1, routeRef, null);
  await api.apply(create);
  for (const command of [rename, remove]) {
    assert.deepEqual(await api.apply(command), reply(command));
    assert.deepEqual(await api.check(command), reply(command));
  }
  assert.deepEqual((await api.index()).collections, [{ id: create.collectionId, name: 'Sunday', revision: 1 }]);
});

test('unbookmark cascades every link and an identical-timestamp re-save has a fresh unfiled identity', async () => {
  const f = fixture();
  const { api } = f.session(f.a);
  f.save(f.a, routeRef, true);
  const original = f.record(f.a, routeRef);
  const oldInstance = f.store.instanceFor(original);
  const first = f.create(1, 'Rides');
  const second = f.create(2, 'Routes');
  await api.apply(first);
  await api.apply(second);
  const applied = f.item(3, first.collectionId, 1, routeRef, oldInstance);
  await api.apply(applied);
  await api.apply(f.item(4, second.collectionId, 1, routeRef, oldInstance));
  await assert.rejects(api.apply(f.rename(5, first.collectionId, 1, 'New')), refusal('D08_STALE'));

  f.save(f.a, routeRef, false);
  await assert.rejects(api.apply(f.item(6, first.collectionId, 2, routeRef, oldInstance)), refusal('D08_NO_ITEM'));
  f.save(f.a, routeRef, true);
  const current = f.record(f.a, routeRef);
  const newInstance = f.store.instanceFor(current);
  assert.equal(current.savedAt, original.savedAt);
  assert.notEqual(newInstance, oldInstance);
  await assert.rejects(api.apply(f.item(7, first.collectionId, 2, routeRef, oldInstance)), refusal('D08_NO_ITEM'));
  assert.deepEqual(await api.apply(applied), reply(applied));
  const index = await api.index();
  assert.deepEqual(index.links, []);
  assert.deepEqual(index.refs, [{ ...routeRef, instanceId: newInstance }]);
  assert.deepEqual(index.collections.map(row => row.revision), [2, 2]);
});

test('approved Family files readable Family material and can remove it after a report hides the source', async () => {
  const f = fixture();
  const { api, reads, state } = f.session(f.family);
  f.save(f.family, familyRef, true);
  const familyInstance = f.store.instanceFor(f.record(f.family, familyRef));
  assert.ok(bookmarkTarget(f.family, familyRef, f.sources));
  const first = f.create(1, 'Family');
  const second = f.create(2, 'Family rides');
  await api.apply(first);
  await api.apply(second);
  const add = f.item(3, first.collectionId, 1, familyRef, familyInstance);
  await api.apply(add);
  state.sources = { ...f.sources, reportedMessageIds: [familyRef.targetId] };
  assert.equal(bookmarkTarget(f.family, familyRef, state.sources), null);
  await assert.rejects(api.apply(f.item(4, second.collectionId, 1, familyRef, familyInstance)), refusal('D08_NO_ITEM'));
  const start = reads.length;
  assert.deepEqual(await api.apply(add), reply(add));
  await api.apply(f.item(5, first.collectionId, 2, familyRef, null));
  assert.ok(reads.slice(start).every(refs => !refs.length));
  assert.deepEqual((await api.index()).links, []);
  assert.deepEqual((await api.index()).refs, [{ ...familyRef, instanceId: familyInstance }]);
});

test('current approval is required for exact receipt replay, Check and index', async () => {
  const f = fixture();
  const { api, state } = f.session(f.a);
  await api.apply(createVector);
  for (const actor of [null, f.b, { ...f.a, approval: 'suspended' } as const]) {
    state.actor = actor;
    await assert.rejects(api.apply(createVector), refusal('D08_ACCOUNT'));
    await assert.rejects(api.check(createVector), refusal('D08_ACCOUNT'));
    await assert.rejects(api.index(), refusal('D08_ACCOUNT'));
  }
  state.actor = f.a;
  assert.deepEqual(await api.check(createVector), reply(createVector));
});

test('asynchronous digest cannot commit into an erased owner', async () => {
  const preparing = latch();
  const resume = latch();
  const f = fixture(async bytes => { preparing.open(); await resume.ready; return sha256(bytes); });
  const { api } = f.session(f.a);
  const pending = api.apply(createVector);
  await preparing.ready;
  f.erase(f.a);
  resume.open();
  await assert.rejects(pending, { kind: 'retired' });
  const { api: replacement } = f.session(f.a);
  assert.deepEqual(await replacement.check(createVector), reply(createVector, 'unconfirmed'));
  assert.deepEqual((await replacement.index()).collections, []);
});

for (const change of ['revision', 'incarnation', 'source guard'] as const) {
  test('after an Add source wait the store rechecks ' + change, async () => {
    const reading = latch();
    const resume = latch();
    const f = fixture();
    const { api, state } = f.session(f.a);
    const observer = f.session(f.a).api;
    f.save(f.a, routeRef, true);
    const first = f.create(1, 'Rides');
    await api.apply(first);
    const add = f.item(2, first.collectionId, 1, routeRef, f.store.instanceFor(f.record(f.a, routeRef)));
    state.read = async refs => { if (refs.length) { reading.open(); await resume.ready; } };
    const pending = api.apply(add);
    await reading.ready;
    if (change === 'revision') {
      await observer.apply(f.rename(3, first.collectionId, 1, 'Renamed'));
    } else if (change === 'incarnation') {
      f.save(f.a, routeRef, false);
      f.save(f.a, routeRef, true);
    } else {
      state.guard = () => { throw { kind: 'retired' }; };
    }
    resume.open();
    const problem = change === 'source guard' ? { kind: 'retired' } :
      refusal(change === 'revision' ? 'D08_STALE' : 'D08_NO_ITEM');
    await assert.rejects(pending, problem);
    assert.deepEqual(await observer.check(add), reply(add, 'unconfirmed'));
    assert.deepEqual((await observer.index()).links, []);
  });
}

test('concurrent preparations for the same Add commit once and acknowledge both callers', async () => {
  const bothReading = latch();
  const resume = latch();
  const f = fixture();
  const { api, state } = f.session(f.a);
  f.save(f.a, routeRef, true);
  const first = f.create(1, 'Rides');
  await api.apply(first);
  const add = f.item(2, first.collectionId, 1, routeRef, f.store.instanceFor(f.record(f.a, routeRef)));
  let waiting = 0;
  state.read = async refs => {
    if (!refs.length) return;
    if (++waiting === 2) bothReading.open();
    await resume.ready;
  };
  const pending = Promise.all([api.apply(add), api.apply(add)]);
  await bothReading.ready;
  resume.open();
  assert.deepEqual(await pending, [reply(add), reply(add)]);
  const index = await api.index();
  assert.deepEqual(index.collections, [{ id: first.collectionId, name: 'Rides', revision: 2 }]);
  assert.deepEqual(index.links, [{ ...routeRef, collectionId: first.collectionId }]);
});

test('an index waiting for approval returns a detached snapshot of current collection and bookmark rows', async () => {
  const reading = latch();
  const resume = latch();
  const f = fixture();
  const { api, state } = f.session(f.a);
  const writer = f.session(f.a).api;
  const first = f.create(1, 'Rides');
  await writer.apply(first);
  state.read = async () => { reading.open(); await resume.ready; };
  const pending = api.index();
  await reading.ready;
  f.save(f.a, routeRef, true);
  const instanceId = f.store.instanceFor(f.record(f.a, routeRef));
  await writer.apply(f.item(2, first.collectionId, 1, routeRef, instanceId));
  resume.open();
  const index = await pending;
  assert.deepEqual(index, { collections: [{ id: first.collectionId, name: 'Rides', revision: 2 }],
    links: [{ ...routeRef, collectionId: first.collectionId }], refs: [{ ...routeRef, instanceId }] });
  index.collections[0].name = 'Changed by caller';
  index.links[0].targetId = 'Changed by caller';
  index.refs[0].instanceId = uuid(200);
  assert.deepEqual(await writer.index(), { collections: [{ id: first.collectionId, name: 'Rides', revision: 2 }],
    links: [{ ...routeRef, collectionId: first.collectionId }], refs: [{ ...routeRef, instanceId }] });
});
