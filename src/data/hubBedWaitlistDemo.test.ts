import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { HubBedWaitlistApi, HubBedWaitlistJoin } from '../domain/hubBedWaitlist';
import type { ClubData, RideHub } from '../domain/types';
import { buildDemoData } from './demoData';
import { createHubBedWaitlistDemoStore } from './hubBedWaitlistDemo';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ride = 'r-4', crank = 'm-crank', manager = 'm-torque';
const start = '2026-10-25T00:00:00.000Z';
const digest = async (s: string) => createHash('sha256').update(s).digest('hex');
function fixture(hash = digest, empty = false) {
  let data = buildDemoData(new Date(start));
  data = { ...data, rideHubs: data.rideHubs!.map(h => ({ ...h, beds: 1, closesOn: null })),
    hubRegistrations: empty ? [] : data.hubRegistrations!.map(r => ({ ...r, pillion: false })) };
  let time = start, seq = 0, commits = 0;
  const store = createHubBedWaitlistDemoStore({ read: () => data, newId: () => id(++seq), now: () => time, sha256: hash,
    commit(next, r, m) { commits++; store.registrationChanged(r, m); data = next; store.sourceChanged(); } });
  const update = (patch: Partial<ClubData>) => { data = { ...data, ...patch }; store.sourceChanged(); };
  const hub = (patch: Partial<RideHub>) => update({ rideHubs: data.rideHubs!.map(h => ({ ...h, ...patch })) });
  const api = (owner: string, current = () => true) => store.forActor(owner, current);
  return { store, api, update, hub, data: () => data, time: (instant: string) => { time = instant; }, commits: () => commits };
}
async function intent(api: HubBedWaitlistApi, seq = 100): Promise<HubBedWaitlistJoin> {
  const s = await api.state(ride);
  return { requestId: id(seq), expectedEvent: s.eventGeneration!, expectedRegistration: s.registration!.generation,
    pillion: true, shareWith: ' Sam ', notes: ' 🛏 X ', consent: true };
}
const action = (requestId: string, n = 200) => ({ requestId, expectedVersion: 1, operationId: id(n) });

test('operation lookup requires a real demo ride or history bound to this actor', async () => {
  const h = fixture(), owner = h.api(crank), m = h.api(manager);
  const i = await intent(owner); await owner.join(ride, i);
  const command = action(i.requestId), receipt = await m.promote(ride, command);
  const unknown = id(400);
  const absent = { operationId: unknown, state: 'absent' };
  assert.deepEqual(await m.operation(ride, unknown), absent);
  await assert.rejects(m.operation('never-a-demo-ride', unknown), { code: 'unavailable' });
  await assert.rejects(m.operation('never-a-demo-ride', command.operationId), { code: 'unavailable' });
  h.update({ rides: h.data().rides.filter(r => r.id !== ride), rideHubs: [] });
  assert.deepEqual(await m.operation(ride, command.operationId), receipt);
  assert.deepEqual(await m.operation(ride, unknown), absent);
  assert.deepEqual(await owner.operation(ride, unknown), absent);
  await assert.rejects(h.api('m-gravel').operation(ride, unknown), { code: 'unavailable' });
});

test('manager cursors validate calendar dates and compare precise offset timestamps', async () => {
  const h = fixture(), owner = h.api(crank), m = h.api(manager);
  h.time('2026-10-25T00:00:00.123456Z');
  const i = await intent(owner); await owner.join(ride, i);
  await assert.rejects(m.review(ride, { joinedAt: '2026-02-30T00:00:00Z', requestId: i.requestId }), { code: 'invalid' });
  const earlier = { joinedAt: '2026-10-25T11:00:00.123455+11:00', requestId: i.requestId };
  assert.deepEqual((await m.review(ride, earlier)).items.map(item => item.request.id), [i.requestId]);
  assert.equal((await m.review(ride, { ...earlier, joinedAt: '2026-10-25T11:00:00.123456+11:00' })).items.length, 0);
});

