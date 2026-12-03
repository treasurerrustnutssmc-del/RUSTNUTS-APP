import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { addDays } from '../domain/dates';
import { HubBedWaitlistError, type HubBedWaitlistOwn } from '../domain/hubBedWaitlist';
import { groupBedsTaken, hubCounts } from '../domain/hubs';
import type { ClubData, HubStaying, MemberStatus } from '../domain/types';
import { buildDemoData } from './demoData';
import { createHubBedWaitlistDemoStore } from './hubBedWaitlistDemo';
import type { ParityCase } from './parityFixture.testkit';
import { registerHub, saveHub, withdrawHub } from './planningActions';

export const bedParityIds = {
  request: 'da110000-0000-4000-8000-000000000001',
  nextRequest: 'da110000-0000-4000-8000-000000000002',
  operation: 'da110000-0000-4000-8000-000000000003',
  nextOperation: 'da110000-0000-4000-8000-000000000004',
};
const members: Record<string, string> = {
  crank: 'm-crank', torque: 'm-torque', jet: 'm-jet', throttle: 'm-throttle', dylan: 'm-dylan',
};
const ride = 'r-4';
export const bedParityBooking = { pillion: false, shareWith: 'Original room', notes: 'Booked details' };
export const bedParityParty = { pillion: true, shareWith: 'Parity rider', notes: 'Private bunk note' };
type Method = 'state' | 'join' | 'review' | 'withdraw' | 'promote' | 'operation' | 'counts';
type Options = { nextRequest?: boolean; nextOperation?: boolean; changedNotes?: boolean; version?: number; expectError?: 'unavailable' | 'conflict' };
export type BedParityStep =
  | { type: 'call'; name: string; actor: string; method: Method; options: Options }
  | { type: 'check'; path: string; match: 'literal' | 'same' | 'different' | 'keys'; value: unknown }
  | { type: 'beds'; beds: number | null }
  | { type: 'register'; staying: HubStaying }
  | { type: 'change'; change: 'withdrawBooking' | 'suspendOwner' | 'demoteManager' | 'schedule' | 'elapseDay' };
const receiptKeys = ['operationId', 'requestId', 'rideId', 'kind', 'outcome', 'requestVersion', 'registrationGeneration'];
const terminalKeys = ['id', 'rideId', 'state', 'version', 'decidedAt'];

