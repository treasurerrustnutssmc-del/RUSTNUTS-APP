import { approvalProblem, chatTitle, memberProblem, readProblem, withParent, type Block, type Conversation, type Message } from './chat';
import type { ClubData, Member } from './types';

export type BookmarkKind = 'route' | 'message';
export interface BookmarkRef { kind: BookmarkKind; targetId: string }
export interface BookmarkRecord extends BookmarkRef { memberId: string; savedAt: string }
export interface BookmarkTarget extends BookmarkRef { title: string; excerpt: string | null; conversationId: string | null; archived: boolean }
export interface BookmarkEntry extends BookmarkRef { savedAt: string; target: BookmarkTarget | null }
export interface BookmarkSources { club: ClubData; conversations: Conversation[]; messages: Message[]; blocks: Block[]; reportedMessageIds: string[] }
export const BOOKMARK_UNAVAILABLE = 'That item is unavailable.';
export const BOOKMARK_KIND = 'Choose a route or message to save.';
export const BOOKMARK_TARGET = 'Choose an item to save.';

export const bookmarkKey = (ref: BookmarkRef): string => `${ref.kind}:${ref.targetId}`;
export const isBookmarkKind = (value: unknown): value is BookmarkKind => value === 'route' || value === 'message';

/** Current content only. A reference never changes what its owner may read. */
export function bookmarkTarget(me: Member | null, ref: BookmarkRef, sources: BookmarkSources): BookmarkTarget | null {
  if (approvalProblem(me) || !me) return null;
  if (ref.kind === 'route') {
    if (memberProblem(me)) return null;
    const route = sources.club.routes?.find(item => item.id === ref.targetId);
    return route ? { kind: ref.kind, targetId: ref.targetId, title: route.name, excerpt: null, conversationId: null, archived: !!route.archivedAt } : null;
  }
  if (ref.kind !== 'message') return null;
  const message = sources.messages.find(item => item.id === ref.targetId);
  if (!message || message.removedAt || sources.reportedMessageIds.includes(message.id) ||
    sources.blocks.some(block => block.blockerId === me.id && block.blockedId === message.authorId)) return null;
  const conversation = withParent(sources.conversations.find(item => item.id === message.conversationId), sources.conversations);
  if (!conversation || readProblem(me, conversation, sources.club)) return null;
  const words = (message.body || message.poll?.question || '').trim();
  const excerpt = words ? [...words].slice(0, 180).join('') : message.media.some(item => item.kind === 'voice') ? 'Voice note' :
    message.media.length ? 'Photo or video' : 'Message';
  return { kind: ref.kind, targetId: ref.targetId, title: chatTitle(conversation, me, sources.club, sources.club.rides.find(ride => ride.id === conversation.rideId)), excerpt,
    conversationId: conversation.id, archived: false };
}

export function bookmarkProblem(me: Member | null, ref: BookmarkRef, saved: boolean, sources: BookmarkSources): string | null {
  if (!me) return 'Sign in first.';
  if (!isBookmarkKind(ref.kind)) return BOOKMARK_KIND;
  if (!ref.targetId.trim()) return BOOKMARK_TARGET;
  if (!saved) return null; // Removing your own reference needs no current source entitlement.
  return approvalProblem(me) ?? (bookmarkTarget(me, ref, sources) ? null : BOOKMARK_UNAVAILABLE);
}

export function listBookmarks(me: Member | null, records: BookmarkRecord[], sources: BookmarkSources): BookmarkEntry[] {
  if (!me || approvalProblem(me)) return [];
  return records.filter(record => record.memberId === me.id)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.kind.localeCompare(b.kind) || a.targetId.localeCompare(b.targetId))
    .map(record => ({ kind: record.kind, targetId: record.targetId, savedAt: record.savedAt, target: bookmarkTarget(me, record, sources) }));
}

/** Explicit desired state makes retries safe and leaves other members' references untouched. */
export function setBookmark(me: Member | null, records: BookmarkRecord[], ref: BookmarkRef, saved: boolean, sources: BookmarkSources, now: string): BookmarkRecord[] {
  const problem = bookmarkProblem(me, ref, saved, sources);
  if (problem || !me) throw new Error(problem ?? 'Sign in first.');
  const matches = (record: BookmarkRecord) => record.memberId === me.id && record.kind === ref.kind && record.targetId === ref.targetId;
  if (!saved) return records.filter(record => !matches(record));
  if (records.some(matches)) return records;
  return [...records, { memberId: me.id, kind: ref.kind, targetId: ref.targetId, savedAt: now }];
}
