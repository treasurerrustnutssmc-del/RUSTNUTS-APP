import {
  compareHubBedWaitlistCursors as compareCursor, hubBedWaitlistCursorValid as cursorValid, hubBedWaitlistTimestampValid as isoTime,
  HubBedWaitlistError, hubBedWaitlistActionValid, hubBedWaitlistExactKeys as exact, hubBedWaitlistJoinValid,
  hubBedWaitlistTextValid, hubBedWaitlistUuid as uuid,
  type HubBedWaitlistAction, type HubBedWaitlistApi, type HubBedWaitlistBaseline,
  type HubBedWaitlistCapacity, type HubBedWaitlistCursor, type HubBedWaitlistJoin,
  type HubBedWaitlistOperation, type HubBedWaitlistOwn, type HubBedWaitlistPage,
  type HubBedWaitlistReceipt, type HubBedWaitlistRequest,
} from '../domain/hubBedWaitlist';
import { MAX_REG_NOTES, MAX_SHARE_WITH } from '../domain/hubs';

export type { HubBedWaitlistApi } from '../domain/hubBedWaitlist';
type RpcArgs = {
  hub_bed_waitlist_state: { p_ride: string; p_request: string | null };
  join_hub_bed_waitlist: { p_ride: string; p_intent: HubBedWaitlistJoin };
  withdraw_hub_bed_waitlist: { p_ride: string; p_action: HubBedWaitlistAction };
  hub_bed_waitlist_review: { p_ride: string; p_after: HubBedWaitlistCursor | null; p_limit: number };
  promote_hub_bed_waitlist: { p_ride: string; p_action: HubBedWaitlistAction };
  hub_bed_waitlist_operation: { p_ride: string; p_operation: string };
};
type RpcError = { code?: string; message?: string };
export type HubBedWaitlistRpc = <N extends keyof RpcArgs>(name: N, args: RpcArgs[N], current?: () => boolean) =>
  PromiseLike<{ data: unknown; error: RpcError | null }>;

function check(condition: unknown, code: 'invalid' | 'uncertain' = 'uncertain'): asserts condition {
  if (!condition) throw new HubBedWaitlistError(code);
}
const nullableId = (value: unknown): value is string | null => value === null || uuid(value);
const bounded = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function capacityFrom(value: unknown): HubBedWaitlistCapacity {
  check(exact(value, ['beds', 'taken']) && (value.beds === null || bounded(value.beds, 1, 500)) && bounded(value.taken, 0, Number.MAX_SAFE_INTEGER));
  return { beds: value.beds, taken: value.taken };
}
function baselineFrom(value: unknown): HubBedWaitlistBaseline {
  check(exact(value, ['booking', 'generation']) && nullableId(value.generation));
  const { booking, generation } = value;
  if (booking === null) return { generation, booking };
  check(generation !== null && exact(booking, ['staying', 'pillion', 'shareWith', 'notes']));
  const { staying, pillion, shareWith, notes } = booking;
  check((staying === 'group' || staying === 'own' || staying === 'camping' || staying === 'day') && typeof pillion === 'boolean' &&
    hubBedWaitlistTextValid(shareWith, MAX_SHARE_WITH) && hubBedWaitlistTextValid(notes, MAX_REG_NOTES));
  return { generation, booking: { staying, pillion, shareWith, notes } };
}

export function hubBedWaitlistRequestFromJson(raw: unknown, rideId: string, requestId: string | null = null): HubBedWaitlistRequest {
  check(uuid(rideId) && nullableId(requestId) && record(raw));
  const { state, id } = raw;
  if (state === 'absent') {
    check(exact(raw, ['state', 'id']) && id === requestId);
    return { state, id: requestId };
  }
  check(uuid(id) && (requestId === null || id === requestId) && raw.rideId === rideId);
  const { version } = raw;
  const keys = ['state', 'id', 'rideId', 'version'];
  if (state === 'waiting') {
    check(exact(raw, [...keys, 'joinedAt', 'expectedEvent', 'expectedRegistration', 'pillion', 'shareWith', 'notes']));
    const { joinedAt, expectedEvent, expectedRegistration, pillion, shareWith, notes } = raw;
    check(version === 1 && isoTime(joinedAt) && uuid(expectedEvent) && nullableId(expectedRegistration) && typeof pillion === 'boolean' &&
      hubBedWaitlistTextValid(shareWith, MAX_SHARE_WITH) && shareWith === shareWith.trim() &&
      hubBedWaitlistTextValid(notes, MAX_REG_NOTES) && notes === notes.trim());
    return { state, id, rideId, version, joinedAt, expectedEvent, expectedRegistration, pillion, shareWith, notes };
  }
  const { decidedAt, reason, registrationGeneration } = raw;
  check(isoTime(decidedAt));
  keys.push('decidedAt');
  if (state === 'not_joined') {
    check(exact(raw, [...keys, 'reason']) && version === 1 && (reason === 'already_waiting' || reason === 'use_booking'));
    return { state, id, rideId, version, decidedAt, reason };
  }
  check(version === 2);
  if (state === 'withdrawn') {
    check(exact(raw, keys));
    return { state, id, rideId, version, decidedAt };
  }
  if (state === 'promoted') {
    check(exact(raw, [...keys, 'registrationGeneration']) && uuid(registrationGeneration));
    return { state, id, rideId, version, decidedAt, registrationGeneration };
  }
  check(state === 'closed' && exact(raw, [...keys, 'reason']) && (reason === 'registration_changed' || reason === 'event_changed' ||
    reason === 'ineligible' || reason === 'parent_removed' || reason === 'registrations_closed'));
  return { state, id, rideId, version, decidedAt, reason };
}

