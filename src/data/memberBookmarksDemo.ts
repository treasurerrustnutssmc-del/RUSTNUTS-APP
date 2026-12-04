import { bookmarkKey, bookmarkTarget, listBookmarks, setBookmark, type BookmarkRecord, type BookmarkRef, type BookmarkSources } from '../domain/memberBookmarks';
import type { Member } from '../domain/types';
import type { BookmarksApi } from './memberBookmarksApi';
import { sourceMedia } from './memberBookmarksContent';

/** The demo holds references only; every read resolves the current shared demo sources. */
export function createDemoBookmarksApi(
  records: { current: BookmarkRecord[] },
  source: (refs: BookmarkRef[]) => Promise<{ me: Member | null; sources: BookmarkSources }>,
  now: () => string = () => new Date().toISOString(),
  binding?: { ownerId: string; guard(): void; instanceFor(record: BookmarkRecord): string; unbookmark(ownerId: string, ref: BookmarkRef): void },
): BookmarksApi {
  const read = async (refs: BookmarkRef[]) => {
    binding?.guard();
    const result = await source(refs);
    binding?.guard();
    if (binding && result.me?.id !== binding.ownerId) throw new Error('Your account changed.');
    return result;
  };
  return {
    list: async () => {
      const snapshot = binding ? records.current.filter(r => r.memberId === binding.ownerId) : records.current;
      const { me, sources } = await read(snapshot);
      binding?.guard();
      const rows = listBookmarks(me, snapshot, sources);
      if (!binding) return rows;
      const instances = new Map(snapshot.map(record => [bookmarkKey(record), binding.instanceFor(record)]));
      return rows.map(row => ({ ...row, instanceId: instances.get(bookmarkKey(row))! }));
    },
    set: async (ref, saved) => {
      const { me, sources } = await read(saved ? [ref] : []);
      binding?.guard();
      records.current = setBookmark(me, records.current, ref, saved, sources, now());
      if (!saved && me) binding?.unbookmark(me.id, ref);
    },
    resolve: async ref => {
      const { me, sources } = await read([ref]);
      binding?.guard();
      if (!records.current.some(record => record.memberId === me?.id && record.kind === ref.kind && record.targetId === ref.targetId)) return null;
      return bookmarkTarget(me, ref, sources);
    },
    content: async (ref, versionId) => {
      const { me, sources } = await read([ref]);
      binding?.guard();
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
