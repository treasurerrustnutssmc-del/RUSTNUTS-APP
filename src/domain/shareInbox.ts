import type { GalleryDraft, GalleryFile } from './gallerySubmission';

export type IncomingBatch = { id: string; ownerId: string; text: string; files: GalleryFile[]; notes: string[]; preparing?: boolean };
export const shareOwnerKey = (ownerId: string, isDemo: boolean) => JSON.stringify([isDemo, ownerId]);
export type ShareInboxState = { active: { batch: IncomingBatch; destination: 'chooser' | 'gallery' } | null; pending: IncomingBatch | null; overflow: boolean };
const empty: ShareInboxState = { active: null, pending: null, overflow: false };

/** Bounded foreground inbox. Repeated OS events have new ids; repeated delivery of one id does not. */
export function createShareInbox() {
  const states = new Map<string, ShareInboxState>();
  const seen = new Map<string, Set<string>>();
  const listeners = new Set<() => void>();
  const snapshot = (owner: string) => states.get(owner) ?? empty;
  const set = (owner: string, value: ShareInboxState) => { states.set(owner, value); listeners.forEach(fn => fn()); };
  return {
    snapshot,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    offer: (owner: string, batch: IncomingBatch): 'opened' | 'waiting' | 'full' | 'duplicate' | 'wrong-owner' => {
      if (JSON.parse(owner)[1] !== batch.ownerId) return 'wrong-owner';
      const ids = seen.get(owner) ?? new Set<string>();
      if (ids.has(batch.id)) return 'duplicate';
      ids.add(batch.id); seen.set(owner, ids);
      const current = snapshot(owner);
      if (!current.active && !current.pending) { set(owner, { active: { batch, destination: 'chooser' }, pending: null, overflow: false }); return 'opened'; }
      if (!current.pending) { set(owner, { ...current, pending: batch }); return 'waiting'; }
      set(owner, { ...current, overflow: true }); return 'full';
    },
    openGallery: (owner: string, id: string, files: GalleryFile[]) => {
      const current = snapshot(owner);
      if (current.active?.batch.id !== id) return;
      set(owner, { ...current, active: { destination: 'gallery', batch: { ...current.active.batch, files } } });
    },
    selectFiles: (owner: string, id: string, files: GalleryFile[]) => {
      const current = snapshot(owner);
      if (current.active?.batch.id !== id || current.active.destination !== 'chooser') return;
      set(owner, { ...current, active: { ...current.active, batch: { ...current.active.batch, files } } });
    },
    prepared: (owner: string, id: string, batch: IncomingBatch) => {
      const current = snapshot(owner);
      if (batch.ownerId !== JSON.parse(owner)[1]) return;
      const complete = { ...batch, id, preparing: false };
      if (current.active?.batch.id === id) set(owner, { ...current, active: { ...current.active, batch: complete } });
      else if (current.pending?.id === id) set(owner, { ...current, pending: complete });
    },
    keepCurrent: (owner: string) => { const current = snapshot(owner); set(owner, { ...current, pending: null, overflow: false }); },
    usePending: (owner: string, canReplace: boolean) => {
      const current = snapshot(owner);
      if (!canReplace || !current.pending) return false;
      set(owner, { active: { batch: current.pending, destination: 'chooser' }, pending: null, overflow: false }); return true;
    },
    finish: (owner: string, id: string) => {
      const current = snapshot(owner);
      if (current.active?.batch.id === id) set(owner, { ...current, active: null });
    },
  };
}

export function incomingGalleryDraft(batch: IncomingBatch): GalleryDraft {
  return { rideId: null, albumChosen: false, caption: '', websiteOk: false, consent: false,
    files: batch.files.map(f => ({ ...f, media: f.media ? { ...f.media } : null })), requireRecentAlbum: true };
}
