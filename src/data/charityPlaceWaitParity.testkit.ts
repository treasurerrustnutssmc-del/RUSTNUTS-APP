import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, readAdmissionContextResult, readCharityWaitReceipt,
  readDecision, readGuestWaitState, readOwnResult, readWaitQueue, type AdmissionContextResult, type CharityWaitIntent,
  type CharityWaitMode, type ManagerResult,
} from '../domain/charityPlaceWait';
import { charityCounts, placesLeft, websiteCounts } from '../domain/charity';
import { club, member, ride } from '../domain/stage4.testkit';
import { answersClose, melbourneDate } from '../domain/rides';
import { removeWebsiteSignup, saveCharity, signUpCharity, withdrawCharity } from './charityActions';
import { createDemoGuestPassSource } from './demoGuestPassSource';
import { createDemoGuestPass } from './guestEventPassDemo';
import { saveRide } from './rideActions';
import { callRide } from './planningActions';
import type { ParityCase } from './parityFixture.testkit';

// Explicit December fixture dates keep AEDT boundaries independent of the machine timezone.
export const dates = { now: '2096-11-30T00:00:00.000Z', start: '2096-12-01T05:00:00.000Z',
  midnight: '2096-12-01T13:00:00.000Z', expiry: '2096-12-08T13:00:00.000Z', later: '2096-12-20T05:00:00.000Z' };
export const uuid = (n: number) => 'ee040000-0000-4000-8000-' + String(n).padStart(12, '0');
export const rideId = uuid(1);
export const owner = 10, manager = 11, occupant = 12, stranger = 13, guest = 14;
export const charityParityManagerRole = 'ride_committee';
export const req = (n: number) => uuid(1000 + n);
export const op = (n: number) => uuid(2000 + n);
export const party = { riding: true, pillion: true, guests: 0, guestNames: 'Synthetic companion', job: null, notes: 'Private parity note' };
export const solo = { ...party, pillion: false };
export const helper = { ...solo, riding: false, job: 'Marshal' };
export const partyFor = (actor: number, mode: CharityWaitMode) => mode === 'helper' ? { riding: true as const, pillion: true, guests: 0 } :
  actor === guest ? { ...party, name: 'Parity guest', email: 'parity@example.invalid', phone: '0400000000' } : party;
export const guestForm = (isHelper: boolean) => ({ ...(isHelper ? helper : solo), name: 'Parity guest',
  email: isHelper ? 'parity@example.invalid' : 'occupant@example.invalid', phone: '0400000000' });
export const passDenied = 'This event pass is unavailable.';
type Method = 'setup' | 'signup' | 'book' | 'withdrawBooking' | 'removeWebsite' | 'save' | 'context' | 'join' | 'decision' |
  'own' | 'queue' | 'state' | 'legacy' | 'counts' | 'baseline' | 'notify' | 'revoke' | 'change' |
  'meetup' | 'photo' | 'buddy' | 'publication' | 'clock' | 'deadline' | 'ageBooking' | 'link' | 'sweep' | 'check';
export type Step = { method: Method; name: string; actor: number; mode: CharityWaitMode; n: number; operation: number;
  context: string; arg?: string; value?: unknown; error?: string | readonly string[]; afterWait?: string; afterRoster?: string };
