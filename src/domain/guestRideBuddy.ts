import { isApprovedMember } from './access';
import { runsCharity } from './charity';
import { publicGuestEvents } from './guestCharity';
import { guestMeetupCurrent, guestMeetupJoinProblem, type GuestMeetupPublication } from './guestEventPass';
import type { RideInOffer } from './rideInTogether';
import type { ClubData } from './types';
import {
  guestRideBuddyId, type GuestRideBuddy, type GuestRideBuddyActiveStatus, type GuestRideBuddyReview,
} from '../../supabase/functions/_shared/guestRideBuddy';

type SelectionValues = { publication: string; displayName: string; people: number };
export type GuestRideBuddySelection = SelectionValues & { generation: string };

/**
 * The adapter supplies a fresh UUID for a material save. An identical retry keeps its generation.
 * Undefined rejects the save; null represents leaving. Never persist the RSVP when this rejects it.
 */
export function guestRideBuddySelection(previous: GuestRideBuddySelection | null, next: SelectionValues | null,
  generation: string): GuestRideBuddySelection | null | undefined {
  if (!next) return null;
  const publication = guestRideBuddyId(next.publication);
  if (!publication) return undefined;
  const { people } = next;
  const displayName = next.displayName.trim();
  const previousGeneration = guestRideBuddyId(previous?.generation);
  if (previous && previousGeneration && publication === guestRideBuddyId(previous.publication) &&
    displayName === previous.displayName && people === previous.people) return previous;
  const nextGeneration = guestRideBuddyId(generation);
  if (!nextGeneration || nextGeneration === previousGeneration) return undefined;
  return { publication, displayName, people, generation: nextGeneration };
}

export interface GuestRideBuddyContext {
  /** The adapter has already resolved one scoped pass and its own current RSVP. */
  pass: { requestId: string; rideId: string; bookingId: string | null; expiresAt: string; revoked: boolean };
  selection: GuestRideBuddySelection | null;
  publication: (GuestMeetupPublication & { approvedBy: string | null }) | null;
  /** Obtain this offer from the current publication ride. */
  offer: RideInOffer | undefined;
  /** Obtain this reference from the existing current approved recognition reader. */
  publishedRecognition?: { publication: string; id: string };
  /** Validated demo account deletions retained for this source's lifetime, even if roster rows are restored. */
  erasedAccountIds: ReadonlySet<string>;
  data: ClubData;
  now: string;
}

export interface GuestRideBuddyRow {
  request: string;
  passRequestId: string;
  bookingId: string;
  rideId: string;
  publication: string;
  selection: string;
  hostId: string;
  status: GuestRideBuddyActiveStatus | 'ended';
  offeredRecognition: string | null;
  confirmedRecognition: string | null;
  confirmedBy: string | null;
}

type MemberIntent = { rideId: string; actorId: string | null };
export type GuestRideBuddyIntent =
  | { kind: 'request'; request: string; publication: string; selection: string; consent: unknown }
  | { kind: 'cancel'; request: string }
  | (MemberIntent & { kind: 'offer'; request: string; recognition: string | null; consent: unknown })
  | (MemberIntent & { kind: 'confirm'; request: string; expectedRecognition: string | null })
  | (MemberIntent & { kind: 'end'; request: string });

type GuestRideBuddyDecision = { ok: true; row: GuestRideBuddyRow } | {
  ok: false; reason: 'unavailable' | 'consent' | 'selection' | 'request-reused' | 'active-request' | 'slot-unavailable' | 'recognition-changed';
};

function currentBooking({ pass, now, data }: GuestRideBuddyContext) {
  if (pass.revoked || !pass.bookingId || !(Date.parse(pass.expiresAt) > Date.parse(now))) return undefined;
  return data.websiteSignups?.find(booking => booking.id === pass.bookingId && booking.rideId === pass.rideId);
}

function accountMember(context: GuestRideBuddyContext, memberId: string | null) {
  if (memberId === null || context.erasedAccountIds.has(memberId)) return null;
  return context.data.members.find(member => member.id === memberId) ?? null;
}

