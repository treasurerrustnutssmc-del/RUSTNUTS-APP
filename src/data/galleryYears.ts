import type { AlbumCursor } from '../domain/gallerySearch';
import { melbourneDate } from '../domain/rides';
import type { ArchiveCursor } from '../domain/archiveMaterial';
import type { HistoryEntry } from '../domain/social/history';
import type { ArchiveSession } from './archiveRepository';
import type { FeedItem } from './chat/chatContext';
import type { GalleryPhotoPage } from './chat/gallerySearch';
import { comparePhotoGroups, photoItemKey, type PhotoCursor } from './chat/photoCursor';

export interface GalleryYearSource {
  photos(before?: PhotoCursor): Promise<GalleryPhotoPage>;
  rides(): Promise<readonly { id: string; startsAt: string }[]>;
  albums(before?: AlbumCursor): Promise<{
    items: { chatId: string | null; ride: { id: string; startsAt: string } }[]; total: number; nextCursor: AlbumCursor | null;
  }>;
  rideForChat(id: string): string | null | undefined;
  reported(): Promise<readonly string[]>;
  history: readonly Pick<HistoryEntry, 'id' | 'happenedOn' | 'archivedAt'>[];
  archive: ArchiveSession['page'];
  guard(): void;
}

const changed = () => new Error('The gallery changed while its years were loading. Try again.');

/** Search pages are already restricted to the reader. Only shared, source-verified archive
 * projections may supply a date. Owner drafts, offers, EXIF and upload timestamps are never read. */
export async function loadGalleryYears(source: GalleryYearSource, signal: AbortSignal): Promise<Map<string, FeedItem[]>> {
  const guard = () => { signal.throwIfAborted(); source.guard(); };
  guard();
  const rides = await source.rides();
  guard();
  const rideYears = new Map(rides.map(ride => [ride.id, melbourneDate(ride.startsAt).slice(0, 4)]));
  const all = new Map<string, FeedItem>();
  let before: PhotoCursor | undefined;
  let total: number | undefined;
  do {
    const page = await source.photos(before);
    guard();
    if (total !== undefined && page.total !== total) throw changed();
    total = page.total;
    for (const item of page.items) {
      const key = photoItemKey(item);
      if (all.has(key)) throw changed();
      all.set(key, item);
    }
    if (page.nextCursor && (!page.items.length || (before && comparePhotoGroups(page.nextCursor, before) >= 0))) throw changed();
    before = page.nextCursor ?? undefined;
  } while (before);
  if (all.size !== total) throw changed();

  // The current chat list omits old ride rooms. A readable photo from one must still use its ride year.
  const historical = new Map<string, string>();
  const missing = new Set<string>();
  for (const item of all.values()) {
    if (!item.gallery && item.conversationId && source.rideForChat(item.conversationId) === undefined)
      missing.add(item.conversationId);
  }
  if (missing.size) {
    let after: AlbumCursor | undefined;
    let count: number | undefined;
    const seen = new Set<string>();
    do {
      const page = await source.albums(after);
      guard();
      if (count !== undefined && page.total !== count) throw changed();
      count = page.total;
      for (const { chatId, ride } of page.items) {
        if (seen.has(ride.id)) throw changed();
        seen.add(ride.id);
        if (chatId && missing.delete(chatId)) historical.set(chatId, melbourneDate(ride.startsAt).slice(0, 4));
      }
      if ((!page.nextCursor && seen.size !== count) || (page.nextCursor && !page.items.length)) throw changed();
      after = page.nextCursor ?? undefined;
    } while (missing.size && after);
  }
  const galleryPhotos = new Set<string>();
  const archiveRides = new Set<string>();
  for (const item of all.values()) {
    if (item.gallery && item.kind === 'photo') {
      galleryPhotos.add(item.id);
      if (item.gallery.rideId) archiveRides.add(item.gallery.rideId);
    }
  }
  const dated = new Map<string, string>();
  const placed = new Map<string, string>();
  async function readShared(scope: 'ride' | 'entry', target: string, eventDate?: string) {
    let after: ArchiveCursor | null = null;
    const seen = new Set<string>();
    do {
      guard();
      const page = await source.archive({ scope, target, year: null }, after, signal);
      guard();
      for (const { detail } of page.rows) {
        if ((detail.scope !== 'entry' && detail.scope !== 'ride') || !galleryPhotos.has(detail.galleryId)) continue;
        if (detail.scope !== scope || (detail.scope === 'ride' ? detail.rideId : detail.historyId) !== target) throw changed();
        if (detail.date) {
          const year = detail.date.on.slice(0, 4);
          if (dated.has(detail.galleryId) && dated.get(detail.galleryId) !== year) throw changed();
          dated.set(detail.galleryId, year);
        }
        if (eventDate) placed.set(detail.galleryId, eventDate.slice(0, 4));
      }
      after = page.next;
      if (after) {
        const key = JSON.stringify(after);
        if (seen.has(key)) throw changed();
        seen.add(key);
      }
    } while (after);
  }
  for (const rideId of archiveRides) await readShared('ride', rideId);
  if (galleryPhotos.size) {
    for (const entry of source.history) {
      if (!entry.archivedAt) await readShared('entry', entry.id, entry.happenedOn);
    }
  }

  guard();
  // The chat feed does not suppress a member's own open message reports. Read them at
  // publication time, even when the chat provider is still hydrating its local display state.
  const reported = new Set(await source.reported());
  guard();
  const groups = new Map<string, FeedItem[]>();
  for (const item of all.values()) {
    if (!item.gallery && reported.has(item.messageId)) continue;
    const rideId = item.gallery ? item.gallery.rideId : item.conversationId ? source.rideForChat(item.conversationId) : null;
    const year = (item.gallery && dated.get(item.id)) || (rideId && rideYears.get(rideId))
      || (item.conversationId && historical.get(item.conversationId)) || (item.gallery && placed.get(item.id)) || 'unknown';
    const group = groups.get(year);
    if (group) group.push(item);
    else groups.set(year, [item]);
  }
  return groups;
}
