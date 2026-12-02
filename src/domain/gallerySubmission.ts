import type { PickedMedia } from './chat';
import { mediaProblem } from './chat';
import { GALLERY_MAX, NO_FILES, TOO_MANY, WEBSITE_NEEDS_CONSENT } from './gallery';
import { CAPTION_MAX, LONG_CAPTION } from './sitePhotos';
import { newClientRef } from './shopCart';

export type GalleryFile = { id: string; label: string; media: PickedMedia | null; error?: string };
export type GalleryDraft = {
  rideId: string | null; albumChosen: boolean; caption: string; websiteOk: boolean; consent: boolean;
  files: GalleryFile[]; requireRecentAlbum: boolean;
};
export type GalleryUploadItem = { kind: 'photo' | 'video'; path: string; poster_path: string | null; width: number; height: number; duration_ms: number | null };
export type GalleryAttempt = { requestId: string; ownerId: string; rideId: string | null; caption: string; websiteOk: boolean; consent: boolean; items: GalleryUploadItem[] };
export type GalleryReceipt = { count: number };
export type GalleryGuard = () => void;
export interface GallerySubmissionIO {
  begin: (ownerId: string) => GalleryGuard;
  validate: (draft: GalleryDraft, guard: GalleryGuard) => Promise<void>;
  stage: (file: GalleryFile & { media: PickedMedia }, guard: GalleryGuard) => Promise<GalleryUploadItem>;
  publish: (attempt: GalleryAttempt, guard: GalleryGuard) => Promise<GalleryReceipt>;
  discard?: (items: GalleryUploadItem[], guard: GalleryGuard) => Promise<void>;
}
export class GallerySubmissionError extends Error {
  constructor(message: string, readonly outcome: 'refused' | 'uncertain') { super(message); }
}
export const GALLERY_ACCOUNT_CHANGED = 'Your account or access changed. Sign in with the original account to check this upload.';

/** Captures a generation, so losing/restoring the same account cannot revive an old async task. */
export function createGalleryAuthority() {
  let owner: string | null = null; let allowed = false; let scope = ''; let generation = 0;
  return {
    update: (id: string | null, permitted: boolean, mode = '') => {
      if (owner !== id || allowed !== permitted || scope !== mode) generation++;
      owner = id; allowed = permitted; scope = mode;
    },
    invalidate: () => { generation++; },
    capture: (id: string): GalleryGuard => {
      const current = generation;
      const guard = () => { if (!allowed || owner !== id || current !== generation) throw new Error(GALLERY_ACCOUNT_CHANGED); };
      guard(); return guard;
    },
  };
}

export type GallerySubmissionState = {
  draft: GalleryDraft;
  phase: 'idle' | 'staging' | 'publishing' | 'failed' | 'uncertain' | 'complete';
  files: Record<string, { status: 'uploading' | 'staged' | 'failed'; error?: string }>;
  error: string | null; attempt: GalleryAttempt | null; receipt: GalleryReceipt | null;
};
const cloneDraft = (d: GalleryDraft): GalleryDraft => ({ ...d, files: d.files.map(f => ({ ...f, media: f.media ? { ...f.media } : null })) });
export const galleryDraftLocked = (state: GallerySubmissionState) => ['staging', 'publishing', 'uncertain', 'complete'].includes(state.phase);

