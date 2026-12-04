import { approvalProblem, chatTitle, memberProblem, readProblem, withParent, type Block, type Conversation, type Message } from './chat';
import type { ClubData, Member } from './types';
import { readsDocument, shownVersion } from './documents';
import type { GalleryItem } from './gallery';
import { albumLabel } from './gallery';
import { canReadGalleryItem } from './galleryRemoval';
import { priceLabel, type Listing } from './social/swap';
import { melbourneDate } from './rides';

export type BookmarkKind = 'route' | 'message' | 'document' | 'listing' | 'gallery_media' | 'chat_media';
export type BookmarkMediaRef = { kind: 'gallery_media' | 'chat_media'; targetId: string };
export interface BookmarkRef { kind: BookmarkKind; targetId: string }
export interface BookmarkRecord extends BookmarkRef { memberId: string; savedAt: string }
export interface BookmarkTarget extends BookmarkRef { title: string; excerpt: string | null; conversationId: string | null; archived: boolean;
  versionId?: string | null; status?: 'Sold' | 'Found' | null; mediaKind?: 'photo' | 'video'; messageId?: string }
export interface BookmarkEntry extends BookmarkRef { instanceId?: string; savedAt: string; target: BookmarkTarget | null }
export interface BookmarkSources { club: ClubData; conversations: Conversation[]; messages: Message[]; blocks: Block[]; reportedMessageIds: string[];
  gallery?: GalleryItem[]; reportedGalleryIds?: string[]; listings?: Listing[]; reportedListingIds?: string[]; today?: string }
export const BOOKMARK_UNAVAILABLE = 'That item is unavailable.';
export const BOOKMARK_KIND = 'Choose an item to save.';
export const BOOKMARK_TARGET = 'Choose an item to save.';

export const bookmarkKey = (ref: BookmarkRef): string => `${ref.kind}:${ref.targetId}`;
export const isBookmarkKind = (value: unknown): value is BookmarkKind =>
  typeof value === 'string' && ['route', 'message', 'document', 'listing', 'gallery_media', 'chat_media'].includes(value);
export const mediaBookmarkRef = (item: { id: string; gallery?: unknown }): BookmarkMediaRef =>
  ({ kind: item.gallery ? 'gallery_media' : 'chat_media', targetId: item.id });

/** Current content only. A reference never changes what its owner may read. */
export function bookmarkTarget(me: Member | null, ref: BookmarkRef, sources: BookmarkSources): BookmarkTarget | null {
  if (approvalProblem(me) || !me) return null;
  if (ref.kind === 'route') {
    if (memberProblem(me)) return null;
    const route = sources.club.routes?.find(item => item.id === ref.targetId);
    return route ? { kind: ref.kind, targetId: ref.targetId, title: route.name, excerpt: null, conversationId: null, archived: !!route.archivedAt } : null;
  }
  const plain = { ...ref, excerpt: null, conversationId: null, archived: false };
  if (ref.kind === 'document') {
    const doc = sources.club.documents?.find(item => item.id === ref.targetId);
    if (memberProblem(me) || !doc || !readsDocument(me, doc)) return null;
    const version = shownVersion(doc, sources.club, sources.today ?? melbourneDate(new Date().toISOString()));
    return { ...plain, title: doc.title, excerpt: version?.label ?? 'No version yet', versionId: version?.id ?? null };
  }
  if (ref.kind === 'listing') {
    const listing = sources.listings?.find(item => item.id === ref.targetId);
    if (memberProblem(me) || !listing || listing.takenDownAt || sources.reportedListingIds?.includes(listing.id) ||
      !sources.club.members.some(person => person.id === listing.sellerId && person.approval === 'approved') ||
      sources.blocks.some(block => (block.blockerId === me.id && block.blockedId === listing.sellerId) ||
        (block.blockerId === listing.sellerId && block.blockedId === me.id))) return null;
    return { ...plain, title: listing.title, excerpt: priceLabel(listing), status: listing.soldAt ? listing.kind === 'wanted' ? 'Found' : 'Sold' : null };
  }
  if (ref.kind === 'gallery_media') {
    const item = sources.gallery?.find(row => row.id === ref.targetId);
    if (!item || !canReadGalleryItem(me, item, sources.blocks,
      (sources.reportedGalleryIds ?? []).map(targetId => ({ kind: 'gallery_media', targetId })), true)) return null;
    return { ...plain, title: item.albumTitle || albumLabel(item.rideId, sources.club.rides), excerpt: item.caption,
      mediaKind: item.kind };
  }
  if (ref.kind !== 'message' && ref.kind !== 'chat_media') return null;
  const message = sources.messages.find(item => ref.kind === 'message' ? item.id === ref.targetId :
    item.media.some(media => media.id === ref.targetId && (media.kind === 'photo' || media.kind === 'video')));
  if (!message || message.removedAt || sources.reportedMessageIds.includes(message.id) ||
    sources.blocks.some(block => block.blockerId === me.id && block.blockedId === message.authorId)) return null;
  const conversation = withParent(sources.conversations.find(item => item.id === message.conversationId), sources.conversations);
  if (!conversation || readProblem(me, conversation, sources.club)) return null;
  const words = (message.body || message.poll?.question || '').trim();
  const excerpt = words ? [...words].slice(0, 180).join('') : message.media.some(item => item.kind === 'voice') ? 'Voice note' :
    message.media.length ? 'Photo or video' : 'Message';
  return { kind: ref.kind, targetId: ref.targetId, title: chatTitle(conversation, me, sources.club, sources.club.rides.find(ride => ride.id === conversation.rideId)), excerpt,
    conversationId: conversation.id, archived: false,
    ...(ref.kind === 'chat_media' ? { mediaKind: message.media.find(item => item.id === ref.targetId)!.kind as 'photo' | 'video', messageId: message.id } : {}) };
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