function currentSelection(context: GuestRideBuddyContext) {
  const { pass, selection, publication, offer, data, now } = context;
  const booking = currentBooking(context);
  const publicationId = guestRideBuddyId(publication?.id);
  const generation = guestRideBuddyId(selection?.generation);
  if (!booking || !selection || !publication || !publicationId || !generation ||
    guestRideBuddyId(selection.publication) !== publicationId || publication.rideId !== pass.rideId || !publication.approved ||
    !publication.approvedBy || !accountMember(context, publication.approvedBy) ||
    context.erasedAccountIds.has(publication.hostId) ||
    !guestMeetupCurrent(publication, offer, data, now) ||
    guestMeetupJoinProblem(true, 1 + Number(booking.pillion) + booking.guests, selection.displayName, selection.people)) return undefined;
  return { generation, publicationId, hostId: publication.hostId, bookingId: booking.id };
}

function end(row: GuestRideBuddyRow): GuestRideBuddyRow {
  return row.status === 'ended' ? row : { ...row, status: 'ended' };
}

/** Persist an ended result when a parent becomes ineligible, even if a reader never observed the loss. */
export function reconcileGuestRideBuddy(row: GuestRideBuddyRow, context: GuestRideBuddyContext): GuestRideBuddyRow {
  if (row.passRequestId !== context.pass.requestId || row.status === 'ended') return row;
  const current = currentSelection(context);
  if (!current || row.rideId !== context.pass.rideId || row.bookingId !== current.bookingId ||
    guestRideBuddyId(row.publication) !== current.publicationId || guestRideBuddyId(row.selection) !== current.generation ||
    row.hostId !== current.hostId ||
    (row.status === 'confirmed' && !accountMember(context, row.confirmedBy))) return end(row);
  return row;
}

function memberAuthority(context: GuestRideBuddyContext, row: GuestRideBuddyRow, rideId: string, actorId: string | null) {
  if (row.passRequestId !== context.pass.requestId || rideId !== row.rideId ||
    reconcileGuestRideBuddy(row, context).status === 'ended') return undefined;
  const actor = accountMember(context, actorId);
  const ride = context.data.rides.find(ride => ride.id === rideId);
  if (!ride || !isApprovedMember(actor)) return undefined;
  return { host: actor.id === row.hostId, organiser: runsCharity(actor, ride, context.data), actorId: actor.id };
}

function currentRecognition(context: GuestRideBuddyContext, publication: string) {
  const recognition = context.publishedRecognition;
  const parent = guestRideBuddyId(publication);
  if (!parent || !recognition || guestRideBuddyId(recognition.publication) !== parent) return null;
  return guestRideBuddyId(recognition.id) ?? null;
}

function effectiveRecognition(context: GuestRideBuddyContext, publication: string, pinned: string | null) {
  const id = guestRideBuddyId(pinned);
  return id && id === currentRecognition(context, publication) ? id : null;
}

