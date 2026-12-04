import type { PublicGuestEvent } from './guestCharity.ts';
import { guestPassFields, type GuestPassReceipt, type GuestPassState } from './guestEventPass.ts';

export const CHARITY_WAIT_FITS = 'A place is available. Check the booking form.';
export const CHARITY_WAIT_CHANGED = 'Your request has changed. Refresh to check it.';
export const CHARITY_WAIT_UNAVAILABLE = 'This waiting-list request is unavailable.';
export const CHARITY_WAIT_PAGE_SIZE = 25;

export type CharityWaitAudience = 'member' | 'guest';
export type CharityWaitMode = 'new' | 'helper';
export type CharityWaitVersion = 1 | 2;
export type CharityWaitOccurrence = {
  startsAt: string; endsAt: string | null; allDay: boolean; location: string | null; cause: string;
};
export type BookedParty = { riding: boolean; pillion: boolean; guests: number; job: string | null };
export type CharityWaitSignup = BookedParty & { guestNames: string; notes: string };
export type CharityGuestWaitSignup = CharityWaitSignup & { name: string; email: string; phone: string };
export type CharityWaitUpgrade = { riding: true; pillion: boolean; guests: number };
export type AdmissionContext = {
  occurrence: CharityWaitOccurrence; contextToken: string;
} & ({ mode: 'new'; helperJob: null } | { mode: 'helper'; helperJob: string });
export type AdmissionContextResult = { context: AdmissionContext | null };
export type CharityWaitIntent<Audience extends CharityWaitAudience = CharityWaitAudience> = {
  occurrence: CharityWaitOccurrence; contextToken: string; consent: true;
} & (
  { mode: 'new'; party: Audience extends 'guest' ? CharityGuestWaitSignup : CharityWaitSignup } |
  { mode: 'helper'; party: CharityWaitUpgrade }
);
export type CharityWaitReason = 'event_changed' | 'closed' | 'signup_changed' | 'ineligible' | 'unpublished' | 'pass_unavailable' | 'job_changed';
export type CharityWait = { id: string; mode: CharityWaitMode; joinedAt: string } & (
  { state: 'waiting'; version: 1; places: number; job: string | null; reason: null } |
  { state: 'promoted' | 'withdrawn'; version: 2; places: null; job: null; reason: null } |
  { state: 'closed'; version: 2; places: null; job: null; reason: CharityWaitReason }
);
export type CharityWaitDecision = { requestId: string; operationId: string; outcome: 'promoted' | 'withdrawn' | 'full' | 'changed' };
export type CharityWaitCursor = Pick<CharityWait, 'joinedAt' | 'id'>;
export type CharityWaitQueueItem = { request: Extract<CharityWait, { state: 'waiting' }>; source: CharityWaitAudience; label: string; canPromote: boolean };
export type OwnResult = { wait: CharityWait | null; booking: BookedParty | null };
export type RosterCursor = { source: CharityWaitAudience; id: string };
export type RosterRow = { cursor: RosterCursor; label: string; party: BookedParty };
export type BookingCheck = { state: 'notRequested' | 'unavailable' | 'absent' } | { state: 'present'; party: BookedParty };
export type ManagerResult = { items: CharityWaitQueueItem[]; nextCursor: CharityWaitCursor | null;
  confirmed: RosterRow[]; nextConfirmedCursor: RosterCursor | null; check: BookingCheck };
export type CharityWaitStateV2 = { kind: 'booking'; pass: GuestPassState; wait: CharityWait | null } |
  { kind: 'waitingPass'; receipt: GuestPassReceipt; eventStatus: GuestPassState['eventStatus']; wait: CharityWait };