type Opt = Partial<Omit<Step, 'method' | 'name'>>;
export function charitySteps(c: ParityCase): Step[] {
  const journey = String(c.action).replace(/^charityPlaceWait/, '');
  const steps: Step[] = [];
  const add = (method: Method, name = method as string, opt: Opt = {}) => {
    steps.push({ method, name, actor: owner, mode: 'new', n: 1, operation: 1, context: 'context', ...opt });
  };
  const check = (path: string, value: unknown, arg = 'equals') => add('check', path, { value, arg });
  const same = (path: string, other: string) => check(path, other, 'same');
  const signup = (actor: number, mode: CharityWaitMode = 'new') => add('signup', 'signed', { actor, mode });
  const start = (actor: number, mode: CharityWaitMode = 'new', n = 1) => {
    add('context', 'context', { actor, mode }); add('join', 'joined', { actor, mode, n });
  };
  const queue = (name: string, n = 1, opt: Opt = {}) => add('queue', name, { actor: manager, n, ...opt });
  const decision = (name: string, operation: number, actor = manager, arg = 'promote', n = 1) => add('decision', name, { actor, operation, arg, n });
  const counts = (memberBikes: number, guestBikes: number) => {
    add('counts'); check('counts', [memberBikes, guestBikes, memberBikes + guestBikes]);
  };
  const change = (arg: string, actor = owner) => add('change', 'changed', { arg, actor });
  const save = (places: number) => add('save', 'saved', { value: places, actor: manager });
  const terminal = (path: string, state: string) => {
    check(path + '.state', state); check(path + '.places', null); check(path + '.job', null); check(path + '.version', 2);
  };
  add('setup', 'setup', { arg: journey });
  switch (journey) {
    case 'MixedGuest':
    case 'MemberOn':
    case 'MemberOff': {
      const actor = journey === 'MixedGuest' ? guest : owner;
      save(3); signup(occupant); add('book'); counts(1, 1);
      if (actor === guest) start(stranger, 'new', 0);
      const target = actor === guest ? 'waiting.items.1' : 'waiting.items.0';
      start(actor); queue('waiting'); check(target + '.request.id', req(1)); check(target + '.request.places', 2); check(target + '.source', actor === guest ? 'guest' : 'member');
      check(target + '.canPromote', false); check('waiting.check.state', 'absent'); check('waiting.confirmed', 2, 'length');
      counts(1, 1); decision('full', 1); check('full.outcome', 'full');
      add('removeWebsite', 'removed', { actor: manager, arg: 'occupant' });
      decision('replayFull', 1); same('replayFull', 'full'); counts(1, 0);
      queue('fits'); check('fits.items.0.canPromote', true);
      decision('booked', 2); check('booked.outcome', 'promoted'); counts(actor === guest ? 1 : 3, actor === guest ? 2 : 0);
      queue('present'); check('present.check', { state: 'present', party: { riding: true, pillion: true, guests: 0, job: null } });
      check('present.items', actor === guest ? 1 : 0, 'length'); check('present.confirmed', 2, 'length');
      if (actor === guest) {
        check('present.items.0.request.id', req(0)); add('link'); same('link', 'present.confirmed.1.cursor.id');
        add('state'); terminal('state.wait', 'promoted'); check('state.kind', 'booking'); check('state.pass.booking.status', 'reserved');
        same('state.pass.reference', 'joined.reference');
        add('removeWebsite', 'removed', { actor: manager }); add('state', 'removedPass'); check('removedPass.pass.booking.status', 'removed');
        add('legacy'); check('legacy.booking.status', 'removed');
      } else {
        add('own'); terminal('own.wait', 'promoted'); same('own.booking', 'present.check.party');
        add('withdrawBooking');
      }
      queue('gone'); check('gone.check.state', 'absent'); check('gone.confirmed', 1, 'length');
      change('demote', manager); add('queue', 'denied', { actor: manager, error: CHARITY_WAIT_UNAVAILABLE });
      decision('replayPromotion', 2); same('replayPromotion', 'booked'); add('join', 'replayJoin', { actor }); same('replayJoin', 'joined');
      counts(1, 0); add('notify'); check('notify', journey === 'MemberOn' ? 1 : 0); break;
    }
    case 'MemberHelper':
    case 'GuestHelper': {
      const actor = journey === 'GuestHelper' ? guest : owner;
      if (actor === guest) { change('later'); add('book', 'original', { mode: 'helper' }); change('original'); }
      else signup(owner, 'helper');
      add('ageBooking', 'aged', { actor });
      add('baseline', 'before', { actor }); signup(occupant); start(actor, 'helper'); counts(1, 0);
      queue('page'); check('page.items.0.request.job', 'Marshal'); check('page.check.party', { riding: false, pillion: false, guests: 0, job: 'Marshal' });
      add('baseline', 'during', { actor }); same('during', 'before'); save(3); decision('booked', 1); check('booked.outcome', 'promoted');
      add('baseline', 'after', { actor }); same('after', 'before'); check('after.notes', helper.notes); check('after.names', helper.guestNames); check('after.job', helper.job);
      queue('afterPage'); check('afterPage.check.party', { riding: true, pillion: true, guests: 0, job: 'Marshal' });
      if (actor === guest) { add('state'); same('state.pass.reference', 'original.reference'); check('after.phone', guestForm(true).phone); check('after.email', guestForm(true).email); }
      counts(actor === guest ? 1 : 3, actor === guest ? 2 : 0);
      if (actor === guest) {
        add('removeWebsite', 'removed', { actor: manager }); add('clock', 'expired', { arg: 'horizon' }); add('sweep');
        add('state', 'history'); check('history.kind', 'booking'); check('history.pass.booking.status', 'removed'); check('history.wait', null);
        same('history.pass.reference', 'original.reference'); add('revoke'); add('legacy', 'revokedLegacy'); check('revokedLegacy', null);
      }
      break;
    }
    case 'Withdraw':
      start(owner); decision('withdrawn', 1, owner, 'withdraw'); check('withdrawn.outcome', 'withdrawn');
      add('own'); terminal('own.wait', 'withdrawn'); add('context', 'fresh'); add('join', 'newer', { n: 2, context: 'fresh' });
      add('join', 'replayJoin'); same('replayJoin', 'joined'); decision('replayWithdraw', 1, owner, 'withdraw'); same('replayWithdraw', 'withdrawn');
      add('own', 'now'); check('now.wait.id', req(2)); queue('page', 2); check('page.items', 1, 'length'); counts(0, 0); break;
    case 'GuestPrivacy':
      start(guest); add('state'); check('state.kind', 'waitingPass'); add('legacy'); check('legacy', null);
      add('state', 'otherPass', { arg: 'foreign' }); check('otherPass', null);
      add('publication'); add('meetup', 'refusedJoin', { value: true, error: passDenied }); add('meetup', 'refusedLeave', { value: false, error: passDenied });
      add('photo', 'refusedPhoto', { error: 'These guest photos are unavailable. Refresh and try again.' });
      add('buddy', 'refusedBuddy', { error: 'This introduction is unavailable.' });
      decision('withdrawn', 1, guest, 'withdraw'); check('withdrawn.outcome', 'withdrawn'); save(2);
      decision('again', 1, guest, 'withdraw'); same('again', 'withdrawn'); add('join', 'againJoin', { actor: guest }); same('againJoin', 'joined');
      add('state', 'terminal'); terminal('terminal.wait', 'withdrawn'); add('revoke'); add('state', 'revoked'); check('revoked', null);
      add('join', 'denied', { actor: guest, error: passDenied }); counts(0, 0); break;
    case 'MemberPrivacy':
      start(owner); add('own', 'other', { actor: stranger }); check('other', { booking: null, wait: null });
      add('queue', 'denied', { actor: stranger, error: CHARITY_WAIT_UNAVAILABLE });
      for (const state of ['pending', 'family']) {
        change(state, stranger); add('own', 'denied', { actor: stranger, error: CHARITY_WAIT_UNAVAILABLE });
        add('context', 'blocked', { actor: stranger }); check('blocked.context', null); change('eligible', stranger);
      }
      add('own'); check('own.wait.id', req(1)); queue('page'); check('page.items.0.request.id', req(1)); break;
    case 'Schedule': case 'Call': case 'Publication': case 'Replace': case 'Eligibility': case 'Slot': {
      const actor = journey === 'Publication' ? guest : owner;
      const mode = journey === 'Replace' ? 'helper' : 'new';
      if (mode === 'helper') signup(owner, 'helper');
      add('context', 'context', { actor, mode });
      if (journey === 'Schedule') { change('later'); change('original'); }
      if (journey === 'Call') { change('off'); change('on'); }
      if (journey === 'Publication') { change('unpublish'); change('publish'); }
      if (journey === 'Replace') signup(owner, 'helper');
      if (journey === 'Eligibility') { change('family'); change('eligible'); }
      if (journey === 'Slot') { signup(owner, 'helper'); add('withdrawBooking'); }
      add('join', 'refused', { actor, mode, error: CHARITY_WAIT_CHANGED });
      add('context', 'restored', { actor, mode }); same('restored.context.occurrence', 'context.context.occurrence');
      add('join', 'fresh', { actor, mode, context: 'restored' }); queue('page'); check('page.items.0.request.id', req(1)); break;
    }
    case 'Capacity':
      add('context'); save(2); add('join', 'fit', { error: CHARITY_WAIT_FITS }); counts(0, 0);
      save(1); add('join'); queue('page'); check('page.items.0.request.places', 2); break;
    case 'Offset':
      add('context'); add('join', 'joined', { arg: 'offset' }); change('offset'); add('own'); check('own.wait.state', 'waiting'); break;
    case 'Timed': case 'AllDay':
      start(owner); add('deadline', 'cutoff', { arg: journey }); check('cutoff', journey === 'Timed' ? dates.start : dates.midnight);
      add('clock', 'before', { arg: 'beforeCutoff' }); add('own', 'open'); check('open.wait.state', 'waiting');
      add('clock', 'edge', { arg: 'cutoff' }); add('own'); terminal('own.wait', 'closed'); check('own.wait.reason', 'closed'); counts(0, 0); break;
    case 'Horizon':
      start(owner); decision('withdrawn', 1, owner, 'withdraw'); change('later');
      add('clock', 'before', { arg: 'beforeHorizon' }); add('join', 'retry'); same('retry', 'joined');
      add('clock', 'edge', { arg: 'horizon' }); add('own'); check('own.wait', null);
      queue('expired'); check('expired.check.state', 'unavailable'); check('expired.items', []); check('expired.confirmed', []);
      // An expired retained row and an already collected row give different definite refusals.
      add('join', 'expiredReplay', { error: [CHARITY_WAIT_UNAVAILABLE, CHARITY_WAIT_CHANGED] });
      add('own', 'beforeSweep'); same('beforeSweep', 'own'); queue('beforeCleanup'); same('beforeCleanup', 'expired'); counts(0, 0);
      add('sweep'); add('join', 'refused', { error: CHARITY_WAIT_CHANGED });
      add('own', 'afterSweep'); same('afterSweep', 'own'); queue('afterCleanup'); same('afterCleanup', 'expired');
      add('notify'); check('notify', 0); counts(0, 0); break;
    case 'EarlierPass':
      add('book', 'original', { mode: 'helper' }); change('later'); start(guest, 'helper');
      add('state', 'valid'); check('valid.pass.booking.status', 'reserved');
      add('clock', 'edge', { arg: 'pass' }); add('state', 'expired'); check('expired', null); add('legacy'); check('legacy', null);
      add('join', 'refused', { actor: guest, mode: 'helper', error: passDenied }); queue('closed'); check('closed.items', []); counts(0, 0); break;
    case 'Pages':
      for (let n = 1; n <= 26; n++) { signup(100 + n, 'helper'); start(100 + n, 'helper', n); }
      queue('first', 26); check('first.items', 25, 'length'); check('first.confirmed', 25, 'length'); check('first.check.state', 'present');
      same('first.nextCursor.id', 'first.items.24.request.id'); same('first.nextCursor.joinedAt', 'first.items.24.request.joinedAt');
      same('first.nextConfirmedCursor', 'first.confirmed.24.cursor'); check('first.confirmed.24.cursor.id', uuid(125));
      queue('moreWait', 26, { afterWait: 'first' }); check('moreWait.items', 1, 'length'); check('moreWait.items.0.request.id', req(26));
      same('moreWait.confirmed', 'first.confirmed'); check('moreWait.nextCursor', null);
      queue('moreRoster', 26, { afterRoster: 'first' }); same('moreRoster.items', 'first.items'); check('moreRoster.confirmed', 1, 'length');
      check('moreRoster.confirmed.0.cursor.id', uuid(126)); check('moreRoster.nextConfirmedCursor', null);
      add('withdrawBooking', 'gone', { actor: 126 }); queue('fresh', 26); check('fresh.check.state', 'absent'); check('fresh.nextCursor', null); break;
    default: throw Error('Unknown charity waitlist journey ' + c.action);
  }
  return steps;
}

