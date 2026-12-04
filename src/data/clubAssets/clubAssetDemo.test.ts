import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { Member, Position } from '../../domain/types';
import { EMPTY_DATA } from '../clubContext';
import { createLendingDemoStore, emptyLendingDemoState } from '../lending/lendingDemo';
import {
  BUS_ID, parseDetail, parseOutcome, parsePage, recordAccessOf, type AssetCommand, type AssetDraft,
  type AssetOutcome, type AssetStream, type BusinessCode, type Guard,
} from './clubAssetContract';
import { createClubAssetDemo } from './clubAssetDemo';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const kit = uuid(20), read = uuid(21), paging = { read, cursor: null, limit: 50 };
const today = '2026-12-04', beforeMidnight = today + 'T12:59:59Z', midnight = today + 'T13:00:00Z';
const guard = () => { };
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function latch() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}
function fixture() {
  const members: Member[] = ['operator', 'deputy', 'keeper', 'recipient', 'reader', 'restricted', 'auditor', 'family', 'pending'].map(id => ({
    id, fullName: id, roadName: null, chapterId: 'test', status: id === 'family' ? 'family' : 'full',
    approval: id === 'pending' ? 'pending' : 'approved', joinedOn: null, patchedOn: null, fngStartedOn: null,
    bio: null, sharePhone: false, appliedOn: null, onHiatus: false,
  }));
  const positions: Position[] = [
    { id: 'seat', memberId: 'operator', role: 'treasurer', chapterId: 'test', startedOn: today, endedOn: null },
    { id: 'acting', memberId: 'deputy', role: 'secretary', chapterId: 'test', startedOn: today, endedOn: null, actingUntil: today },
    { id: 'audit', memberId: 'auditor', role: 'nec_auditor', chapterId: null, startedOn: today, endedOn: null },
  ];
  const raw = {
    actorId: 'operator' as string | null, data: { ...EMPTY_DATA, members, positions },
    identityIds: new Set(members.map(m => m.id)), blocks: [{ blockerId: 'restricted', blockedId: 'operator' }],
    labels: [], busMeter: null as { on: string; km: number } | null,
  };
  let n = 100;
  const io = {
    rawContext: () => raw, now: () => beforeMidnight, newId: () => uuid(++n),
    digest: async (bytes: Uint8Array) => sha(bytes)
  };
  const store = createClubAssetDemo(io);
  const register = (assetId = kit, label = 'Training kit A'): AssetCommand<'register'> =>
    ({ assetId, requestId: uuid(++n), expected: null, op: 'register', input: { label, kind: 'equipment' } });
  function command<D extends AssetDraft>(draft: D): AssetCommand {
    return { ...draft, requestId: uuid(++n) } as AssetCommand;
  }
  function apply(who: string, c: AssetCommand, g: Guard = guard) {
    raw.actorId = who;
    return store.apply(c, g);
  }
  const act = (who: string, draft: AssetDraft) => apply(who, command(draft));
  async function detail(who = 'operator', asset = kit) {
    raw.actorId = who;
    return parseDetail(await store.detail(asset, read, guard), asset, read);
  }
  async function records(who = 'operator', stream: AssetStream = 'custody', asset = kit) {
    const access = recordAccessOf(await detail(who, asset));
    return parsePage(await store.records(asset, stream, paging, guard), {
      kind: 'records', mode: 'demo', actorId: who, assetId: asset, stream, assetRevision: access.assetRevision, ...paging,
    }, access).items;
  }
  function pauseDigest() {
    const entered = latch(), done = latch();
    io.digest = async bytes => { entered.release(); await done.wait; return sha(bytes); };
    return { entered: entered.wait, release: done.release };
  }
  return { store, io, raw, register, command, apply, act, detail, records, pauseDigest };
}
type Fixture = ReturnType<typeof fixture>;
function saved(r: AssetOutcome, revision: number) {
  assert.ok('revision' in r); assert.equal(r.revision, revision);
}
function refused(r: AssetOutcome, code: BusinessCode) {
  assert.ok('ok' in r && !r.ok); assert.equal(r.code, code);
}
const offer = (expected: number, recipientId = 'recipient', dueOn: string | null = today): AssetDraft =>
  ({ assetId: kit, expected, op: 'offer', input: { recipientId, dueOn } });
const appoint = (expected: number, memberId: string | null): AssetDraft =>
  ({ assetId: kit, expected, op: 'appoint', input: { memberId } });
const receive = (expected: number): AssetDraft => ({ assetId: kit, expected, op: 'receive_store', input: {} });
async function registered(f: Fixture) { saved(await f.apply('operator', f.register()), 1); }
async function pending(f: Fixture) {
  const nomination = (await f.detail()).asset?.pending;
  assert.ok(nomination);
  return nomination.id;
}

test('register, physical receipt, appointment, decline and acceptance each publish one factual revision', async () => {
  const f = fixture();
  await registered(f);
  async function facts(revision: number, place: string, custodian: string, holder: string, returnOn: string | null) {
    const a = (await f.detail()).asset!;
    assert.deepEqual([a.source, a.revision, a.place, a.custodianLabel, a.holderLabel, a.returnOn],
      ['managed', revision, place, custodian, holder, returnOn]);
    assert.equal((await f.records()).length, revision);
  }
  await facts(1, 'unknown', 'Not recorded', 'Not recorded', null);
  saved(await f.act('operator', receive(1)), 2);
  await facts(2, 'store', 'Not recorded', 'Club storage', null);
  saved(await f.act('operator', appoint(2, 'keeper')), 3);
  await facts(3, 'store', 'keeper', 'Club storage', null);
  saved(await f.act('keeper', offer(3)), 4);
  await facts(4, 'store', 'keeper', 'Club storage', null);
  refused(await f.act('keeper', offer(4, 'reader')), 'STATE');
  const first = await pending(f);
  saved(await f.act('recipient', { assetId: kit, expected: 4, op: 'decline', input: { offerId: first } }), 5);
  await facts(5, 'store', 'keeper', 'Club storage', null);
  saved(await f.act('keeper', offer(5)), 6);
  await facts(6, 'store', 'keeper', 'Club storage', null);
  const second = await pending(f);
  assert.notEqual(second, first);
  const accept: AssetDraft = { assetId: kit, expected: 6, op: 'accept', input: { offerId: second } };
  refused(await f.act('keeper', accept), 'UNAVAILABLE');
  saved(await f.act('recipient', accept), 7);
  await facts(7, 'member', 'keeper', 'recipient', today);
  refused(await f.act('operator', offer(7, 'reader')), 'UNAVAILABLE');
  saved(await f.act('recipient', offer(7, 'reader')), 8);
  const pendingOnly = (await f.detail('reader')).asset!;
  assert.equal(pendingOnly.viewer.pendingRole, 'recipient');
  assert.equal(pendingOnly.canReadHeldReturn, false);
  assert.equal(pendingOnly.returnOn, null);
  const actualHolder = (await f.detail('recipient')).asset!;
  assert.equal(actualHolder.viewer.holder, true); assert.equal(actualHolder.returnOn, today);
  f.raw.data.members.find(m => m.id === 'recipient')!.approval = 'suspended';
  assert.equal((await f.detail()).asset?.holderLabel, 'Needs checking');
  saved(await f.act('keeper', receive(8)), 9);
  const last = (await f.records()).slice(0, 2);
  assert.deepEqual(last.map(r => r.tag === 'event' && [r.action, r.revision, r.ordinal]),
    [['cancel_offer', 9, 1], ['receive_store', 9, 0]]);
  assert.equal((await f.detail()).asset?.pending, null);
});