type RideArgs = { p_ride: string };
type ContextArgs = RideArgs & { p_mode: CharityWaitMode };
type JoinArgs<Audience extends CharityWaitAudience> = RideArgs & { p_request: string; p_intent: CharityWaitIntent<Audience> };
type DecisionArgs = RideArgs & { p_request: string; p_version: CharityWaitVersion; p_operation: string };
type GuestProof = { p_token_hash: string };
export type CharityWaitRpcs = {
  charity_place_wait_context: { Args: ContextArgs; Returns: AdmissionContextResult };
  my_charity_place_wait: { Args: RideArgs; Returns: OwnResult };
  join_charity_place_wait: { Args: JoinArgs<'member'>; Returns: { requestId: string } };
  withdraw_charity_place_wait: { Args: DecisionArgs; Returns: CharityWaitDecision };
  charity_place_wait_queue: { Args: RideArgs & { p_cursor?: CharityWaitCursor | null; p_confirmed_cursor?: RosterCursor | null; p_check?: string | null }; Returns: ManagerResult };
  promote_charity_place_wait: { Args: DecisionArgs; Returns: CharityWaitDecision };
};
export type GuestCharityWaitRpcs = {
  guest_charity_place_wait_context: { Args: ContextArgs & GuestProof; Returns: AdmissionContextResult };
  join_guest_charity_place_wait: { Args: JoinArgs<'guest'> & GuestProof; Returns: GuestPassReceipt };
  withdraw_guest_charity_place_wait: { Args: DecisionArgs & GuestProof; Returns: CharityWaitDecision };
  guest_charity_pass_state_v2: { Args: RideArgs & GuestProof; Returns: CharityWaitStateV2 | null };
  sweep_charity_place_waits: { Args: Record<string, never>; Returns: void };
};

type JsonObject = Record<string, unknown>;
function object(value: unknown): value is JsonObject {
  if (!value || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function exact(value: unknown, keys: readonly string[]): value is JsonObject {
  return object(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

const charityWaitUuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value: unknown): value is string =>
  typeof value === 'string' && !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value);
const boundedText = (value: unknown, min: number, max: number): value is string => {
  if (!text(value)) return false;
  const length = [...value].length;
  return length >= min && length <= max;
};
const formText = (value: unknown, max: number): value is string =>
  text(value) && boundedText(value.trim(), 0, max);
const nullableText = (value: unknown): value is string | null => value === null || text(value);
const jobText = (value: unknown): value is string => boundedText(value, 1, 40) && !!value.trim();
const jobValue = (value: unknown): value is string | null => value === null || jobText(value);
const isUuid = (value: unknown): value is string => typeof value === 'string' && charityWaitUuidPattern.test(value);
const isDigest = (value: unknown): value is string => typeof value === 'string' && digest.test(value);
const modeValue = (value: unknown): value is CharityWaitMode => value === 'new' || value === 'helper';
const sourceValue = (value: unknown): value is CharityWaitAudience => value === 'member' || value === 'guest';
const eventStatusValue = (value: unknown): value is GuestPassState['eventStatus'] =>
  value === 'on' || value === 'cancelled' || value === 'postponed' || value === 'finished' || value === 'unavailable';

const isoTimestamp = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d+))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
function isoDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function timeParts(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const match = isoTimestamp.exec(value);
  if (!match) return undefined;
  const [, day, hour, minute, second, fraction, offset] = match;
  if (!isoDay(day)) return undefined;
  return { epoch: Date.parse(day + 'T' + hour + ':' + minute + ':' + second + offset), fraction: (fraction ?? '').replace(/0+$/, '') };
}
const timestamp = (value: unknown): value is string => timeParts(value) !== undefined;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function compareInstants(a: string, b: string): number {
  const left = timeParts(a)!;
  const right = timeParts(b)!;
  return left.epoch - right.epoch || order(left.fraction, right.fraction);
}
const compareCursors = (a: CharityWaitCursor, b: CharityWaitCursor) =>
  compareInstants(a.joinedAt, b.joinedAt) || order(a.id, b.id);
const compareRosterCursors = (a: RosterCursor, b: RosterCursor) =>
  a.source === b.source ? order(a.id, b.id) : a.source === 'member' ? -1 : 1;