export function observed(values: Map<string, unknown>, path: string): unknown {
  const [name, ...fields] = path.split('.');
  assert.ok(values.has(name), 'Missing observation ' + path);
  let value = values.get(name);
  for (const field of fields) {
    assert.ok(value && typeof value === 'object' && Object.hasOwn(value, field), 'Missing field ' + path);
    value = (value as Record<string, unknown>)[field];
  }
  return value;
}

/** Strict wire contracts also run on JSON returned by the real PostgreSQL process. */
export function validateWire(step: Step, raw: unknown, values: Map<string, unknown>, now = dates.now) {
  const { method, actor, mode } = step;
  let value: unknown = raw;
  if (method === 'context') value = readAdmissionContextResult(raw, mode);
  if (method === 'own') value = readOwnResult(raw);
  if (method === 'decision') value = readDecision(raw, { requestId: req(step.n), operationId: op(step.operation), kind: step.arg as 'promote' | 'withdraw' });
  if (method === 'state') value = readGuestWaitState(raw, rideId, Date.parse(now));
  if (method === 'queue') value = readWaitQueue(raw, {
    cursor: step.afterWait ? (values.get(step.afterWait) as ManagerResult).nextCursor : null,
    confirmedCursor: step.afterRoster ? (values.get(step.afterRoster) as ManagerResult).nextConfirmedCursor : null, check: req(step.n),
  });
  if (method === 'book' || (method === 'join' && actor === guest)) value = readCharityWaitReceipt(raw, rideId);
  if (method === 'join' && actor !== guest) assert.deepEqual(raw, { requestId: req(step.n) });
  assert.notEqual(value, undefined, 'Invalid wire result for ' + method + ' ' + step.name);
  values.set(step.name, value);
}