/** Both backends execute these same commands and compare observations returned by their public interfaces. */
export function bedParitySteps(c: ParityCase): BedParityStep[] {
  const owner = String(c.owner ?? 'crank'), manager = 'torque';
  const steps: BedParityStep[] = [];
  const call = (name: string, actor: string, method: Method, options: Options = {}) =>
    steps.push({ type: 'call', name, actor, method, options });
  const check = (path: string, value: unknown, match: 'literal' | 'same' | 'different' | 'keys' = 'literal') =>
    steps.push({ type: 'check', path, match, value });
  const change = (value: Extract<BedParityStep, { type: 'change' }>['change']) => steps.push({ type: 'change', change: value });
  const beds = (value: number | null) => steps.push({ type: 'beds', beds: value });
  const register = () => steps.push({ type: 'register', staying: c.baseline as HubStaying });
  const state = () => call('current', owner, 'state');
  const review = () => call('page', manager, 'review');
  const counts = (riders: number, pillions: number, bookedBeds: number) => {
    call('counts', manager, 'counts'); check('counts', [riders, pillions, bookedBeds]);
  };
  const closed = (reason: string) => {
    state(); check('current.request', [...terminalKeys, 'reason'], 'keys');
    check('current.request.state', 'closed'); check('current.request.reason', reason); check('current.request.version', 2);
  };
  if (c.baseline) register();
  // A denied applicant has no own state. Supply the real event token read by an eligible actor.
  call('start', c.action === 'hubBedWaitlistDenyJoin' ? manager : owner, 'state');
  call('joined', owner, 'join');
  if (c.action === 'hubBedWaitlistDenyJoin') return steps;

  if (c.action === 'hubBedWaitlistUseBooking') {
    check('joined.state', 'not_joined'); check('joined.reason', 'use_booking'); beds(1);
    call('retry', owner, 'join'); check('retry', 'joined', 'same'); review(); check('page.items', []); return steps;
  }
  check('joined.state', 'waiting'); check('joined.version', 1);
  check('joined.notes', bedParityParty.notes); check('joined.shareWith', bedParityParty.shareWith);

  switch (c.action) {
    case 'hubBedWaitlistRetain':
    case 'hubBedWaitlistGroupUpgrade': {
      state(); check('current.registration', 'start.registration', 'same');
      check('current.registration.booking', { staying: c.baseline, ...bedParityBooking });
      check('current.request', 'joined', 'same');
      review(); check('page.items.0.request', 'joined', 'same');
      check('page.items.0.registration', 'start.registration', 'same');
      const booked = c.baseline === 'group' ? 1 : 0;
      check('page.capacity', { beds: 1, taken: booked }); counts(1, 0, booked);
      if (c.action === 'hubBedWaitlistGroupUpgrade') {
        beds(2); call('promoted', manager, 'promote'); check('promoted.outcome', 'promoted'); state();
        check('current.registration.booking', { staying: 'group', ...bedParityParty });
        check('current.registration.generation', 'promoted.registrationGeneration', 'same');
        check('current.registration.generation', 'start.registration.generation', 'different');
        check('current.request.state', 'promoted'); counts(1, 1, 2);
      }
      break;
    }
    case 'hubBedWaitlistAlreadyWaiting':
      beds(null); call('duplicate', owner, 'join', { nextRequest: true });
      check('duplicate.state', 'not_joined'); check('duplicate.reason', 'already_waiting');
      call('removed', owner, 'withdraw'); beds(1);
      call('duplicateRetry', owner, 'join', { nextRequest: true }); check('duplicateRetry', 'duplicate', 'same'); break;
    case 'hubBedWaitlistForeign':
      call('foreign', 'jet', 'state'); check('foreign.request', { state: 'absent', id: bedParityIds.request });
      call('foreignWithdraw', 'jet', 'withdraw'); break;
    case 'hubBedWaitlistNonmanager':
      call('foreignReview', 'jet', 'review', { expectError: 'unavailable' });
      call('foreignPromote', 'jet', 'promote'); break;
    case 'hubBedWaitlistWithdrawReplay':
      call('again', owner, 'join'); check('again', 'joined', 'same');
      call('changedJoin', owner, 'join', { changedNotes: true, expectError: 'conflict' });
      call('removed', owner, 'withdraw'); check('removed.outcome', 'withdrawn'); check('removed.requestVersion', 2);
      check('removed', receiptKeys, 'keys'); call('lookup', owner, 'operation'); check('lookup', 'removed', 'same');
      call('again', owner, 'withdraw'); check('again', 'removed', 'same');
      call('terminal', owner, 'join'); check('terminal.state', 'withdrawn'); check('terminal', terminalKeys, 'keys');
      call('changedAction', owner, 'withdraw', { version: 2 }); break;
    case 'hubBedWaitlistPromotionReplay':
      beds(2); call('promoted', manager, 'promote'); check('promoted.outcome', 'promoted');
      check('promoted', receiptKeys, 'keys'); check('promoted.requestVersion', 2);
      change('withdrawBooking'); change('demoteManager');
      call('lostReview', manager, 'review', { expectError: 'unavailable' });
      call('lookup', manager, 'operation'); check('lookup', 'promoted', 'same');
      call('again', manager, 'promote'); check('again', 'promoted', 'same');
      call('foreignLookup', owner, 'operation'); check('foreignLookup', { state: 'absent', operationId: bedParityIds.operation });
      state(); check('current.registration.booking', null); check('current.registration.generation', 'promoted.registrationGeneration', 'different');
      check('current.request.state', 'promoted'); check('current.request.registrationGeneration', 'promoted.registrationGeneration', 'same'); break;
    case 'hubBedWaitlistBaselineChange':
      register(); closed('registration_changed'); check('current.registration.booking', 'start.registration.booking', 'same');
      check('current.registration.generation', 'start.registration.generation', 'different');
      call('staleJoin', owner, 'join', { nextRequest: true }); break;
    case 'hubBedWaitlistEventChange':
      change('schedule'); closed('event_changed'); check('current.eventGeneration', 'start.eventGeneration', 'different');
      call('staleJoin', owner, 'join', { nextRequest: true }); break;
    case 'hubBedWaitlistOldDeadline':
      change('elapseDay'); beds(1); closed('registrations_closed');
      call('terminal', owner, 'join'); check('terminal', 'current.request', 'same');
      call('newJoin', owner, 'join', { nextRequest: true }); check('newJoin.state', 'waiting'); break;
    case 'hubBedWaitlistRecheck':
      counts(1, 0, 0); call('noRoom', manager, 'promote'); check('noRoom.outcome', 'capacity_unavailable');
      check('noRoom.requestVersion', 1); check('noRoom.registrationGeneration', null); beds(2); state();
      check('current.eventGeneration', 'start.eventGeneration', 'same'); check('current.request', 'joined', 'same');
      call('again', manager, 'promote'); check('again', 'noRoom', 'same'); counts(1, 0, 0);
      call('newDecision', manager, 'promote', { nextOperation: true }); check('newDecision.outcome', 'promoted');
      state(); check('current.request.state', 'promoted'); check('current.registration.booking', { staying: 'group', ...bedParityParty });
      counts(1, 1, 2); break;
    case 'hubBedWaitlistTargetLoss':
      change('suspendOwner'); closed('ineligible'); check('current.registration', null); check('current.capacity', null);
      check('current.eventGeneration', null); call('terminal', owner, 'join'); check('terminal', 'current.request', 'same');
      review(); check('page.items', []); call('lostTarget', manager, 'promote'); break;
    default: throw Error('Unknown bed waitlist parity case ' + c.action);
  }
  return steps;
}