function occurrenceFields(value: JsonObject): CharityWaitOccurrence | undefined {
  const { startsAt, endsAt, allDay, location, cause } = value;
  if (!timestamp(startsAt) || !(endsAt === null || timestamp(endsAt)) || typeof allDay !== 'boolean' ||
    !nullableText(location) || !boundedText(cause, 1, 120)) return undefined;
  return { startsAt, endsAt, allDay, location, cause };
}
function readOccurrence(value: unknown): CharityWaitOccurrence | undefined {
  return exact(value, ['startsAt', 'endsAt', 'allDay', 'location', 'cause']) ? occurrenceFields(value) : undefined;
}

export function readAdmissionContext(value: unknown, expectedMode?: CharityWaitMode): AdmissionContext | undefined {
  if (!exact(value, ['mode', 'occurrence', 'contextToken', 'helperJob'])) return undefined;
  const { mode, contextToken, helperJob } = value;
  const occurrence = readOccurrence(value.occurrence);
  if (!occurrence || !isDigest(contextToken) || (expectedMode !== undefined && mode !== expectedMode)) return undefined;
  if (mode === 'new' && helperJob === null) return { mode, occurrence, contextToken, helperJob };
  if (mode === 'helper' && jobText(helperJob)) return { mode, occurrence, contextToken, helperJob };
  return undefined;
}
export function readAdmissionContextResult(value: unknown, expectedMode: CharityWaitMode): AdmissionContextResult | undefined {
  if (!exact(value, ['context'])) return undefined;
  const context = value.context === null ? null : readAdmissionContext(value.context, expectedMode);
  return context === undefined ? undefined : { context };
}

const partyKeys = ['riding', 'pillion', 'guests', 'job'];
function partyFields(value: JsonObject): BookedParty | undefined {
  const { riding, pillion, guests, job } = value;
  if (typeof riding !== 'boolean' || typeof pillion !== 'boolean' || (!riding && pillion) ||
    !integer(guests, 0, 10) || !(job === null || boundedText(job, 0, 40))) return undefined;
  return { riding, pillion, guests, job };
}
function readBookedParty(value: unknown): BookedParty | undefined {
  const party = exact(value, partyKeys) ? partyFields(value) : undefined;
  return party && (party.riding || party.job !== null) ? party : undefined;
}

export function readCharityWaitIntent<A extends CharityWaitAudience>(value: unknown, audience: A): CharityWaitIntent<A> | undefined;
export function readCharityWaitIntent(value: unknown, audience: CharityWaitAudience): CharityWaitIntent | undefined {
  if (!exact(value, ['mode', 'occurrence', 'contextToken', 'party', 'consent'])) return undefined;
  const { mode, contextToken, consent } = value;
  const occurrence = readOccurrence(value.occurrence);
  if (!occurrence || !isDigest(contextToken) || consent !== true) return undefined;
  const common = { occurrence, contextToken, consent } as const;
  const proposal = value.party;
  if (mode === 'helper' && exact(proposal, ['riding', 'pillion', 'guests'])) {
    const { riding, pillion, guests } = proposal;
    if (riding === true && typeof pillion === 'boolean' && integer(guests, 0, 10)) {
      return { ...common, mode, party: { riding, pillion, guests } };
    }
  }
  if (mode !== 'new') return undefined;
  const fields = [...partyKeys, 'guestNames', 'notes'];
  if (!exact(proposal, audience === 'guest' ? [...fields, 'name', 'email', 'phone'] : fields)) return undefined;
  const { riding, pillion, guests, job, guestNames, notes } = proposal;
  // Keep a complete typed proposal. Current form validity, including riding/job and the email, is checked by SQL.
  if (typeof riding !== 'boolean' || typeof pillion !== 'boolean' || !integer(guests, 0, 10) ||
    !(job === null || formText(job, 40)) || !formText(guestNames, 200) || !formText(notes, 200)) return undefined;
  const party = { riding, pillion, guests, job, guestNames, notes };
  if (audience === 'member') return { ...common, mode, party };
  const { name, email, phone } = proposal;
  if (!formText(name, 80) || !formText(email, 200) || !formText(phone, 30)) return undefined;
  return { ...common, mode, party: { ...party, name, email, phone } };
}

