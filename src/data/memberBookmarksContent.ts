import { bookmarkKey, mediaBookmarkRef, type BookmarkRef, type BookmarkSources, type BookmarkTarget } from '../domain/memberBookmarks';
import type { ClubData } from '../domain/types';
import { priceLabel, type Listing } from '../domain/social/swap';
import { albumLabel, type GalleryItem } from '../domain/gallery';
import type { FeedItem } from './chat/chatContext';
import { galleryFeedItem } from './chat/chatList';

export type BookmarkDocumentData = Pick<ClubData, 'documents' | 'documentVersions' | 'documentSignoffs'>;
export type BookmarkContent =
  | { kind: 'document'; target: BookmarkTarget; library: BookmarkDocumentData; versionId: string | null }
  | { kind: 'listing'; target: BookmarkTarget; listing: Listing }
  | { kind: 'gallery_media' | 'chat_media'; target: BookmarkTarget; media: FeedItem };

export function contentMatches(ref: BookmarkRef, value: BookmarkContent, versionId?: string): boolean {
  if (value.kind !== ref.kind || bookmarkKey(value.target) !== bookmarkKey(ref)) return false;
  if (value.kind === 'listing') return value.listing.id === ref.targetId && !value.listing.takenDownAt &&
    value.target.title === value.listing.title && value.target.excerpt === priceLabel(value.listing) &&
    (value.target.status ?? null) === (value.listing.soldAt ? value.listing.kind === 'wanted' ? 'Found' : 'Sold' : null);
  if (value.kind === 'document') return !!value.library.documents?.some(doc => doc.id === ref.targetId) &&
    (value.versionId === null || !!value.library.documentVersions?.some(version => version.id === value.versionId &&
      version.documentId === ref.targetId && typeof version.body === 'string')) && (!versionId || value.versionId === versionId);
  return bookmarkKey(mediaBookmarkRef(value.media)) === bookmarkKey(ref) &&
    (value.media.kind === 'photo' || value.media.kind === 'video') &&
    value.media.kind === value.target.mediaKind &&
    (value.kind !== 'chat_media' || (value.media.messageId === value.target.messageId && value.media.conversationId === value.target.conversationId));
}

/** No returned content is authoritative until the owner and source have survived the second read. */
export async function readSavedContent(ref: BookmarkRef, resolve: (ref: BookmarkRef) => Promise<BookmarkTarget | null>,
  lookup: (ref: BookmarkRef, versionId?: string) => Promise<BookmarkContent | null>, versionId?: string): Promise<BookmarkContent | null> {
  if (!await resolve(ref)) return null;
  const value = await lookup(ref, versionId);
  if (!value || !contentMatches(ref, value, versionId)) return null;
  const target = await resolve(ref);
  if (!target || (value.kind === 'document' && !versionId && value.versionId !== target.versionId) ||
    (value.kind === 'chat_media' && (value.media.messageId !== target.messageId || value.media.conversationId !== target.conversationId))) return null;
  const current = { ...value, target };
  if (current.kind === 'listing' && !contentMatches(ref, current)) throw new Error('That listing changed while it was opening. Try again.');
  return contentMatches(ref, current, versionId) ? current : null;
}

/** Preserve source album metadata when the demo read crosses the feed adapter. */
export function savedGallerySource(item: FeedItem): GalleryItem | null {
  if (!item.gallery || (item.kind !== 'photo' && item.kind !== 'video')) return null;
  return { id: item.id, uploadedBy: item.authorId || null, rideId: item.gallery.rideId, kind: item.kind,
    path: item.path, posterPath: item.posterPath, width: item.width, height: item.height, durationMs: item.durationMs,
    caption: item.gallery.caption, albumTitle: item.gallery.albumTitle, websiteOk: false, websiteDeclinedAt: null,
    onWebsite: false, createdAt: item.createdAt, removedAt: null };
}

export function sourceMedia(ref: BookmarkRef, sources: BookmarkSources): FeedItem | null {
  if (ref.kind === 'gallery_media') {
    const item = sources.gallery?.find(item => item.id === ref.targetId);
    return item ? galleryFeedItem({ ...item, albumTitle: item.albumTitle || albumLabel(item.rideId, sources.club.rides) }) : null;
  }
  if (ref.kind !== 'chat_media') return null;
  const message = sources.messages.find(message => message.media.some(item => item.id === ref.targetId));
  const media = message?.media.find(item => item.id === ref.targetId);
  return message && media && (media.kind === 'photo' || media.kind === 'video') ?
    { ...media, conversationId: message.conversationId, authorId: message.authorId, createdAt: message.createdAt } : null;
}