test('an ordinary registration inside a promotion observer receives its own generation', async () => {
  const h = fixture(), a = h.api(crank), m = h.api(manager);
  const i = await intent(a); await a.join(ride, i); h.hub({ beds: null });
  const stop = h.store.subscribe(() => {
    stop();
    h.store.registrationChanged(ride, crank);
    h.update({ hubRegistrations: [] });
  });
  const receipt = await m.promote(ride, action(i.requestId));
  const current = await a.state(ride);
  assert.equal(current.registration!.booking, null);
  assert.notEqual(current.registration!.generation, receipt.registrationGeneration);
});

test('an expiry reconciliation observer can retire the initiating actor before an exact join result is adopted', async () => {
  const h = fixture(), a = h.api(crank);
  h.hub({ closesOn: '2026-10-25' }); const i = await intent(a); await a.join(ride, i);
  h.time('2026-10-25T13:05:00Z');
  const stop = h.store.subscribe(() => { stop(); h.store.accountErased(crank); });
  await assert.rejects(a.join(ride, i), { code: 'account_changed' });
});

for (const empty of [true, false]) test('a missing member irreversibly closes waiting, keeping the terminal result until erasure, booking=' + !empty, async () => {
  const h = fixture(digest, empty), a = h.api(crank);
  const members = h.data().members, i = await intent(a); await a.join(ride, i);
  h.update({ members: members.filter(m => m.id !== crank) });
  const own = await a.state(ride, i.requestId);
  assert.equal(own.capacity, null); assert.equal(own.registration, null);
  assert.ok(own.request.state === 'closed'); assert.equal(own.request.reason, 'ineligible');
  assert.ok(!('notes' in own.request));
  assert.deepEqual(await a.join(ride, i), own.request);
  h.update({ members }); assert.deepEqual((await a.state(ride, i.requestId)).request, own.request);
  h.store.accountErased(crank); await assert.rejects(a.join(ride, i), { code: 'account_changed' });
});

test('members-only changes close affected owners, and not-joined decisions remain consumed after capacity changes', async () => {
  const h = fixture(); h.hub({ membersOnly: false });
  const members = h.data().members.map(m => m.id === crank ? { ...m, status: 'supporter' as const } : m);
  h.update({ members });
  const a = h.api(crank), b = h.api('m-gravel');
  const i = await intent(a), j = await intent(b, 101);
  await a.join(ride, i); await b.join(ride, j);
  h.hub({ beds: null });
  const duplicate = { ...i, requestId: id(102) }; const consumed = await a.join(ride, duplicate);
  assert.ok(consumed.state === 'not_joined'); assert.equal(consumed.reason, 'already_waiting');
  h.hub({ membersOnly: true }); const terminal = await a.state(ride, i.requestId);
  assert.ok(terminal.request.state === 'closed'); assert.equal(terminal.request.reason, 'ineligible');
  assert.equal(terminal.registration, null); assert.equal(terminal.capacity, null);
  assert.equal((await b.state(ride)).request.state, 'waiting');
  h.hub({ membersOnly: false }); h.hub({ beds: 1 }); assert.deepEqual(await a.join(ride, duplicate), consumed);
  const w = await b.withdraw(ride, action(j.requestId)); assert.equal(w.outcome, 'withdrawn');
  assert.deepEqual(await b.withdraw(ride, action(j.requestId)), w);
  h.hub({ beds: null }); const fit = { ...i, requestId: id(103) }; const useBooking = await a.join(ride, fit);
  assert.ok(useBooking.state === 'not_joined'); assert.equal(useBooking.reason, 'use_booking');
  h.hub({ beds: 1 }); assert.deepEqual(await a.join(ride, fit), useBooking);
});

