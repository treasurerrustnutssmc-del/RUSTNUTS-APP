import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import { canAddToGallery } from '../domain/gallery';
import { createShareInbox, shareOwnerKey } from '../domain/shareInbox';
import { useClub } from './clubContext';

export const ShareInboxContext = createContext<ReturnType<typeof createShareInbox> | null>(null);
export function useShareInbox() {
  const inbox = useContext(ShareInboxContext);
  if (!inbox) throw new Error('Incoming shares need their provider.');
  const { me, isDemo } = useClub();
  const owner = canAddToGallery(me) ? shareOwnerKey(me!.id, isDemo) : 'unavailable';
  const snapshot = useCallback(() => inbox.snapshot(owner), [inbox, owner]);
  const state = useSyncExternalStore(inbox.subscribe, snapshot, snapshot);
  return { inbox, owner, state };
}