test('a queued mutation captures immutable input, guards identity after the digest and saves the receipt before publication', async () => {
  const f = fixture(), reg = f.register(), gate = f.pauseDigest();
  const original = { ...reg, input: { ...reg.input } };
  let observed: Promise<AssetOutcome> | undefined, notifications = 0;
  const stop = f.store.subscribe(() => {
    notifications++;
    observed = f.store.apply(original, guard);
    throw new Error('synthetic observer failure');
  }, guard);
  const write = f.apply('operator', reg);
  await gate.entered;
  reg.input.label = 'Altered after dispatch';
  gate.release();
  saved(await write, 1);
  assert.ok(observed);
  const replay = await observed;
  saved(parseOutcome(replay, original, true), 1);
  assert.equal(notifications, 1); stop();
  assert.equal((await f.detail()).asset?.label, 'Training kit A');
  refused(await f.apply('operator', reg), 'KEY_REUSED');
  if ('revision' in replay) replay.revision = 99;
  saved(await f.apply('operator', { ...original, input: { kind: 'equipment', label: original.input.label } }), 1);
  assert.equal((await f.records()).length, 1);
});

test('queue rechecks focus, caller and membership after hashing; aborted commands leave the key reusable', async () => {
  for (const cause of ['focus', 'switch', 'suspend', 'digest'] as const) {
    const f = fixture(), reg = f.register(), gate = f.pauseDigest();
    let current = true;
    if (cause === 'digest') {
      const paused = f.io.digest;
      f.io.digest = async bytes => { await paused(bytes); throw new Error('hash failed'); };
    }
    const write = f.apply('operator', reg, () => { if (!current) throw new Error('focus lost'); });
    await gate.entered;
    if (cause === 'focus') current = false;
    if (cause === 'switch') f.raw.actorId = 'deputy';
    if (cause === 'suspend') f.raw.data.members[0].approval = 'suspended';
    gate.release(); await assert.rejects(write);
    f.raw.actorId = 'operator'; f.raw.data.members[0].approval = 'approved';
    f.io.digest = async bytes => sha(bytes);
    assert.equal((await f.detail()).asset, null);
    reg.input.label = 'Retry with edited label';
    saved(await f.apply('operator', reg), 1);
  }
});

test('one digest at a time serializes competing nominations, duplicates and canonical labels', async () => {
  const f = fixture();
  const duplicate = f.register(), gate = f.pauseDigest();
  const old = f.io.digest; let digests = 0;
  f.io.digest = async bytes => { digests++; return old(bytes); };
  const first = f.apply('operator', duplicate);
  const exact = f.apply('operator', duplicate);
  const changed = f.apply('operator', { ...duplicate, input: { ...duplicate.input, label: 'Other' } });
  const rival = f.apply('operator', f.register(uuid(33), '  TRAINING KIT A  '));
  await gate.entered; assert.equal(digests, 1); gate.release();
  saved(await first, 1); saved(await exact, 1); refused(await changed, 'KEY_REUSED'); refused(await rival, 'LABEL_TAKEN');
  const [a, b] = await Promise.all([f.act('operator', offer(1)), f.act('operator', offer(1, 'reader'))]);
  saved(a, 2); refused(b, 'STALE');
  const offerId = await pending(f);
  const [accepted, declined] = await Promise.all(['accept', 'decline'].map(op => f.act('recipient',
    { op: op as 'accept' | 'decline', assetId: kit, expected: 2, input: { offerId } })));
  saved(accepted, 3); refused(declined, 'UNAVAILABLE');
  assert.equal((await f.records()).length, 3);
  const rename = f.act('operator', { op: 'rename', assetId: kit, expected: 3, input: { label: 'Vacated' } });
  const reuseLabel = f.apply('operator', f.register(uuid(33)));
  saved(await rename, 4); saved(await reuseLabel, 1);
});

test('a changed day is fenced before an acting caller or an acting sender is re-evaluated', async () => {
  for (const actor of ['deputy', 'operator']) {
    const f = fixture();
    await registered(f);
    saved(await f.act('deputy', offer(1, 'operator', null)), 2);
    const offerId = await pending(f);
    let afterWait = false, samples = 0;
    f.io.now = () => { if (afterWait) samples++; return afterWait ? midnight : beforeMidnight; };
    const gate = f.pauseDigest();
    const c = f.command(actor === 'deputy' ? appoint(2, 'keeper') :
      { op: 'accept', assetId: kit, expected: 2, input: { offerId } });
    const write = f.apply(actor, c); await gate.entered; afterWait = true; gate.release();
    refused(await write, 'DAY_CHANGED'); assert.equal(samples, 1);
    refused(await f.apply(actor, c), 'DAY_CHANGED');
    refused(await f.act(actor, actor === 'deputy' ? appoint(2, 'keeper') :
      { op: 'accept', assetId: kit, expected: 2, input: { offerId } }), actor === 'deputy' ? 'UNAVAILABLE' : 'STATE');
  }
});

