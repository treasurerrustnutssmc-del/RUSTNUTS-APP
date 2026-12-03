import { MAX_REG_NOTES, MAX_SHARE_WITH, type RegisterInput } from './hubs';

export type HubBedWaitlistJoin = {
  requestId: string; expectedEvent: string; expectedRegistration: string | null;
  pillion: boolean; shareWith: string; notes: string; consent: true;
};
export type HubBedWaitlistBaseline = { generation: string | null; booking: RegisterInput | null };
export type HubBedWaitlistCapacity = { beds: number | null; taken: number };
export type HubBedWaitlistClosedReason = 'registration_changed' | 'event_changed' | 'ineligible' | 'parent_removed' | 'registrations_closed';
type RequestIdentity = { id: string; rideId: string; version: number };
type Decision = RequestIdentity & { decidedAt: string };
export type HubBedWaitlistRequest =
  | { state: 'absent'; id: string | null }
  | (RequestIdentity & { state: 'waiting'; joinedAt: string; expectedEvent: string; expectedRegistration: string | null;
      pillion: boolean; shareWith: string; notes: string })
  | (Decision & { state: 'promoted'; registrationGeneration: string })
  | (Decision & { state: 'withdrawn' })
  | (Decision & { state: 'closed'; reason: HubBedWaitlistClosedReason })
  | (Decision & { state: 'not_joined'; reason: 'use_booking' | 'already_waiting' });
export type HubBedWaitlistOwn = {
  rideId: string; eventGeneration: string | null; registration: HubBedWaitlistBaseline | null;
  capacity: HubBedWaitlistCapacity | null; request: HubBedWaitlistRequest;
};
export type HubBedWaitlistCursor = { joinedAt: string; requestId: string };
export type HubBedWaitlistPage = {
  rideId: string; capacity: HubBedWaitlistCapacity;
  items: { request: Extract<HubBedWaitlistRequest, { state: 'waiting' }>; member: { id: string; name: string }; registration: HubBedWaitlistBaseline }[];
  next: HubBedWaitlistCursor | null;
};
export type HubBedWaitlistAction = { operationId: string; requestId: string; expectedVersion: number };
export type HubBedWaitlistReceipt = {
  operationId: string; requestId: string; rideId: string; kind: 'withdraw' | 'promote';
  outcome: 'withdrawn' | 'promoted' | 'closed' | 'capacity_unavailable';
  requestVersion: number; registrationGeneration: string | null;
};
export type HubBedWaitlistOperation = HubBedWaitlistReceipt | { state: 'absent'; operationId: string };
export type HubBedWaitlistCommand =
  | { kind: 'join'; rideId: string; intent: HubBedWaitlistJoin }
  | { kind: 'withdraw' | 'promote'; rideId: string; action: HubBedWaitlistAction };
export type HubBedWaitlistPending = {
  get(rideId: string, kind: HubBedWaitlistCommand['kind'], requestId?: string): HubBedWaitlistCommand | null;
  remember(command: HubBedWaitlistCommand): void;
  settle(command: HubBedWaitlistCommand): void;
};
export interface HubBedWaitlistApi {
  state(rideId: string, requestId?: string | null): Promise<HubBedWaitlistOwn>;
  join(rideId: string, intent: HubBedWaitlistJoin): Promise<HubBedWaitlistRequest>;
  withdraw(rideId: string, action: HubBedWaitlistAction): Promise<HubBedWaitlistReceipt>;
  review(rideId: string, after?: HubBedWaitlistCursor | null, limit?: number): Promise<HubBedWaitlistPage>;
  promote(rideId: string, action: HubBedWaitlistAction): Promise<HubBedWaitlistReceipt>;
  operation(rideId: string, operationId: string): Promise<HubBedWaitlistOperation>;
}

export type HubBedWaitlistAuthority = {
  rideId: string; actorId: string | null; targetId: string | null;
  actorEligible: boolean; targetEligible: boolean; manager: boolean;
  parentPresent: boolean; eventOpen: boolean; registrationsClosed: boolean;
  eventGeneration: string | null; registration: HubBedWaitlistBaseline;
  activeRequestId: string | null; capacity: HubBedWaitlistCapacity;
};
export type HubBedWaitlistProblem = 'invalid' | 'unavailable' | 'changed' | 'conflict' | 'use_booking' | 'already_waiting';
export type HubBedWaitlistErrorCode = Exclude<HubBedWaitlistProblem, 'use_booking' | 'already_waiting'> | 'account_changed' | 'unsupported' | 'uncertain';
export class HubBedWaitlistError extends Error {
  constructor(readonly code: HubBedWaitlistErrorCode) {
    super(code);
    this.name = 'HubBedWaitlistError';
  }
}

