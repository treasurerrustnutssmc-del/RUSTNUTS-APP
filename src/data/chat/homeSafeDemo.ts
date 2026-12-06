import { directProblem, readProblem, withParent } from '../../domain/chat';
import {
  canonicalHomeSafeIntent, homeSafeBody, homeSafeFreshnessProblem, homeSafeOwnerProblem,
  isHomeSafeUuid, normaliseHomeSafeIntent, HomeSafeError, HOME_SAFE_ACCOUNT_CHANGED,
  HOME_SAFE_CONFLICT, HOME_SAFE_INVALID_REQUEST, HOME_SAFE_RECIPIENTS_CHANGED, HOME_SAFE_ROOM_UNAVAILABLE,
  type HomeSafeIntent, type HomeSafeItem, type HomeSafeReceipt, type HomeSafeRoom,
} from '../../domain/homeSafe';
import { postingRulesProblem } from '../../domain/postingRules';
import { NotAllowedError } from '../clubContext';
import { openDirect, sendMessage, type ChatCtx, type ChatData } from './demoChatActions';

type DemoContext = Omit<ChatCtx, 'chat'>;
type MessageReference = {
  recipientId: string | null;
  roomKind?: HomeSafeRoom;
  conversationId: string;
  conversationInstance: symbol;
  messageId: string;
};
type StoredReceipt = Omit<HomeSafeReceipt, 'items'> & { fingerprint: string; references: MessageReference[] };
type DemoSnapshot = {
  chat: ChatData;
  conversations: ReadonlyMap<string, symbol>;
  receipts: ReadonlyMap<string, ReadonlyMap<string, StoredReceipt>>;
};

// A new ordinary DM can reuse a deleted DM's ID. Each uninterrupted instance gets its own token.
function conversationInstances(chat: ChatData, previous: ReadonlyMap<string, symbol> = new Map()): ReadonlyMap<string, symbol> {
  return new Map(chat.conversations.map(({ id }) => [id, previous.get(id) ?? Symbol()]));
}