test('only appointing away a storage custodian cancels their original authority, in the appointment revision', async () => {
  for (const replacement of [null, 'reader']) {
    const f = fixture(); await registered(f);
    saved(await f.act('operator', receive(1)), 2);
    saved(await f.act('operator', appoint(2, 'keeper')), 3);
    saved(await f.act('keeper', offer(3)), 4);
    const old = await pending(f);
    saved(await f.act('operator', appoint(4, replacement)), 5);
    const events = (await f.records()).filter(e => e.tag === 'event');
    assert.equal(events[0].action, 'cancel_offer');
    assert.deepEqual([events[0].revision, events[0].ordinal, events[0].change], [5, 1, { kind: 'cancel', reason: 'appointment_changed' }]);
    assert.equal(events[1].action, 'appoint');
    saved(await f.act('operator', appoint(5, 'keeper')), 6);
    f.raw.data.positions.push({ ...f.raw.data.positions[0], memberId: 'keeper', id: 'promoted' });
    refused(await f.act('recipient', { assetId: kit, op: 'accept', expected: 6, input: { offerId: old } }), 'UNAVAILABLE');
    saved(await f.act('keeper', offer(6)), 7);
    const next = await pending(f);
    saved(await f.act('operator', appoint(7, null)), 8);
    assert.equal(await pending(f), next);
    const audit = (await f.records()).find(e => e.tag === 'event' && e.relatedId === next);
    assert.deepEqual(audit && audit.tag === 'event' && audit.change, { kind: 'offer', origin: 'store_operator', recipientLabel: 'recipient' });
    saved(await f.act('recipient', { assetId: kit, op: 'accept', expected: 8, input: { offerId: next } }), 9);
  }
});

test('hold, retirement, hidden retired receipts and unavailable Bus and legacy lending actions', async () => {
  const f = fixture(), reg = f.register(); saved(await f.apply('deputy', reg), 1);
  const retire = (expected: number): AssetDraft => ({ expected, assetId: kit, op: 'retire', input: {} });
  refused(await f.act('operator', retire(1)), 'STATE');
  saved(await f.act('operator', offer(1)), 2);
  const o = await pending(f);
  saved(await f.act('operator', { expected: 2, assetId: kit, op: 'set_hold', input: { held: true } }), 3);
  refused(await f.act('recipient', { expected: 3, assetId: kit, op: 'accept', input: { offerId: o } }), 'UNAVAILABLE');
  saved(await f.act('operator', receive(3)), 4);
  refused(await f.act('operator', retire(4)), 'STATE');
  saved(await f.act('operator', { expected: 4, assetId: kit, op: 'set_hold', input: { held: false } }), 5);
  saved(await f.act('operator', retire(5)), 6);
  assert.equal((await f.detail('reader')).asset, null);
  await assert.rejects(f.store.page('retired', paging, guard), /UNAVAILABLE/);
  assert.equal((await f.detail()).asset?.status, 'retired');
  assert.deepEqual((await f.store.page('retired', paging, guard)).items.map(a => a.id), [kit]);
  f.io.now = () => midnight;
  assert.deepEqual(await f.apply('deputy', reg), { v: 1, settled: true });
  refused(await f.apply('deputy', { ...reg, assetId: uuid(28) }), 'KEY_REUSED');
  refused(await f.act('operator', { ...receive(1), assetId: BUS_ID }), 'UNAVAILABLE');
  saved(await f.act('operator', { op: 'flag', expected: 1, assetId: BUS_ID, input: { type: 'damaged' } }), 2);
  f.raw.data.busKm = [{ id: uuid(330), km: 222, readOn: today, bookingId: null, note: '', loggedBy: null, loggedAt: midnight, struckBy: null, struckAt: null }];
  const bus = (await f.detail('operator', BUS_ID)).asset!;
  assert.deepEqual([bus.revision, bus.meter, bus.place, bus.actions], [2, { km: 222, on: today }, null, ['add_task', 'flag', 'resolve_flag', 'dismiss']]);
  const legacy = createLendingDemoStore({
    context: () => ({ me: f.raw.data.members[0], members: f.raw.data.members, authIds: [...f.raw.identityIds], blocks: [], reports: [], today }),
    now: f.io.now, newId: () => uuid(1234), sha256: async s => createHash('sha256').update(s).digest('hex'),
  }, emptyLendingDemoState());
  await assert.rejects(legacy.execute({
    requestId: 'legacy-request', operation: 'request_loan', itemId: kit,
    input: { dueOn: today, expectedItemRevision: 1 }
  }, guard), /unavailable/i);
  assert.equal((await f.detail()).asset?.revision, 6);
});

test('cold pages and picker continuations bind only visible rows, account, source, day and current capabilities', async () => {
  const f = fixture(); await registered(f);
  const q = { ...paging, limit: 1 };
  const list = { ...q, mode: 'demo', actorId: 'operator', kind: 'assets', filter: 'all', canAdd: true, canReadRetired: true } as const;
  const first = parsePage(await f.store.page('all', q, guard), list);
  assert.deepEqual(first.items.map(c => c.id), [BUS_ID]); assert.ok(first.nextCursor);
  const after = { ...q, cursor: first.nextCursor };
  const last = parsePage(await f.store.page('all', after, guard), { ...list, ...after }, undefined, first);
  assert.deepEqual(last.items.map(c => c.id), [kit]); assert.equal(last.nextCursor, null);
  const p = { ...q, mode: 'demo', actorId: 'operator', kind: 'people', purpose: 'custodian', query: '', assetId: kit, assetRevision: 1 } as const;
  const people = parsePage(await f.store.people(kit, 'custodian', '', q, guard), p);
  assert.ok(people.nextCursor);
  const p2 = { ...q, cursor: people.nextCursor };
  parsePage(await f.store.people(kit, 'custodian', '', p2, guard), { ...p, ...p2 }, undefined, people);
  f.raw.blocks.push({ blockedId: 'operator', blockerId: 'reader' });
  await assert.rejects(f.store.people(kit, 'custodian', '', p2, guard), /VIEW_CHANGED/);
  const full = await f.store.people(kit, 'custodian', '', paging, guard);
  for (const id of ['reader', 'restricted', 'family', 'pending']) assert.ok(!full.items.some(person => person.id === id));
  f.raw.actorId = 'reader';
  await assert.rejects(f.store.page('all', after, guard), /INVALID/);
  for (const target of [kit, uuid(999)]) {
    await assert.rejects(f.store.records(target, 'custody', paging, guard), /UNAVAILABLE/);
    await assert.rejects(f.store.people(target, 'custodian', '', paging, guard), /UNAVAILABLE/);
  }
});