/** Provider-owned, foreground-only attempt. Navigating away never forgets an uncertain receipt. */
export function createGallerySession(ownerId: string, initial: GalleryDraft, getIO: () => GallerySubmissionIO) {
  let state: GallerySubmissionState = { draft: cloneDraft(initial), phase: 'idle', files: {}, error: null, attempt: null, receipt: null };
  let busy = false; let uncertain = false;
  const staged = new Map<string, { source: string; item: GalleryUploadItem }>();
  const listeners = new Set<() => void>();
  const update = (patch: Partial<GallerySubmissionState>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
  const fileState = (id: string, value: GallerySubmissionState['files'][string]) => update({ files: { ...state.files, [id]: value } });
  const edit = (patch: Partial<GalleryDraft>): boolean => {
    if (busy || galleryDraftLocked(state)) return false;
    const next = cloneDraft({ ...state.draft, ...patch });
    const removed: GalleryUploadItem[] = [];
    for (const [id, item] of staged) {
      if (!next.files.some(file => file.id === id && JSON.stringify(file.media) === item.source)) { removed.push(item.item); staged.delete(id); }
    }
    update({ draft: next, files: Object.fromEntries(Object.entries(state.files).filter(([id]) => next.files.some(file => file.id === id))), error: null, phase: 'idle' });
    if (removed.length) {
      try {
        const io = getIO(); const guard = io.begin(ownerId);
        void io.discard?.(removed, guard).catch(() => undefined);
      } catch { /* Identity changed: never tidy as a different account. Storage remains private. */ }
    }
    return true;
  };
  return {
    ownerId,
    capture: (): GalleryGuard => getIO().begin(ownerId),
    snapshot: () => state,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    edit,
    discard: () => edit({ files: [], caption: '' }),
    submit: async (): Promise<GalleryReceipt | null> => {
      if (busy) return null;
      busy = true;
      let publishing = false;
      try {
        const io = getIO(); const guard = io.begin(ownerId); guard();
        if (state.receipt) return state.receipt;
        if (!state.attempt) {
          const draft = cloneDraft(state.draft);
          if (!draft.albumChosen) throw new Error('Choose an album for these photos and videos.');
          if (!draft.files.length) throw new Error(NO_FILES);
          if (draft.files.length > GALLERY_MAX) throw new Error(TOO_MANY);
          if (new Set(draft.files.map(f => f.id)).size !== draft.files.length) throw new Error('Each file needs its own selection. Open the batch again.');
          if (draft.caption.trim().length > CAPTION_MAX) throw new Error(LONG_CAPTION);
          if (draft.websiteOk && !draft.consent) throw new Error(WEBSITE_NEEDS_CONSENT);
          update({ phase: 'staging', error: null });
          await io.validate(draft, guard); guard();
          let failed = false;
          const items: GalleryUploadItem[] = [];
          for (const file of draft.files) {
            guard();
            const source = JSON.stringify(file.media);
            const previous = staged.get(file.id);
            if (previous?.source === source) { items.push(previous.item); fileState(file.id, { status: 'staged' }); continue; }
            try {
              if (!file.media) throw new Error(file.error ?? 'This file could not be opened. Remove it and share it again.');
              const problem = mediaProblem(file.media);
              if (problem) throw new Error(problem);
              fileState(file.id, { status: 'uploading' });
              const item = await io.stage({ ...file, media: file.media }, guard);
              staged.set(file.id, { source, item }); guard();
              items.push(item); fileState(file.id, { status: 'staged' });
            } catch (error) {
              guard();
              failed = true; fileState(file.id, { status: 'failed', error: error instanceof Error ? error.message : 'This file could not be uploaded.' });
            }
          }
          if (failed) { update({ phase: 'failed', error: 'Nothing added yet. Retry the failed files, or remove them and press Add again.' }); return null; }
          update({ attempt: { requestId: newClientRef(), ownerId, rideId: draft.rideId, caption: draft.caption.trim(), websiteOk: draft.websiteOk, consent: draft.consent, items } });
        }
        guard(); publishing = true; update({ phase: 'publishing', error: null });
        const receipt = await io.publish(state.attempt!, guard);
        // Retain a confirmed result even if identity changes before navigation can happen.
        staged.clear();
        update({ receipt, phase: 'complete', error: null, files: {}, draft: { ...state.draft, files: [], caption: '' } }); uncertain = false;
        guard(); return receipt;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The gallery could not be updated.';
        if (state.receipt) { update({ error: message }); return null; }
        if (publishing) uncertain ||= !(error instanceof GallerySubmissionError && error.outcome === 'refused');
        if (uncertain) update({ phase: 'uncertain', error: `${message} Check the same upload before starting another.` });
        else update({ phase: 'failed', error: message, attempt: null });
        return null;
      } finally { busy = false; }
    },
  };
}
export type GallerySession = ReturnType<typeof createGallerySession>;

export function createGalleryRegistry(getIO: () => GallerySubmissionIO) {
  const sessions = new Map<string, GallerySession>();
  return { get: (ownerId: string, draftId: string, initial: GalleryDraft): GallerySession => {
    const key = JSON.stringify([ownerId, draftId]);
    let session = sessions.get(key);
    if (!session) { session = createGallerySession(ownerId, initial, getIO); sessions.set(key, session); }
    return session;
  }, unsettled: (ownerId: string): { draftId: string; session: GallerySession } | null => {
    for (const [key, session] of sessions) {
      const [owner, draftId] = JSON.parse(key) as string[];
      if (owner === ownerId && ['staging', 'publishing', 'uncertain'].includes(session.snapshot().phase)) return { draftId, session };
    }
    return null;
  } };
}

/** Lives above the account-keyed chat provider; restoring an owner rebinds I/O, not their request. */
export function createGalleryRegistryHub() {
  const owners = new Map<string, { io: () => GallerySubmissionIO; registry: ReturnType<typeof createGalleryRegistry> }>();
  return { bind: (mode: string, owner: string, io: () => GallerySubmissionIO) => {
    const key = JSON.stringify([mode, owner]);
    let entry = owners.get(key);
    if (!entry) {
      entry = { io, registry: createGalleryRegistry(() => owners.get(key)!.io()) };
      owners.set(key, entry);
    } else entry.io = io;
    return entry.registry;
  } };
}
