import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalHubBedWaitlistJoin, hubBedWaitlistJoinProblem, hubBedWaitlistJoinReplay,
  hubBedWaitlistOperationReplay, hubBedWaitlistFreshActionOutcome, hubBedWaitlistActionValid,
  type HubBedWaitlistAuthority, type HubBedWaitlistJoin, type HubBedWaitlistReceipt,
} from './hubBedWaitlist';

const event = '00000000-0000-4000-8000-000000000001';
const generation = '00000000-0000-4000-8000-000000000002';
const requestId = '00000000-0000-4000-8000-000000000003';
const operationId = '00000000-0000-4000-8000-000000000004';
const intent: HubBedWaitlistJoin = { requestId, expectedEvent: event, expectedRegistration: null, pillion: true, shareWith: ' Sam ', notes: ' 🛏 X ', consent: true };
const authority: HubBedWaitlistAuthority = { actorId: 'm-crank', targetId: 'm-crank', rideId: 'r-4', actorEligible: true, targetEligible: true, manager: false, parentPresent: true, eventOpen: true, registrationsClosed: false, eventGeneration: event, registration: { generation, booking: { staying: 'group', pillion: false, notes: 'saved', shareWith: '' } }, activeRequestId: null, capacity: { beds: 3, taken: 3 } };
const upgrade = { ...intent, expectedRegistration: generation };

test('join keeps the baseline and requires insufficient additional beds', () => {
  const before = structuredClone(authority);
  assert.equal(hubBedWaitlistJoinProblem(authority, upgrade), null);
  assert.deepEqual(authority, before);
  for (const beds of [4, null]) {
    assert.equal(hubBedWaitlistJoinProblem({ ...authority, capacity: { beds, taken: 3 } }, upgrade), 'use_booking');
    assert.equal(hubBedWaitlistJoinProblem({ ...authority, capacity: { beds, taken: 3 }, activeRequestId: operationId }, upgrade), 'already_waiting');
    assert.equal(hubBedWaitlistJoinProblem({ ...authority, capacity: { beds, taken: 3 }, activeRequestId: operationId }, intent), 'changed');
  }
  assert.equal(hubBedWaitlistJoinProblem({ ...authority, registration: { generation, booking: { ...authority.registration.booking!, pillion: true } } }, { ...upgrade, pillion: false }), 'use_booking');
  for (const staying of ['own', 'camping', 'day'] as const)
    assert.equal(hubBedWaitlistJoinProblem({ ...authority, registration: { generation, booking: { ...authority.registration.booking!, staying } } }, { ...upgrade, pillion: false }), null);
});

test('unavailable parent, current clock or resolved identities take precedence over stale generations', () => {
  for (const change of [{ parentPresent: false }, { eventOpen: false }, { registrationsClosed: true }, { actorEligible: false }, { targetEligible: false }, { actorId: null }, { targetId: null }, { actorId: 'manager', manager: true }])
    assert.equal(hubBedWaitlistJoinProblem({ ...authority, ...change }, intent), 'unavailable');
  assert.equal(hubBedWaitlistJoinProblem({ ...authority, eventGeneration: generation }, upgrade), 'changed');
});

test('old keys bind both generations and canonical details', () => {
  const canonical = (join: HubBedWaitlistJoin) => canonicalHubBedWaitlistJoin('m-crank', 'r-4', join);
  assert.equal(canonical(intent), '19:hub-bed-waitlist/v17:m-crank3:r-436:00000000-0000-4000-8000-0000000000010:1:13:Sam3:🛏 X1:1');
  assert.equal(canonical({ ...upgrade, expectedEvent: requestId, pillion: false, shareWith: ' A:🛏 ', notes: '\tline\n2\u00a0' }), '19:hub-bed-waitlist/v17:m-crank3:r-436:00000000-0000-4000-8000-00000000000336:00000000-0000-4000-8000-0000000000021:03:A:🛏6:line\n21:1');
  const terminal = { id: requestId, rideId: 'r-4', version: 2, state: 'closed', reason: 'parent_removed', decidedAt: '2026-12-04T12:00:00Z' } as const;
  assert.deepEqual(hubBedWaitlistJoinReplay('stored digest', 'stored digest', terminal), terminal);
  assert.throws(() => hubBedWaitlistJoinReplay('stored digest', 'altered digest', terminal), { code: 'conflict' });
  for (const change of [{ expectedRegistration: generation }, { expectedEvent: generation }, { pillion: false }, { notes: 'xxx' }, { shareWith: 'xxx' }])
    assert.notEqual(canonical({ ...intent, ...change }), canonical(intent));
  assert.notEqual(canonicalHubBedWaitlistJoin('m-else', 'r-4', intent), canonical(intent));
  assert.notEqual(canonicalHubBedWaitlistJoin('m-crank', 'r-5', intent), canonical(intent));
});