test('the injected hash sees both frozen canonical vectors, including withdrawn registration history', async () => {
  const inputs: string[] = [];
  const h = fixture(async text => { inputs.push(await digest(text)); return digest(text); }, true);
  const api = h.api(crank), join = await intent(api);
  assert.deepEqual((await api.state(ride)).request, { state: 'absent', id: null });
  assert.equal((await api.join(ride, join)).state, 'waiting');
  h.store.registrationChanged(ride, crank); h.store.sourceChanged();
  h.update({ rides: h.data().rides.map(r => r.id === ride ? { ...r, allDay: true } : r) });
  const second = { ...await intent(api, 101), pillion: false, shareWith: 'A:🛏', notes: 'line\n2' };
  await api.join(ride, second);
  assert.deepEqual(inputs, ['2e097e16942d668bbd7e8446031a8f4cc105acb5d71405d3cd4c15ca5541adc2',
    '0065d933f9e8d5eb202044a88a5ef84314d3a0b9d73d627f6068a2b4c82a5ac8']);
});

test('whole parties compete for actual bookings and promotion replaces only the target once', async () => {
  const h = fixture(), a = h.api(crank), b = h.api('m-gravel'), m = h.api(manager);
  const first = await intent(a), second = await intent(b, 101);
  await Promise.all([a.join(ride, first), b.join(ride, second)]);
  const page = await m.review(ride, null, 1);
  assert.equal(page.items[0].member.id, crank);
  assert.equal(page.items[0].registration.booking?.pillion, false);
  assert.equal((await m.review(ride, page.next, 1)).items[0].member.id, 'm-gravel');
  await assert.rejects(b.withdraw(ride, action(first.requestId)), { code: 'unavailable' });
  await assert.rejects(h.api('m-kerry').review(ride), { code: 'unavailable' });
  const old = action(first.requestId);
  const refused = await m.promote(ride, old);
  assert.equal(refused.outcome, 'capacity_unavailable');
  h.hub({ beds: 2 });
  assert.deepEqual(await m.promote(ride, old), refused);
  let notices = 0; const off = h.store.subscribe(() => { notices++; });
  const promote = action(first.requestId, 201);
  const [won, lost] = await Promise.all([m.promote(ride, promote), m.promote(ride, action(second.requestId, 202))]);
  assert.deepEqual([won.outcome, lost.outcome], ['promoted', 'capacity_unavailable']);
  const before = notices;
  assert.deepEqual(await m.promote(ride, promote), won);
  assert.equal(notices, before); assert.equal(h.commits(), 1);
  const current = await a.state(ride);
  assert.deepEqual(current.registration, { generation: won.registrationGeneration,
    booking: { staying: 'group', pillion: true, shareWith: 'Sam', notes: '🛏 X' } });
  assert.equal((await m.state(ride)).registration?.booking, null);
  h.store.registrationChanged(ride, crank); h.update({ hubRegistrations: [] });
  assert.deepEqual(await m.promote(ride, promote), won);
  assert.equal((await a.state(ride)).registration?.booking, null);
  assert.deepEqual(await b.operation(ride, promote.operationId), { state: 'absent', operationId: promote.operationId });
  await assert.rejects(m.withdraw(ride, promote), { code: 'conflict' });
  off();
});

for (const patch of [{ closesOn: null }, { closesOn: '2026-11-03' }, { beds: 40 }]) {
  test('OLD Melbourne closing day expires before settings publication ' + JSON.stringify(patch), async () => {
    const h = fixture(), a = h.api(crank);
    h.hub({ closesOn: '2026-10-25' });
    const i = await intent(a); await a.join(ride, i);
    h.time('2026-10-25T13:01:00Z'); h.hub(patch);
    const result = await a.join(ride, i);
    assert.ok(result.state === 'closed'); assert.equal(result.reason, 'registrations_closed');
    assert.equal('notes' in result, false);
    await assert.rejects(a.join(ride, { ...i, notes: 'changed' }), { code: 'conflict' });
  });
}