export function hubBedWaitlistOwnFromJson(raw: unknown, rideId: string, requestId: string | null = null): HubBedWaitlistOwn {
  check(exact(raw, ['rideId', 'eventGeneration', 'registration', 'capacity', 'request']) && raw.rideId === rideId);
  const request = hubBedWaitlistRequestFromJson(raw.request, rideId, requestId);
  const { eventGeneration } = raw;
  if (eventGeneration === null) {
    check(raw.registration === null && raw.capacity === null && request.state !== 'waiting' && request.state !== 'absent');
    return { rideId, eventGeneration, registration: null, capacity: null, request };
  }
  check(uuid(eventGeneration));
  const registration = baselineFrom(raw.registration);
  const capacity = capacityFrom(raw.capacity);
  if (request.state === 'waiting') check(request.expectedEvent === eventGeneration && request.expectedRegistration === registration.generation);
  return { rideId, eventGeneration, registration, capacity, request };
}

export function hubBedWaitlistPageFromJson(raw: unknown, rideId: string, after: HubBedWaitlistCursor | null = null, limit = 50): HubBedWaitlistPage {
  check(uuid(rideId) && (after === null || cursorValid(after)) && bounded(limit, 1, 50) &&
    exact(raw, ['rideId', 'capacity', 'items', 'next']) && raw.rideId === rideId && Array.isArray(raw.items) && raw.items.length <= limit);
  const capacity = capacityFrom(raw.capacity);
  let previous = after;
  const seenRequests = new Set<string>();
  const seenMembers = new Set<string>();
  const items: HubBedWaitlistPage['items'] = [];
  for (const item of raw.items) {
    check(exact(item, ['request', 'member', 'registration']) && exact(item.member, ['id', 'name']) &&
      uuid(item.member.id) && typeof item.member.name === 'string');
    const request = hubBedWaitlistRequestFromJson(item.request, rideId);
    check(request.state === 'waiting' && !seenRequests.has(request.id) && !seenMembers.has(item.member.id));
    check(items.length === 0 || items[0].request.expectedEvent === request.expectedEvent);
    const position = { joinedAt: request.joinedAt, requestId: request.id };
    check(!previous || compareCursor(previous, position) < 0);
    previous = position;
    seenRequests.add(request.id);
    seenMembers.add(item.member.id);
    const registration = baselineFrom(item.registration);
    check(registration.generation === request.expectedRegistration);
    items.push({ request, member: { id: item.member.id, name: item.member.name }, registration });
  }
  const { next } = raw;
  check(next === null || (cursorValid(next) && items.length > 0 && previous && compareCursor(next, previous) === 0));
  return { rideId, capacity, items, next };
}

