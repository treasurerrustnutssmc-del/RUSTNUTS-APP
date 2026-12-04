import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createHubBedWaitlistApi, hubBedWaitlistOwnFromJson, hubBedWaitlistPageFromJson,
  hubBedWaitlistRequestFromJson, hubBedWaitlistReceiptFromJson, hubBedWaitlistOperationFromJson,
} from './hubBedWaitlistApi';
import type { HubBedWaitlistJoin } from '../domain/hubBedWaitlist';

const ride = '10000000-0000-4000-8000-000000000000';
const event = '20000000-0000-4000-8000-000000000000';
const member = '30000000-0000-4000-8000-000000000000';
const request = '40000000-0000-4000-8000-000000000000';
const operation = '50000000-0000-4000-8000-000000000000';
const time = '2026-12-04T12:30:00.123456+00:00';
const waiting = { state: 'waiting', id: request, rideId: ride, version: 1, joinedAt: time, expectedEvent: event, expectedRegistration: null, pillion: true, shareWith: 'Jo', notes: '' } as const;
const closed = { state: 'closed', id: request, rideId: ride, version: 2, decidedAt: time, reason: 'ineligible' } as const;
const registration = { generation: event, booking: null };
const capacity = { beds: 1, taken: 2 };
const own = { rideId: ride, eventGeneration: event, registration, capacity, request: { state: 'absent', id: null } };
const item = { member: { id: member, name: 'Crank' }, request: waiting, registration: { generation: null, booking: null } };
const page = { rideId: ride, capacity, items: [item], next: { joinedAt: time, requestId: request } };
const action = { operationId: operation, requestId: request, expectedVersion: 1 };
const receipt = { operationId: operation, requestId: request, rideId: ride, kind: 'promote', outcome: 'capacity_unavailable', requestVersion: 1, registrationGeneration: null } as const;
const intent: HubBedWaitlistJoin = { requestId: request, expectedEvent: event, expectedRegistration: null, pillion: true, shareWith: 'Jo', notes: '', consent: true };

test('own lookup distinguishes absent and retained registration from withheld context', () => {
  assert.deepEqual(hubBedWaitlistOwnFromJson(own, ride), own);
  const absent = { ...own, request: { state: 'absent', id: request } };
  assert.deepEqual(hubBedWaitlistOwnFromJson(absent, ride, request), absent);
  const minimal = { ...own, eventGeneration: null, registration: null, capacity: null, request: closed };
  assert.deepEqual(hubBedWaitlistOwnFromJson(minimal, ride, request), minimal);
  for (const bad of [{ ...own, rideId: event }, { ...own, registration: null }, { ...own, capacity: { beds: 501, taken: 0 } }, { ...own, capacity: { beds: 1, taken: -1 } }, { ...own, foo: true }, { ...minimal, request: waiting }, { ...minimal, request: own.request }, { ...own, registration: { generation: null, booking: { staying: 'group', pillion: false, shareWith: '', notes: '' } } }])
    assert.throws(() => hubBedWaitlistOwnFromJson(bad, ride));
  assert.throws(() => hubBedWaitlistOwnFromJson(own, ride, request));
  assert.throws(() => hubBedWaitlistOwnFromJson(absent, ride));
});

test('all request discriminants have exact fields, valid identifiers, timestamps and lifecycle versions', () => {
  const terminal = { id: request, rideId: ride, decidedAt: time, version: 2 };
  for (const row of [waiting, closed, { ...terminal, state: 'withdrawn' }, { ...terminal, state: 'promoted', registrationGeneration: event }, { ...terminal, state: 'not_joined', version: 1, reason: 'already_waiting' }, { ...terminal, state: 'not_joined', version: 1, reason: 'use_booking' }, { state: 'absent', id: request }])
    assert.deepEqual(hubBedWaitlistRequestFromJson(row, ride, request), row);
  for (const bad of [{ ...closed, notes: '' }, { ...closed, version: 1 }, { ...closed, reason: 'other' }, { ...waiting, state: 'lost' }, { ...waiting, expectedRegistration: undefined }, { ...waiting, joinedAt: '2026-02-31T12:00:00Z' }, { ...waiting, joinedAt: '2026-12-04' }, { ...waiting, pillion: 'false' }, { ...waiting, shareWith: '🛏'.repeat(81) }, { ...waiting, rideId: event }, { ...waiting, id: member }, { ...terminal, state: 'promoted', registrationGeneration: null }])
    assert.throws(() => hubBedWaitlistRequestFromJson(bad, ride, request));
  assert.throws(() => hubBedWaitlistRequestFromJson({ ...waiting, rideId: 'r-4' }, 'r-4', request));
});