test('eligible refusal fences its key while missing identities leave opaque target receipts; ineligible callers cannot fence', async () => {
  const f = fixture(); await registered(f);
  const c = f.command(appoint(1, 'restricted'));
  refused(await f.apply('operator', c), 'UNAVAILABLE');
  f.raw.blocks.length = 0;
  refused(await f.apply('operator', c), 'UNAVAILABLE');
  refused(await f.apply('operator', { ...c, ...appoint(1, 'reader') } as AssetCommand), 'KEY_REUSED');
  const vanished = f.command(appoint(1, 'missing'));
  const outcome = await f.apply('operator', vanished);
  assert.deepEqual(outcome, { v: 1, settled: true });
  assert.deepEqual(await f.apply('operator', { ...vanished, ...appoint(1, 'reader') } as AssetCommand), outcome);
  for (const actor of ['family', 'pending', 'absent']) {
    await assert.rejects(f.apply(actor, c), /UNAVAILABLE/);
    await assert.rejects(f.store.detail(kit, read, guard), /UNAVAILABLE/);
  }
  refused(await f.apply('auditor', c), 'UNAVAILABLE');
  f.raw.data.members.find(m => m.id === 'pending')!.approval = 'approved';
  const reuse = { ...c, op: 'offer', expected: 1, input: { recipientId: 'reader', dueOn: null } } as const;
  refused(await f.apply('pending', reuse), 'UNAVAILABLE');
  f.raw.actorId = null;
  await assert.rejects(f.store.page('all', paging, guard), /UNAVAILABLE/);
});

test('erasing a physical holder redacts historical references, cancels their pending offer and advances the subject once', async () => {
  const f = fixture(); await registered(f);
  const appointment = f.command(appoint(1, 'keeper'));
  saved(await f.apply('operator', appointment), 2);
  saved(await f.act('operator', offer(2, 'keeper')), 3);
  const first = await pending(f);
  saved(await f.act('keeper', { assetId: kit, expected: 3, op: 'accept', input: { offerId: first } }), 4);
  saved(await f.act('keeper', offer(4, 'reader')), 5);
  const stale = await pending(f);
  f.raw.identityIds.delete('keeper'); f.store.eraseAccount('keeper');
  const a = (await f.detail()).asset!;
  assert.deepEqual([a.revision, a.place, a.returnOn, a.custodianLabel, a.pending], [6, 'recheck', null, 'Not recorded', null]);
  const events = (await f.records()).filter(r => r.tag === 'event');
  assert.deepEqual(events.slice(0, 2).map(r => [r.action, r.revision, r.ordinal, r.actorLabel]),
    [['cancel_offer', 6, 1, null], ['identity_removed', 6, 0, null]]);
  assert.equal(events[0].relatedId, stale);
  assert.equal(JSON.stringify(events).includes('keeper'), false);
  assert.ok(events.some(e => e.action === 'accept' && e.actorLabel === 'Former member' && e.change.toLabel === null));
  assert.deepEqual(await f.apply('operator', appointment), { v: 1, settled: true });
  assert.deepEqual(await f.apply('operator', { ...appointment, ...appoint(6, 'reader') } as AssetCommand), { v: 1, settled: true });
  f.store.eraseAccount('keeper');
  assert.equal((await f.detail()).asset?.revision, 6);
  refused(await f.act('reader', { assetId: kit, expected: 6, op: 'accept', input: { offerId: stale } }), 'UNAVAILABLE');
});

test('reciprocal refused target receipts on unrelated subjects scrub privately and mark only affected in-flight calls', async () => {
  const f = fixture();
  const a = f.command(appoint(1, 'reader')), b = f.command({ ...appoint(1, 'keeper'), assetId: uuid(44) });
  refused(await f.apply('keeper', a), 'UNAVAILABLE'); refused(await f.apply('reader', b), 'UNAVAILABLE');
  await registered(f);
  let notices = 0;
  f.store.subscribe(() => { notices++; }, guard);
  const gate = f.pauseDigest();
  const c = f.command(appoint(1, 'reader'));
  const invalidated = f.apply('operator', c);
  const independent = f.act('operator', receive(1));
  await gate.entered;
  f.raw.identityIds.delete('reader'); f.store.eraseAccount('reader');
  gate.release();
  await assert.rejects(invalidated);
  saved(await independent, 2);
  assert.equal(notices, 1);
  assert.deepEqual(await f.apply('keeper', a), { v: 1, settled: true });
  const altered = { ...a, op: 'receive_store', assetId: kit, input: {}, expected: 2 } as const;
  assert.deepEqual(await f.apply('keeper', altered), { v: 1, settled: true });
  f.raw.identityIds.delete('keeper'); f.store.eraseAccount('keeper');
  await assert.rejects(f.apply('reader', b));
  assert.equal((await f.detail()).asset?.revision, 2);
});

test('A to B to A invalidates captured commands and observer callbacks even after actor string matches again', async () => {
  const f = fixture(), gate = f.pauseDigest();
  let session = 0, heard = 0;
  const captured = session;
  const bound = () => { if (captured !== session) throw new Error('replaced'); };
  f.store.subscribe(() => { heard++; }, bound);
  const write = f.apply('operator', f.register(), bound); await gate.entered;
  f.raw.actorId = 'reader'; session++;
  f.raw.actorId = 'operator'; session++;
  gate.release(); await assert.rejects(write, /replaced/);
  await registered(f);
  assert.equal(heard, 0);
  const cancel = f.store.subscribe(() => { heard++; }, guard);
  cancel();
  saved(await f.act('operator', receive(1)), 2); assert.equal(heard, 0);
});