/** Use current rows after reconciling affected sources, then persist an accepted row in the same serialized write. */
export function decideGuestRideBuddy(context: GuestRideBuddyContext, rows: readonly GuestRideBuddyRow[],
  intent: GuestRideBuddyIntent): GuestRideBuddyDecision {
  const pass = context.pass;
  const request = guestRideBuddyId(intent.request);
  if (!request) return { ok: false, reason: 'unavailable' };
  const existing = rows.find(row => guestRideBuddyId(row.request) === request);
  if (existing && existing.passRequestId !== pass.requestId) return { ok: false, reason: 'unavailable' };
  if (intent.kind === 'request') {
    const booking = currentBooking(context);
    if (!booking) return { ok: false, reason: 'unavailable' };
    if (intent.consent !== true) return { ok: false, reason: 'consent' };
    const publication = guestRideBuddyId(intent.publication);
    const selection = guestRideBuddyId(intent.selection);
    if (!publication || !selection) return { ok: false, reason: 'selection' };
    if (existing) {
      if (existing.rideId !== pass.rideId || existing.bookingId !== booking.id) return { ok: false, reason: 'unavailable' };
      if (guestRideBuddyId(existing.publication) !== publication || guestRideBuddyId(existing.selection) !== selection) {
        return { ok: false, reason: 'request-reused' };
      }
      return { ok: true, row: reconcileGuestRideBuddy(existing, context) };
    }
    const current = currentSelection(context);
    if (!current || publication !== current.publicationId || selection !== current.generation) {
      return { ok: false, reason: 'selection' };
    }
    if (rows.some(row => row.passRequestId === pass.requestId && reconcileGuestRideBuddy(row, context).status !== 'ended')) {
      return { ok: false, reason: 'active-request' };
    }
    return { ok: true, row: {
      request, passRequestId: pass.requestId, bookingId: booking.id, rideId: pass.rideId,
      publication, selection, hostId: current.hostId,
      status: 'requested', offeredRecognition: null, confirmedRecognition: null, confirmedBy: null,
    } };
  }
  if (!existing) return { ok: false, reason: 'unavailable' };
  if (intent.kind === 'cancel') {
    return existing.rideId === pass.rideId && existing.bookingId === currentBooking(context)?.id
      ? { ok: true, row: end(existing) } : { ok: false, reason: 'unavailable' };
  }
  const authority = memberAuthority(context, existing, intent.rideId, intent.actorId);
  if (!authority) return { ok: false, reason: 'unavailable' };
  if (intent.kind === 'end') {
    return authority.host || authority.organiser ? { ok: true, row: end(existing) } : { ok: false, reason: 'unavailable' };
  }
  if (intent.kind === 'offer') {
    if (!authority.host || existing.status !== 'requested') return { ok: false, reason: 'unavailable' };
    if (intent.consent !== true) return { ok: false, reason: 'consent' };
    const recognition = intent.recognition === null ? null : guestRideBuddyId(intent.recognition);
    if (recognition !== null && (!recognition || recognition !== currentRecognition(context, existing.publication))) {
      return { ok: false, reason: 'recognition-changed' };
    }
    if (rows.some(row => row.rideId === existing.rideId && row.hostId === existing.hostId &&
      (row.status === 'offered' || row.status === 'confirmed'))) return { ok: false, reason: 'slot-unavailable' };
    return { ok: true, row: { ...existing, status: 'offered', offeredRecognition: recognition } };
  }
  if (!authority.organiser || existing.status !== 'offered') return { ok: false, reason: 'unavailable' };
  const recognition = effectiveRecognition(context, existing.publication, existing.offeredRecognition);
  const expected = intent.expectedRecognition === null ? null : guestRideBuddyId(intent.expectedRecognition);
  if (recognition !== expected) return { ok: false, reason: 'recognition-changed' };
  return { ok: true, row: { ...existing, status: 'confirmed', confirmedRecognition: recognition, confirmedBy: authority.actorId } };
}

export function reviewGuestRideBuddy(context: GuestRideBuddyContext, row: GuestRideBuddyRow, rideId: string,
  actorId: string | null): GuestRideBuddyReview | undefined {
  const authority = memberAuthority(context, row, rideId, actorId);
  if (!authority || (!authority.host && !authority.organiser) || row.status === 'ended' || !context.selection) return undefined;
  const { displayName, people } = context.selection;
  const recognition = row.status === 'offered' ? effectiveRecognition(context, row.publication, row.offeredRecognition)
    : row.status === 'confirmed' ? effectiveRecognition(context, row.publication, row.confirmedRecognition) : null;
  const request = guestRideBuddyId(row.request);
  const publication = guestRideBuddyId(row.publication);
  if (!request || !publication) return undefined;
  return { request, publication, status: row.status, displayName, people,
    ...(recognition ? { recognition } : {}) };
}

export function projectGuestRideBuddy(context: GuestRideBuddyContext, rows: readonly GuestRideBuddyRow[]): GuestRideBuddy | undefined {
  const booking = currentBooking(context);
  const { requestId, rideId } = context.pass;
  if (!booking || publicGuestEvents(context.data, context.now, new Set(), rideId)[0]?.status !== 'on') return undefined;
  const own = rows.filter(row => row.passRequestId === requestId && row.rideId === rideId && row.bookingId === booking.id)
    .map(row => reconcileGuestRideBuddy(row, context));
  const active = own.filter(row => row.status !== 'ended');
  if (active.length > 1) return undefined;
  const row = active[0];
  const current = currentSelection(context);
  const scope = current && { selection: current.generation, publication: current.publicationId };
  if (!scope) return own.length ? { status: 'ended' } : undefined;
  if (!row || row.status === 'ended') return own.length ? { ...scope, status: 'ended' } : scope;
  const request = guestRideBuddyId(row.request);
  if (!request) return undefined;
  const { status } = row;
  if (status !== 'confirmed') return { ...scope, request, status };
  const recognition = effectiveRecognition(context, row.publication, row.confirmedRecognition);
  return { ...scope, request, status, ...(recognition ? { recognition } : {}) };
}

