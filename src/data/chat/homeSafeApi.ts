import {
  HOME_SAFE_ACCOUNT_CHANGED, HOME_SAFE_CONFLICT, HOME_SAFE_COUNT, HOME_SAFE_DUPLICATE, HOME_SAFE_EXPIRED,
  HOME_SAFE_FUTURE, HOME_SAFE_INVALID_REQUEST, HOME_SAFE_INVALID_TIME, HOME_SAFE_MAX_RECIPIENTS,
  HOME_SAFE_INVALID_ROOMS, HOME_SAFE_RECIPIENTS_CHANGED, HOME_SAFE_ROOM_UNAVAILABLE, HOME_SAFE_ROOMS,
  HomeSafeError, isHomeSafeUuid, normaliseHomeSafeIntent,
  type HomeSafeErrorKind, type HomeSafeIntent, type HomeSafeItem, type HomeSafeReceipt, type HomeSafeRoom,
} from '../../domain/homeSafe';
import { AGREE_FIRST } from '../../domain/postingRules';

export type HomeSafeGuard = () => boolean;
export interface HomeSafeApi {
  sendHomeSafe(intent: HomeSafeIntent, current?: HomeSafeGuard): Promise<HomeSafeReceipt>;
  checkHomeSafe(requestId: string, current?: HomeSafeGuard): Promise<HomeSafeReceipt | null>;
}

type HomeSafeRpcArgs = {
  send_home_safe: { p_request: string; p_recipients: string[]; p_declared_at: string };
  send_home_safe_v2: { p_request: string; p_recipients: string[]; p_rooms: HomeSafeRoom[]; p_declared_at: string };
  home_safe_receipt: { p_request: string };
};
type RpcError = { code?: string; message?: string };
export type HomeSafeRpc = <N extends keyof HomeSafeRpcArgs>(name: N, args: HomeSafeRpcArgs[N], current?: HomeSafeGuard) =>
  PromiseLike<{ data: unknown; error: RpcError | null }>;

/** Exact server refusals establish that this invocation made no writes. */
export class HomeSafeRpcRefusal extends HomeSafeError {}

export const homeSafeUnconfirmed = () => new HomeSafeError('Not confirmed yet.', 'uncertain');

const refusals = new Map<string, HomeSafeErrorKind>([
  [HOME_SAFE_COUNT, 'invalid'],
  [HOME_SAFE_INVALID_ROOMS, 'invalid'],
  [HOME_SAFE_ROOM_UNAVAILABLE, 'changed'],
  [HOME_SAFE_DUPLICATE, 'invalid'],
  [HOME_SAFE_INVALID_REQUEST, 'invalid'],
  [HOME_SAFE_INVALID_TIME, 'invalid'],
  [HOME_SAFE_FUTURE, 'invalid'],
  [HOME_SAFE_EXPIRED, 'invalid'],
  [AGREE_FIRST, 'invalid'],
  [HOME_SAFE_RECIPIENTS_CHANGED, 'changed'],
  ['No such chat.', 'changed'],
  ['That’s a private chat.', 'changed'],
  ['You can’t message them.', 'changed'],
  [HOME_SAFE_CONFLICT, 'conflict'],
  [HOME_SAFE_ACCOUNT_CHANGED, 'account_changed'],
  ['Sign in first.', 'account_changed'],
  ['Only approved members can do that.', 'account_changed'],
  ['Private chats open up once you’re an FNG.', 'account_changed'],
  ['Family can only use the Family chat.', 'account_changed'],
]);

function rpcFailure(error: RpcError): HomeSafeError {
  if (error.code !== 'P0001' || !error.message) return homeSafeUnconfirmed();
  const kind = refusals.get(error.message);
  return kind ? new HomeSafeRpcRefusal(error.message, kind) : homeSafeUnconfirmed();
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isoUtcMillis = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const millis = Date.parse(value);
  return Number.isFinite(millis) && new Date(millis).toISOString() === value;
};
const opaqueId = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
type IdCheck = (value: unknown) => value is string;