test('confirmed erasure fences the stale raw source before a rerender can reintroduce the actor or target', async () => {
  const f = fixture(); await registered(f);
  const gate = f.pauseDigest();
  const before = f.act('operator', appoint(1, 'keeper'));
  await gate.entered;
  f.store.eraseAccount('keeper');
  // The accepted membership adapter still has the old persona, even as a fresh object.
  f.raw.data.members = f.raw.data.members.map(m => ({ ...m }));
  gate.release();
  await assert.rejects(before);
  const post = f.command(appoint(1, 'keeper'));
  assert.deepEqual(await f.apply('operator', post), { v: 1, settled: true });
  assert.deepEqual(await f.apply('operator', { ...post, ...appoint(1, 'reader') } as AssetCommand), { v: 1, settled: true });
  assert.equal((await f.store.people(kit, 'custodian', 'keeper', paging, guard)).items.length, 0);
  await assert.rejects(f.apply('keeper', f.register(uuid(32))));
  await assert.rejects(f.detail('keeper'));
  assert.equal((await f.detail()).asset?.revision, 1);
});

test('invisible return values in four same-revision worlds stay out of the real read, filter and page fingerprints', async () => {
  async function world(dueOn: string | null) {
    const f = fixture(); f.io.now = () => '2026-12-02T02:00:00Z';
    for (const m of f.raw.data.members.filter(m => ['keeper', 'recipient'].includes(m.id))) m.roadName = 'Twin';
    await registered(f);
    saved(await f.act('operator', appoint(1, 'deputy')), 2);
    saved(await f.act('operator', offer(2, 'keeper', dueOn)), 3);
    const id = await pending(f);
    saved(await f.act('keeper', { assetId: kit, expected: 3, op: 'accept', input: { offerId: id } }), 4);
    saved(await f.act('keeper', offer(4, 'recipient', null)), 5);
    f.io.now = () => beforeMidnight;
    const holder = (await f.detail('keeper')).asset!, recipient = (await f.detail('recipient')).asset!;
    assert.equal(holder.canReadHeldReturn, true); assert.equal(holder.returnOn, dueOn);
    assert.equal(recipient.canReadHeldReturn, false); assert.equal(recipient.returnOn, null);
    assert.equal(recipient.pending?.recipientLabel, recipient.holderLabel);
    const views = [];
    for (const who of ['recipient', 'reader']) {
      views.push(await f.detail(who));
      for (const filter of ['all', 'mine', 'attention'] as const) {
        const q = { ...paging, limit: 1, kind: 'assets', mode: 'demo', actorId: who, filter, canAdd: false, canReadRetired: false } as const;
        const first = parsePage(await f.store.page(filter, q, guard), q);
        views.push(first);
        if (first.nextCursor) {
          const next = { ...q, cursor: first.nextCursor };
          views.push(parsePage(await f.store.page(filter, next, guard), next, undefined, first));
        }
      }
      views.push(await f.records(who, 'open'));
    }
    return JSON.stringify(views);
  }
  const baseline = await world(null);
  for (const privateDate of ['2026-12-03', today, '2026-12-05']) assert.equal(await world(privateDate), baseline);
});

test('deferred private cost requests cannot affect another observer, work projection, revision or public write', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  async function visible() {
    return [await f.detail('keeper'), await f.records('keeper', 'work'), await f.store.page('all', paging, guard)];
  }
  const before = await visible();
  let notifications = 0;
  f.store.subscribe(() => { notifications++; }, guard);
  const c = f.command({ op: 'set_work_cost', expected: null, assetId: kit, input: { workId: uuid(303), expectedCostVersion: 1, costCents: 1200 } });
  refused(await f.apply('deputy', c), 'STATE');
  assert.deepEqual(await visible(), before);
  assert.equal(notifications, 0);
  f.raw.data.positions = f.raw.data.positions.filter(p => p.memberId !== 'deputy');
  assert.deepEqual(await f.apply('deputy', c), { v: 1, settled: true });
  assert.deepEqual(await f.apply('deputy', { ...c, ...receive(2) } as AssetCommand), { v: 1, settled: true });
  saved(await f.act('keeper', receive(2)), 3);
});

test('post-hash blocks and eligibility prevent changing custody, with decline remaining available after a block', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', offer(1)), 2);
  const offerId = await pending(f);
  const gate = f.pauseDigest(), command = f.command({ op: 'accept', assetId: kit, expected: 2, input: { offerId } });
  const waiting = f.apply('recipient', command); await gate.entered;
  f.raw.blocks.push({ blockerId: 'recipient', blockedId: 'operator' }); gate.release();
  refused(await waiting, 'STATE');
  const a = (await f.detail('recipient')).asset!;
  assert.equal(a.place, 'unknown'); assert.ok(!a.actions.includes('accept')); assert.ok(a.actions.includes('decline'));
  saved(await f.act('recipient', { op: 'decline', assetId: kit, expected: 2, input: { offerId } }), 3);
  f.raw.blocks.pop();
  const secondGate = f.pauseDigest();
  const offerWrite = f.act('operator', offer(3));
  await secondGate.entered;
  f.raw.data.members.find(m => m.id === 'recipient')!.approval = 'suspended';
  secondGate.release(); refused(await offerWrite, 'UNAVAILABLE');
  assert.equal((await f.detail()).asset?.revision, 3);
});

test('malformed command and generation failures leave both state and receipt reusable', async () => {
  const f = fixture(), reg = f.register();
  await assert.rejects(f.apply('operator', { ...reg, input: { ...reg.input, actorId: 'deputy' } } as AssetCommand), /INVALID/);
  const orig = f.io.newId;
  f.io.newId = () => 'malformed';
  await assert.rejects(f.apply('operator', reg), /INVALID/);
  assert.equal((await f.detail()).asset, null);
  f.io.newId = orig;
  const digest = f.io.digest;
  f.io.digest = async () => 'invalid';
  await assert.rejects(f.apply('operator', reg), /INVALID/);
  f.io.digest = digest;
  reg.input.label = 'Chosen after error'; saved(await f.apply('operator', reg), 1);
});

