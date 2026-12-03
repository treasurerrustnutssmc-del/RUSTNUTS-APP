import type { FeedItem } from '../data/chat/chatContext';
import { mediaBookmarkRef, type BookmarkMediaRef } from './memberBookmarks';

/** A page is navigation evidence only: no retained caption, author, path or signed URL. */
export interface AlbumSlideshowRef extends BookmarkMediaRef { conversationId: string | null }

export function albumSlideshowPhotos(items: FeedItem[]): AlbumSlideshowRef[] {
  const seen = new Set<string>();
  return items.filter(item => item.kind === 'photo').flatMap(item => {
    const ref = mediaBookmarkRef(item);
    const key = `${ref.kind}:${ref.targetId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...ref, conversationId: item.conversationId }];
  });
}

/** The exact lookup must still describe this reference in the selected ride album. */
export function albumSlideshowMatches(ref: AlbumSlideshowRef, item: FeedItem | null, rideId: string): item is FeedItem {
  if (!item || item.kind !== 'photo' || item.id !== ref.targetId || !item.path) return false;
  if (ref.kind === 'gallery_media') return item.gallery?.rideId === rideId;
  return !item.gallery && !!ref.conversationId && item.conversationId === ref.conversationId;
}
