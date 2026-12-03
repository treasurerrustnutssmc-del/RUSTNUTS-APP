import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { canAddToGallery } from '../../domain/gallery';
import { createGalleryRegistryHub, type GalleryDraft, type GallerySubmissionIO } from '../../domain/gallerySubmission';
import type { Member } from '../../domain/types';

export const GalleryRegistryContext = createContext<ReturnType<typeof createGalleryRegistryHub> | null>(null);

/** Sessions live with the chat provider, above navigation/permission branches. */
export function useGallerySessions(me: Member | null, live: boolean, io: GallerySubmissionIO, generation: string | number) {
  const hub = useContext(GalleryRegistryContext);
  if (!hub) throw new Error('Gallery sessions need their provider.');
  const current = useRef(io);
  useLayoutEffect(() => { current.current = io; }, [io]);
  const project = io.durable?.namespace.project ?? '';
  const registry = useMemo(() => hub.bind(live ? 'live' : 'demo', me?.id ?? '',
    // bind only stores this callback; it reads I/O on an explicit submission, never during render.
    // eslint-disable-next-line react-hooks/refs
    () => current.current, project), [hub, live, me?.id, project]);
  const recovery = useSyncExternalStore(registry.subscribe, registry.snapshot, registry.snapshot);
  const owner = me?.id ?? '', permitted = canAddToGallery(me), durable = !!io.durable;
  // The existing provider identity lifetime is the sole auth source. This hook adds no listener.
  useLayoutEffect(() => () => registry.retire(owner), [registry, owner, generation]);
  useEffect(() => {
    if (durable && permitted && owner) void registry.hydrate(owner).catch(() => undefined);
  }, [registry, owner, permitted, durable, generation]);
  const gallerySession = useCallback((draftId: string, initial: GalleryDraft) => registry.get(me?.id ?? '', draftId, initial), [registry, me?.id]);
  const galleryUnsettled = useCallback(() => registry.unsettled(me?.id ?? ''), [registry, me?.id]);
  const reload = useCallback(async () => { await registry.hydrate(owner); }, [registry, owner]);
  return { gallerySession, galleryUnsettled, galleryRecovery: { state: recovery, reload } };
}