test('a dispatched replay discovers a target tombstone committed during digest and only the erased actor loses the call', async () => {
  for (const changed of [false, true]) {
    const f = fixture(); await registered(f);
    const original = f.command(appoint(1, 'keeper'));
    saved(await f.apply('operator', original), 2);
    const gate = f.pauseDigest();
    const replay = f.apply('operator', changed ? { ...original, expected: 999 } as AssetCommand : original);
    await gate.entered; f.store.eraseAccount('keeper'); gate.release();
    assert.deepEqual(await replay, { v: 1, settled: true });
    assert.equal((await f.detail()).asset?.revision, 3);
  }
  const f = fixture(); await registered(f);
  const c = f.command(appoint(1, 'reader')), gate = f.pauseDigest();
  const write = f.apply('operator', c);
  await gate.entered; f.store.eraseAccount('operator'); gate.release();
  await assert.rejects(write, /UNAVAILABLE/);
  assert.equal((await f.detail('deputy')).asset?.custodianLabel, 'Not recorded');
});

test('staff and senders cancel only the exact pending offer and a past actor alone is redacted once', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  saved(await f.act('operator', receive(2)), 3);
  saved(await f.act('keeper', offer(3)), 4);
  const first = await pending(f);
  const cancel = (expected: number, offerId: string): AssetDraft => ({ op: 'cancel_offer', expected, assetId: kit, input: { offerId } });
  refused(await f.act('reader', cancel(4, first)), 'UNAVAILABLE');
  refused(await f.act('keeper', cancel(4, uuid(77))), 'STATE');
  saved(await f.act('keeper', cancel(4, first)), 5);
  saved(await f.act('keeper', offer(5)), 6);
  saved(await f.act('operator', cancel(6, await pending(f))), 7);
  const reasons = (await f.records()).flatMap(e => e.tag === 'event' && e.action === 'cancel_offer' ? [e.change.reason] : []);
  assert.deepEqual(reasons, ['by_staff', 'by_sender']);
  saved(await f.act('operator', appoint(7, null)), 8);
  const other = uuid(60);
  refused(await f.apply('keeper', f.register(other)), 'UNAVAILABLE');
  saved(await f.apply('deputy', f.register(other, 'Training kit B')), 1);
  f.store.eraseAccount('keeper');
  assert.equal((await f.detail()).asset?.revision, 9);
  assert.equal((await f.detail('operator', other)).asset?.revision, 1);
  const history = await f.records();
  assert.equal(history.filter(e => e.tag === 'event' && e.action === 'identity_removed').length, 1);
  assert.equal(JSON.stringify(history).includes('keeper'), false);
});

test('colliding row IDs roll back the multi-event revision and leave the request free to retry', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', offer(1)), 2);
  const old = await pending(f), orig = f.io.newId;
  f.io.newId = () => uuid(900);
  const c = f.command({ op: 'set_hold', expected: 2, assetId: kit, input: { held: true } });
  await assert.rejects(f.apply('operator', c));
  assert.equal(await pending(f), old);
  assert.equal((await f.records()).length, 2);
  f.io.newId = orig;
  saved(await f.apply('operator', c), 3);
  assert.equal((await f.records()).length, 4);
});

test('failed erasure allocation fences affected subjects immediately and retries exactly once', async () => {
  for (const fault of ['duplicate', 'throw']) {
    const f = fixture(); await registered(f);
    const second = uuid(66), independent = uuid(67);
    saved(await f.apply('operator', f.register(second, 'Second training kit')), 1);
    saved(await f.apply('operator', f.register(independent, 'Independent training kit')), 1);
    const receipt = f.command(appoint(1, 'keeper'));
    saved(await f.apply('operator', receipt), 2);
    saved(await f.act('operator', { ...appoint(1, 'keeper'), assetId: second }), 2);
    saved(await f.act('operator', offer(2, 'keeper')), 3);
    const existingId = (await f.records())[0].id;
    const allocate = f.io.newId;
    let calls = 0;
    f.io.newId = () => {
      if (++calls === 3) {
        if (fault === 'throw') throw new Error('allocator failed');
        return existingId;
      }
      return allocate();
    };
    const gate = f.pauseDigest();
    const exact = f.apply('operator', receipt);
    await gate.entered;
    const changed = f.apply('operator', { ...receipt, ...appoint(2, 'reader') } as AssetCommand);
    const captured = f.act('operator', appoint(3, 'keeper'));
    assert.throws(() => f.store.eraseAccount('keeper'), fault === 'throw' ? /allocator failed/ : /INVALID/);
    assert.ok(f.raw.identityIds.has('keeper'));
    gate.release();
    assert.deepEqual(await exact, { v: 1, settled: true });
    assert.deepEqual(await changed, { v: 1, settled: true });
    await assert.rejects(captured, /UNAVAILABLE/);
    await assert.rejects(f.detail('keeper'), /UNAVAILABLE/);
    await assert.rejects(f.detail('operator'), /UNAVAILABLE/);
    await assert.rejects(f.detail('operator', second), /UNAVAILABLE/);
    await assert.rejects(f.store.records(kit, 'custody', paging, guard), /UNAVAILABLE/);
    await assert.rejects(f.store.people(kit, 'custodian', '', paging, guard), /UNAVAILABLE/);
    await assert.rejects(f.store.page('all', paging, guard), /UNAVAILABLE/);
    const myScope = { ...paging, kind: 'assets', mode: 'demo', actorId: 'operator', filter: 'mine',
      canAdd: true, canReadRetired: true } as const;
    assert.deepEqual(parsePage(await f.store.page('mine', paging, guard), myScope).items, []);
    await assert.rejects(f.act('operator', receive(3)), /UNAVAILABLE/);
    const freshTarget = f.command({ ...appoint(1, 'keeper'), assetId: independent });
    assert.deepEqual(await f.apply('operator', freshTarget), { v: 1, settled: true });
    assert.equal((await f.detail('operator', independent)).asset?.revision, 1);
    assert.ok(!(await f.store.people(independent, 'custodian', '', paging, guard)).items.some(p => p.id === 'keeper'));
    f.io.newId = allocate;
    saved(await f.act('operator', { ...receive(1), assetId: independent }), 2);
    const nextGate = f.pauseDigest();
    const afterDeletion = f.act('operator', { ...appoint(2, 'keeper'), assetId: independent });
    await nextGate.entered;
    f.store.eraseAccount('keeper');
    nextGate.release();
    assert.deepEqual(await afterDeletion, { v: 1, settled: true });
    f.store.eraseAccount('keeper');
    for (const [id, revision] of [[kit, 4], [second, 3]] as const) {
      const a = (await f.detail('operator', id)).asset!;
      assert.deepEqual([a.revision, a.pending, a.custodianLabel], [revision, null, 'Not recorded']);
      const events = (await f.records('operator', 'custody', id)).filter(e => e.tag === 'event');
      assert.equal(events.filter(e => e.action === 'identity_removed').length, 1);
      assert.equal(events.filter(e => e.action === 'cancel_offer').length, id === kit ? 1 : 0);
      assert.equal(JSON.stringify(events).includes('keeper'), false);
    }
    assert.deepEqual(await f.apply('operator', receipt), { v: 1, settled: true });
    await assert.rejects(f.apply('keeper', receipt), /UNAVAILABLE/);
    assert.equal((await f.detail('operator', independent)).asset?.revision, 2);
  }
});