test('an elapsed fresh operation owns closure, while a terminal request or stale version stores no new receipt', async () => {
  const h = fixture(), m = h.api(manager), a = h.api(crank);
  h.hub({ closesOn: '2026-10-25' }); const i = await intent(a); await a.join(ride, i);
  h.time('2026-10-25T13:01:00Z'); const cmd = action(i.requestId);
  await assert.rejects(m.promote(ride, { ...cmd, expectedVersion: 2 }), { code: 'changed' });
  const closed = await m.promote(ride, cmd); assert.equal(closed.outcome, 'closed'); assert.equal(closed.requestVersion, 2);
  const other = action(i.requestId, 201);
  await assert.rejects(a.withdraw(ride, other), { code: 'changed' });
  assert.deepEqual(await a.operation(ride, other.operationId), { state: 'absent', operationId: other.operationId });
});

test('call changes rotate consent, reason-only edits preserve it and parent removal precedes booking loss', async () => {
  const h = fixture(), a = h.api(crank), i = await intent(a); await a.join(ride, i);
  const call = { rideId: ride, state: 'off' as const, newDay: null, reason: 'weather', calledAt: start, calledBy: manager };
  h.update({ rideCalls: [call] });
  const off = await intent(a, 101);
  assert.notEqual(off.expectedEvent, i.expectedEvent);
  await assert.rejects(a.join(ride, off), { code: 'unavailable' });
  h.update({ rideCalls: [{ ...call, reason: 'closure' }] });
  assert.equal((await intent(a)).expectedEvent, off.expectedEvent);
  h.update({ rideCalls: [{ ...call, state: 'postponed', newDay: '2026-12-07' }] });
  const postponed = await intent(a, 101);
  await assert.rejects(a.join(ride, postponed), { code: 'unavailable' });
  h.update({ rideCalls: [{ ...call, state: 'postponed', newDay: '2026-12-08' }] });
  assert.notEqual((await intent(a)).expectedEvent, postponed.expectedEvent);
  h.update({ rideCalls: [] });
  const next = await intent(a, 102); await a.join(ride, next);
  h.update({ rideHubs: [], hubRegistrations: [] });
  const terminal = await a.state(ride, next.requestId);
  assert.equal(terminal.registration, null); assert.equal(terminal.capacity, null);
  assert.ok(terminal.request.state === 'closed'); assert.equal(terminal.request.reason, 'parent_removed');
});

test('receipt replay after authority and parent loss is read-only and erasing either binding purges it', async () => {
  for (const erased of [crank, manager]) {
    const h = fixture(), m = h.api(manager), a = h.api(crank), i = await intent(a);
    await a.join(ride, i); const cmd = action(i.requestId); const original = await m.promote(ride, cmd);
    h.update({ positions: [], rideHubs: [] });
    let notices = 0;
    const off = h.store.subscribe(() => { notices++; });
    assert.deepEqual(await m.operation(ride, cmd.operationId), original);
    assert.deepEqual(await m.promote(ride, cmd), original);
    await assert.rejects(m.review(ride), { code: 'unavailable' });
    await assert.rejects(m.promote(ride, action(i.requestId, 202)), { code: 'unavailable' }); off();
    assert.equal(notices, 0, 'minimal replay and refused fresh work cannot publish');
    h.store.accountErased(erased);
    if (erased === manager) await assert.rejects(m.operation(ride, cmd.operationId), { code: 'account_changed' });
    else assert.deepEqual(await m.operation(ride, cmd.operationId), { state: 'absent', operationId: cmd.operationId });
  }
});

test('after SHA-256, recheck persona, source generations and current eligibility before committing', async () => {
  for (const change of ['persona', 'source', 'family'] as const) {
    let release!: () => void;
    const h = fixture(async text => { await new Promise<void>(r => { release = r; }); return digest(text); });
    let current = true; const api = h.api(crank, () => current);
    const i = await intent(api); const promise = api.join(ride, i);
    if (change === 'persona') current = false;
    if (change === 'source') { h.store.registrationChanged(ride, crank); h.store.sourceChanged(); }
    if (change === 'family') h.update({ members: h.data().members.map(m => m.id === crank ? { ...m, status: 'family' } : m) });
    release(); await assert.rejects(promise, { code: change === 'persona' ? 'account_changed' : change === 'source' ? 'changed' : 'unavailable' });
    assert.equal((await h.api(manager).review(ride)).items.length, 0);
  }
});
