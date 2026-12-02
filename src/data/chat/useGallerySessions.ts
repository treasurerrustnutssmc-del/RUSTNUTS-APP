import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canAddToGallery } from '../../domain/gallery';
import { createGalleryAuthority, createGalleryRegistryHub, type GalleryDraft, type GallerySubmissionIO } from '../../domain/gallerySubmission';
import type { Member } from '../../domain/types';
import { supabase } from '../supabase';

export const GalleryRegistryContext = createContext<ReturnType<typeof createGalleryRegistryHub> | null>(null);

/** Sessions live with the chat provider, above navigation/permission branches. */
export function useGallerySessions(me: Member | null, live: boolean, io: Omit<GallerySubmissionIO, 'begin'>) {
  const hub = useContext(GalleryRegistryContext);
  if (!hub) throw new Error('Gallery sessions need their provider.');
  const [authority] = useState(createGalleryAuthority);
  const current = useRef(io);
  useLayoutEffect(() => { current.current = io; }, [io]);
  useLayoutEffect(() => { authority.update(me?.id ?? null, canAddToGallery(me), live ? 'live' : 'demo'); }, [authority, me, live]);
  useEffect(() => {
    if (!live) return () => authority.invalidate();
    const { data } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') authority.update(null, false, 'live');
      // A different session must invalidate in-flight work before ClubData catches up.
      else if (session?.user.id !== me?.id) authority.invalidate();
    });
    return () => { authority.invalidate(); data.subscription.unsubscribe(); };
  }, [authority, live, me?.id]);
  const registry = useMemo(() => hub.bind(live ? 'live' : 'demo', me?.id ?? '',
    // bind only stores this callback; it reads I/O on an explicit submission, never during render.
    // eslint-disable-next-line react-hooks/refs
    () => ({ ...current.current, begin: owner => authority.capture(owner) })), [hub, live, me?.id, authority]);
  const gallerySession = useCallback((draftId: string, initial: GalleryDraft) => registry.get(me?.id ?? '', draftId, initial), [registry, me?.id]);
  const galleryUnsettled = useCallback(() => registry.unsettled(me?.id ?? ''), [registry, me?.id]);
  return { gallerySession, galleryUnsettled };
}
