import { isBookmarkKind, type BookmarkEntry, type BookmarkRef, type BookmarkTarget } from '../domain/memberBookmarks';

export type BookmarksRpc = (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
export interface BookmarksApi { list(): Promise<BookmarkEntry[]>; set(ref: BookmarkRef, saved: boolean): Promise<void>; resolve(ref: BookmarkRef): Promise<BookmarkTarget | null> }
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
    (ref.kind === 'message' && !row.conversation_id)) throw invalid();
  return { kind: ref.kind, targetId: ref.targetId, title: row.title, excerpt: row.excerpt,
    conversationId: row.conversation_id, archived: row.archived };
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
        return { ...ref, savedAt: row.saved_at, target: target(row.target, ref) };
      });
    },
    set: async (ref, saved) => { await ask('set_member_bookmark', { p_kind: ref.kind, p_target: ref.targetId, p_saved: saved }); },
    resolve: async ref => target(await ask('member_bookmark_target', { p_kind: ref.kind, p_target: ref.targetId }), ref),
  };
}