function observed(results: Map<string, unknown>, path: string): unknown {
  const [name, ...fields] = path.split('.');
  assert.ok(results.has(name), 'Missing observation ' + name);
  let value = results.get(name);
  for (const field of fields) {
    assert.ok(value !== null && typeof value === 'object' && Object.hasOwn(value, field), 'Missing field ' + path);
    value = (value as Record<string, unknown>)[field];
  }
  return value;
}

export async function hubBedWaitlistAnswer(c: ParityCase, fixture: { today: string }): Promise<string | null> {
  let today = fixture.today;
  const now = () => today + 'T01:00:00.000Z'; // Midday in Melbourne, away from the closing boundary.
  const owner = String(c.owner ?? 'crank'), ownerId = members[owner], managerId = members.torque;
  const source = buildDemoData(new Date(now()));
  let data: ClubData = { ...source,
    rides: source.rides.map(r => r.id === ride ? { ...r, category: 'west' } : r),
    rideHubs: source.rideHubs!.map(h => h.rideId === ride ? { ...h, membersOnly: !!c.membersOnly,
      beds: c.beds === null ? null : Number(c.beds ?? 1), closesOn: c.closingToday ? today : null } : h),
    hubRegistrations: source.hubRegistrations!.filter(r => r.rideId !== ride),
    members: source.members.map(m => m.id === ownerId && c.status ? { ...m, status: c.status as MemberStatus } : m),
  };
  const publish = (next: ClubData) => { data = next; store.sourceChanged(); };
  const commit = (next: ClubData, rideId: string, memberId: string) => {
    store.registrationChanged(rideId, memberId); publish(next);
  };
  const store = createHubBedWaitlistDemoStore({ read: () => data, commit, now, newId: randomUUID,
    sha256: async value => createHash('sha256').update(value).digest('hex') });
  const context = (id: string) => ({ data, me: data.members.find(m => m.id === id)!, today, now: now() });
  const results = new Map<string, unknown>();
  async function run(step: BedParityStep) {
    if (step.type === 'check') {
      const actual = observed(results, step.path);
      if (step.match === 'keys') assert.deepEqual(Object.keys(actual as object).sort(), [...step.value as string[]].sort(), step.path);
      else if (step.match === 'different') assert.notDeepEqual(actual, observed(results, String(step.value)), step.path);
      else assert.deepEqual(actual, step.match === 'same' ? observed(results, String(step.value)) : step.value, step.path);
      return;
    }
    if (step.type === 'register') {
      commit(registerHub(context(ownerId), ride, { staying: step.staying, ...bedParityBooking }), ride, ownerId); return;
    }
    if (step.type === 'beds') {
      publish(saveHub(context(managerId), ride, { membersOnly: !!c.membersOnly, closesOn: null, beds: step.beds, accommodation: '', notes: '' })); return;
    }
    if (step.type === 'change') {
      switch (step.change) {
        case 'withdrawBooking': commit(withdrawHub(context(ownerId), ride), ride, ownerId); return;
        case 'suspendOwner': publish({ ...data, members: data.members.map(m => m.id === ownerId ? { ...m, approval: 'suspended' } : m) }); return;
        case 'demoteManager': publish({ ...data, positions: data.positions.filter(p => p.memberId !== managerId) }); return;
        case 'schedule': publish({ ...data, rides: data.rides.map(r => r.id === ride ? { ...r, allDay: !r.allDay } : r) }); return;
        case 'elapseDay': today = addDays(today, 1); return;
      }
    }
    const api = store.forActor(members[step.actor], () => true);
    const method = step.method;
    const { nextRequest, nextOperation, changedNotes, version } = step.options;
    const requestId = nextRequest ? bedParityIds.nextRequest : bedParityIds.request;
    const operationId = nextOperation ? bedParityIds.nextOperation : bedParityIds.operation;
    const action = { operationId, requestId, expectedVersion: version ?? 1 };
    async function call() {
      switch (method) {
        case 'state': return api.state(ride, requestId);
        case 'join': {
          const initial = results.get('start') as HubBedWaitlistOwn;
          return api.join(ride, { requestId, expectedEvent: initial.eventGeneration!, expectedRegistration: initial.registration!.generation,
            ...bedParityParty, shareWith: ' ' + bedParityParty.shareWith + ' ', notes: changedNotes ? 'Different' : ' ' + bedParityParty.notes + ' ', consent: true });
        }
        case 'review': return api.review(ride);
        case 'operation': return api.operation(ride, operationId);
        case 'withdraw': return api.withdraw(ride, action);
        case 'promote': return api.promote(ride, action);
        case 'counts': {
          const counts = hubCounts(ride, data); return [counts.riders, counts.pillions, groupBedsTaken(ride, data)];
        }
      }
    }
    if (step.options.expectError) await assert.rejects(call, { code: step.options.expectError }, step.name);
    else results.set(step.name, await call());
  }
  const steps = bedParitySteps(c);
  for (const [index, step] of steps.entries()) {
    try { await run(step); }
    catch (e) {
      if (index === steps.length - 1 && step.type === 'call' && e instanceof HubBedWaitlistError)
        return 'HUB_WAITLIST_' + e.code.toUpperCase();
      throw e;
    }
  }
  return null;
}
