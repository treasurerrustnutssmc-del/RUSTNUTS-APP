import { bookmarkTarget, listBookmarks, setBookmark, type BookmarkRecord, type BookmarkRef, type BookmarkSources } from '../domain/memberBookmarks';
import type { Member } from '../domain/types';
import type { BookmarksApi } from './memberBookmarksApi';
import { sourceMedia } from './memberBookmarksContent';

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
    content: async (ref, versionId) => {
      const { me, sources } = await source([ref]);
      if (!records.current.some(record => record.memberId === me?.id && record.kind === ref.kind && record.targetId === ref.targetId)) return null;
      const target = bookmarkTarget(me, ref, sources);
      if (!target) return null;
      if (ref.kind === 'document') {
        const chosen = versionId ?? target.versionId ?? null;
        const versions = sources.club.documentVersions?.filter(version => version.documentId === ref.targetId) ?? [];
        if (chosen && !versions.some(version => version.id === chosen)) return null;
        return { kind: 'document', target, versionId: chosen, library: {
          documents: sources.club.documents?.filter(doc => doc.id === ref.targetId), documentVersions: versions,
          documentSignoffs: sources.club.documentSignoffs?.filter(signoff => signoff.documentId === ref.targetId) } };
      }
      if (ref.kind === 'listing') return { kind: 'listing', target, listing: sources.listings!.find(item => item.id === ref.targetId)! };
      if (ref.kind === 'chat_media' || ref.kind === 'gallery_media') {
        const media = sourceMedia(ref, sources); return media ? { kind: ref.kind, target, media } : null;
      }
      return null;
    },
  };
}
