import type { FrozenPostgrestTables } from './frozenPostgrestTransport';
import { POLL_FIELDS, toMessage, type MessageRow } from './chat/liveChat';
import type { Message } from '../domain/chat';
import type { BookmarkRef, BookmarkTarget } from '../domain/memberBookmarks';

export async function readPinnedSavedMessageRow(client: FrozenPostgrestTables, id: string, guard: () => void): Promise<Message | null> {
  guard();
  const {data,error} = await client.from('messages').select(POLL_FIELDS).eq('id',id).maybeSingle();
  guard();
  if (error) throw new Error('Saved message could not be read. Try again.');
  if (!data || data.id !== id || data.removed_at) return null;
  return toMessage(data as unknown as MessageRow);
}

export async function readSavedMessage(id: string, resolve: (ref: BookmarkRef) => Promise<BookmarkTarget | null>, lookup: (id: string) => Promise<Message | null>): Promise<{ target: BookmarkTarget; message: Message } | null> {
  const ref: BookmarkRef = { kind: 'message', targetId: id };
  if (!await resolve(ref)) return null;
  const message = await lookup(id);
  if (!message || message.id !== id || message.removedAt) return null;
  // The member may have lost source access or removed their save during the fetch.
  const target = await resolve(ref);
  return target && message.conversationId === target.conversationId ? { target, message } : null;
}