const reasons: readonly CharityWaitReason[] = ['event_changed', 'closed', 'signup_changed', 'ineligible', 'unpublished', 'pass_unavailable', 'job_changed'];
function waitReason(value: unknown): value is CharityWaitReason {
  return reasons.some(reason => reason === value);
}
export function readWait(value: unknown): CharityWait | undefined {
  if (!exact(value, ['id', 'mode', 'state', 'version', 'places', 'job', 'reason', 'joinedAt'])) return undefined;
  const { id, mode, state, version, places, job, reason, joinedAt } = value;
  if (!isUuid(id) || !modeValue(mode) || !timestamp(joinedAt)) return undefined;
  const common = { id, mode, joinedAt };
  if (state === 'waiting' && version === 1 && integer(places, 1, 12) && jobValue(job) &&
    (mode !== 'helper' || job !== null) && reason === null) {
    return { ...common, state, version, places, job, reason };
  }
  if (version !== 2 || places !== null || job !== null) return undefined;
  if ((state === 'promoted' || state === 'withdrawn') && reason === null) return { ...common, state, version, places, job, reason };
  if (state === 'closed' && waitReason(reason)) return { ...common, state, version, places, job, reason };
  return undefined;
}

export function readDecision(value: unknown, expected?: { requestId: string; operationId: string; kind: 'withdraw' | 'promote' }): CharityWaitDecision | undefined {
  if (!exact(value, ['requestId', 'operationId', 'outcome'])) return undefined;
  const { requestId, operationId, outcome } = value;
  if (!isUuid(requestId) || !isUuid(operationId) ||
    (outcome !== 'promoted' && outcome !== 'withdrawn' && outcome !== 'full' && outcome !== 'changed')) return undefined;
  if (expected && (requestId !== expected.requestId.toLowerCase() || operationId !== expected.operationId.toLowerCase() ||
    (expected.kind === 'withdraw' && (outcome === 'promoted' || outcome === 'full')) ||
    (expected.kind === 'promote' && outcome === 'withdrawn'))) return undefined;
  return { requestId, operationId, outcome };
}

export function readOwnResult(value: unknown): OwnResult | undefined {
  if (!exact(value, ['wait', 'booking'])) return undefined;
  const wait = value.wait === null ? null : readWait(value.wait);
  const booking = value.booking === null ? null : readBookedParty(value.booking);
  return wait === undefined || booking === undefined ? undefined : { wait, booking };
}

function readCursor(value: unknown): CharityWaitCursor | undefined {
  if (!exact(value, ['joinedAt', 'id']) || !timestamp(value.joinedAt) || !isUuid(value.id)) return undefined;
  return { joinedAt: value.joinedAt, id: value.id };
}
function readRosterCursor(value: unknown): RosterCursor | undefined {
  if (!exact(value, ['source', 'id']) || !sourceValue(value.source) || !isUuid(value.id)) return undefined;
  return { source: value.source, id: value.id };
}
function readBookingCheck(value: unknown): BookingCheck | undefined {
  if (!object(value)) return undefined;
  const { state } = value;
  if (state === 'present' && exact(value, ['state', 'party'])) {
    const party = readBookedParty(value.party);
    return party ? { state, party } : undefined;
  }
  if ((state === 'notRequested' || state === 'unavailable' || state === 'absent') && exact(value, ['state'])) return { state };
  return undefined;
}
function labelValue(value: unknown, source: CharityWaitAudience): value is string {
  // Member labels come from existing profile rows. Only the website signup name has a database length limit.
  return source === 'guest' ? boundedText(value, 1, 80) : text(value) && !!value.trim();
}