/** Owns the ordinary demo chat state and the request keys that must commit with it. */
export function createHomeSafeDemoReceipts(sha256: (value: string) => Promise<string>, initialChat: ChatData) {
  let state: DemoSnapshot = { chat: initialChat, conversations: conversationInstances(initialChat), receipts: new Map() };
  const erasedOwners = new Set<string>();
  const listeners = new Set<() => void>();

  function ownerOf(me: DemoContext['me']): string {
    if (me && erasedOwners.has(me.id)) throw new HomeSafeError(HOME_SAFE_ACCOUNT_CHANGED, 'account_changed');
    const problem = homeSafeOwnerProblem(me);
    if (problem) throw new HomeSafeError(problem, 'invalid');
    return me!.id;
  }

  function recipientProblem(ctx: ChatCtx, recipientId: string): string | null {
    const target = erasedOwners.has(recipientId) ? undefined : ctx.club.members.find(member => member.id === recipientId);
    return directProblem(ctx.me, target, ctx.chat.blocks);
  }

  function receiptFrom(stored: StoredReceipt, context: DemoContext, snapshot: DemoSnapshot): HomeSafeReceipt {
    const { requestId, declaredAt, recordedAt, total, references, version } = stored;
    const ctx = { ...context, chat: snapshot.chat };
    const items = references.map(({ recipientId, roomKind, conversationId, conversationInstance, messageId }): HomeSafeItem => {
      const unavailable: HomeSafeItem = { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' };
      const conversation = ctx.chat.conversations.find(candidate => candidate.id === conversationId);
      const sameConversation = snapshot.conversations.get(conversationId) === conversationInstance;
      if (roomKind) {
        if (!sameConversation || conversation?.kind !== roomKind) return unavailable;
      } else {
        if (recipientId === null || recipientProblem(ctx, recipientId)) return unavailable;
        if (!sameConversation) return { recipientId, conversationId: null, messageId: null, outcome: 'removed' };
        if (conversation?.kind !== 'direct' || !conversation.memberIds.includes(recipientId)) return unavailable;
      }
      if (readProblem(ctx.me, conversation, ctx.club)) return unavailable;

      const message = ctx.chat.messages.find(candidate => candidate.id === messageId);
      const destination = { recipientId, ...(roomKind ? { roomKind } : {}), conversationId };
      if (!message || message.removedAt) return { ...destination, messageId: null, outcome: 'removed' };
      if (message.conversationId !== conversationId || message.authorId !== ctx.me?.id) return unavailable;
      return { ...destination, messageId, outcome: 'saved' };
    });
    return { ...(version ? { version } : {}), requestId, declaredAt, recordedAt, total, items };
  }

  function withChat(chat: ChatData): DemoSnapshot {
    const conversations = chat.conversations === state.chat.conversations
      ? state.conversations
      : conversationInstances(chat, state.conversations);
    return { ...state, chat, conversations };
  }

  function commit(next: DemoSnapshot): void {
    state = next;
    // Notification failures can surface after commit. Keep notifying subscribers and retain the key.
    let failure: { error: unknown } | undefined;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }

  return {
    getChat: () => state.chat,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setChat(next: ChatData | ((chat: ChatData) => ChatData)): void {
      const chat = typeof next === 'function' ? next(state.chat) : next;
      if (chat !== state.chat) commit(withChat(chat));
    },

    async send(intent: HomeSafeIntent, readContext: () => DemoContext, guard?: () => void): Promise<HomeSafeReceipt> {
      guard?.();
      const ownerId = ownerOf(readContext().me);
      const frozen = normaliseHomeSafeIntent(intent);
      const { requestId, recipientIds, declaredAt, roomKinds } = frozen;
      const fingerprint = await sha256(canonicalHomeSafeIntent(frozen));

      guard?.();
      const context = readContext();
      if (context.me?.id !== ownerId) throw new HomeSafeError(HOME_SAFE_ACCOUNT_CHANGED, 'account_changed');
      ownerOf(context.me);

      // The commit below has no awaits. Concurrent hash completions use the latest chat and key.
      const ownerReceipts = state.receipts.get(ownerId);
      const previous = ownerReceipts?.get(requestId);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new HomeSafeError(HOME_SAFE_CONFLICT, 'conflict');
        return receiptFrom(previous, context, state);
      }

      const freshness = homeSafeFreshnessProblem(declaredAt, context.now);
      if (freshness) throw new HomeSafeError(freshness, 'invalid');
      const posting = postingRulesProblem(context.me);
      if (posting) throw new HomeSafeError(posting, 'invalid');

      const body = homeSafeBody(declaredAt);
      const deliveries: Omit<MessageReference, 'conversationInstance'>[] = [];
      let chat = state.chat;
      for (const recipientId of recipientIds) {
        const ctx = { ...context, chat };
        if (recipientProblem(ctx, recipientId)) throw new HomeSafeError(HOME_SAFE_RECIPIENTS_CHANGED, 'changed');
        const opened = openDirect(ctx, recipientId);
        const conversations = opened.chat.conversations;
        const conversation = conversations.find(candidate => candidate.id === opened.id);
        if (conversation?.kind !== 'direct' || conversation.memberIds.length !== 2 ||
            !conversation.memberIds.includes(ownerId) || !conversation.memberIds.includes(recipientId)) {
          const problem = readProblem(context.me, withParent(conversation, conversations), context.club);
          if (problem) throw new NotAllowedError(problem);
          throw new HomeSafeError(HOME_SAFE_RECIPIENTS_CHANGED, 'changed');
        }
        const sent = sendMessage({ ...context, chat: opened.chat }, opened.id, body, []);
        chat = sent.chat;
        deliveries.push({ recipientId, conversationId: opened.id, messageId: sent.id });
      }
      for (const roomKind of roomKinds ?? []) {
        const rooms = chat.conversations.filter(candidate => candidate.kind === roomKind);
        if (rooms.length !== 1 || readProblem(context.me, rooms[0], context.club)) {
          throw new HomeSafeError(HOME_SAFE_ROOM_UNAVAILABLE, 'changed');
        }
        const conversationId = rooms[0].id;
        const sent = sendMessage({ ...context, chat }, conversationId, body, []);
        chat = sent.chat;
        deliveries.push({ recipientId: null, roomKind, conversationId, messageId: sent.id });
      }

      const next = withChat(chat);
      const references = deliveries.map(ref => ({ ...ref, conversationInstance: next.conversations.get(ref.conversationId)! }));
      const stored: StoredReceipt = { ...(roomKinds ? { version: 2 } : {}), requestId, declaredAt,
        recordedAt: new Date(context.now).toISOString(), total: references.length, fingerprint, references };
      const keys = new Map(ownerReceipts).set(requestId, stored);
      const receipts = new Map(state.receipts).set(ownerId, keys);
      const result = receiptFrom(stored, context, next);
      try {
        commit({ ...next, receipts });
      } catch {
        throw new HomeSafeError('Not confirmed yet.', 'uncertain');
      }
      return result;
    },

    check(requestId: string, context: DemoContext): HomeSafeReceipt | null {
      const ownerId = ownerOf(context.me);
      if (!isHomeSafeUuid(requestId)) throw new HomeSafeError(HOME_SAFE_INVALID_REQUEST, 'invalid');
      const stored = state.receipts.get(ownerId)?.get(requestId.toLowerCase());
      return stored ? receiptFrom(stored, context, state) : null;
    },

    removeOwner(ownerId: string): void {
      erasedOwners.add(ownerId);
      const receipts = new Map(state.receipts);
      receipts.delete(ownerId);
      state = { ...state, receipts };
    },
  };
}