test('pages validate membership, page bounds and exact microsecond cursor order', () => {
  const earlier = { ...item, member: { id: '61000000-0000-4000-8000-000000000000', name: 'Jo' }, request: { ...waiting, id: operation, joinedAt: '2026-12-04T23:30:00.123455+11:00' } };
  const tie = { ...item, member: { id: '62000000-0000-4000-8000-000000000000', name: 'Sam' }, request: { ...waiting, id: member } };
  const ordered = { ...page, items: [earlier, tie, item] };
  assert.deepEqual(hubBedWaitlistPageFromJson(ordered, ride), ordered);
  assert.deepEqual(hubBedWaitlistPageFromJson({ ...page, items: [], next: null }, ride).items, []);
  for (const bad of [{ ...page, items: [{ ...item, registration }] }, { ...page, items: [item, earlier] }, { ...page, items: [item, tie] }, { ...page, items: [item, item] }, { ...page, items: Array(51).fill(item) }, { ...page, next: { joinedAt: time } }, { ...page, next: { joinedAt: earlier.request.joinedAt, requestId: request } }, { ...page, items: [] }, { ...page, items: [{ ...item, member: { id: 'm-crank', name: 'Crank' } }] }, { ...page, items: [{ ...item, request: closed }] }])
    assert.throws(() => hubBedWaitlistPageFromJson(bad, ride));
});

test('manager pages reject distinct waiting requests from one owner', () => {
  const duplicateOwner = { ...item, request: { ...waiting, id: operation } };
  assert.throws(() => hubBedWaitlistPageFromJson({ ...page, items: [item, duplicateOwner], next: null }, ride), { code: 'uncertain' });
});

test('manager pages reject waiting requests from two event generations', () => {
  const oldEvent = { ...item, member: { id: '61000000-0000-4000-8000-000000000000', name: 'Jo' }, request: { ...waiting, id: operation, expectedEvent: member } };
  assert.throws(() => hubBedWaitlistPageFromJson({ ...page, items: [item, oldEvent], next: null }, ride), { code: 'uncertain' });
});

test('receipt discriminants enforce committed generation and version; operation lookup accepts exact absence', () => {
  for (const [kind, outcome, requestVersion, registrationGeneration] of [['promote', 'promoted', 2, event], ['promote', 'capacity_unavailable', 1, null], ['withdraw', 'withdrawn', 2, null], ['promote', 'closed', 2, null], ['withdraw', 'closed', 2, null]] as const) {
    const value = { ...receipt, kind, outcome, requestVersion, registrationGeneration };
    assert.deepEqual(hubBedWaitlistReceiptFromJson(value, ride, kind, action), value);
    assert.deepEqual(hubBedWaitlistOperationFromJson(value, ride, operation), value);
  }
  for (const bad of [{ ...receipt, registrationGeneration: event }, { ...receipt, kind: 'withdraw' }, { ...receipt, requestVersion: 2 }, { ...receipt, outcome: 'promoted', requestVersion: 2 }, { ...receipt, outcome: 'withdrawn', requestVersion: 2 }, { ...receipt, outcome: 'closed', requestVersion: 2, registrationGeneration: event }, { ...receipt, rideId: event }, { ...receipt, operationId: member }, { ...receipt, notes: '' }])
    assert.throws(() => hubBedWaitlistOperationFromJson(bad, ride, operation));
  assert.throws(() => hubBedWaitlistReceiptFromJson(receipt, ride, 'promote', { ...action, expectedVersion: 2 }));
  assert.throws(() => hubBedWaitlistReceiptFromJson(receipt, ride, 'promote', { ...action, requestId: event }));
  assert.throws(() => hubBedWaitlistReceiptFromJson(receipt, ride, 'withdraw', action));
  const absent = { state: 'absent', operationId: operation };
  assert.deepEqual(hubBedWaitlistOperationFromJson(absent, ride, operation), absent);
  assert.throws(() => hubBedWaitlistOperationFromJson({ ...absent, notes: '' }, ride, operation));
});

