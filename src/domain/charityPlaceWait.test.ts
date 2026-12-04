import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { PILLION_NEEDS_RIDER } from './charity';
import { BEFORE, member, planningClub } from './planning.testkit';
import type { CharityRide, CharitySignup } from './types';
import type { SignupInput } from './charity';
import * as contract from './charityPlaceWait';

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const rideId = 'r-west';
const me = member('rider');
const today = '2026-11-01';
const charity: CharityRide = { rideId, cause: 'Hospital', about: '', closesOn: null, places: 2,
  jobs: ['Marshal'], website: true, updatedBy: 'sec', updatedAt: BEFORE };
const rider: SignupInput = { riding: true, pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
const helper: CharitySignup = { ...rider, rideId, memberId: me.id, riding: false, job: 'Marshal',
  guestNames: 'Kept names', notes: 'Kept notes', signedAt: BEFORE, withdrawnAt: null };
function source(places: number | null, own?: CharitySignup) {
  const base = planningClub();
  const ride = { ...base.rides.find(r => r.id === rideId)!, website: true };
  return {
    ride, now: BEFORE, today,
    data: { ...base, charityRides: [{ ...charity, places }], charitySignups: [
      { ...helper, memberId: 'other', riding: true, job: null }, ...(own ? [own] : []),
    ] },
  };
}

test('bike occupancy includes helper guests and pillions', () => {
  assert.equal(contract.bikePlaces({ riding: false, pillion: false, guests: 2 }), 2);
  assert.equal(contract.bikePlaces({ riding: true, pillion: true, guests: 2 }), 4);
});

test('a member can wait for two bike places when one remains', () => {
  assert.equal(contract.waitAdmissionProblem({ ...source(2), audience: 'member', member: me, mode: 'new',
    party: { ...rider, pillion: true } }), null);
});

test('zero bike places, an unlimited ride and a party that fits use ordinary signup', () => {
  const cases = [
    { event: source(1), party: { ...rider, riding: false, job: 'Marshal' } },
    { event: source(null), party: { ...rider, guests: 2 } },
    { event: source(2), party: rider },
  ];
  for (const { event, party } of cases) {
    assert.equal(contract.waitAdmissionProblem({ ...event, audience: 'member', member: me, mode: 'new', party }),
      'A place is available. Check the booking form.');
  }
});

test('ordinary form validation takes precedence over insufficient places', () => {
  assert.equal(contract.waitAdmissionProblem({ ...source(1), audience: 'member', member: me, mode: 'new',
    party: { ...rider, riding: false, pillion: true, job: 'Marshal' } }), PILLION_NEEDS_RIDER);
});

test('an approved Family member cannot wait even when their party fails to fit', () => {
  assert.equal(contract.waitAdmissionProblem({ ...source(1), audience: 'member', member: { ...me, status: 'family' },
    mode: 'new', party: rider }), 'This waiting-list request is unavailable.');
});

test('helper upgrade keeps the original job, party identity and signup evidence', () => {
  assert.equal(contract.helperOnly(helper), true);
  assert.equal(contract.helperOnly({ ...helper, guests: 1 }), false);
  const party = { riding: true as const, pillion: true, guests: 0 };
  assert.equal(contract.waitAdmissionProblem({ ...source(2, helper), audience: 'member', member: me, mode: 'helper', party }), null);
  assert.deepEqual(contract.applyHelperUpgrade(helper, party), { ...helper, ...party });
  assert.equal(contract.waitAdmissionProblem({ ...source(2, { ...helper, guests: 1 }), audience: 'member', member: me,
    mode: 'helper', party }), 'This waiting-list request is unavailable.');
});

test('a guest helper must have an already proven booking on this ride', () => {
  const booking = { ...helper, id: 'w-1', name: 'Test Helper', email: 'helper@example.invalid', phone: '',
    createdAt: BEFORE, updatedAt: BEFORE };
  const party = { riding: true as const, pillion: true, guests: 1 };
  assert.equal(contract.waitAdmissionProblem({ ...source(2), audience: 'guest', booking, mode: 'helper', party }), null);
  assert.equal(contract.waitAdmissionProblem({ ...source(2), audience: 'guest', booking: null, mode: 'helper', party }),
    'This waiting-list request is unavailable.');
});

test('context evidence uses the exact LF encoding, including audience and every marker', () => {
  const fields = { audience: 'member' as const, mode: 'new' as const, ride: id(1), principal: id(2), event: id(3),
    publication: null, eligibility: id(4), signupSlot: id(5), helperPass: null };
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const text = contract.encodeCharityPlaceContext(fields);
  const fixed = '105135055c33782ce470d50989fe91471867b2f3390711045987a581d9e6b61b';
  assert.equal(digest(text), fixed);
  assert.notEqual(digest(contract.encodeCharityPlaceContext({ ...fields, signupSlot: id(6) })), fixed);
  assert.notEqual(digest(contract.encodeCharityPlaceContext({ ...fields, audience: 'guest' })), fixed);
  const upper = 'ABCDEF00-0000-4000-8000-000000000000';
  assert.equal(contract.encodeCharityPlaceContext({ ...fields, ride: upper }).split('\n')[3], upper.toLowerCase());
  assert.equal(contract.encodeCharityPlaceContext({ ...fields, ride: upper, demo: true }).split('\n')[3], upper);
});

const wait = { id: id(30), mode: 'new', state: 'waiting', version: 1, places: 2, job: null, reason: null, joinedAt: BEFORE };
const booking = { riding: false, pillion: false, guests: 0, job: 'Marshal' };

test('personal read distinguishes confirmed absence from a malformed booking or wait', () => {
  assert.deepEqual(contract.readOwnResult({ wait, booking }), { wait, booking });
  assert.deepEqual(contract.readOwnResult({ wait: null, booking: null }), { wait: null, booking: null });
  const oldRider = { ...booking, riding: true, job: '' };
  assert.deepEqual(contract.readOwnResult({ wait: null, booking: oldRider }), { wait: null, booking: oldRider });
  assert.equal(contract.readOwnResult({ wait: null }), undefined);
  assert.equal(contract.readOwnResult({ wait, booking: { ...booking, riding: 'false' } }), undefined);
  assert.equal(contract.readOwnResult({ wait, booking: { ...booking, job: null } }), undefined);
  assert.equal(contract.readOwnResult({ wait, booking: { ...booking, job: ' ' + 'x'.repeat(40) } }), undefined);
  assert.equal(contract.readOwnResult({ wait, booking: { ...booking, notes: 'private' } }), undefined);
  assert.equal(contract.readOwnResult({ wait: { ...wait, places: 13 }, booking }), undefined);
  assert.equal(contract.readWait({ ...wait, joinedAt: '2026-02-30T00:00:00Z' }), undefined);
  assert.equal(contract.readWait({ ...wait, id: 'demo-member' }), undefined);
  const closed = { ...wait, state: 'closed', version: 2, places: null, reason: 'job_changed' };
  assert.deepEqual(contract.readWait(closed), closed);
  assert.equal(contract.readWait({ ...closed, job: 'Marshal' }), undefined);
});

test('manager read validates independent confirmed pagination and a separately requested target check', () => {
  const items = [{ request: wait, source: 'member', label: 'Member 30', canPromote: false }];
  const confirmed: contract.RosterRow[] = Array.from({ length: 25 }, (_, n) => ({
    cursor: { source: n === 24 ? 'guest' : 'member', id: id(n + 1) }, label: 'Confirmed rider', party: booking,
  }));
  const check = { state: 'present', party: booking };
  const page = { items, nextCursor: null, confirmed, nextConfirmedCursor: confirmed.at(-1)!.cursor, check };
  assert.deepEqual(contract.readWaitQueue(page, { check: wait.id }), page);
  assert.equal(contract.readWaitQueue(page, { check: null }), undefined);
  assert.equal(contract.readWaitQueue(page, { confirmedCursor: confirmed[0].cursor, check: wait.id }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, items: [{ ...items[0], canPromote: 'false' }] }, { check: wait.id }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, confirmed: [...confirmed, confirmed[24]] }, { check: wait.id }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, nextConfirmedCursor: confirmed[0].cursor }, { check: wait.id }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, nextCursor: { id: wait.id, joinedAt: wait.joinedAt } }, { check: wait.id }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, confirmed: [{ ...confirmed[0], email: 'private' }], nextConfirmedCursor: null }, { check: wait.id }), undefined);
  for (const state of ['notRequested', 'absent', 'unavailable']) {
    const empty = { items: [], nextCursor: null, confirmed: [], nextConfirmedCursor: null, check: { state } };
    assert.deepEqual(contract.readWaitQueue(empty, { check: state === 'notRequested' ? null : wait.id }), empty);
    assert.equal(contract.readWaitQueue({ ...empty, check: { state, party: booking } }), undefined);
  }
});

