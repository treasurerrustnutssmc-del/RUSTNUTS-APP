import { isBookmarkKind, type BookmarkEntry, type BookmarkRef, type BookmarkTarget } from '../domain/memberBookmarks';
import { isSavedCollectionUuid } from '../domain/savedCollections';
import { contentMatches, type BookmarkContent } from './memberBookmarksContent';
import { toDocuments, type DocumentsJson } from './documentsLive';
import { toListings, type ListingRow } from './social/liveSocial';
import { toFeedItem, type FeedJson } from './chat/liveChat';

export type BookmarksRpc = (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
export interface BookmarksApi { list(): Promise<BookmarkEntry[]>; set(ref: BookmarkRef, saved: boolean): Promise<void>; resolve(ref: BookmarkRef): Promise<BookmarkTarget | null>;
  content(ref: BookmarkRef, versionId?: string): Promise<BookmarkContent | null> }
const invalid = () => new Error('Saved items could not be read. Try again.');
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function target(value: unknown, ref: BookmarkRef): BookmarkTarget | null {
  if (value === null) return null;
  const row = object(value);
  if (typeof row.title !== 'string' || !(row.excerpt === null || typeof row.excerpt === 'string') ||
    !(row.conversation_id === null || typeof row.conversation_id === 'string') || typeof row.archived !== 'boolean' ||
    ((ref.kind === 'message' || ref.kind === 'chat_media') && !row.conversation_id) ||
    (ref.kind === 'document' && !(row.version_id === null || typeof row.version_id === 'string')) ||
    (ref.kind === 'listing' && ![null, 'Sold', 'Found'].includes(row.status as null)) ||
    ((ref.kind === 'chat_media' || ref.kind === 'gallery_media') && row.media_kind !== 'photo' && row.media_kind !== 'video') ||
    (ref.kind === 'chat_media' && typeof row.message_id !== 'string')) throw invalid();
  return { kind: ref.kind, targetId: ref.targetId, title: row.title, excerpt: row.excerpt,
    conversationId: row.conversation_id, archived: row.archived,
    ...(ref.kind === 'document' ? { versionId: row.version_id as string | null } : {}),
    ...(ref.kind === 'listing' ? { status: row.status as 'Sold' | 'Found' | null } : {}),
    ...(ref.kind === 'chat_media' || ref.kind === 'gallery_media' ? { mediaKind: row.media_kind as 'photo' | 'video' } : {}),
    ...(ref.kind === 'chat_media' ? { messageId: row.message_id as string } : {}) };
}
export function createBookmarksApi(rpc: BookmarksRpc): BookmarksApi {
  const ask = async (name: string, args?: Record<string, unknown>) => {
    const result = await rpc(name, args);
    if (result.error) throw new Error(result.error.message);
    return result.data;
  };
  return {
    list: async () => {
      const rows = await ask('member_bookmarks');
      if (!Array.isArray(rows)) throw invalid();
      return rows.map(value => {
        const row = object(value);
        if (!isBookmarkKind(row.kind) || typeof row.target_id !== 'string' || !row.target_id ||
          typeof row.saved_at !== 'string' || !Number.isFinite(Date.parse(row.saved_at))) throw invalid();
        const ref = { kind: row.kind, targetId: row.target_id };
        if ('instance_id' in row && !isSavedCollectionUuid(row.instance_id)) throw invalid();
        return { ...ref, savedAt: row.saved_at, target: target(row.target, ref),
          ...('instance_id' in row ? { instanceId: row.instance_id as string } : {}) };
      });
    },
    set: async (ref, saved) => { await ask('set_member_bookmark', { p_kind: ref.kind, p_target: ref.targetId, p_saved: saved }); },
    resolve: async ref => target(await ask('member_bookmark_target', { p_kind: ref.kind, p_target: ref.targetId }), ref),
    content: async (ref, versionId) => {
      const raw = await ask('member_bookmark_content', { p_kind: ref.kind, p_target: ref.targetId, p_version: versionId ?? null });
      if (raw === null) return null;
      const row = object(raw);
      if (row.kind !== ref.kind || row.target_id !== ref.targetId) throw invalid();
      const current = target(row.target, ref);
      if (!current) throw invalid();
      let value: BookmarkContent;
      if (ref.kind === 'document') {
        const library = object(row.library);
        if (!Array.isArray(library.documents) || !Array.isArray(library.versions) || !Array.isArray(library.signoffs) ||
          !(row.version_id === null || typeof row.version_id === 'string') ||
          (row.version_id !== null && typeof row.body !== 'string')) throw invalid();
        value = { kind: 'document', target: current, versionId: row.version_id as string | null,
          library: toDocuments(library as unknown as DocumentsJson, typeof row.version_id === 'string' ? { [row.version_id]: row.body as string } : {}) };
      } else if (ref.kind === 'listing') {
        const listing = object(row.listing);
        if (typeof listing.id !== 'string' || typeof listing.seller_id !== 'string' || typeof listing.title !== 'string' ||
          !Array.isArray(listing.photos) || !['sell', 'swap', 'free', 'wanted'].includes(listing.kind as string)) throw invalid();
        value = { kind: 'listing', target: current, listing: toListings([listing as unknown as ListingRow])[0] };
      } else if (ref.kind === 'chat_media' || ref.kind === 'gallery_media') {
        const media = object(row.media);
        if (typeof media.id !== 'string' || typeof media.path !== 'string' || typeof media.created_at !== 'string' ||
          !Number.isFinite(Date.parse(media.created_at)) || typeof media.width !== 'number' || typeof media.height !== 'number') throw invalid();
        value = { kind: ref.kind, target: current, media: toFeedItem({ ...media, author_id: media.author_id ?? '' } as unknown as FeedJson) };
      } else throw invalid();
      if (!contentMatches(ref, value, versionId)) throw invalid();
      return value;
    },
  };
}