export const hubBedWaitlistUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

export function hubBedWaitlistExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

// Keep the original timestamp throughout parsing and dispatch. Compare its complete fraction separately.
const timestamp = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d+))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
function timeParts(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = timestamp.exec(value);
  if (!match) return null;
  const [, date, hour, minute, second, fraction, offset] = match;
  const day = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
  const epoch = Date.parse(date + 'T' + hour + ':' + minute + ':' + second + offset);
  return Number.isFinite(epoch) ? { epoch, fraction: (fraction ?? '').replace(/0+$/, '') } : null;
}
export const hubBedWaitlistTimestampValid = (value: unknown): value is string => timeParts(value) !== null;
export const hubBedWaitlistCursorValid = (value: unknown): value is HubBedWaitlistCursor =>
  hubBedWaitlistExactKeys(value, ['joinedAt', 'requestId']) && hubBedWaitlistTimestampValid(value.joinedAt) && hubBedWaitlistUuid(value.requestId);
export function compareHubBedWaitlistCursors(a: HubBedWaitlistCursor, b: HubBedWaitlistCursor): number {
  const left = timeParts(a.joinedAt)!;
  const right = timeParts(b.joinedAt)!;
  if (left.epoch !== right.epoch) return left.epoch - right.epoch;
  if (left.fraction !== right.fraction) return left.fraction < right.fraction ? -1 : 1;
  return a.requestId < b.requestId ? -1 : Number(a.requestId !== b.requestId);
}

// The PostgreSQL UTF-8 text representation excludes NUL and unpaired UTF-16 surrogates.
const representable = (text: string) => !text.includes('\0') && !/[\uD800-\uDFFF]/u.test(text);
export const hubBedWaitlistTextValid = (text: unknown, limit: number): text is string =>
  typeof text === 'string' && representable(text) && [...text.trim()].length <= limit;

export function hubBedWaitlistJoinValid(value: unknown): value is HubBedWaitlistJoin {
  return hubBedWaitlistExactKeys(value, ['requestId', 'expectedEvent', 'expectedRegistration', 'pillion', 'shareWith', 'notes', 'consent']) &&
    hubBedWaitlistUuid(value.requestId) && hubBedWaitlistUuid(value.expectedEvent) &&
    (value.expectedRegistration === null || hubBedWaitlistUuid(value.expectedRegistration)) &&
    typeof value.pillion === 'boolean' && value.consent === true &&
    hubBedWaitlistTextValid(value.shareWith, MAX_SHARE_WITH) && hubBedWaitlistTextValid(value.notes, MAX_REG_NOTES);
}
export function hubBedWaitlistActionValid(value: unknown): value is HubBedWaitlistAction {
  return hubBedWaitlistExactKeys(value, ['operationId', 'requestId', 'expectedVersion']) &&
    hubBedWaitlistUuid(value.operationId) && hubBedWaitlistUuid(value.requestId) &&
    typeof value.expectedVersion === 'number' && Number.isInteger(value.expectedVersion) &&
    value.expectedVersion >= 1 && value.expectedVersion <= 2147483647;
}

/** Count Unicode scalar values in the unescaped payload of each frame. SQL uses char_length. */
export function canonicalHubBedWaitlistJoin(ownerId: string, rideId: string, intent: HubBedWaitlistJoin): string {
  if (!ownerId || !rideId || !representable(ownerId) || !representable(rideId) || !hubBedWaitlistJoinValid(intent))
    throw new HubBedWaitlistError('invalid');
  const fields = ['hub-bed-waitlist/v1', ownerId, rideId, intent.expectedEvent, intent.expectedRegistration ?? '',
    intent.pillion ? '1' : '0', intent.shareWith.trim(), intent.notes.trim(), '1'];
  return fields.map(field => [...field].length + ':' + field).join('');
}