test('manager refresh requires notRequested when the target check is omitted', () => {
  const page = { items: [], nextCursor: null, confirmed: [], nextConfirmedCursor: null };
  const requestedChecks = [{ state: 'present', party: booking }, { state: 'absent' }, { state: 'unavailable' }];
  const noTarget = [undefined, {}, { cursor: null, confirmedCursor: null }, { check: undefined }, { check: null }];
  for (const scope of noTarget) {
    const response = { ...page, check: { state: 'notRequested' } };
    assert.deepEqual(contract.readWaitQueue(response, scope), response);
    for (const check of requestedChecks) {
      assert.equal(contract.readWaitQueue({ ...page, check }, scope) === undefined, true, check.state);
    }
  }
  for (const check of requestedChecks) {
    const response = { ...page, check };
    assert.deepEqual(contract.readWaitQueue(response, { check: wait.id }), response);
    assert.equal(contract.readWaitQueue(response, { check: 'demo-request' }) === undefined, true);
  }
  assert.equal(contract.readWaitQueue({ ...page, check: { state: 'notRequested' } }, { check: wait.id }) === undefined, true);
});

test('queue ordering uses the full instant and the UUID as a stable tie-break', () => {
  const first = { request: { ...wait, id: id(29), joinedAt: '2026-11-01T00:00:00.000001Z' },
    source: 'member', label: 'Member 29', canPromote: false };
  const second = { ...first, request: { ...first.request, id: id(28), joinedAt: '2026-11-01T11:00:00.000002+11:00' } };
  const page = { items: [first, second], nextCursor: null, confirmed: [], nextConfirmedCursor: null, check: { state: 'notRequested' } };
  assert.deepEqual(contract.readWaitQueue(page), page);
  assert.equal(contract.readWaitQueue({ ...page, items: [second, first] }), undefined);
  assert.equal(contract.readWaitQueue({ ...page, items: [first, first] }), undefined);
});

test('safe recovery exposes an opaque action handle and a phase without wire or payload fields', () => {
  const view = { handle: 'opaque-selection', kind: 'withdraw', phase: 'check-current' };
  assert.deepEqual(contract.readCharityWaitPendingView(view), view);
  assert.equal(contract.readCharityWaitPendingView({ ...view, requestId: id(30) }), undefined);
  assert.equal(contract.readCharityWaitPendingView({ ...view, phase: 'promoted' }), undefined);
  assert.equal(contract.readCharityWaitPendingView({ ...view, kind: 'promote' }, 'guest'), undefined);
});
