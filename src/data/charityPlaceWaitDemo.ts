import { isApprovedMember } from '../domain/access';
import { settleActing } from '../domain/acting';
import { charityFor, cleanJob, mySignup, placesLeft, runsCharity, signupsClosed } from '../domain/charity';
import {
  applyHelperUpgrade, bikePlaces, CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, encodeCharityPlaceContext,
  helperOnly, readCharityWaitIntent, waitAdmissionProblem, type AdmissionContext, type BookedParty, type CharityWait,
  type CharityWaitCursor, type CharityWaitDecision, type CharityWaitIntent, type CharityWaitMode, type CharityWaitReason,
  type CharityWaitVersion, type ManagerResult, type OwnResult, type RosterCursor, type RosterRow
} from '../domain/charityPlaceWait';
import { guestPassExpiresAt, type GuestPassReceipt } from '../domain/guestEventPass';
import { melbourneDate } from '../domain/rides';
import type { ClubData } from '../domain/types';
import { ALREADY_SIGNED_UP, cleanWebsiteSignup, TOO_MANY_SIGNUPS, type WebsiteSignupInput } from '../domain/websiteSignups';
import { bookGuestPlace, signUpCharity } from './charityActions';
import { NotAllowedError } from './clubContext';
import { GuestPassRefusal } from './guestEventPassApi';

export type DemoWaitPass = {
  requestId: string; tokenHash: string; payloadHash: string; receipt: GuestPassReceipt;
  signupId: string | null; revoked: boolean; everBooked: boolean; origin: 'book' | 'wait'
};
export type DemoWaitPorts = { newId(): string; commit(next: ClubData): void; rideChangesFor(id: string): boolean };
type Ports = DemoWaitPorts & { data(): ClubData; now(): string; hash(value: string): Promise<string> };
type Principal = { member: string; hash?: never } | { member?: never; hash: string };
type Row = {
  ride: string; member?: string; passId?: string; fingerprint: string; receipt?: GuestPassReceipt; horizon: number;
  wait: CharityWait; proposal?: CharityWaitIntent['party']; address?: string
};
type Operation = { actor: string; kind: 'withdraw' | 'promote'; version: CharityWaitVersion; decision: CharityWaitDecision; notify: boolean };
const refuse = (message = CHARITY_WAIT_UNAVAILABLE): never => { throw new GuestPassRefusal(message); };
const normalized = (s: string) => s.trim().toLowerCase();
const partyOf = ({ riding, pillion, guests, job }: BookedParty): BookedParty => ({ riding, pillion, guests, job });
const slotKey = (ride: string, owner: string) => JSON.stringify([ride, owner]);
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const waitOrder = (a: CharityWaitCursor, b: CharityWaitCursor) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt) || order(a.id, b.id);
const rosterOrder = (a: RosterCursor, b: RosterCursor) => a.source === b.source ? order(a.id, b.id) : a.source === 'member' ? -1 : 1;

// Date.parse keeps milliseconds; the canonical PostgreSQL timestamps also carry microseconds.
function sameInstant(left: string | null, right: string | null): boolean {
  if (left === right) return true;
  if (left === null || right === null || Date.parse(left) !== Date.parse(right)) return false;
  const remainder = (value: string) => (value.match(/\.(\d+)/)?.[1] ?? '').slice(3).replace(/0+$/, '');
  return remainder(left) === remainder(right);
}

