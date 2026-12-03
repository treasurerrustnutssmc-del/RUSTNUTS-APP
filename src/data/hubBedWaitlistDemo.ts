import { isApprovedMember } from '../domain/access';
import { settleActing } from '../domain/acting';
import { managesRide } from '../domain/crew';
import {
  canonicalHubBedWaitlistJoin, compareHubBedWaitlistCursors as compareCursor, hubBedWaitlistActionValid, hubBedWaitlistCursorValid, hubBedWaitlistFreshActionOutcome,
  hubBedWaitlistJoinProblem, hubBedWaitlistJoinReplay, hubBedWaitlistOperationReplay, hubBedWaitlistUuid, HubBedWaitlistError,
  type HubBedWaitlistAction, type HubBedWaitlistApi, type HubBedWaitlistAuthority, type HubBedWaitlistBaseline,
  type HubBedWaitlistClosedReason, type HubBedWaitlistErrorCode, type HubBedWaitlistPage,
  type HubBedWaitlistReceipt, type HubBedWaitlistRequest, type HubBedWaitlistStoredOperation,
} from '../domain/hubBedWaitlist';
import { displayName, hubFor, myRegistration, registrationsClosed, registrationsFor } from '../domain/hubs';
import { melbourneDate } from '../domain/rides';
import type { ClubData, Member } from '../domain/types';
import { writeHubRegistration } from './planningActions';

type Request = Exclude<HubBedWaitlistRequest, { state: 'absent' }>;
type Row = { ownerId: string; fingerprint: string; request: Request };
type Options = {
  read(): ClubData; commit(next: ClubData, rideId: string, memberId: string): void;
  now(): string; newId(): string; sha256(canonical: string): Promise<string>;
};
function fail(code: HubBedWaitlistErrorCode): never { throw new HubBedWaitlistError(code); }
const pair = (rideId: string, ownerId: string) => JSON.stringify([rideId, ownerId]);
const eligible = (member: Member | null, membersOnly: boolean) => isApprovedMember(member) &&
  (!membersOnly || ['fng', 'full', 'nomad'].includes(member.status));
function event(data: ClubData, rideId: string) {
  const ride = data.rides.find(r => r.id === rideId), hub = hubFor(rideId, data);
  if (!ride || !hub) return null;
  const call = data.rideCalls?.find(c => c.rideId === rideId);
  const status = call?.state ?? 'on';
  return { ride, hub, open: !ride.cancelledAt && status === 'on',
    signature: JSON.stringify([ride.startsAt, ride.endsAt, ride.allDay, !!ride.cancelledAt, status, status === 'postponed' ? call?.newDay : null]) };
}

