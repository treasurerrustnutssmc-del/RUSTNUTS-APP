import { directProblem, memberProblem, type Block } from './chat';
import { isRealIsoDate } from './dates';
import { melbourneDateShown } from './rides';
import type { Member } from './types';

export const HOME_SAFE_ROOMS = ['club', 'family'] as const;
export type HomeSafeRoom = typeof HOME_SAFE_ROOMS[number];
export type HomeSafeIntent = { requestId: string; recipientIds: string[]; roomKinds?: HomeSafeRoom[]; declaredAt: string };
export type HomeSafeItem = {
  roomKind?: HomeSafeRoom;
  recipientId: string | null;
  conversationId: string | null;
  messageId: string | null;
  outcome: 'saved' | 'removed' | 'unavailable';
};
export type HomeSafeReceipt = {
  version?: 2;
  requestId: string;
  declaredAt: string;
  recordedAt: string;
  total: number;
  items: HomeSafeItem[];
};

export type HomeSafeErrorKind = 'invalid' | 'changed' | 'conflict' | 'uncertain' | 'account_changed';

export class HomeSafeError extends Error {
  constructor(message: string, readonly kind: HomeSafeErrorKind) {
    super(message);
  }
}

export const HOME_SAFE_COUNT = 'Choose 1 to 5 members.';
export const HOME_SAFE_INVALID_ROOMS = 'Choose Whole club or Family chat once each.';
export const HOME_SAFE_ROOM_UNAVAILABLE = 'That chat is unavailable. Review where you’re sending.';
export const HOME_SAFE_DUPLICATE = 'Choose each member only once.';
export const HOME_SAFE_CONFLICT = 'This check-in request was already used for different details.';
export const HOME_SAFE_EXPIRED = 'This check-in is too old to send. Check your chats before starting again.';
export const HOME_SAFE_FUTURE = 'The check-in time is ahead of the server. Check your phone’s clock.';
export const HOME_SAFE_RECIPIENTS_CHANGED = 'Your recipients changed. Review who you’re messaging.';
export const HOME_SAFE_ACCOUNT_CHANGED = 'Your account or access changed.';
export const HOME_SAFE_INVALID_REQUEST = 'This check-in request is invalid.';
export const HOME_SAFE_INVALID_TIME = 'The check-in time is invalid.';
export const HOME_SAFE_MAX_RECIPIENTS = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANT = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const melbourneClock = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function isHomeSafeUuid(id: unknown): id is string {
  return typeof id === 'string' && UUID.test(id);
}

// Demo members have non-UUID IDs. Normalise the spelling of live UUIDs only.
const normaliseRecipient = (id: string): string => isHomeSafeUuid(id) ? id.toLowerCase() : id;

function instantMillis(value: string): number {
  const match = typeof value === 'string' ? INSTANT.exec(value) : null;
  if (!match || !isRealIsoDate(match[1])) return NaN;
  return Date.parse(value.replace(/(\.\d{3})\d+/, '$1'));
}

export function homeSafeOwnerProblem(me: Member | null): string | null {
  return memberProblem(me) ?? (me?.status === 'introduced' ? 'Private chats open up once you’re an FNG.' : null);
}

export function homeSafeCandidates(me: Member | null, members: readonly Member[], blocks: Block[]): Member[] {
  return members.filter(member => !directProblem(me, member, blocks));
}

export function homeSafeIntentProblem(intent: HomeSafeIntent): string | null {
  if (!isHomeSafeUuid(intent.requestId)) return HOME_SAFE_INVALID_REQUEST;
  const { recipientIds } = intent;
  const rooms = intent.roomKinds === undefined ? [] : intent.roomKinds;
  if (!Array.isArray(rooms) || rooms.length > HOME_SAFE_ROOMS.length ||
      [...rooms].some(room => !HOME_SAFE_ROOMS.includes(room)) || new Set(rooms).size !== rooms.length) return HOME_SAFE_INVALID_ROOMS;
  if (!Array.isArray(recipientIds) || (!recipientIds.length && !rooms.length) || recipientIds.length > HOME_SAFE_MAX_RECIPIENTS ||
      [...recipientIds].some(id => typeof id !== 'string' || !id.trim())) return HOME_SAFE_COUNT;
  if (new Set(recipientIds.map(normaliseRecipient)).size !== recipientIds.length) return HOME_SAFE_DUPLICATE;
  if (!Number.isFinite(instantMillis(intent.declaredAt))) return HOME_SAFE_INVALID_TIME;
  return null;
}

export function normaliseHomeSafeIntent(intent: HomeSafeIntent): HomeSafeIntent {
  const problem = homeSafeIntentProblem(intent);
  if (problem) throw new HomeSafeError(problem, 'invalid');
  return {
    requestId: intent.requestId.toLowerCase(),
    recipientIds: intent.recipientIds.map(normaliseRecipient).sort(),
    ...(intent.roomKinds?.length ? { roomKinds: [...intent.roomKinds].sort() } : {}),
    declaredAt: new Date(instantMillis(intent.declaredAt)).toISOString(),
  };
}

export function canonicalHomeSafeIntent(intent: HomeSafeIntent): string {
  const { recipientIds, roomKinds, declaredAt } = normaliseHomeSafeIntent(intent);
  return JSON.stringify(roomKinds ? [2, recipientIds, roomKinds, declaredAt] : [1, recipientIds, declaredAt]);
}

export function homeSafeFreshnessProblem(declaredAt: string, now: string): string | null {
  const declared = instantMillis(declaredAt);
  const current = instantMillis(now);
  if (!Number.isFinite(declared) || !Number.isFinite(current)) return HOME_SAFE_INVALID_TIME;
  if (declared > current + 2 * 60_000) return HOME_SAFE_FUTURE;
  if (current > declared + 30 * 60_000) return HOME_SAFE_EXPIRED;
  return null;
}

export function homeSafeBody(declaredAt: string): string {
  const instant = instantMillis(declaredAt);
  if (!Number.isFinite(instant)) throw new HomeSafeError(HOME_SAFE_INVALID_TIME, 'invalid');
  const time = melbourneClock.format(instant);
  return "I'm home safe.\nChecked in at " + time + ' on ' + melbourneDateShown(new Date(instant).toISOString()) + ' (Melbourne time).';
}
