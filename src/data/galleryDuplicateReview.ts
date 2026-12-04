import type { GalleryFile, GalleryGuard } from '../domain/gallerySubmission';
import { galleryDuplicateGroups, galleryDuplicateSelectionKey, type GalleryDuplicateReport } from '../domain/galleryDuplicates';
import { inspectGalleryDuplicates, type GalleryDuplicateReader } from './galleryDuplicateInspector';

export type GalleryDuplicateReviewState = { status: 'idle' | 'checking' | 'ready' | 'unavailable'; report: GalleryDuplicateReport | null; reviewed: boolean };
export function createGalleryDuplicateReview(reader: GalleryDuplicateReader, timeoutMs = 8000) {
  let state: GalleryDuplicateReviewState = { status: 'idle', report: null, reviewed: false };
  let generation = 0; let cancelCurrent: (() => void) | null = null; let currentGuard: GalleryGuard | null = null;
  const listeners = new Set<() => void>();
  const update = (next: GalleryDuplicateReviewState) => { state = next; listeners.forEach(listener => listener()); };
  const idle = () => update({ status: 'idle', report: null, reviewed: false });
  const valid = (files: readonly GalleryFile[]) => {
    if (!currentGuard || !state.report || state.report.selectionKey !== galleryDuplicateSelectionKey(files) || !['ready', 'unavailable'].includes(state.status)) return false;
    try { currentGuard(); return true; } catch { return false; }
  };
  return {
    snapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    cancel: () => { generation++; cancelCurrent?.(); cancelCurrent = null; currentGuard = null; idle(); },
    keepAll: (files: readonly GalleryFile[]) => {
      if (!valid(files)) return false;
      update({ ...state, reviewed: true }); return true;
    },
    canPublish: (files: readonly GalleryFile[]) => valid(files) && (!state.report!.groups.length || state.reviewed),
    check: async (files: readonly GalleryFile[], ownerGuard: GalleryGuard) => {
      cancelCurrent?.(); const current = ++generation; currentGuard = ownerGuard;
      const guard = () => { if (current !== generation) throw new Error('Selection check ended.'); ownerGuard(); };
      let fallback: GalleryDuplicateReport = { selectionKey: galleryDuplicateSelectionKey(files), groups: galleryDuplicateGroups(files), checkedContentFiles: 0, selectedFiles: files.length };
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stop: (() => void) | null = null;
      try {
        guard(); update({ status: 'checking', report: fallback, reviewed: false });
        const timeout = new Promise<never>((_resolve, reject) => {
          stop = () => { if (timer) clearTimeout(timer); reject(new Error('Selection check ended.')); };
          timer = setTimeout(() => reject(new Error('Selection check took too long.')), timeoutMs);
        });
        cancelCurrent = stop;
        const report = await Promise.race([files.length < 2 ? Promise.resolve(fallback) : inspectGalleryDuplicates(files, guard, reader, partial => { guard(); fallback = partial; }), timeout]);
        guard(); update({ status: 'ready', report, reviewed: false });
      } catch {
        if (current !== generation) return;
        try { ownerGuard(); } catch { currentGuard = null; idle(); generation++; return; }
        // Retain proven content matches as well as source hints; late completions cannot extend them.
        update({ status: 'unavailable', report: fallback, reviewed: false }); generation++;
      } finally {
        if (timer) clearTimeout(timer);
        if (cancelCurrent === stop) cancelCurrent = null;
      }
    },
  };
}