export function readWaitQueue(value: unknown, expected?: {
  cursor?: CharityWaitCursor | null; confirmedCursor?: RosterCursor | null; check?: string | null;
}): ManagerResult | undefined {
  if (!exact(value, ['items', 'nextCursor', 'confirmed', 'nextConfirmedCursor', 'check']) ||
    !Array.isArray(value.items) || value.items.length > CHARITY_WAIT_PAGE_SIZE ||
    !Array.isArray(value.confirmed) || value.confirmed.length > CHARITY_WAIT_PAGE_SIZE) return undefined;
  const check = readBookingCheck(value.check);
  const checkId = expected && Object.prototype.hasOwnProperty.call(expected, 'check') ? expected.check : null;
  if (!check || (checkId == null ? check.state !== 'notRequested' : !isUuid(checkId) || check.state === 'notRequested')) return undefined;
  let tail = expected?.cursor == null ? null : readCursor(expected.cursor);
  let rosterTail = expected?.confirmedCursor == null ? null : readRosterCursor(expected.confirmedCursor);
  if (tail === undefined || rosterTail === undefined) return undefined;
  const items: CharityWaitQueueItem[] = [];
  const ids = new Set<string>();
  for (const item of value.items) {
    if (!exact(item, ['request', 'source', 'label', 'canPromote'])) return undefined;
    const { source, label, canPromote } = item;
    const request = readWait(item.request);
    if (!request || request.state !== 'waiting' || !sourceValue(source) || !labelValue(label, source) ||
      typeof canPromote !== 'boolean' || ids.has(request.id) || (tail && compareCursors(tail, request) >= 0)) return undefined;
    items.push({ request, source, label, canPromote });
    ids.add(request.id);
    tail = request;
  }
  const confirmed: RosterRow[] = [];
  for (const row of value.confirmed) {
    if (!exact(row, ['cursor', 'label', 'party'])) return undefined;
    const cursor = readRosterCursor(row.cursor);
    const party = readBookedParty(row.party);
    if (!cursor || !party || !labelValue(row.label, cursor.source) ||
      (rosterTail && compareRosterCursors(rosterTail, cursor) >= 0)) return undefined;
    confirmed.push({ cursor, label: row.label, party });
    rosterTail = cursor;
  }
  const nextCursor = value.nextCursor === null ? null : readCursor(value.nextCursor);
  const nextConfirmedCursor = value.nextConfirmedCursor === null ? null : readRosterCursor(value.nextConfirmedCursor);
  if (nextCursor === undefined || nextConfirmedCursor === undefined ||
    (nextCursor && (items.length !== CHARITY_WAIT_PAGE_SIZE || !tail || compareCursors(tail, nextCursor) !== 0)) ||
    (nextConfirmedCursor && (confirmed.length !== CHARITY_WAIT_PAGE_SIZE || !rosterTail ||
      compareRosterCursors(rosterTail, nextConfirmedCursor) !== 0))) return undefined;
  return { items, nextCursor, confirmed, nextConfirmedCursor, check };
}

function receiptFrom(value: JsonObject, rideId: string): GuestPassReceipt | undefined {
  const { reference, expiresAt } = value;
  if (!isUuid(reference) || !timestamp(expiresAt) || !isUuid(value.rideId) || value.rideId !== rideId.toLowerCase()) return undefined;
  return { reference, expiresAt, rideId: value.rideId };
}
export function readCharityWaitReceipt(value: unknown, rideId: string): GuestPassReceipt | undefined {
  return exact(value, ['reference', 'rideId', 'expiresAt']) ? receiptFrom(value, rideId) : undefined;
}