export function hubBedWaitlistJoinProblem(authority: HubBedWaitlistAuthority, intent: HubBedWaitlistJoin): HubBedWaitlistProblem | null {
  if (!hubBedWaitlistJoinValid(intent)) return 'invalid';
  if (!authority.actorId || authority.actorId !== authority.targetId || !authority.actorEligible || !authority.targetEligible ||
      !authority.parentPresent || !authority.eventOpen || authority.registrationsClosed || !authority.eventGeneration) return 'unavailable';
  const { capacity, registration } = authority;
  if (intent.expectedEvent !== authority.eventGeneration || intent.expectedRegistration !== registration.generation) return 'changed';
  if (authority.activeRequestId !== null) return 'already_waiting';
  const booked = registration.booking?.staying === 'group' ? (registration.booking.pillion ? 2 : 1) : 0;
  const requested = intent.pillion ? 2 : 1;
  if (requested <= booked || capacity.beds === null || capacity.taken - booked + requested <= capacity.beds) return 'use_booking';
  return null;
}

/** Caller resolves the original owner's request key and lifetime before fingerprint comparison. */
export function hubBedWaitlistJoinReplay(storedFingerprint: string, submittedFingerprint: string, request: Exclude<HubBedWaitlistRequest, { state: 'absent' }>): Exclude<HubBedWaitlistRequest, { state: 'absent' }> {
  if (storedFingerprint !== submittedFingerprint) throw new HubBedWaitlistError('conflict');
  const { state, id, rideId, version } = request;
  if (state === 'waiting') {
    const { joinedAt, expectedEvent, expectedRegistration, pillion, shareWith, notes } = request;
    return { state, id, rideId, version, joinedAt, expectedEvent, expectedRegistration, pillion, shareWith, notes };
  }
  const { decidedAt } = request;
  switch (state) {
    case 'promoted': return { state, id, rideId, version, decidedAt, registrationGeneration: request.registrationGeneration };
    case 'withdrawn': return { state, id, rideId, version, decidedAt };
    case 'closed': return { state, id, rideId, version, decidedAt, reason: request.reason };
    case 'not_joined': return { state, id, rideId, version, decidedAt, reason: request.reason };
  }
}
export type HubBedWaitlistStoredOperation = { actorId: string; expectedVersion: number; receipt: HubBedWaitlistReceipt };

/** Called after identity/erasure checks, before fresh authority, reconciliation or capacity checks. */
export function hubBedWaitlistOperationReplay(actorId: string, rideId: string, operationId: string,
  stored?: HubBedWaitlistStoredOperation, command?: { kind: HubBedWaitlistReceipt['kind']; action: HubBedWaitlistAction }): HubBedWaitlistOperation {
  if (!stored || actorId !== stored.actorId || operationId !== stored.receipt.operationId) return { state: 'absent', operationId };
  const { receipt } = stored;
  if (command && (receipt.rideId !== rideId || receipt.kind !== command.kind || receipt.requestId !== command.action.requestId ||
      stored.expectedVersion !== command.action.expectedVersion || operationId !== command.action.operationId)) throw new HubBedWaitlistError('conflict');
  if (receipt.rideId !== rideId) return { state: 'absent', operationId };
  const { requestId, kind, outcome, requestVersion, registrationGeneration } = receipt;
  return { operationId, requestId, rideId, kind, outcome, requestVersion, registrationGeneration };
}

/** Fresh action after caller's authority, generation and lock checks. The caller commits this decision atomically. */
export function hubBedWaitlistFreshActionOutcome(request: { state: HubBedWaitlistRequest['state']; version: number },
  expectedVersion: number, kind: HubBedWaitlistReceipt['kind'], registrationsClosed: boolean, partyFits: boolean): Pick<HubBedWaitlistReceipt, 'outcome' | 'requestVersion'> {
  if (request.state !== 'waiting' || request.version !== 1 || expectedVersion !== request.version) throw new HubBedWaitlistError('changed');
  if (registrationsClosed) return { outcome: 'closed', requestVersion: 2 };
  if (kind === 'withdraw') return { outcome: 'withdrawn', requestVersion: 2 };
  return partyFits ? { outcome: 'promoted', requestVersion: 2 } : { outcome: 'capacity_unavailable', requestVersion: 1 };
}