test('six RPCs bind exact identifiers and pass the server cursor through unchanged', async () => {
  const calls: unknown[] = [];
  const withdrawn = { ...receipt, kind: 'withdraw', outcome: 'withdrawn', requestVersion: 2 };
  const replies = [own, waiting, withdrawn, page, { ...page, items: [], next: null }, receipt, receipt];
  const api = createHubBedWaitlistApi(async (name, args) => { calls.push([name, args]); return { data: replies.shift(), error: null }; });
  assert.deepEqual(await api.state(ride), own);
  assert.deepEqual(await api.join(ride, intent), waiting);
  assert.deepEqual(await api.withdraw(ride, action), withdrawn);
  assert.deepEqual(await api.review(ride), page);
  assert.equal((await api.review(ride, page.next, 1)).items.length, 0);
  assert.deepEqual(await api.promote(ride, action), receipt);
  assert.deepEqual(await api.operation(ride, operation), receipt);
  assert.deepEqual(calls, [
    ['hub_bed_waitlist_state', { p_ride: ride, p_request: null }],
    ['join_hub_bed_waitlist', { p_ride: ride, p_intent: intent }],
    ['withdraw_hub_bed_waitlist', { p_ride: ride, p_action: action }],
    ['hub_bed_waitlist_review', { p_ride: ride, p_after: null, p_limit: 25 }],
    ['hub_bed_waitlist_review', { p_ride: ride, p_after: page.next, p_limit: 1 }],
    ['promote_hub_bed_waitlist', { p_ride: ride, p_action: action }],
    ['hub_bed_waitlist_operation', { p_ride: ride, p_operation: operation }],
  ]);
});

test('invalid arguments fail before dispatch and malformed successful responses remain uncertain', async () => {
  let dispatched = 0;
  const api = createHubBedWaitlistApi(async () => { dispatched++; return { data: page, error: null }; });
  for (const call of [() => api.state('r-4'), () => api.operation(ride, 'oops'), () => api.join(ride, { ...intent, consent: false } as unknown as HubBedWaitlistJoin), () => api.review(ride, null, 0), () => api.review(ride, null, 51), () => api.review(ride, { joinedAt: 'tomorrow', requestId: request }), () => api.review(ride, { joinedAt: '2026-02-30T00:00:00Z', requestId: request }), () => api.withdraw(ride, { ...action, expectedVersion: 0 })])
    await assert.rejects(call, { code: 'invalid' });
  assert.equal(dispatched, 0);
  await assert.rejects(() => api.review(ride, page.next));
  const missing = createHubBedWaitlistApi(async () => ({ data: { state: 'absent', id: request }, error: null }));
  await assert.rejects(() => missing.join(ride, intent));
  const swapped = createHubBedWaitlistApi(async () => ({ data: { ...waiting, notes: 'other' }, error: null }));
  await assert.rejects(() => swapped.join(ride, intent));
});

test('only exact documented SQL refusals become definitive client codes', async () => {
  for (const [sql, message, expected] of [['22023', 'INVALID', 'invalid'], ['40001', 'CHANGED', 'changed'], ['42501', 'UNAVAILABLE', 'unavailable'], ['22023', 'CONFLICT', 'conflict']] as const) {
    const api = createHubBedWaitlistApi(async () => ({ data: own, error: { code: sql, message: 'HUB_WAITLIST_' + message } }));
    await assert.rejects(() => api.state(ride), { code: expected });
  }
  const unsupported = createHubBedWaitlistApi(async () => ({ data: null, error: { code: 'PGRST202', message: 'Missing RPC' } }));
  await assert.rejects(() => unsupported.state(ride), { code: 'unsupported' });
  for (const error of [{ code: '40001', message: 'other' }, { code: '42501', message: 'HUB_WAITLIST_CONFLICT' }]) {
    const api = createHubBedWaitlistApi(async () => ({ data: own, error }));
    await assert.rejects(() => api.state(ride), { code: 'uncertain' });
  }
});
