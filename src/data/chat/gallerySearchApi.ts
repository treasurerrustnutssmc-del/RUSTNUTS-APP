import { isAlbumId } from '../../domain/albumExport';
import { cleanGallerySearch, type AlbumCursor, type AlbumSearch, type GallerySearch } from '../../domain/gallerySearch';
import { toFeedItem, toRide, type FeedJson, type RideJson } from './liveChat';
import type { GalleryPhotoPage, GallerySearchOptions, RideAlbumPage } from './gallerySearch';
import type { PhotoCursor } from './photoCursor';

type Rpc = (name: string, args?: Record<string, unknown>) => Promise<unknown>;
type PhotoEdge = { created_at: string; id: string; gallery: boolean };
type AlbumEdge = { starts_at: string; id: string };
type PageJson<T,C> = { items: T[]; total: number; next_cursor: C | null };
const loadProblem = () => new Error('Search results couldn’t be loaded. Try again.');
function pageJson<T,C>(value: unknown): PageJson<T,C> {
  const page = value as PageJson<T,C> | null;
  if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total < 0 || page.next_cursor === undefined) throw loadProblem();
  return page;
}
const photoEdge = (cursor: PhotoEdge | null): PhotoCursor | null => {
  if (!cursor) return null;
  if (typeof cursor.created_at !== 'string' || typeof cursor.id !== 'string' || typeof cursor.gallery !== 'boolean') throw loadProblem();
  return { createdAt: cursor.created_at, id: cursor.id, gallery: cursor.gallery };
};

/** Refuse incomplete evidence instead of displaying previously reported messages. */
export async function readGalleryReportedMessages(read: () => Promise<unknown>, guard: () => void): Promise<string[]> {
  guard();
  const rows = await read();
  guard();
  if (!Array.isArray(rows)) throw loadProblem();
  const messages: string[] = [];
  for (const row of rows) {
    if (!row || typeof row.kind !== 'string' || !row.kind || !isAlbumId(row.target_id, 'live')) throw loadProblem();
    if (row.kind === 'message') messages.push(row.target_id);
  }
  return messages;
}

/** Shared authenticated contract; identity and read permissions are always derived by the server. */
export function createGallerySearchApi(rpc: Rpc) {
  return {
    searchPhotos: async (input: Partial<GallerySearch>, before?: PhotoCursor): Promise<GalleryPhotoPage> => {
      const search = cleanGallerySearch(input);
      const page = pageJson<FeedJson,PhotoEdge>(await rpc('club_photos_search', {
        p_query: search.query, p_year: search.year, p_ride: search.rideId, p_author: search.authorId,
        p_before: before?.createdAt ?? null, p_before_id: before?.id ?? null, p_before_gallery: before?.gallery ?? null, p_limit: 60,
      }));
      return { items: page.items.map((item) => toFeedItem({ ...item, author_id: item.author_id ?? '' })), total: page.total, nextCursor: photoEdge(page.next_cursor) };
    },
    searchAlbums: async (input: Partial<AlbumSearch>, before?: AlbumCursor): Promise<RideAlbumPage> => {
      const search = cleanGallerySearch(input);
      const page = pageJson<{ ride: RideJson; chat_id: string | null; count: number; cover: FeedJson | null },AlbumEdge>(await rpc('ride_albums_page', {
        p_query: search.query, p_year: search.year, p_before: before?.startsAt ?? null, p_before_id: before?.id ?? null, p_limit: 30,
      }));
      const cursor = page.next_cursor;
      if (cursor && (typeof cursor.starts_at !== 'string' || typeof cursor.id !== 'string')) throw loadProblem();
      return { items: page.items.map((album) => ({ ride: toRide(album.ride), chatId: album.chat_id, count: album.count,
        cover: album.cover ? toFeedItem({ ...album.cover, author_id: album.cover.author_id ?? '' }) : null })),
      total: page.total, nextCursor: cursor ? { startsAt: cursor.starts_at, id: cursor.id } : null };
    },
    searchOptions: async (): Promise<GallerySearchOptions> => {
      const options = await rpc('gallery_search_options') as {
        posted_years: number[]; ride_years: number[]; author_ids: string[];
        rides: { id: string; title: string; starts_at: string; cancelled_at: string | null }[];
      } | null;
      if (!options || !Array.isArray(options.posted_years) || !Array.isArray(options.ride_years) || !Array.isArray(options.author_ids) || !Array.isArray(options.rides)) throw loadProblem();
      return { postedYears: options.posted_years, rideYears: options.ride_years, authorIds: options.author_ids,
        rides: options.rides.map((ride) => ({ id: ride.id, title: ride.title, startsAt: ride.starts_at, cancelledAt: ride.cancelled_at })) };
    },
  };
}
