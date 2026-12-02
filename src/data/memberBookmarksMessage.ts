import type { Message } from '../domain/chat';
import type { BookmarkRef, BookmarkTarget } from '../domain/memberBookmarks';

export async function readSavedMessage(id: string, resolve: (ref: BookmarkRef) => Promise<BookmarkTarget | null>, lookup: (id: string) => Promise<Message | null>): Promise<{ target: BookmarkTarget; message: Message } | null> {
  const ref: BookmarkRef = { kind: 'message', targetId: id };
  if (!await resolve(ref)) return null;
  const message = await lookup(id);
  if (!message || message.id !== id || message.removedAt) return null;
  // The member may have lost source access or removed their save during the fetch.
  const target = await resolve(ref);
  return target && message.conversationId === target.conversationId ? { target, message } : null;
}