test('lapsed cost receipts settle exact and changed retries during another member’s failed erasure', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  const cost = f.command({ op: 'set_work_cost', expected: null, assetId: kit,
    input: { workId: uuid(303), expectedCostVersion: 1, costCents: 1200 } });
  const changed = { ...receive(2), requestId: cost.requestId } as AssetCommand;
  refused(await f.apply('deputy', cost), 'STATE');
  const positions = f.raw.data.positions;
  f.raw.data.positions = positions.filter(p => p.memberId !== 'deputy');
  const opaque = { v: 1, settled: true };
  assert.deepEqual(await f.apply('deputy', cost), opaque);
  const allocate = f.io.newId;
  f.io.newId = () => { throw new Error('allocator failed'); };
  assert.throws(() => f.store.eraseAccount('keeper'), /allocator failed/);
  const retries = await Promise.allSettled([f.apply('deputy', cost), f.apply('deputy', changed)]);
  assert.deepEqual(retries, [cost, changed].map(() => ({ status: 'fulfilled', value: opaque })));
  f.raw.data.positions = positions;
  await assert.rejects(f.apply('deputy', cost), /UNAVAILABLE/);
  refused(await f.apply('deputy', changed), 'KEY_REUSED');
  f.io.newId = allocate;
  f.store.eraseAccount('keeper');
  refused(await f.apply('deputy', cost), 'STATE');
  assert.equal((await f.detail()).asset?.revision, 3);
});

test('hidden retired receipts settle exact retries while readable receipts await erasure recovery', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  const received = f.command(receive(2));
  saved(await f.apply('deputy', received), 3);
  const retired = f.command({ op: 'retire', assetId: kit, expected: 3, input: {} });
  saved(await f.apply('operator', retired), 4);
  f.raw.data.positions = f.raw.data.positions.filter(p => p.memberId !== 'deputy');
  const opaque = { v: 1, settled: true };
  assert.deepEqual(await f.apply('deputy', received), opaque);
  const allocate = f.io.newId;
  f.io.newId = () => { throw new Error('allocator failed'); };
  assert.throws(() => f.store.eraseAccount('keeper'), /allocator failed/);
  assert.deepEqual(await f.apply('deputy', received), opaque);
  refused(await f.apply('deputy', { ...receive(1), requestId: received.requestId } as AssetCommand), 'KEY_REUSED');
  await assert.rejects(f.apply('operator', retired), /UNAVAILABLE/);
  await assert.rejects(f.detail('operator'), /UNAVAILABLE/);
  f.io.newId = allocate;
  f.store.eraseAccount('keeper');
  assert.deepEqual(await f.apply('deputy', received), opaque);
  saved(await f.apply('operator', retired), 4);
  assert.equal((await f.detail()).asset?.revision, 5);
});

test('a read finishing across failed erasure cannot publish its older private projection', async () => {
  const f = fixture(); await registered(f);
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  let guards = 0, invalidations = 0;
  f.store.subscribe(() => { invalidations++; }, guard);
  const allocate = f.io.newId;
  f.io.newId = () => { throw new Error('allocator unavailable'); };
  const projection = f.store.detail(kit, read, () => {
    if (++guards === 2) assert.throws(() => f.store.eraseAccount('keeper'), /allocator unavailable/);
  });
  await assert.rejects(projection, /UNAVAILABLE/);
  assert.equal(invalidations, 1);
  assert.throws(() => f.store.eraseAccount('keeper'), /allocator unavailable/);
  assert.equal(invalidations, 1);
  f.io.newId = allocate;
  f.store.eraseAccount('keeper');
  assert.equal(invalidations, 2);
  assert.equal((await f.detail()).asset?.custodianLabel, 'Not recorded');
});

test('a final guard that erases only a private receipt preserves the unrelated public read', async () => {
  const f = fixture(); await registered(f);
  refused(await f.act('reader', appoint(1, 'recipient')), 'UNAVAILABLE');
  const before = await f.detail();
  let checks = 0;
  const after = parseDetail(await f.store.detail(kit, read, () => {
    if (++checks === 2) f.store.eraseAccount('recipient');
  }), kit, read);
  assert.deepEqual(after, before);
});

test('legacy directory labels cold-decode before picker filtering, hashing and detail projection', async () => {
  const f = fixture(); await registered(f);
  const person = f.raw.data.members.find(m => m.id === 'keeper')!;
  for (const [road, full, expected] of [
    ['\t', '  Jade\tSmith', 'Jade'], ['   ', '\u00a0Tess Smith', 'Tess'],
    ['\u2003', ' \t\uFEFF', 'Member'], ['\ud800', '\udfff X', 'Member'],
    ['\ud800', 'Pat Smith', 'Pat'], ['\u00a0Scout 🐾\u2003', 'Unused', 'Scout 🐾'],
  ]) {
    person.roadName = road; person.fullName = full;
    const q = { ...paging, kind: 'people', mode: 'demo', actorId: 'operator', assetId: kit, assetRevision: 1,
      purpose: 'custodian', query: expected } as const;
    const page = parsePage(await f.store.people(kit, q.purpose, expected, q, guard), q);
    assert.deepEqual(page.items.find(item => item.id === person.id), { id: person.id, label: expected });
    assert.equal(person.roadName, road); assert.equal(person.fullName, full);
  }
  saved(await f.act('operator', appoint(1, 'keeper')), 2);
  for (const [road, full, expected] of [['\t', '  Jade\tSmith', 'Jade'], ['   ', '\t', 'Member'], ['\ud800', '👩‍🔧 Jones', '👩‍🔧']]) {
    person.roadName = road; person.fullName = full;
    assert.equal((await f.detail()).asset?.custodianLabel, expected);
    const events = await f.records();
    assert.ok(events.some(e => e.tag === 'event' && e.action === 'appoint' && e.change.toLabel === expected));
  }
});