test('validate explicit baseline, Unicode scalar counts, consent, UUIDs and bounded action version', () => {
  const { expectedRegistration: omitted, ...missing } = intent;
  assert.equal(omitted, null);
  for (const bad of [missing, { ...intent, expectedRegistration: undefined }, { ...intent, consent: false }, { ...intent, expectedEvent: 'r-4' }, { ...intent, requestId: 'unknown' }, { ...intent, expectedRegistration: 'm-crank' }, { ...intent, pillion: 1 }, { ...intent, shareWith: '🛏'.repeat(81) }, { ...intent, notes: '🛏'.repeat(201) }, { ...intent, notes: '\ud800' }, { ...intent, notes: '\0' }, { ...intent, extra: true }]) {
    assert.equal(hubBedWaitlistJoinProblem(authority, bad as HubBedWaitlistJoin), 'invalid');
    assert.throws(() => canonicalHubBedWaitlistJoin('m-crank', 'r-4', bad as HubBedWaitlistJoin), { code: 'invalid' });
  }
  assert.equal(hubBedWaitlistJoinProblem(authority, { ...upgrade, notes: '🛏'.repeat(200), shareWith: '🛏'.repeat(80) }), null);
  const action = { operationId, requestId, expectedVersion: 1 };
  for (const expectedVersion of [0, -1, 1.5, 2147483648, Infinity]) assert.equal(hubBedWaitlistActionValid({ ...action, expectedVersion }), false);
  assert.equal(hubBedWaitlistActionValid({ ...action, expectedVersion: 2147483647 }), true);
});

test('receipt replay is separate from current action', () => {
  const action = { operationId, requestId, expectedVersion: 1 };
  const receipt: HubBedWaitlistReceipt = { operationId, requestId, rideId: 'r-4', kind: 'promote', outcome: 'capacity_unavailable', requestVersion: 1, registrationGeneration: null };
  const stored = { actorId: 'm-crank', expectedVersion: 1, receipt };
  const replay = (ride: string, kind: 'withdraw' | 'promote', version: number, request = requestId) =>
    hubBedWaitlistOperationReplay('m-crank', ride, operationId, stored, { kind, action: { ...action, expectedVersion: version, requestId: request } });
  assert.deepEqual(replay('r-4', 'promote', 1), receipt);
  assert.deepEqual(hubBedWaitlistOperationReplay('m-crank', 'r-4', operationId, stored), receipt);
  for (const [ride, kind, version, request] of [['r-5', 'promote', 1, requestId], ['r-4', 'withdraw', 1, requestId], ['r-4', 'promote', 2, requestId], ['r-4', 'promote', 1, generation]] as const)
    assert.throws(() => replay(ride, kind, version, request), { code: 'conflict' });
  for (const [actor, existing] of [['other', stored], ['m-crank', undefined]] as const)
    assert.deepEqual(hubBedWaitlistOperationReplay(actor, 'r-4', operationId, existing), { state: 'absent', operationId });
  assert.deepEqual(hubBedWaitlistFreshActionOutcome({ state: 'waiting', version: 1 }, 1, 'promote', true, false), { outcome: 'closed', requestVersion: 2 });
  assert.deepEqual(hubBedWaitlistFreshActionOutcome({ state: 'waiting', version: 1 }, 1, 'promote', false, true), { outcome: 'promoted', requestVersion: 2 });
  assert.deepEqual(hubBedWaitlistFreshActionOutcome({ state: 'waiting', version: 1 }, 1, 'withdraw', false, false), { outcome: 'withdrawn', requestVersion: 2 });
  assert.deepEqual(hubBedWaitlistFreshActionOutcome({ state: 'waiting', version: 1 }, 1, 'promote', false, false), { outcome: 'capacity_unavailable', requestVersion: 1 });
  for (const row of [{ state: 'closed', version: 2 }, { state: 'waiting', version: 1 }] as const)
    assert.throws(() => hubBedWaitlistFreshActionOutcome(row, 2, 'promote', true, true), { code: 'changed' });
});

test('each join replay exposes only the public fields for its state and survives caller edits', () => {
  const identity = { id: requestId, rideId: 'r-4', version: 2 };
  const decided = { ...identity, decidedAt: '2026-12-04T12:00:00Z' };
  const projections = [
    { ...identity, version: 1, state: 'waiting', joinedAt: decided.decidedAt, expectedEvent: event, expectedRegistration: null, pillion: true, shareWith: 'Sam', notes: 'Owner note' },
    { ...decided, state: 'withdrawn' },
    { ...decided, state: 'promoted', registrationGeneration: generation },
    { ...decided, state: 'closed', reason: 'parent_removed' },
    { ...decided, state: 'not_joined', version: 1, reason: 'use_booking' },
  ] as const;
  for (const expected of projections) {
    const stored = { notes: 'cleared payload', ...expected, fingerprint: 'internal' };
    const replay = () => hubBedWaitlistJoinReplay('digest', 'digest', stored);
    const first = replay();
    first.version = 99;
    assert.deepEqual(replay(), expected);
    assert.ok(!('fingerprint' in first));
    if (first.state !== 'waiting') assert.ok(!('notes' in first));
  }
});

test('a returned receipt can be edited without changing the stored outcome or exposing internal fields', () => {
  const expected = { operationId, requestId, rideId: 'r-4', kind: 'promote', outcome: 'capacity_unavailable', requestVersion: 1, registrationGeneration: null } as const;
  const stored = { actorId: 'm-crank', expectedVersion: 1, receipt: { ...expected, notes: 'private' } };
  const first = hubBedWaitlistOperationReplay('m-crank', 'r-4', operationId, stored, { kind: 'promote', action: { operationId, requestId, expectedVersion: 1 } });
  assert.ok('outcome' in first);
  first.outcome = 'promoted';
  first.requestVersion = 2;
  first.registrationGeneration = generation;
  assert.deepEqual(hubBedWaitlistOperationReplay('m-crank', 'r-4', operationId, stored), expected);
  assert.ok(!('notes' in first));
});