function receiptFrom(raw: unknown, rideId: string, operationId: string): HubBedWaitlistReceipt {
  check(uuid(rideId) && uuid(operationId) && exact(raw, ['operationId', 'requestId', 'rideId', 'kind', 'outcome', 'requestVersion', 'registrationGeneration']) &&
    raw.operationId === operationId && raw.rideId === rideId && uuid(raw.requestId));
  const { kind, outcome, requestId, requestVersion, registrationGeneration } = raw;
  check(kind === 'promote' || kind === 'withdraw');
  check(outcome === 'closed' || (kind === 'withdraw' && outcome === 'withdrawn') ||
    (kind === 'promote' && (outcome === 'promoted' || outcome === 'capacity_unavailable')));
  check(typeof requestVersion === 'number' && requestVersion === (outcome === 'capacity_unavailable' ? 1 : 2));
  check(nullableId(registrationGeneration) && (outcome === 'promoted') === (registrationGeneration !== null));
  return { operationId, requestId, rideId, kind, outcome, requestVersion, registrationGeneration };
}
export function hubBedWaitlistReceiptFromJson(raw: unknown, rideId: string, kind: HubBedWaitlistReceipt['kind'], action: HubBedWaitlistAction): HubBedWaitlistReceipt {
  check(hubBedWaitlistActionValid(action));
  const receipt = receiptFrom(raw, rideId, action.operationId);
  check(receipt.kind === kind && receipt.requestId === action.requestId && action.expectedVersion === 1);
  return receipt;
}
export function hubBedWaitlistOperationFromJson(raw: unknown, rideId: string, operationId: string): HubBedWaitlistOperation {
  check(uuid(rideId) && uuid(operationId));
  if (exact(raw, ['state', 'operationId']) && raw.state === 'absent' && raw.operationId === operationId) return { state: 'absent', operationId };
  return receiptFrom(raw, rideId, operationId);
}

function rpcFailure({ code, message }: RpcError): HubBedWaitlistError {
  if (code === '22023' && message === 'HUB_WAITLIST_INVALID') return new HubBedWaitlistError('invalid');
  if (code === '42501' && message === 'HUB_WAITLIST_UNAVAILABLE') return new HubBedWaitlistError('unavailable');
  if (code === '40001' && message === 'HUB_WAITLIST_CHANGED') return new HubBedWaitlistError('changed');
  if (code === '22023' && message === 'HUB_WAITLIST_CONFLICT') return new HubBedWaitlistError('conflict');
  if (code === 'PGRST202') return new HubBedWaitlistError('unsupported');
  return new HubBedWaitlistError('uncertain');
}

export function createHubBedWaitlistApi(rpc: HubBedWaitlistRpc): HubBedWaitlistApi {
  async function call<N extends keyof RpcArgs>(name: N, args: RpcArgs[N]) {
    let response;
    try { response = await rpc(name, args); }
    catch (error) {
      if (error instanceof HubBedWaitlistError) throw error;
      throw new HubBedWaitlistError('uncertain');
    }
    if (response.error) throw rpcFailure(response.error);
    return response.data;
  }
  async function act(kind: 'withdraw' | 'promote', rideId: string, action: HubBedWaitlistAction) {
    check(uuid(rideId) && hubBedWaitlistActionValid(action), 'invalid');
    const submitted = { ...action };
    const data = await call(kind === 'withdraw' ? 'withdraw_hub_bed_waitlist' : 'promote_hub_bed_waitlist', { p_ride: rideId, p_action: submitted });
    return hubBedWaitlistReceiptFromJson(data, rideId, kind, submitted);
  }
  return {
    async state(rideId, requestId = null) {
      check(uuid(rideId) && nullableId(requestId), 'invalid');
      return hubBedWaitlistOwnFromJson(await call('hub_bed_waitlist_state', { p_ride: rideId, p_request: requestId }), rideId, requestId);
    },
    async join(rideId, intent) {
      check(uuid(rideId) && hubBedWaitlistJoinValid(intent), 'invalid');
      const submitted = { ...intent };
      const data = await call('join_hub_bed_waitlist', { p_ride: rideId, p_intent: submitted });
      const result = hubBedWaitlistRequestFromJson(data, rideId, submitted.requestId);
      check(result.state !== 'absent');
      if (result.state === 'waiting') check(result.expectedRegistration === submitted.expectedRegistration &&
        result.expectedEvent === submitted.expectedEvent && result.pillion === submitted.pillion &&
        result.shareWith === submitted.shareWith.trim() && result.notes === submitted.notes.trim());
      return result;
    },
    withdraw: (rideId, action) => act('withdraw', rideId, action),
    async review(rideId, after = null, limit = 25) {
      check(uuid(rideId) && (after === null || cursorValid(after)) && bounded(limit, 1, 50), 'invalid');
      const cursor = after && { ...after };
      const data = await call('hub_bed_waitlist_review', { p_ride: rideId, p_after: cursor, p_limit: limit });
      return hubBedWaitlistPageFromJson(data, rideId, cursor, limit);
    },
    promote: (rideId, action) => act('promote', rideId, action),
    async operation(rideId, operationId) {
      check(uuid(rideId) && uuid(operationId), 'invalid');
      return hubBedWaitlistOperationFromJson(await call('hub_bed_waitlist_operation', { p_ride: rideId, p_operation: operationId }), rideId, operationId);
    },
  };
}