/** One private authority alongside the canonical pass registry and the unfiltered, accepted club source. */
export function createCharityPlaceWaitDemo(ports: Ports, passes: Map<string, DemoWaitPass>) {
  const rows = new Map<string, Row>(), operations = new Map<string, Operation>();
  const events = new Map<string, { common: string; publication: string }>(), members = new Map<string, string>();
  const slots = new Map<string, string>(), passMarkers = new Map<string, string>();
  const promotedSignups = new Set<string>();
  let intake: { digest: string; time: number }[] = [];
  let previous: ClubData | undefined;
  const data = ports.data, now = ports.now, time = () => Date.parse(now()), today = () => melbourneDate(now());
  const member = (id?: string) => id && members.has(id) ? data().members.find(m => m.id === id) ?? null : null;
  const currentPass = (p: DemoWaitPass | undefined, ride: string) => !!p && !p.revoked && p.receipt.rideId === ride && Date.parse(p.receipt.expiresAt) > time();
  const passFor = (p: Principal) => p.hash ? [...passes.values()].find(pass => pass.tokenHash === p.hash) : undefined;
  const booking = (p?: DemoWaitPass) => data().websiteSignups?.find(s => s.id === p?.signupId && s.rideId === p?.receipt.rideId) ?? null;
  const active = (row: Row) => row.wait.state === 'waiting';
  function rotateOwner(row: Row, nonce: string) {
    if (row.member && members.has(row.member) && events.has(row.ride)) slots.set(slotKey(row.ride, row.member), nonce);
    if (row.passId && passes.has(row.passId)) passMarkers.set(row.passId, nonce);
  }
  function finish(row: Row, state: 'promoted' | 'withdrawn' | 'closed', reason: CharityWaitReason = 'closed') {
    if (!active(row)) return;
    const nonce = ports.newId();
    const { id, joinedAt, mode } = row.wait;
    const base = { id, joinedAt, mode, version: 2 as const, places: null, job: null };
    row.wait = state === 'closed' ? { ...base, state, reason } : { ...base, state, reason: null };
    delete row.proposal;
    delete row.address;
    rotateOwner(row, nonce);
  }
  function drop(id: string) {
    rows.delete(id);
    for (const [key, o] of operations) if (o.decision.requestId === id) operations.delete(key);
  }
  function accountErased(id: string) {
    for (const [key, row] of rows) if (row.member === id) drop(key);
    for (const [key, op] of operations) if (op.actor === 'member:' + id) operations.delete(key);
    members.delete(id);
    for (const key of slots.keys()) if (JSON.parse(key)[1] === id) slots.delete(key);
  }
  function passChanged(id: string, reason: CharityWaitReason = 'pass_unavailable') {
    passMarkers.set(id, ports.newId());
    for (const row of rows.values()) if (row.passId === id) finish(row, 'closed', reason);
  }
  function sourceChanged() {
    const d = data(), old = previous;
    previous = d;
    if (d !== old) {
      for (const m of d.members) {
        const prior = old?.members.find(v => v.id === m.id);
        if (!prior || isApprovedMember(prior) !== isApprovedMember(m)) {
          members.set(m.id, ports.newId());
          for (const row of rows.values()) if (row.member === m.id) finish(row, 'closed', 'ineligible');
        }
      }
      for (const m of old?.members ?? []) if (!d.members.some(v => v.id === m.id)) accountErased(m.id);
      for (const c of d.charityRides ?? []) {
        const ride = d.rides.find(r => r.id === c.rideId);
        if (!ride) continue;
        const r0 = old?.rides.find(r => r.id === ride.id), c0 = old && charityFor(ride.id, old);
        const markers = events.get(ride.id);
        if (!r0 || !c0 || !markers) {
          events.set(ride.id, { common: ports.newId(), publication: ports.newId() });
          continue;
        }
        const call = (v: ClubData) => v.rideCalls?.find(s => s.rideId === ride.id)?.state ?? 'on';
        const occurrence = !sameInstant(r0.startsAt, ride.startsAt) || !sameInstant(r0.endsAt, ride.endsAt) || r0.allDay !== ride.allDay ||
          r0.location !== ride.location || !!r0.cancelledAt !== !!ride.cancelledAt || c.cause !== c0.cause || call(old!) !== call(d);
        const jobs = JSON.stringify(c.jobs) !== JSON.stringify(c0.jobs);
        const publication = c.website !== c0.website || (r0.website || r0.source === 'feed') !== (ride.website || ride.source === 'feed');
        if (occurrence || jobs || c.closesOn !== c0.closesOn) markers.common = ports.newId();
        if (publication) markers.publication = ports.newId();
        for (const row of rows.values()) if (row.ride === ride.id && active(row)) {
          if (occurrence) finish(row, 'closed', 'event_changed');
          else if (publication && row.passId) finish(row, 'closed', 'unpublished');
          else if (jobs && row.wait.job && !c.jobs.includes(row.wait.job)) finish(row, 'closed', 'job_changed');
          else if (signupsClosed(r0, c0, now(), today())) finish(row, 'closed');
        }
      }
      for (const id of events.keys()) if (!d.rides.some(r => r.id === id) || !charityFor(id, d)) {
        events.delete(id);
        for (const key of slots.keys()) if (JSON.parse(key)[0] === id) slots.delete(key);
        for (const row of rows.values()) if (row.ride === id) {
          if (d.rides.some(r => r.id === id)) finish(row, 'closed'); else drop(row.wait.id);
        }
      }
      if (old?.charitySignups !== d.charitySignups) {
        const changed = new Set([...(old?.charitySignups ?? []), ...(d.charitySignups ?? [])]);
        for (const s of changed) if (!old?.charitySignups?.includes(s) || !d.charitySignups?.includes(s)) {
          if (members.has(s.memberId) && events.has(s.rideId)) slots.set(slotKey(s.rideId, s.memberId), ports.newId());
          for (const row of rows.values()) if (row.ride === s.rideId && row.member === s.memberId) finish(row, 'closed', 'signup_changed');
        }
      }
      if (old && old.websiteSignups !== d.websiteSignups) for (const s of old.websiteSignups ?? []) {
        if (d.websiteSignups?.includes(s)) continue;
        const removed = !d.websiteSignups?.some(v => v.id === s.id);
        if (removed) promotedSignups.delete(s.id);
        for (const pass of passes.values()) if (pass.signupId === s.id) {
          if (removed) pass.signupId = null;
          passChanged(pass.requestId, 'signup_changed');
        }
      }
    }
    for (const [id, row] of rows) {
      if (row.horizon <= time()) {
        drop(id);
        continue;
      }
      if (!active(row)) continue;
      const r = d.rides.find(r => r.id === row.ride), c = charityFor(row.ride, d);
      if (!r || !c || signupsClosed(r, c, now(), today())) finish(row, 'closed');
      else if (row.passId && !currentPass(passes.get(row.passId), row.ride)) finish(row, 'closed', 'pass_unavailable');
    }
    for (const [id, p] of passes) if (!p.everBooked && Date.parse(p.receipt.expiresAt) <= time()) {
      passes.delete(id);
      passMarkers.delete(id);
    }
    intake = intake.filter(i => i.time > time() - 86_400_000);
  }

  function evidence(principal: Principal, rideId: string, mode: CharityWaitMode) {
    sourceChanged();
    const d = data(), r = d.rides.find(r => r.id === rideId), c = charityFor(rideId, d), e = events.get(rideId);
    if (!e || !r || !c || r.cancelledAt || signupsClosed(r, c, now(), today()) || d.rideCalls?.some(v => v.rideId === rideId && v.state !== 'on')) return null;
    const p = passFor(principal);
    if (principal.member ? !isApprovedMember(member(principal.member)) : (!c.website || !(r.source === 'feed' || r.website))) return null;
    const s = principal.member ? mySignup(rideId, principal.member, d) : booking(p);
    if (mode === 'helper' ? !helperOnly(s) || !c.jobs.includes(s!.job!) || (!principal.member && !currentPass(p, rideId)) :
      !!s || !!p) return null;
    if ([...rows.values()].some(q => q.ride === rideId && active(q) && (principal.member ? q.member === principal.member : p && q.passId === p.requestId))) return null;
    if (p && !passMarkers.has(p.requestId)) passMarkers.set(p.requestId, ports.newId());
    const material = encodeCharityPlaceContext({
      demo: true, audience: principal.member ? 'member' : 'guest', mode, ride: rideId,
      principal: (principal.member ?? principal.hash)!, event: e.common, publication: principal.member ? null : e.publication,
      eligibility: principal.member ? members.get(principal.member)! : null, signupSlot: principal.member ? slots.get(slotKey(rideId, principal.member)) ?? null : null,
      helperPass: p ? passMarkers.get(p.requestId)! : null
    });
    return { material, occurrence: { startsAt: r.startsAt, endsAt: r.endsAt, allDay: r.allDay, location: r.location, cause: c.cause }, job: s?.job ?? null };
  }
  async function context(principal: Principal, ride: string, mode: CharityWaitMode): Promise<{ context: AdmissionContext | null }> {
    const at = evidence(principal, ride, mode);
    if (!at) return { context: null };
    const token = await ports.hash(at.material);
    if (evidence(principal, ride, mode)?.material !== at.material) return { context: null };
    const base = { occurrence: at.occurrence, contextToken: token };
    return { context: mode === 'new' ? { ...base, mode, helperJob: null } : { ...base, mode, helperJob: at.job! } };
  }
  function checkIntake(ride: string, address: string, digest: string, exempt?: string | null) {
    const direct = data().websiteSignups ?? [];
    if (direct.some(s => s.rideId === ride && s.id !== exempt && normalized(s.email) === address) ||
      [...rows.values()].some(q => q.ride === ride && active(q) && q.address === address)) refuse(ALREADY_SIGNED_UP);
    const recent = direct.filter(s => !promotedSignups.has(s.id) && Date.parse(s.createdAt) > time() - 86_400_000);
    if (recent.filter(s => normalized(s.email) === address).length + intake.filter(i => i.digest === digest).length >= 5 ||
      recent.filter(s => Date.parse(s.createdAt) > time() - 3_600_000).length + intake.filter(i => i.time > time() - 3_600_000).length >= 30) refuse(TOO_MANY_SIGNUPS);
  }
  async function directBook(ride: string, input: WebsiteSignupInput, install?: (id: string) => void) {
    const address = normalized(input.email), digest = await ports.hash(address);
    sourceChanged();
    const signupId = ports.newId();
    let next: ClubData;
    try {
      next = bookGuestPlace({ data: data(), me: null, now: now(), today: today() }, ride, input, signupId,
        () => checkIntake(ride, address, digest));
    } catch (error) {
      if (error instanceof NotAllowedError) throw new GuestPassRefusal(error.message);
      throw error;
    }
    const id = next.websiteSignups!.at(-1)!.id;
    install?.(id);
    try { ports.commit(next); }
    catch (error) {
      // A subscriber may throw after publication, once the pass and booking already exist.
      if (error instanceof GuestPassRefusal) throw new Error('Couldn’t confirm the demo booking. Check your event pass before retrying.');
      throw error;
    }
    return id;
  }
  async function join(principal: Principal, ride: string, request: string, raw: CharityWaitIntent, guard?: () => void) {
    const intent = readCharityWaitIntent(raw, principal.member ? 'member' : 'guest') ?? refuse();
    const digest = await ports.hash(JSON.stringify(['charity-place-wait-v1', ride, principal.member ?? principal.hash, intent]));
    const purpose = await ports.hash('charity-place-wait-v1:' + request);
    guard?.();
    sourceChanged();
    let p = passFor(principal);
    if (p && !currentPass(p, ride)) refuse('This event pass is unavailable.');
    const old = rows.get(request);
    if (old) {
      if (old.fingerprint !== digest || old.ride !== ride || old.member !== principal.member || old.passId !== p?.requestId ||
        (p && !currentPass(p, ride)) || (principal.member && !member(principal.member))) refuse();
      return old.receipt ? { ...old.receipt } : { requestId: request };
    }
    if (passes.has(request)) refuse();
    const first = evidence(principal, ride, intent.mode);
    if (!first) return refuse(CHARITY_WAIT_CHANGED);
    const address = principal.member ? null : normalized(intent.mode === 'new' ? (intent.party as WebsiteSignupInput).email : booking(p)!.email);
    const [token, emailHash] = await Promise.all([ports.hash(first.material), address ? ports.hash(address) : null]);
    guard?.();
    if (evidence(principal, ride, intent.mode)?.material !== first.material || token !== intent.contextToken ||
      !sameInstant(first.occurrence.startsAt, intent.occurrence.startsAt) || !sameInstant(first.occurrence.endsAt, intent.occurrence.endsAt) ||
      first.occurrence.cause !== intent.occurrence.cause || first.occurrence.location !== intent.occurrence.location ||
      first.occurrence.allDay !== intent.occurrence.allDay) return refuse(CHARITY_WAIT_CHANGED);
    const d = data(), r = d.rides.find(r => r.id === ride)!, me = member(principal.member);
    const common = { ride: r, data: d, now: now(), today: today() };
    const problem = principal.member ? waitAdmissionProblem({ ...common, audience: 'member', member: me, ...intent }) :
      waitAdmissionProblem({ ...common, audience: 'guest', booking: booking(p), ...(intent as CharityWaitIntent<'guest'>) });
    if (problem && problem !== CHARITY_WAIT_FITS) refuse(problem);
    if (bikePlaces(intent.party) <= 0) refuse();
    if (address && emailHash) checkIntake(ride, address, emailHash, p?.signupId);
    if (problem) refuse(problem);
    const expiresAt = guestPassExpiresAt(r, now()) ?? refuse();
    const proposal = intent.mode === 'helper' ? intent.party : principal.member ? {
      ...intent.party,
      job: cleanJob(intent.party.job), guestNames: intent.party.guestNames.trim(), notes: intent.party.notes.trim()
    } : cleanWebsiteSignup(intent.party as WebsiteSignupInput);
    if (!principal.member && !p) {
      p = {
        requestId: request, receipt: { rideId: ride, reference: ports.newId(), expiresAt }, tokenHash: principal.hash!,
        payloadHash: purpose, signupId: null, everBooked: false, origin: 'wait', revoked: false
      };
    }
    const row: Row = {
      ride, member: principal.member, passId: p?.requestId, fingerprint: digest, receipt: p && { ...p.receipt },
      horizon: Date.parse(expiresAt), proposal, address: address ?? undefined, wait: {
        id: request, mode: intent.mode, joinedAt: now(),
        state: 'waiting', version: 1, places: bikePlaces(proposal), job: intent.mode === 'helper' ? first.job : cleanJob(intent.party.job), reason: null
      }
    };
    const nonce = ports.newId();
    if (p) passes.set(p.requestId, p);
    rows.set(request, row);
    rotateOwner(row, nonce);
    if (emailHash) intake.push({ digest: emailHash, time: time() });
    return row.receipt ? { ...row.receipt } : { requestId: request };
  }
  const rowsFor = (ride: string) => [...rows.values()].filter(q => q.ride === ride).sort((a, b) => waitOrder(a.wait, b.wait));
  function mine(id: string, ride: string): OwnResult {
    sourceChanged();
    if (!isApprovedMember(member(id)) || !data().rides.some(r => r.id === ride)) refuse();
    const s = mySignup(ride, id, data());
    return { booking: s ? partyOf(s) : null, wait: rowsFor(ride).filter(q => q.member === id).at(-1)?.wait ?? null };
  }
  function manager(id: string, ride: string) {
    const d = settleActing(data(), today()), r = d.rides.find(r => r.id === ride);
    return !!r && runsCharity(member(id), r, d);
  }
  function queue(id: string, ride: string, cursor: CharityWaitCursor | null = null, confirmedCursor: RosterCursor | null = null, check: string | null = null): ManagerResult {
    sourceChanged();
    if (!manager(id, ride)) refuse();
    const d = data(), left = placesLeft(ride, d);
    const label = (id: string) => member(id)?.roadName || member(id)?.fullName || 'Former member';
    const waiting = rowsFor(ride).flatMap(q => q.wait.state !== 'waiting' || (cursor && waitOrder(q.wait, cursor) <= 0) ? [] : [{
      request: { ...q.wait }, source: q.member ? 'member' as const : 'guest' as const,
      label: q.member ? label(q.member) : (booking(passes.get(q.passId!))?.name ?? (q.proposal as WebsiteSignupInput).name),
      canPromote: left === null || q.wait.places <= left
    }]);
    const roster: RosterRow[] = [
      ...(d.charitySignups ?? []).filter(s => s.rideId === ride && !s.withdrawnAt && member(s.memberId)).map(s => ({
        cursor: { source: 'member' as const, id: s.memberId }, label: label(s.memberId), party: partyOf(s)
      })),
      ...(d.websiteSignups ?? []).filter(s => s.rideId === ride).map(s => ({ cursor: { source: 'guest' as const, id: s.id }, label: s.name, party: partyOf(s) })),
    ].sort((a, b) => rosterOrder(a.cursor, b.cursor));
    const page = roster.filter(r => !confirmedCursor || rosterOrder(r.cursor, confirmedCursor) > 0);
    const target = check ? rows.get(check) : null;
    const targetBooking = target?.member ? mySignup(ride, target.member, d) : booking(passes.get(target?.passId ?? ''));
    return {
      items: waiting.slice(0, 25), nextCursor: waiting.length > 25 ? { id: waiting[24].request.id, joinedAt: waiting[24].request.joinedAt } : null,
      confirmed: page.slice(0, 25), nextConfirmedCursor: page.length > 25 ? page[24].cursor : null,
      check: !check ? { state: 'notRequested' } : target?.ride !== ride ? { state: 'unavailable' } : targetBooking ?
        { state: 'present', party: partyOf(targetBooking) } : { state: 'absent' }
    };
  }
  function decide(principal: Principal, ride: string, kind: Operation['kind'], request: string, version: CharityWaitVersion, operation: string) {
    sourceChanged();
    const row = rows.get(request), p = passFor(principal), actor = principal.member ? 'member:' + principal.member : 'guest:' + principal.hash;
    if (principal.hash && (!currentPass(p, ride) || row?.passId !== p?.requestId)) refuse('This event pass is unavailable.');
    if (!row || row.ride !== ride || (principal.member ? !member(principal.member) : !currentPass(p, ride) || p?.requestId !== row.passId) ||
      (kind === 'withdraw' && row.member !== principal.member)) return refuse();
    const old = operations.get(operation);
    if (old) {
      if (old.actor !== actor || old.kind !== kind || old.version !== version || old.decision.requestId !== request) refuse();
      return { ...old.decision };
    }
    if ((principal.member && !isApprovedMember(member(principal.member))) || (kind === 'promote' && (!principal.member || !manager(principal.member, ride)))) refuse();
    let outcome: CharityWaitDecision['outcome'] = 'changed', next: ClubData | undefined, signupId: string | undefined;
    let notify = false;
    if (row.wait.state === 'waiting' && version === 1) {
      const left = placesLeft(ride, data());
      if (kind === 'withdraw') outcome = 'withdrawn';
      else if (left !== null && row.wait.places > left) outcome = 'full';
      else {
        const d = data(), at = now(), current = { data: d, now: at, today: today(), me: member(row.member) };
        const proposal = row.proposal!;
        if (row.wait.mode === 'helper' && !('job' in proposal)) {
          if (row.member) next = { ...d, charitySignups: d.charitySignups!.map(s => s.rideId === ride && s.memberId === row.member ? applyHelperUpgrade(s, proposal) : s) };
          else next = { ...d, websiteSignups: d.websiteSignups!.map(s => s.id === passes.get(row.passId!)!.signupId ? { ...applyHelperUpgrade(s, proposal), updatedAt: at } : s) };
        } else if ('job' in proposal) {
          next = row.member ? signUpCharity(current, ride, proposal) : bookGuestPlace(current, ride, proposal as WebsiteSignupInput, ports.newId());
          if (!row.member) signupId = next.websiteSignups!.at(-1)!.id;
        } else return refuse();
        notify = !!row.member && ports.rideChangesFor(row.member);
        outcome = 'promoted';
      }
    }
    const decision = { requestId: request, operationId: operation, outcome };
    if (outcome === 'withdrawn' || outcome === 'promoted') finish(row, outcome);
    if (signupId) {
      const pass = passes.get(row.passId!)!;
      pass.signupId = signupId;
      pass.everBooked = true;
      promotedSignups.add(signupId);
    }
    operations.set(operation, { actor, kind, version, decision, notify });
    if (next) ports.commit(next);
    return { ...decision };
  }
  sourceChanged();
  return {
    context, join, decide, mine, queue, directBook, sourceChanged, accountErased, passChanged,
    waitForPass(ride: string, id: string) {
      sourceChanged();
      return rowsFor(ride).filter(q => q.passId === id).at(-1)?.wait ?? null;
    },
    hasRequest: (id: string) => rows.has(id),
    notificationEligible(request: string) { return [...operations.values()].some(o => o.decision.requestId === request && o.notify); },
  };
}
