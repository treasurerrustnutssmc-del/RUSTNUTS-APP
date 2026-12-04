import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { readGalleryDuplicateFingerprint } from '../data/galleryDuplicateReader';
import { createGalleryDuplicateReview } from '../data/galleryDuplicateReview';
import { galleryDraftLocked, type GallerySession } from '../domain/gallerySubmission';
import { galleryDuplicateSelectionKey } from '../domain/galleryDuplicates';

/** Foreground review only; the existing session remains the sole owner of files and publication. */
export function useGalleryDuplicateReview(session: GallerySession, enabled: boolean) {
  const [review] = useState(() => createGalleryDuplicateReview(readGalleryDuplicateFingerprint));
  const state = useSyncExternalStore(review.subscribe, review.snapshot, review.snapshot);
  const active = useRef(enabled);
  const selectionKey = galleryDuplicateSelectionKey(session.snapshot().draft.files);
  useLayoutEffect(() => { active.current = enabled; if (!enabled) review.cancel(); }, [enabled, review]);
  useEffect(() => {
    if (!enabled) return;
    try {
      const guard = session.capture();
      void review.check(session.snapshot().draft.files, () => {
        guard();
        const current = session.snapshot();
        if (!active.current || galleryDraftLocked(current) || galleryDuplicateSelectionKey(current.draft.files) !== selectionKey) throw new Error('Selection check ended.');
      });
    } catch { review.cancel(); }
    return () => { review.cancel(); };
  }, [enabled, review, selectionKey, session]);

  const report = enabled && state.report?.selectionKey === selectionKey ? state.report : null;
  const canPublish = () => enabled && review.canPublish(session.snapshot().draft.files);
  return {
    status: state.status,
    report,
    reviewed: !!report && state.reviewed,
    checking: enabled && (!report || state.status === 'checking' || state.status === 'idle'),
    needsChoice: !!report?.groups.length && !state.reviewed,
    canPublish,
    keepAll: () => { if (enabled) review.keepAll(session.snapshot().draft.files); },
  };
}