export function charityDemoFixture(c: ParityCase) {
  const journey = String(c.action).slice('charityPlaceWait'.length);
  let now = dates.now;
  const ids = [owner, manager, occupant, stranger, ...Array.from({ length: journey === 'Pages' ? 26 : 0 }, (_, i) => i + 101)];
  const source = createDemoGuestPassSource(club({ members: ids.map(i => member(uuid(i))), positions: [{
    id: uuid(2), memberId: uuid(manager), chapterId: 'west', role: charityParityManagerRole, startedOn: '2025-01-01', endedOn: null,
  }], rides: [ride(rideId, { title: 'Parity charity', startsAt: dates.start, allDay: journey === 'AllDay', source: 'app' })],
  charityRides: [{ rideId, cause: 'Parity charity', about: '', closesOn: null, places: 1, website: true,
    jobs: ['Marshal'], updatedBy: uuid(manager), updatedAt: now }] }));
  const ctx = (actor: number) => ({ data: source.read(), me: source.read().members.find(m => m.id === uuid(actor))!, now, today: melbourneDate(now) });
  const offer = { id: uuid(60), hostId: uuid(occupant), place: 'Synthetic meeting', departsAt: '2096-12-01T03:00:00.000Z', guests: [], cancelledAt: null };
  const service = createDemoGuestPass({ data: source.read, now: () => now, hash: async text => createHash('sha256').update(text).digest('hex'),
    offers: async () => [offer], waitPorts: { newId: randomUUID, commit: source.publish,
      rideChangesFor: id => id === uuid(owner) ? journey !== 'MemberOff' : journey === 'MemberOff' } });
  source.subscribe(service.sourceChanged);
  const proof = { rideId, token: 'a'.repeat(64) };
  const credential = (token: string, id: number) => ({ version: 1 as const, rideId, token, requestId: uuid(id), payloadFingerprint: 'f'.repeat(64) });
  const values = new Map<string, unknown>();
  const save = (places: number, website: boolean) => source.publish(saveCharity(ctx(manager), rideId, { ...source.read().charityRides![0], places, website }));
  const checked = (s: Step) => {
    const actual = observed(values, s.name);
    if (s.arg === 'length') { assert.ok(Array.isArray(actual), s.name); assert.equal(actual.length, s.value, s.name); }
    else assert.deepEqual(actual, s.arg === 'same' ? observed(values, String(s.value)) : s.value, s.name);
  };
  let bookedSelection = '';
  async function call(s: Step): Promise<unknown> {
    const { actor, method, arg, mode, n } = s, id = uuid(actor), data = source.read(), r = data.rides[0], c0 = data.charityRides![0];
    switch (method) {
      case 'setup': return true;
      case 'signup': source.publish(signUpCharity(ctx(actor), rideId, mode === 'helper' ? helper : solo)); return true;
      case 'book': return service.book(credential(mode === 'helper' ? proof.token : 'b'.repeat(64), 51), guestForm(mode === 'helper'));
      case 'withdrawBooking': source.publish(withdrawCharity(ctx(actor), rideId)); return true;
      case 'removeWebsite': {
        const row = data.websiteSignups!.find(row => row.email === (arg === 'occupant' ? guestForm(false).email : guestForm(true).email));
        assert.ok(row); source.publish(removeWebsiteSignup(ctx(manager), row.id)); return true;
      }
      case 'save': save(Number(s.value), c0.website); return true;
      case 'context': return actor === guest ? service.context(proof, mode) : service.memberWait.context(id, rideId, mode);
      case 'join': {
        const context = (values.get(s.context) as AdmissionContextResult).context;
        assert.ok(context);
        const occurrence = arg === 'offset' ? { ...context.occurrence, startsAt: '2096-12-01T16:00:00+11:00' } : context.occurrence;
        const intent = { mode, party: partyFor(actor, mode), occurrence, contextToken: context.contextToken, consent: true } as CharityWaitIntent;
        return actor === guest ? service.wait(proof, req(n), intent as CharityWaitIntent<'guest'>) :
          service.memberWait.join(id, rideId, req(n), intent as CharityWaitIntent<'member'>);
      }
      case 'decision': return actor === guest ? service.withdrawWait(proof, req(n), 1, op(s.operation)) :
        service.memberWait.decide(id, rideId, arg as 'withdraw' | 'promote', req(n), 1, op(s.operation));
      case 'own': return service.memberWait.mine(id, rideId);
      case 'queue': return service.memberWait.queue(id, rideId, s.afterWait ? (values.get(s.afterWait) as ManagerResult).nextCursor : null,
        s.afterRoster ? (values.get(s.afterRoster) as ManagerResult).nextConfirmedCursor : null, req(n));
      case 'legacy': return service.state(proof);
      case 'state': return service.stateV2(arg === 'foreign' ? { ...proof, token: 'd'.repeat(64) } : proof);
      case 'counts': return [charityCounts(rideId, data).people, websiteCounts(rideId, data).people, c0.places! - placesLeft(rideId, data)!];
      case 'notify': return Number(service.notificationEligible(req(n)));
      case 'sweep': service.sourceChanged(); return true;
      case 'ageBooking': now = '2096-11-30T06:00:00.000Z'; return true;
      case 'link': return data.websiteSignups?.find(row => row.email === guestForm(true).email)?.id ?? null;
      case 'baseline': {
        if (actor === guest) {
          const row = data.websiteSignups![0];
          return { id: row.id, time: row.createdAt, name: row.name, email: row.email, phone: row.phone, names: row.guestNames, notes: row.notes, job: row.job };
        }
        const row = data.charitySignups!.find(row => row.memberId === id)!;
        return { id: row.memberId, time: row.signedAt, names: row.guestNames, notes: row.notes, job: row.job };
      }
      case 'revoke': await service.revoke(ctx(manager).me, rideId, observed(values, 'joined.reference') as string); return true;
      case 'publication': {
        const host = ctx(occupant).me, mgr = ctx(manager).me;
        await service.propose(host, rideId, offer, uuid(61), 'Synthetic host', '');
        const segment = (marker: number, bytes: number[]) => [255, marker, 0, bytes.length + 2, ...bytes];
        const jpeg = new Uint8Array([255, 216, ...segment(0xc0, [8, 0, 60, 0, 80, 1, 1, 17, 0]),
          ...segment(0xdb, [0, ...Array(64).fill(1)]), ...segment(0xc4, [0, 1, ...Array(15).fill(0), 0]),
          ...segment(0xda, [1, 1, 0, 0, 63, 0]), 1, 255, 217]);
        await service.recognition.prepare(host, uuid(61), uuid(62), 'portrait', jpeg);
        await service.recognition.prepare(host, uuid(61), uuid(63), 'bike', jpeg);
        await service.recognition.propose(host, uuid(61), uuid(64), uuid(62), uuid(63), 'Synthetic bike', true);
        await service.recognition.approve(mgr, uuid(61), uuid(64));
        const control = credential('c'.repeat(64), 52);
        await service.book(control, { ...guestForm(true), email: 'control@example.invalid' });
        await service.join(control, uuid(61), true, 'Control', 1);
        bookedSelection = (await service.state(control))!.buddy!.selection!;
        assert.ok(await service.photo(control, uuid(61), uuid(64), uuid(62)));
        await service.buddy.request(control, { publication: uuid(61), selection: bookedSelection, request: uuid(65), consent: true });
        return true;
      }
      case 'meetup': return service.join(proof, uuid(61), !!s.value, 'Waiter', 1);
      case 'photo': return service.photo(proof, uuid(61), uuid(64), uuid(62));
      case 'buddy': return service.buddy.request(proof, { publication: uuid(61), selection: bookedSelection, request: uuid(66), consent: true });
      case 'deadline': return new Date(answersClose(r)).toISOString();
      case 'clock': {
        const edge = arg?.toLowerCase().includes('cutoff') ? (r.allDay ? dates.midnight : dates.start) : dates.expiry;
        now = new Date(Date.parse(edge) - (arg?.startsWith('before') ? 1 : 0)).toISOString();
        service.sourceChanged(); return true;
      }
      case 'change':
        switch (arg) {
          case 'off': case 'on': source.publish(callRide(ctx(manager), rideId, arg, 'Synthetic reason', null)); break;
          case 'unpublish': case 'publish': save(c0.places!, arg === 'publish'); break;
          case 'later': case 'original': {
            const changed = saveRide(ctx(manager), { ...r, startsAt: arg === 'later' ? dates.later : dates.start,
              location: r.location ?? '', notes: r.notes ?? '', website: true, category: 'west' }, rideId);
            source.publish(changed.data); break;
          }
          case 'offset': source.publish({ ...data, rides: [{ ...r, startsAt: '2096-12-01T16:00:00+11:00' }] }); break;
          case 'demote': source.publish({ ...data, positions: data.positions.filter(p => p.memberId !== id) }); break;
          case 'pending': case 'family': case 'eligible': source.publish({ ...data, members: data.members.map(m => m.id === id ?
            { ...m, approval: arg === 'pending' ? 'pending' : 'approved', status: arg === 'family' ? 'family' : 'full' } : m) }); break;
          default: throw Error('Unknown source change ' + arg);
        }
        return true;
      case 'check': checked(s); return true;
    }
  }
  return async (s: Step) => {
    if (s.error) {
      const expected = typeof s.error === 'string' ? [s.error] : s.error;
      await assert.rejects(() => call(s), (error: Error) => {
        assert.ok(expected.includes(error.message), s.method + ' refused with ' + error.message);
        return true;
      });
      return;
    }
    const result = await call(s);
    if (s.method !== 'check') validateWire(s, result, values, now);
  };
}

export async function charityPlaceWaitAnswer(c: ParityCase) {
  const run = charityDemoFixture(c);
  for (const step of charitySteps(c)) await run(step);
  return null;
}