function receiptItem(row: unknown, isId: IdCheck, withRooms: boolean): HomeSafeItem {
  if (!record(row)) throw homeSafeUnconfirmed();
  const { recipientId, roomKind, conversationId, messageId, outcome } = row;
  const nullable = (id: unknown): id is string | null => id === null || isId(id);
  if (!nullable(recipientId) || !nullable(conversationId) || !nullable(messageId)) throw homeSafeUnconfirmed();
  if (roomKind != null) {
    if (!withRooms || (roomKind !== 'club' && roomKind !== 'family') ||
        recipientId !== null || conversationId === null) throw homeSafeUnconfirmed();
    if (outcome === 'saved' && messageId !== null || outcome === 'removed' && messageId === null) {
      return { recipientId, roomKind, conversationId, messageId, outcome };
    }
    throw homeSafeUnconfirmed();
  }
  switch (outcome) {
    case 'saved':
      if (recipientId === null || conversationId === null || messageId === null) throw homeSafeUnconfirmed();
      break;
    case 'removed':
      if (recipientId === null || messageId !== null) throw homeSafeUnconfirmed();
      break;
    case 'unavailable':
      if (recipientId !== null || conversationId !== null || messageId !== null) throw homeSafeUnconfirmed();
      break;
    default:
      throw homeSafeUnconfirmed();
  }
  return { recipientId, conversationId, messageId, outcome };
}

// Redacted slots carry no audience information. Visible slots must still fit a possible
// canonical sequence of up to five people followed by one or both selected rooms.
function fitsRoomLayout(items: HomeSafeItem[], rooms: readonly HomeSafeRoom[]): boolean {
  const people = items.length - rooms.length;
  return people >= 0 && people <= HOME_SAFE_MAX_RECIPIENTS && items.every((item, index) =>
    item.outcome === 'unavailable' || (index < people ? item.recipientId !== null : item.roomKind === rooms[index - people]));
}

function receiptFrom(row: unknown, expectedId: string, isId: IdCheck): HomeSafeReceipt {
  if (!record(row)) throw homeSafeUnconfirmed();
  const { requestId, declaredAt, recordedAt, total, items, version } = row;
  if (version !== undefined && version !== 2) throw homeSafeUnconfirmed();
  const max = HOME_SAFE_MAX_RECIPIENTS + (version === 2 ? HOME_SAFE_ROOMS.length : 0);
  if (!isHomeSafeUuid(requestId) || requestId.toLowerCase() !== expectedId.toLowerCase() ||
      !isoUtcMillis(declaredAt) || !isoUtcMillis(recordedAt) ||
      typeof total !== 'number' || !Number.isInteger(total) || total < 1 || total > max ||
      !Array.isArray(items) || items.length !== total) throw homeSafeUnconfirmed();
  const parsed = Array.from(items, item => receiptItem(item, isId, version === 2));
  if (version === 2 && !fitsRoomLayout(parsed, HOME_SAFE_ROOMS) &&
      !HOME_SAFE_ROOMS.some(room => fitsRoomLayout(parsed, [room]))) throw homeSafeUnconfirmed();
  for (const key of ['recipientId', 'conversationId', 'messageId'] as const) {
    const visible = parsed.flatMap(item => item[key] === null ? [] : [item[key]]);
    if (new Set(visible.map(id => isHomeSafeUuid(id) ? id.toLowerCase() : id)).size !== visible.length) {
      throw homeSafeUnconfirmed();
    }
  }
  return { ...(version === 2 ? { version } : {}), requestId: requestId.toLowerCase(), declaredAt, recordedAt, total, items: parsed };
}

/** SQL sends a canonical, redacted projection. Whitelist fields before exposing it. */
export function homeSafeReceiptFromJson(raw: unknown, requestId: string): HomeSafeReceipt {
  if (!record(raw) || !Array.isArray(raw.items) || raw.items.length > HOME_SAFE_MAX_RECIPIENTS + HOME_SAFE_ROOMS.length) throw homeSafeUnconfirmed();
  return receiptFrom({
    version: raw.version, requestId: raw.request_id, declaredAt: raw.declared_at, recordedAt: raw.recorded_at, total: raw.total,
    items: Array.from(raw.items, item => {
      if (!record(item)) throw homeSafeUnconfirmed();
      return {
        roomKind: item.room_kind, recipientId: item.recipient_id, conversationId: item.conversation_id,
        messageId: item.message_id, outcome: item.outcome,
      };
    }),
  }, requestId, isHomeSafeUuid);
}