function bookedEventValid(value: unknown, rideId: string, eventStatus: GuestPassState['eventStatus']): value is PublicGuestEvent {
  if (!object(value) || value.rideId !== rideId || !occurrenceFields(value) || !text(value.title) ||
    !(value.about === null || boundedText(value.about, 0, 1000)) || !(value.closesOn === null || isoDay(value.closesOn)) ||
    (value.status !== 'on' && value.status !== 'finished') || value.status !== eventStatus ||
    typeof value.bookingOpen !== 'boolean' || typeof value.declarationAvailable !== 'boolean' ||
    !Array.isArray(value.jobs) || value.jobs.length > 8 || !value.jobs.every(jobText)) return false;
  return value.places === null ? value.placesLeft === null :
    integer(value.places, 1, 2000) && integer(value.placesLeft, 0, value.places);
}

function recognitionValid(value: unknown): boolean {
  const photoValid = (photo: unknown) =>
    object(photo) && isUuid(photo.id) && integer(photo.width, 1, 2048) && integer(photo.height, 1, 2048);
  return object(value) && isUuid(value.id) && boundedText(value.description, 1, 120) &&
    photoValid(value.portrait) && photoValid(value.bike);
}
function meetupCardValid(value: unknown): boolean {
  return object(value) && isUuid(value.id) && boundedText(value.hostName, 1, 80) && boundedText(value.place, 1, 160) &&
    timestamp(value.departsAt) && boundedText(value.contactText, 0, 200) &&
    (value.recognition === undefined || recognitionValid(value.recognition));
}
function readBookedPass(value: unknown, rideId: string, now: number): GuestPassState | undefined {
  if (!object(value)) return undefined;
  const receipt = receiptFrom(value, rideId);
  const { booking, eventStatus, event, meetups, meetup } = value;
  if (!receipt || !object(booking) || !eventStatusValue(eventStatus) ||
    !(event === null ? eventStatus !== 'on' && eventStatus !== 'finished' : bookedEventValid(event, receipt.rideId, eventStatus)) ||
    !Array.isArray(meetups) || !meetups.every(meetupCardValid)) return undefined;
  const party = partyFields(booking);
  if (!party || (booking.status !== 'reserved' && booking.status !== 'removed')) return undefined;
  if (booking.status === 'reserved' ? (!party.riding && party.job === null) || booking.partySize !== 1 + Number(party.pillion) + party.guests :
    booking.partySize !== 0 || party.riding || party.pillion || party.guests !== 0 || party.job !== null) return undefined;
  if (meetup !== null && !(object(meetup) && isUuid(meetup.id) &&
    (meetup.status === 'joined' || meetup.status === 'unavailable') &&
    boundedText(meetup.displayName, 1, 80) && integer(meetup.people, 1, 12))) return undefined;
  // Preserve the existing public field projection and its independently checked optional Buddy extension.
  return guestPassFields(value as unknown as GuestPassState, now);
}

/** Null is a successful unavailable read. Undefined denotes an invalid response. */
export function readGuestWaitState(value: unknown, rideId: string, now = Date.now()): CharityWaitStateV2 | null | undefined {
  if (value === null) return null;
  if (!object(value)) return undefined;
  if (value.kind === 'booking' && exact(value, ['kind', 'pass', 'wait'])) {
    const wait = value.wait === null ? null : readWait(value.wait);
    if (wait === undefined || (wait?.mode === 'new' && wait.state !== 'promoted')) return undefined;
    const pass = readBookedPass(value.pass, rideId, now);
    return pass ? { kind: 'booking', pass, wait } : undefined;
  }
  if (value.kind === 'waitingPass' && exact(value, ['kind', 'receipt', 'eventStatus', 'wait'])) {
    const receipt = readCharityWaitReceipt(value.receipt, rideId);
    const wait = readWait(value.wait);
    if (receipt && eventStatusValue(value.eventStatus) && wait?.mode === 'new' && wait.state !== 'promoted') {
      return { kind: 'waitingPass', receipt, eventStatus: value.eventStatus, wait };
    }
  }
  return undefined;
}
