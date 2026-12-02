import { bookmarkTarget, listBookmarks, setBookmark, type BookmarkRecord, type BookmarkRef, type BookmarkSources } from '../domain/memberBookmarks';
import type { Member } from '../domain/types';
import type { BookmarksApi } from './memberBookmarksApi';

/** The demo holds references only; every read resolves the current shared demo sources. */
export function createDemoBookmarksApi(
  records: { current: BookmarkRecord[] },
  source: (refs: BookmarkRef[]) => Promise<{ me: Member | null; sources: BookmarkSources }>,
  now: () => string = () => new Date().toISOString(),
): BookmarksApi {
  return {
    list: async () => {
      const { me, sources } = await source(records.current);
      return listBookmarks(me, records.current, sources);
    },
    set: async (ref, saved) => {
      const { me, sources } = await source(saved ? [ref] : []);
      records.current = setBookmark(me, records.current, ref, saved, sources, now());
    },
    resolve: async ref => {
      const { me, sources } = await source([ref]);
      if (!records.current.some(record => record.memberId === me?.id && record.kind === ref.kind && record.targetId === ref.targetId)) return null;
      return bookmarkTarget(me, ref, sources);
    },
  };
}
