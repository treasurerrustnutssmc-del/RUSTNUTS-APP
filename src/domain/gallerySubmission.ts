import type { PickedMedia } from './chat';
import { mediaProblem } from './chat';
import { GALLERY_MAX, NO_FILES, TOO_MANY, WEBSITE_NEEDS_CONSENT } from './gallery';
import { CAPTION_MAX, LONG_CAPTION } from './sitePhotos';
import { newClientRef } from './shopCart';
import { createGalleryUploadPlan, GALLERY_UPLOAD_LIMITS, type GalleryBatchRecord, type GalleryPreparedFile,
  type GalleryUploadFilesPort, type GalleryUploadJournalPort, type GalleryUploadNamespace,
  type GalleryUploadReadResult, type GalleryUploadStagePort } from './galleryUploadJournal';

export type GalleryFile = { id: string; label: string; media: PickedMedia | null; error?: string };
export type GalleryDraft = {
  rideId: string | null; albumChosen: boolean; caption: string; websiteOk: boolean; consent: boolean;
  files: GalleryFile[]; requireRecentAlbum: boolean;
  albumTitle?: string;
};
export type GalleryUploadItem = { kind: 'photo' | 'video'; path: string; poster_path: string | null; width: number; height: number; duration_ms: number | null };
export type GalleryAttempt = { requestId: string; ownerId: string; rideId: string | null; caption: string; websiteOk: boolean; consent: boolean; items: GalleryUploadItem[] };
export type GalleryReceipt = { count: number };
export type GalleryGuard = () => void;
export interface GalleryDurableIO {
  namespace: GalleryUploadNamespace;
  journal: GalleryUploadJournalPort;
  files: GalleryUploadFilesPort;
  stage: GalleryUploadStagePort;
  /** Explicit recovery only: refresh server owner and gallery eligibility before releasing an unconfirmed deletion. */
  validateRecovery?: (guard: GalleryGuard) => Promise<void>;
}
export interface GallerySubmissionIO {
  begin: (ownerId: string) => GalleryGuard;
  validate: (draft: GalleryDraft, guard: GalleryGuard) => Promise<void>;
  stage: (file: GalleryFile & { media: PickedMedia }, guard: GalleryGuard) => Promise<GalleryUploadItem>;
  publish: (attempt: GalleryAttempt, guard: GalleryGuard) => Promise<GalleryReceipt>;
  discard?: (items: GalleryUploadItem[], guard: GalleryGuard) => Promise<void>;
  /** Native live only. Absence preserves the existing web/demo session-only behavior. */
  durable?: GalleryDurableIO;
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

export type GalleryDurableStatus = 'session-only' | 'unhydrated' | 'loading' | GalleryUploadReadResult['kind'];
export type GalleryDurableState = {
  status: GalleryDurableStatus; record: GalleryBatchRecord | null; resume: 'upload' | 'check' | null; message: string | null;
};
export type GallerySubmissionState = {
  draft: GalleryDraft;
  phase: 'idle' | 'preparing' | 'staging' | 'publishing' | 'paused' | 'failed' | 'uncertain' | 'complete';
  files: Record<string, { status: 'uploading' | 'staged' | 'failed'; error?: string }>;
  error: string | null; attempt: GalleryAttempt | null; receipt: GalleryReceipt | null;
  durable: GalleryDurableState;
};
const cloneDraft = (d: GalleryDraft): GalleryDraft => ({ ...d, files: d.files.map(f => ({ ...f, media: f.media ? { ...f.media } : null })) });
const blankDraft = (): GalleryDraft => ({ rideId: null, albumChosen: false, caption: '', websiteOk: false, consent: false, files: [], requireRecentAlbum: false });
const emptyDurable = (status: GalleryDurableStatus): GalleryDurableState => ({ status, record: null, resume: null, message: null });
export const galleryDraftLocked = (state: GallerySubmissionState) =>
  !['session-only', 'empty'].includes(state.durable?.status ?? 'session-only') || ['preparing', 'staging', 'publishing', 'uncertain', 'complete'].includes(state.phase);
const namespaceKey = (n: GalleryUploadNamespace) => JSON.stringify([n.project, n.mode, n.ownerId]);
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'The gallery could not be updated.';
const notify = (listeners: Set<() => void>) => listeners.forEach(fn => { try { fn(); } catch { /* Observers cannot roll back committed state. */ } });
function validateDraft(draft: GalleryDraft) {
  if (!draft.albumChosen) throw new Error('Choose an album for these photos and videos.');
  if (!draft.files.length) throw new Error(NO_FILES);
  if (draft.files.length > GALLERY_MAX) throw new Error(TOO_MANY);
  if (new Set(draft.files.map(f => f.id)).size !== draft.files.length) throw new Error('Each file needs its own selection. Open the batch again.');
  if (draft.caption.trim().length > CAPTION_MAX) throw new Error(LONG_CAPTION);
  if (draft.websiteOk && !draft.consent) throw new Error(WEBSITE_NEEDS_CONSENT);
}
type GalleryOperationLane = { active: object | null };

/** Provider-owned, foreground-only attempt. Navigating away never forgets an uncertain receipt. */
export function createGallerySession(ownerId: string, initial: GalleryDraft, getIO: () => GallerySubmissionIO,
  initialDraftId = newClientRef(), lane: GalleryOperationLane = { active: null }, hydratedEmpty = false) {
  let lastDurable = getIO().durable;
  let state: GallerySubmissionState = { draft: cloneDraft(initial), phase: 'idle', files: {}, error: null, attempt: null, receipt: null,
    durable: emptyDurable(lastDurable ? hydratedEmpty ? 'empty' : 'unhydrated' : 'session-only') };
  let busy = false; let uncertain = false; let epoch = 0; let active: object | null = null;
  let draftId = initialDraftId;
  const staged = new Map<string, { source: string; item: GalleryUploadItem }>();
  const listeners = new Set<() => void>();
  const update = (patch: Partial<GallerySubmissionState>) => { state = { ...state, ...patch }; notify(listeners); };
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
  const adopt = (result: GalleryUploadReadResult) => {
    if ('record' in result) {
      const record = result.record, { plan, progress } = record;
      draftId = plan.draftId;
      update({ draft: { rideId: plan.attempt.rideId, albumChosen: true, caption: plan.attempt.caption,
        ...(plan.albumTitle === undefined ? {} : { albumTitle: plan.albumTitle }),
        websiteOk: plan.attempt.websiteOk, consent: plan.attempt.consent, requireRecentAlbum: plan.requireRecentAlbum,
        files: plan.files.map(file => ({ id: file.id, label: file.label, media: null })) },
      attempt: plan.attempt, receipt: progress.receipt, error: null,
      phase: progress.receipt ? 'complete' : progress.publication === 'may-have-started' ? 'uncertain' : 'paused',
      files: Object.fromEntries(plan.files.map(file => [file.id, { status: plan.objects.filter(o => o.fileId === file.id)
        .every(o => progress.objects.find(p => p.path === o.remotePath)?.status === 'present') ? 'staged' : 'failed' }])),
      durable: { status: result.kind, record, resume: result.kind === 'pending' ? result.resume : null, message: null } });
    } else {
      const message = result.kind === 'quarantined' ? result.reason : result.kind === 'unreadable' ? result.message :
        result.kind === 'deletion-pending' ? 'Account deletion is unconfirmed. Check the original account before recovering this upload.' : null;
      update({ durable: { ...emptyDurable(result.kind), message }, attempt: null, receipt: null, files: {}, error: message,
        phase: result.kind === 'empty' ? 'idle' : 'paused', ...(result.kind === 'empty' ? {} : { draft: blankDraft() }) });
    }
  };
  const adoptRecord = (record: GalleryBatchRecord) => adopt(record.progress.acknowledged ? { kind: 'acknowledged', record } :
    record.progress.discarded ? { kind: 'discarded', record } : record.progress.receipt ? { kind: 'confirmed', record } :
      { kind: 'pending', resume: record.progress.publication === 'may-have-started' ? 'check' : 'upload', record });
  const read = async (durable: GalleryDurableIO, guard: GalleryGuard) => {
    guard(); const result = await durable.journal.hydrate(durable.namespace, guard); guard(); adopt(result); return result;
  };
  type NativeAction = { io: GallerySubmissionIO; durable: GalleryDurableIO; guard: GalleryGuard };
  const nativeAction = async <T,>(action: (context: NativeAction) => Promise<T>, fallback: T): Promise<T> => {
    if (busy || lane.active) return fallback;
    const token = {}; const generation = epoch; busy = true; active = token; lane.active = token;
    let context: NativeAction | null = null;
    try {
      const io = getIO(), durable = io.durable;
      if (!durable || durable.namespace.ownerId !== ownerId || durable.namespace.mode !== 'live' ||
        lastDurable && namespaceKey(lastDurable.namespace) !== namespaceKey(durable.namespace)) throw Error(GALLERY_ACCOUNT_CHANGED);
      const authority = io.begin(ownerId);
      const guard = () => {
        authority();
        const current = getIO().durable;
        if (epoch !== generation || !current || namespaceKey(current.namespace) !== namespaceKey(durable.namespace)) throw Error(GALLERY_ACCOUNT_CHANGED);
      };
      guard(); lastDurable = durable; context = { io, durable, guard };
      return await action(context);
    } catch (error) {
      if (epoch !== generation) return fallback;
      let current = !!context;
      try { context?.guard(); } catch { current = false; }
      if (current && context) {
        try { await read(context.durable, context.guard); }
        catch { try { context.guard(); } catch { current = false; }
          if (current) adopt({ kind: 'unreadable', message: 'This phone could not read the saved upload. Try again.' }); }
      }
      if (epoch !== generation) return fallback;
      if (!current) update({ draft: blankDraft(), attempt: null, receipt: null, files: {}, phase: 'paused', durable: emptyDurable('unhydrated'), error: GALLERY_ACCOUNT_CHANGED });
      else {
        const message = messageOf(error);
        update({ error: state.receipt ? null : message, phase: state.receipt ? 'complete' : state.durable.resume === 'check' ? 'uncertain' : state.durable.record ? 'paused' : 'failed',
          durable: { ...state.durable, message } });
      }
      return fallback;
    } finally { if (active === token) { active = null; busy = false; } if (lane.active === token) lane.active = null; }
  };
  const requireRecord = (result: GalleryUploadReadResult): GalleryBatchRecord => {
    if (!('record' in result)) throw Error(result.kind === 'quarantined' ? result.reason : result.kind === 'unreadable' ? result.message :
      result.kind === 'deletion-pending' ? 'Check the original account before recovering this upload.' : 'There is no saved upload to continue.');
    return result.record;
  };
  const clean = async ({ durable, guard }: NativeAction): Promise<boolean> => {
    let record = requireRecord(await read(durable, guard));
    if (!record.progress.receipt && !record.progress.discarded) throw Error('Check this upload before removing its saved copies.');
    let message: string | null = null;
    if (!record.progress.localCleaned) {
      guard(); const result = await durable.journal.cleanupLocal(record, guard); guard();
      if (result.kind === 'pending') message = result.message;
      // cleanupLocal commits its own generation; never acknowledge or clean remotely with the old record.
      record = requireRecord(await read(durable, guard));
    }
    if (record.progress.discarded && !record.progress.remoteCleaned) {
      guard(); const result = await durable.stage.cleanupDiscarded(record, guard); guard();
      if (result.kind === 'complete') { record = await durable.journal.checkpoint(record, { kind: 'remote-cleaned' }, guard); guard(); adoptRecord(record); }
      else message = result.message;
    }
    update({ durable: { ...state.durable, message } });
    return record.progress.localCleaned && (!record.progress.discarded || record.progress.remoteCleaned);
  };
  const submitNative = () => nativeAction<GalleryReceipt | null>(async context => {
    const { io, durable, guard } = context;
    const requestedDraft = draftId; const unsavedDraft = cloneDraft(state.draft); const alreadySaved = !!state.durable.record;
    const result = await read(durable, guard);
    let record: GalleryBatchRecord;
    if (result.kind === 'pending' || result.kind === 'confirmed') {
      record = result.record;
      if (!alreadySaved && record.plan.draftId !== requestedDraft) throw Error('An upload is already saved. Review it before continuing.');
      if (record.progress.receipt) return record.progress.receipt;
    } else if (result.kind === 'empty' || (result.kind === 'acknowledged' || result.kind === 'discarded' && result.record.progress.localCleaned && result.record.progress.remoteCleaned) && result.record.plan.draftId !== requestedDraft) {
      draftId = requestedDraft; const draft = unsavedDraft; validateDraft(draft);
      update({ draft, attempt: null, receipt: null, durable: emptyDurable('empty') });
      update({ phase: 'preparing', error: null });
      await io.validate(draft, guard); guard();
      const batchId = newClientRef(), requestId = newClientRef(); const prepared: GalleryPreparedFile[] = [];
      let sealStarted = false;
      try {
        for (const file of draft.files) {
          guard();
          if (!file.media) throw Error(file.error ?? 'This file could not be opened. Select it again.');
          const problem = mediaProblem(file.media); if (problem) throw Error(problem);
          fileState(file.id, { status: 'uploading' });
          const measured = await durable.files.measure(file.media, guard); guard();
          const limit = file.media.kind === 'photo' ? GALLERY_UPLOAD_LIMITS.rawPhotoBytes : GALLERY_UPLOAD_LIMITS.preparedFileBytes;
          if (!Number.isSafeInteger(measured.bytes) || measured.bytes < 1 || measured.bytes > limit) throw Error(file.media.kind === 'photo' ? 'That photo is over the 100 MiB preparation limit or could not be read.' : 'That video is over 50 MiB or could not be read.');
          prepared.push(await durable.files.prepare(durable.namespace, batchId, { ...file, media: file.media }, guard)); guard();
        }
        const plan = createGalleryUploadPlan({ namespace: durable.namespace, batchId, draftId, requestId, createdAt: new Date().toISOString(),
          rideId: draft.rideId, caption: draft.caption, websiteOk: draft.websiteOk, consent: draft.consent, requireRecentAlbum: draft.requireRecentAlbum, files: prepared,
          ...(draft.albumTitle === undefined ? {} : { albumTitle: draft.albumTitle }) });
        guard(); sealStarted = true; record = await durable.journal.seal(plan, guard); guard(); adoptRecord(record);
      } catch (error) {
        // Before seal there can be no remote work. Once seal starts its reply may be lost: retain every body.
        if (!sealStarted && prepared.length) {
          try { guard(); await durable.files.dispose(durable.namespace, batchId, prepared.flatMap(f => [f.main, ...(f.poster ? [f.poster] : [])]), guard); } catch { /* Retired local work leaves owned copies for tracked owner cleanup. */ }
        }
        throw error;
      }
    } else throw Error(result.kind === 'discarded' ? 'Finish cleaning the discarded upload before starting another.' :
      result.kind === 'acknowledged' ? 'This upload is complete. Open a new batch to add more.' :
        result.kind === 'quarantined' ? result.reason : result.kind === 'unreadable' ? result.message : 'Check the original account before recovering this upload.');
    if (record.progress.publication === 'not-started') {
      // Fresh permission/album checks apply before transfer. A possible RPC always goes directly to reconciliation.
      await io.validate(state.draft, guard); guard();
      for (const object of record.plan.objects) {
        guard(); await durable.files.verify(durable.namespace, record.plan.batchId, object.body, guard); guard();
        if (record.progress.objects.find(o => o.path === object.remotePath)?.status === 'present') continue;
        record = await durable.journal.checkpoint(record, { kind: 'object-started', path: object.remotePath }, guard); guard(); adoptRecord(record);
        update({ phase: 'staging' }); fileState(object.fileId, { status: 'uploading' });
        const result = await durable.stage.ensureObject(record.plan, object, guard); guard();
        if (result.kind !== 'present') { fileState(object.fileId, { status: 'failed', error: result.message }); throw Error(result.message); }
        record = await durable.journal.checkpoint(record, { kind: 'object-present', path: object.remotePath }, guard); guard(); adoptRecord(record);
      }
      record = await durable.journal.checkpoint(record, { kind: 'dispatch' }, guard); guard(); adoptRecord(record);
    }
    guard(); update({ phase: 'publishing', error: null });
    const receipt = await io.publish(record.plan.attempt, guard); guard();
    record = await durable.journal.checkpoint(record, { kind: 'receipt', receipt }, guard); guard(); adoptRecord(record);
    // Confirmation is durable. Cleanup failure remains separate from the successful publication.
    try { await clean(context); guard(); } catch (error) {
      guard(); update({ durable: { ...state.durable, message: messageOf(error) }, error: null });
    }
    return receipt;
  }, null);
  const hydrate = async (): Promise<GalleryDurableState> => {
    if (!getIO().durable) return state.durable;
    return nativeAction(async ({ durable, guard }) => {
      update({ durable: { ...state.durable, status: 'loading' } }); await read(durable, guard); return state.durable;
    }, state.durable);
  };
  const retire = () => {
    epoch++; busy = false; if (lane.active === active) lane.active = null; active = null;
    lastDurable?.journal.retire(lastDurable.namespace);
    if (lastDurable) update({ draft: blankDraft(), attempt: null, receipt: null, files: {}, phase: 'paused', error: null, durable: emptyDurable('unhydrated') });
  };
  return {
    ownerId,
    get draftId() { return draftId; },
    capture: (): GalleryGuard => {
      const authority = getIO().begin(ownerId), generation = epoch;
      return () => { authority(); if (generation !== epoch) throw Error(GALLERY_ACCOUNT_CHANGED); };
    },
    snapshot: () => state,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    edit,
    discard: () => edit({ files: [], caption: '' }),
    hydrate, retire,
    validateRecovery: () => nativeAction(async ({ durable, guard }) => {
      const result = await read(durable, guard);
      if (result.kind !== 'deletion-pending') throw Error('There is no unconfirmed account deletion to check.');
      if (!durable.validateRecovery) throw Error('Fresh account validation is unavailable. Try again when signed in.');
      await durable.validateRecovery(guard); guard();
      await durable.journal.settleDeletion(result.deletion, 'validated', guard); guard();
      await read(durable, guard); return true;
    }, false),
    resume: () => submitNative(),
    check: () => submitNative(),
    discardSaved: () => nativeAction(async context => {
      const record = requireRecord(await read(context.durable, context.guard));
      if (record.progress.publication !== 'not-started') throw Error('Publication may have started. Check this upload instead of discarding it.');
      if (!record.progress.discarded) {
        const discarded = await context.durable.journal.checkpoint(record, { kind: 'discard' }, context.guard); context.guard(); adoptRecord(discarded);
      }
      try { await clean(context); } catch (error) { context.guard(); update({ durable: { ...state.durable, message: messageOf(error) } }); }
      return true;
    }, false),
    cleanup: () => nativeAction(clean, false),
    acknowledge: () => nativeAction(async ({ durable, guard }) => {
      const record = requireRecord(await read(durable, guard));
      if (record.progress.acknowledged) return true;
      const next = await durable.journal.checkpoint(record, { kind: 'acknowledge' }, guard); guard(); adoptRecord(next); return true;
    }, false),
    submit: async (): Promise<GalleryReceipt | null> => {
      if (getIO().durable || lastDurable) return submitNative();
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

export type GalleryRegistrySnapshot = {
  status: GalleryDurableStatus; error: string | null; pending: { draftId: string; session: GallerySession } | null;
};
const sessionPending = (session: GallerySession) => {
  const state = session.snapshot(), record = state.durable.record;
  return record ? !record.progress.acknowledged && !(record.progress.discarded && record.progress.localCleaned && record.progress.remoteCleaned) :
    ['preparing', 'staging', 'publishing', 'uncertain'].includes(state.phase);
};

export function createGalleryRegistry(getIO: () => GallerySubmissionIO) {
  const sessions = new Map<string, GallerySession>();
  const lane: GalleryOperationLane = { active: null };
  const listeners = new Set<() => void>();
  let snapshot: GalleryRegistrySnapshot = { status: getIO().durable ? 'unhydrated' : 'session-only', error: null, pending: null };
  const unsettled = (ownerId: string): { draftId: string; session: GallerySession } | null => {
    for (const session of sessions.values()) if (session.ownerId === ownerId && sessionPending(session)) return { draftId: session.draftId, session };
    return null;
  };
  const get = (ownerId: string, draftId: string, initial: GalleryDraft): GallerySession => {
    if (getIO().durable) { const retained = unsettled(ownerId); if (retained) return retained.session; }
    const key = JSON.stringify([ownerId, draftId]);
    let session = sessions.get(key);
    if (!session) {
      session = createGallerySession(ownerId, initial, getIO, draftId, lane, ['empty', 'acknowledged', 'discarded'].includes(snapshot.status));
      sessions.set(key, session);
      const observed = session;
      observed.subscribe(() => {
        const state = observed.snapshot();
        snapshot = { status: state.durable.status, error: state.durable.message ?? state.error, pending: unsettled(ownerId) }; notify(listeners);
      });
    }
    return session;
  };
  return { get, unsettled, snapshot: () => snapshot,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    hydrate: async (ownerId: string): Promise<GalleryRegistrySnapshot> => {
      const session = unsettled(ownerId)?.session ?? [...sessions.values()].find(s => s.ownerId === ownerId) ?? get(ownerId, newClientRef(), blankDraft());
      await session.hydrate(); return snapshot;
    },
    retire: (ownerId: string) => {
      for (const session of sessions.values()) if (session.ownerId === ownerId) session.retire();
      snapshot = { status: getIO().durable ? 'unhydrated' : 'session-only', error: null, pending: null }; notify(listeners);
    },
  };
}

/** Lives above the account-keyed chat provider; restoring an owner rebinds I/O, not their request. */
export function createGalleryRegistryHub() {
  const owners = new Map<string, { io: () => GallerySubmissionIO; registry: ReturnType<typeof createGalleryRegistry> }>();
  return { bind: (mode: string, owner: string, io: () => GallerySubmissionIO, project = '') => {
    const key = JSON.stringify([mode, owner, project]);
    let entry = owners.get(key);
    if (!entry) {
      // Construction reads configuration only, so make the callback available before storing the entry.
      entry = { io, registry: createGalleryRegistry(() => (owners.get(key)?.io ?? io)()) };
      owners.set(key, entry);
    } else entry.io = io;
    return entry.registry;
  } };
}