export function createHubBedWaitlistDemoStore({ read, commit, now, newId, sha256 }: Options) {
  let previous = read();
  const events = new Map<string, string>();
  const registrations = new Map<string, string>();
  for (const hub of previous.rideHubs ?? []) if (event(previous, hub.rideId)) events.set(hub.rideId, newId());
  for (const r of previous.hubRegistrations ?? []) registrations.set(pair(r.rideId, r.memberId), newId());

  const rows = new Map<string, Row>();
  const operations = new Map<string, HubBedWaitlistStoredOperation>();
  const erased = new Set<string>();
  const listeners = new Set<() => void>();
  // The bridge consumes this generation while the matching request and receipt are already terminal.
  let promotion: { key: string; generation: string } | null = null;
  function publish() {
    for (const fn of [...listeners]) { try { fn(); } catch { /* One observer cannot interrupt other committed consumers. */ } }
  }
  function baseline(data: ClubData, rideId: string, memberId: string): HubBedWaitlistBaseline {
    const r = myRegistration(rideId, memberId, data);
    return { generation: registrations.get(pair(rideId, memberId)) ?? null,
      booking: r ? { staying: r.staying, pillion: r.pillion, shareWith: r.shareWith, notes: r.notes } : null };
  }
  function ownRows(rideId: string, ownerId: string) {
    return [...rows.values()].filter(row => row.ownerId === ownerId && row.request.rideId === rideId);
  }
  function authority(data: ClubData, rideId: string, actorId: string, targetId: string, at: string): HubBedWaitlistAuthority {
    const parent = event(data, rideId), today = melbourneDate(at);
    const member = (id: string) => !erased.has(id) ? data.members.find(m => m.id === id) ?? null : null;
    const actor = member(actorId), target = member(targetId);
    const taken = registrationsFor(rideId, data).reduce((sum, r) => sum + (r.staying === 'group' ? (r.pillion ? 2 : 1) : 0), 0);
    return { rideId, actorId: actor?.id ?? null, targetId: target?.id ?? null,
      actorEligible: eligible(actor, !!parent?.hub.membersOnly), targetEligible: eligible(target, !!parent?.hub.membersOnly),
      manager: !!parent && isApprovedMember(actor) && managesRide(actor, parent.ride, settleActing(data, today)),
      parentPresent: !!parent, eventOpen: !!parent?.open, registrationsClosed: !!parent && registrationsClosed(parent.ride, parent.hub, at, today),
      eventGeneration: parent ? events.get(rideId) ?? null : null, registration: baseline(data, rideId, targetId),
      activeRequestId: ownRows(rideId, targetId).find(row => row.request.state === 'waiting')?.request.id ?? null,
      capacity: { beds: parent?.hub.beds ?? null, taken } };
  }
  function close(row: Row, reason: HubBedWaitlistClosedReason, at: string) {
    const { id, rideId } = row.request;
    row.request = { id, rideId, version: 2, state: 'closed', reason, decidedAt: at };
  }
  function reconcile(data: ClubData, at: string, old: ClubData = data, onlyRide?: string) {
    let changed = false;
    for (const row of rows.values()) {
      const r = row.request;
      if (r.state !== 'waiting' || (onlyRide !== undefined && r.rideId !== onlyRide)) continue;
      const parent = event(data, r.rideId), before = event(old, r.rideId), today = melbourneDate(at);
      let reason: HubBedWaitlistClosedReason | undefined;
      if (!parent) reason = 'parent_removed';
      else if (before && registrationsClosed(before.ride, before.hub, at, today)) reason = 'registrations_closed';
      else if (events.get(r.rideId) !== r.expectedEvent || !parent.open) reason = 'event_changed';
      else if (!eligible(data.members.find(m => m.id === row.ownerId) ?? null, parent.hub.membersOnly)) reason = 'ineligible';
      else if ((registrations.get(pair(r.rideId, row.ownerId)) ?? null) !== r.expectedRegistration) reason = 'registration_changed';
      else if (registrationsClosed(parent.ride, parent.hub, at, today)) reason = 'registrations_closed';
      if (reason) { close(row, reason, at); changed = true; }
    }
    return changed;
  }
  function registrationChanged(rideId: string, memberId: string) {
    if (erased.has(memberId)) return;
    const key = pair(rideId, memberId);
    if (promotion?.key === key) {
      registrations.set(key, promotion.generation);
      promotion = null;
    } else registrations.set(key, newId());
    // Reconciliation and listener delivery wait for the matching canonical source publication.
  }
  function sourceChanged() {
    const data = read(), old = previous;
    const rideIds = new Set([...(old.rideHubs ?? []), ...(data.rideHubs ?? [])].map(h => h.rideId));
    for (const rideId of rideIds) {
      if (event(old, rideId)?.signature !== event(data, rideId)?.signature) events.set(rideId, newId());
    }
    previous = data;
    reconcile(data, now(), old);
    publish();
  }
  function accountErased(memberId: string) {
    erased.add(memberId);
    const removed = new Set<string>();
    for (const [id, row] of rows) if (row.ownerId === memberId) { removed.add(id); rows.delete(id); }
    for (const [key, op] of operations) if (op.actorId === memberId || removed.has(op.receipt.requestId)) operations.delete(key);
    for (const key of registrations.keys()) if (JSON.parse(key)[1] === memberId) registrations.delete(key);
    publish();
  }
  function forActor(actorId: string, current: () => boolean): HubBedWaitlistApi {
    function identity() {
      if (!actorId || !current() || erased.has(actorId)) fail('account_changed');
    }
    function reconciled(rideId: string) {
      const before = read();
      if (reconcile(before, now(), before, rideId)) publish();
      // A synchronous listener may publish again or retire the actor before this call resumes.
      identity();
      return read();
    }
    function available(data: ClubData) {
      if (!data.members.some(m => m.id === actorId)) fail('unavailable');
    }
    function act(kind: 'promote' | 'withdraw', rideId: string, action: HubBedWaitlistAction): HubBedWaitlistReceipt {
      identity(); if (!hubBedWaitlistActionValid(action) || !rideId) fail('invalid');
      const key = pair(actorId, action.operationId);
      const replay = hubBedWaitlistOperationReplay(actorId, rideId, action.operationId, operations.get(key), { kind, action });
      if ('outcome' in replay) return replay;
      const row = rows.get(action.requestId), data = read(), at = now();
      if (!row || row.request.rideId !== rideId) fail('unavailable');
      const a = authority(data, rideId, actorId, row.ownerId, at);
      if (!a.parentPresent || (kind === 'promote' ? !a.manager : actorId !== row.ownerId || !a.actorEligible)) fail('unavailable');
      const waiting = row.request;
      if (waiting.state !== 'waiting' || waiting.version !== action.expectedVersion) fail('changed');
      if (!a.targetEligible || !a.eventOpen || waiting.expectedEvent !== a.eventGeneration || waiting.expectedRegistration !== a.registration.generation)
        fail('changed');
      const kept = a.registration.booking;
      const otherBeds = a.capacity.taken - (kept?.staying === 'group' ? (kept.pillion ? 2 : 1) : 0);
      const fits = a.capacity.beds === null || otherBeds + (waiting.pillion ? 2 : 1) <= a.capacity.beds;
      const decision = hubBedWaitlistFreshActionOutcome(waiting, action.expectedVersion, kind, a.registrationsClosed, fits);
      const generation = decision.outcome === 'promoted' ? newId() : null;
      const receipt = { operationId: action.operationId, requestId: waiting.id, rideId, kind, ...decision, registrationGeneration: generation };
      const terminal = { id: waiting.id, rideId, version: decision.requestVersion, decidedAt: at };
      if (decision.outcome === 'withdrawn') row.request = { ...terminal, state: 'withdrawn' };
      if (decision.outcome === 'closed') close(row, 'registrations_closed', at);
      operations.set(key, { actorId, expectedVersion: action.expectedVersion, receipt });
      if (generation !== null) {
        const next = writeHubRegistration(data, rideId, row.ownerId, { staying: 'group', pillion: waiting.pillion,
          shareWith: waiting.shareWith, notes: waiting.notes }, at);
        row.request = { ...terminal, state: 'promoted', registrationGeneration: generation };
        const bookingKey = pair(rideId, row.ownerId);
        promotion = { key: bookingKey, generation };
        try { commit(next, rideId, row.ownerId); }
        catch (error) {
          if (registrations.get(bookingKey) !== generation) { row.request = waiting; operations.delete(key); }
          throw error;
        } finally { promotion = null; }
      } else publish();
      return { ...receipt };
    }
    return {
      async state(rideId, requestId = null) {
        identity(); if (!rideId || (requestId !== null && !hubBedWaitlistUuid(requestId))) fail('invalid');
        const data = reconciled(rideId), at = now();
        const owned = ownRows(rideId, actorId);
        const row = requestId !== null ? owned.find(r => r.request.id === requestId) :
          owned.find(r => r.request.state === 'waiting') ?? owned.sort((a, b) => {
            const time = (r: Request) => r.state === 'waiting' ? r.joinedAt : r.decidedAt;
            return time(b.request).localeCompare(time(a.request)) || b.request.id.localeCompare(a.request.id);
          })[0];
        const a = authority(data, rideId, actorId, actorId, at), details = a.parentPresent && a.actorEligible;
        if (!details && !row) fail('unavailable');
        return { rideId, eventGeneration: details ? a.eventGeneration : null, registration: details ? a.registration : null,
          capacity: details ? a.capacity : null, request: row ? { ...row.request } : { state: 'absent', id: requestId } };
      },
      async join(rideId, intent) {
        identity();
        const submitted = { ...intent };
        const fingerprint = await sha256(canonicalHubBedWaitlistJoin(actorId, rideId, submitted));
        identity();
        const data = reconciled(rideId), at = now();
        const saved = rows.get(submitted.requestId);
        if (saved && saved.ownerId !== actorId) fail('unavailable');
        if (saved) return hubBedWaitlistJoinReplay(saved.fingerprint, fingerprint, saved.request);
        available(data);
        const a = authority(data, rideId, actorId, actorId, at);
        const reason = hubBedWaitlistJoinProblem(a, submitted);
        if (reason && reason !== 'use_booking' && reason !== 'already_waiting') fail(reason);
        const base = { id: submitted.requestId, rideId, version: 1 };
        const request: Request = reason ? { ...base, state: 'not_joined', reason, decidedAt: at } :
          { ...base, state: 'waiting', joinedAt: at, expectedEvent: submitted.expectedEvent,
            expectedRegistration: submitted.expectedRegistration, pillion: submitted.pillion, shareWith: submitted.shareWith.trim(), notes: submitted.notes.trim() };
        const row = { ownerId: actorId, fingerprint, request };
        rows.set(request.id, row); publish(); identity();
        return { ...row.request };
      },
      async withdraw(rideId, action) { return act('withdraw', rideId, action); },
      async promote(rideId, action) { return act('promote', rideId, action); },
      async operation(rideId, operationId) {
        identity(); if (!rideId || !hubBedWaitlistUuid(operationId)) fail('invalid');
        const stored = operations.get(pair(actorId, operationId));
        const result = hubBedWaitlistOperationReplay(actorId, rideId, operationId, stored);
        if ('outcome' in result) return result;
        const data = read();
        available(data);
        if (!data.rides.some(ride => ride.id === rideId) && !ownRows(rideId, actorId).length &&
          ![...operations.values()].some(op => op.actorId === actorId && op.receipt.rideId === rideId)) fail('unavailable');
        return result;
      },
      async review(rideId, after = null, limit = 25) {
        identity();
        if (!rideId || !Number.isInteger(limit) || limit < 1 || limit > 50 || (after !== null && !hubBedWaitlistCursorValid(after))) fail('invalid');
        if (!authority(read(), rideId, actorId, actorId, now()).manager) fail('unavailable');
        const data = reconciled(rideId), a = authority(data, rideId, actorId, actorId, now());
        if (!a.manager) fail('unavailable');
        const items: HubBedWaitlistPage['items'] = [];
        const cursor = (r: Extract<Request, { state: 'waiting' }>) => ({ joinedAt: r.joinedAt, requestId: r.id });
        for (const row of rows.values()) {
          const r = row.request;
          if (r.rideId !== rideId || r.state !== 'waiting' || (after && compareCursor(cursor(r), after) <= 0)) continue;
          const owner = data.members.find(m => m.id === row.ownerId)!;
          items.push({ request: { ...r }, member: { id: owner.id, name: displayName(owner) }, registration: baseline(data, rideId, owner.id) });
        }
        items.sort((a, b) => compareCursor(cursor(a.request), cursor(b.request)));
        return { rideId, capacity: a.capacity, items: items.slice(0, limit), next: items.length > limit ? cursor(items[limit - 1].request) : null };
      },
    };
  }
  return { forActor, registrationChanged, sourceChanged, accountErased,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}