test('final guard fences a command whose binding is lost during synchronous record allocation', async () => {
  const f = fixture(), alloc = f.io.newId, reg = f.register();
  let focused = true;
  f.io.newId = () => { focused = false; return alloc(); };
  await assert.rejects(f.apply('operator', reg, () => { if (!focused) throw new Error('lost focus'); }), /lost focus/);
  assert.equal((await f.detail()).asset, null);
  f.io.newId = alloc;
  reg.input.label = 'Independent retry';
  saved(await f.apply('operator', reg), 1);
});

test('operator recipient acceptance competes with physical recovery and hold in either queue order', async () => {
  for (const transition of ['receive_store', 'set_hold'] as const) {
    for (const acceptFirst of [false, true]) {
      const f = fixture(); await registered(f);
      saved(await f.act('deputy', offer(1, 'operator', null)), 2);
      const offerId = await pending(f);
      const accept: AssetDraft = { assetId: kit, expected: 2, op: 'accept', input: { offerId } };
      const other: AssetDraft = transition === 'receive_store' ? receive(2) :
        { assetId: kit, expected: 2, op: 'set_hold', input: { held: true } };
      const [first, second] = await Promise.all((acceptFirst ? [accept, other] : [other, accept]).map(c => f.act('operator', c)));
      saved(first, 3); refused(second, acceptFirst ? 'STALE' : 'UNAVAILABLE');
      const a = (await f.detail()).asset!;
      assert.equal(a.revision, 3); assert.equal(a.pending, null);
      assert.equal(a.place, acceptFirst ? 'member' : transition === 'receive_store' ? 'store' : 'unknown');
      assert.equal((await f.records()).length, acceptFirst ? 3 : 4);
    }
  }
});

// Use an immutable source publication, as a provider does when the directory changes without a G04 write.
for (const gain of [true, false]) {
  test(`the first cold detail uses the office ${gain ? 'gained' : 'lost'} at its clock sample`, async () => {
    const f = fixture(), positions = f.raw.data.positions;
    const ordinary = positions.filter(p => p.memberId !== 'operator');
    f.io.rawContext = () => ({ ...f.raw, data: { ...f.raw.data } });
    f.raw.data.positions = gain ? ordinary : positions;
    f.io.now = () => {
      f.raw.data.positions = gain ? positions : ordinary;
      return beforeMidnight;
    };
    const detail = (await f.detail('operator', BUS_ID)).asset!;
    assert.equal(detail.viewer.operator, gain);
    assert.equal(detail.actions.includes('add_task'), gain);
    assert.equal(detail.streams.includes('decisions'), gain);
  });
}

/** The records port reads paging parameters after it projects the authorized rows, inside the synchronous read. */
function observeRecordProjection(onProjected: () => void) {
  return { ...paging, get limit() { onProjected(); return paging.limit; } };
}

test('a private page checks its deadline and caller after projecting the rows', async () => {
  for (const cause of ['deadline', 'caller'] as const) {
    const f = fixture();
    await registered(f);
    let projected = false;
    const guarded = () => {
      if (projected && cause === 'deadline') throw new Error('read deadline passed');
    };
    const query = observeRecordProjection(() => {
      projected = true;
      if (cause === 'caller') f.raw.actorId = 'reader';
    });
    await assert.rejects(f.store.records(kit, 'custody', query, guarded),
      cause === 'deadline' ? /read deadline passed/ : /UNAVAILABLE/);
    assert.ok(projected);
  }
});

test('erasure at page publication redacts an affected result or withholds it during recovery', async () => {
  for (const failed of [false, true]) {
    const f = fixture();
    await registered(f);
    saved(await f.act('operator', appoint(1, 'keeper')), 2);
    if (failed) f.io.newId = () => { throw new Error('allocator unavailable'); };
    let projections = 0, erased = false;
    const query = observeRecordProjection(() => { projections++; });
    const result = f.store.records(kit, 'custody', query, () => {
      if (!projections || erased) return;
      erased = true;
      if (failed) assert.throws(() => f.store.eraseAccount('keeper'), /allocator unavailable/);
      else f.store.eraseAccount('keeper');
    });
    if (failed) await assert.rejects(result, /UNAVAILABLE/);
    else {
      const page = await result;
      assert.equal(page.assetRevision, 3);
      assert.ok(page.items.some(row => row.tag === 'event' && row.action === 'identity_removed'));
      assert.ok(!JSON.stringify(page).includes('keeper'));
    }
    assert.ok(erased);
  }
});

test('an unrelated receipt erasure at publication permits a still-current page and guards the rebuilt page', async () => {
  for (const expiresDuringRecovery of [false, true]) {
    const f = fixture();
    await registered(f);
    refused(await f.act('reader', appoint(1, 'recipient')), 'UNAVAILABLE');
    f.raw.actorId = 'operator';
    const before = await f.store.records(kit, 'custody', paging, guard);
    let projections = 0, erased = false;
    const query = observeRecordProjection(() => { projections++; });
    const result = f.store.records(kit, 'custody', query, () => {
      if (projections === 1 && !erased) {
        erased = true;
        f.store.eraseAccount('recipient');
      }
      if (projections >= 2 && expiresDuringRecovery) throw new Error('read generation retired');
    });
    if (expiresDuringRecovery) await assert.rejects(result, /read generation retired/);
    else assert.deepEqual(await result, before);
    assert.ok(erased);
  }
});