/** Even a well-shaped receipt must match the retained intent before it can resolve it. */
export function homeSafeReceiptForIntent(raw: unknown, intent: HomeSafeIntent): HomeSafeReceipt {
  const receipt = receiptFrom(raw, intent.requestId, opaqueId);
  const rooms = intent.roomKinds ?? [];
  if (receipt.declaredAt !== intent.declaredAt || receipt.version !== (rooms.length ? 2 : undefined) ||
      receipt.total !== intent.recipientIds.length + rooms.length ||
      receipt.items.some((item, index) => item.outcome !== 'unavailable' && (index < intent.recipientIds.length
        ? item.recipientId !== intent.recipientIds[index] : item.roomKind !== rooms[index - intent.recipientIds.length]))) {
    throw homeSafeUnconfirmed();
  }
  return receipt;
}

/** A refresh can redact or reveal a reference, but it cannot change the saved fact or a known reference. */
export function homeSafeReceiptForConfirmation(raw: unknown, saved: HomeSafeReceipt): HomeSafeReceipt {
  const receipt = receiptFrom(raw, saved.requestId, opaqueId);
  const refs = ['recipientId', 'conversationId', 'messageId'] as const;
  if (receipt.version !== saved.version || receipt.declaredAt !== saved.declaredAt ||
      receipt.recordedAt !== saved.recordedAt || receipt.total !== saved.total ||
      receipt.items.some((item, index) => {
        const previous = saved.items[index];
        if (previous.outcome !== 'unavailable' && item.outcome !== 'unavailable' && previous.roomKind !== item.roomKind) return true;
        return refs.some(key => item[key] !== null && previous[key] !== null && item[key] !== previous[key]);
      })) throw homeSafeUnconfirmed();
  return receipt;
}

export function createHomeSafeApi(rpc: HomeSafeRpc): HomeSafeApi {
  async function invoke<N extends keyof HomeSafeRpcArgs>(
    name: N, args: HomeSafeRpcArgs[N], current?: HomeSafeGuard,
  ): Promise<unknown> {
    try {
      const { data, error } = await rpc(name, args, current);
      if (name === 'send_home_safe_v2' && error?.code === 'PGRST202') {
        throw new HomeSafeRpcRefusal('Shared chat check-ins aren’t available yet. Deselect the shared chats to send privately.', 'invalid');
      }
      if (error !== null) throw rpcFailure(error);
      return data;
    } catch (error) {
      if (error instanceof HomeSafeError) throw error;
      throw homeSafeUnconfirmed();
    }
  }

  return {
    async sendHomeSafe(intent, current) {
      const frozen = normaliseHomeSafeIntent(intent);
      const { requestId, recipientIds, declaredAt, roomKinds } = frozen;
      if (!recipientIds.every(isHomeSafeUuid)) throw new HomeSafeError(HOME_SAFE_RECIPIENTS_CHANGED, 'invalid');
      const args = { p_request: requestId, p_recipients: recipientIds, p_declared_at: declaredAt };
      const raw = roomKinds
        ? await invoke('send_home_safe_v2', { ...args, p_rooms: roomKinds }, current)
        : await invoke('send_home_safe', args, current);
      return homeSafeReceiptForIntent(homeSafeReceiptFromJson(raw, requestId), frozen);
    },
    async checkHomeSafe(requestId, current) {
      if (!isHomeSafeUuid(requestId)) throw new HomeSafeError(HOME_SAFE_INVALID_REQUEST, 'invalid');
      const raw = await invoke('home_safe_receipt', { p_request: requestId.toLowerCase() }, current);
      return raw === null ? null : homeSafeReceiptFromJson(raw, requestId);
    },
  };
}
