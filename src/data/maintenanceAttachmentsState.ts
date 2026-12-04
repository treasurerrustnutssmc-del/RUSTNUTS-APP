import type { Bike, Member } from '../domain/types';
import type { MaintenanceApi, MaintenanceBook, MaintenanceEntry } from '../domain/bikeMaintenance';
import type { MaintenanceAttachmentFiles, MaintenanceAttachmentSource } from './maintenanceAttachmentFilePort';
import { MAINTENANCE_ACCOUNT, MAINTENANCE_CHANGED, MaintenanceError } from '../domain/bikeMaintenance';
import { MAINTENANCE_ATTACHMENT_MAX_COUNT, MAINTENANCE_ATTACHMENT_UNAVAILABLE,
  captureMaintenanceAttachmentAttempt, maintenanceAttachmentAccess,
  type MaintenanceAttachmentAttempt, type MaintenanceAttachmentRequestState,
  type DisposableMaintenanceAttachment, type MaintenanceAttachmentIntent, type MaintenanceAttachmentList, type MaintenanceAttachmentsApi } from '../domain/maintenanceAttachments';

export type MaintenanceAttachmentPhase = 'idle' | 'loading' | 'picking' | 'preparing' | 'ready' | 'uploading' | 'checking' | 'reading' | 'preview' | 'handoff' | 'removing' | 'uncertain' | 'unavailable';
export type MaintenanceAttachmentPending = { intent: Readonly<MaintenanceAttachmentIntent>; status: 'prepared' | 'pending' | 'uncertain' | 'absent' };
export interface MaintenanceAttachmentsState {
  book: MaintenanceBook | null;
  entry: MaintenanceEntry | null;
  list: MaintenanceAttachmentList | null;
  pending: MaintenanceAttachmentPending | null;
  preview: Pick<DisposableMaintenanceAttachment, 'attachment' | 'uri'> | null;
  phase: MaintenanceAttachmentPhase;
  error: string | null;
  canAdd: boolean;
  canRemove: boolean;
  remaining: number;
  obscured: boolean;
}
export interface MaintenanceAttachmentsSession {
  readonly bookId: string;
  readonly entryId: string;
  snapshot(): MaintenanceAttachmentsState;
  subscribe(listener: () => void): () => void;
  load(): Promise<boolean>;
  prepare(source: MaintenanceAttachmentSource): Promise<boolean>;
  add(): Promise<boolean>;
  check(): Promise<boolean>;
  retry(): Promise<boolean>;
  cancelPrepared(): boolean;
  remove(id: string): Promise<boolean>;
  preview(id: string): Promise<boolean>;
  closePreview(): Promise<void>;
  /** Requires the current already prepared preview. No network/read await before explicit handoff. */
  handoff(id: string): Promise<boolean>;
  setFocused(focused: boolean): void;
}
export interface MaintenanceAttachmentsAction {
  guard(): void;
  api: MaintenanceAttachmentsApi;
  journal: MaintenanceApi;
  source(): { member: Member | null; bikes: readonly Bike[] };
}
export interface MaintenanceAttachmentsIO {
  /** Include the controller's operation/view lifetime in token, transport and local-file guards. */
  begin(current?: () => void): MaintenanceAttachmentsAction;
  files: MaintenanceAttachmentFiles;
  digest(bytes: Uint8Array): Promise<string>;
  newId(): string;
}

const unavailable = () => new MaintenanceError(MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable');
const cleanupError = 'The preview is closed, but device cleanup is still pending. It will be retried when this feature closes or the app restarts.';
const initial = (): MaintenanceAttachmentsState => ({ book: null, entry: null, list: null, pending: null,
  preview: null, phase: 'idle', error: null, canAdd: false, canRemove: false, remaining: 0, obscured: false });

/** One private app-lifetime attempt per saved entry. Navigation never changes its captured request. */
export function createMaintenanceAttachmentsSession(ownerId: string, bookId: string, entryId: string,
  getIO: () => MaintenanceAttachmentsIO) {
  let state = initial(), attempt: MaintenanceAttachmentAttempt | null = null, mayAdd = false;
  let pendingStatus: MaintenanceAttachmentPending['status'] = 'prepared', dispatched = false;
  let epoch = 0, operation = 0, view = 0, busy = false, focused = true, active = true, erased = false;
  let file: DisposableMaintenanceAttachment | null = null;
  const owned = new Set<DisposableMaintenanceAttachment>(), listeners = new Set<() => void>();
  const cleanup = new Set<DisposableMaintenanceAttachment>(), transient = new Set<Uint8Array>();
  const emit = (patch: Partial<MaintenanceAttachmentsState>) => {
    state = { ...state, ...patch }; for (const fn of listeners) { try { fn(); } catch { /* Observers cannot change request settlement. */ } }
  };
  const dispose = async (value: DisposableMaintenanceAttachment | null) => {
    if (!value) return; const captured = epoch; if (file === value) file = null;
    try {
      await value.dispose(); owned.delete(value); cleanup.delete(value);
      if (captured === epoch && !cleanup.size && state.error === cleanupError) emit({ error: null });
    } catch {
      cleanup.add(value);
      if (captured === epoch) emit({ error: cleanupError });
    }
  };
  const clearPreview = async () => {
    const previous = file, retry = [...cleanup]; file = null; emit({ preview: null }); await dispose(previous);
    for (const value of retry) if (value !== previous) await dispose(value);
  };
  const clearAttempt = () => { attempt?.dispose(); attempt = null; dispatched = false; };
  const pending = (): MaintenanceAttachmentPending | null => attempt ? { intent: attempt.intent, status: pendingStatus } : null;
  const begin = (visual = false) => {
    if (erased) throw unavailable();
    const io = getIO(), captured = epoch, visible = view;
    const local = () => {
      if (erased || captured !== epoch) throw new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed');
      if (visual && (visible !== view || !focused)) throw unavailable();
    };
    const action = io.begin(local);
    const guard = () => { local(); action.guard(); if (action.source().member?.id !== ownerId) throw new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed'); };
    guard(); return { io, action, guard, captured };
  };
  type Action = ReturnType<typeof begin>;
  const read = async ({ action, guard }: Action) => {
    guard(); const book = await action.journal.book(bookId); guard(); if (!book) throw unavailable();
    let entry: MaintenanceEntry | null = null, cursor: string | undefined;
    const visited = new Set<string>();
    do {
      const page = await action.journal.entries(bookId, cursor); guard();
      entry = page.items.find(row => row.id === entryId) ?? null;
      if (entry || !page.nextCursor) break;
      if (visited.has(page.nextCursor)) throw unavailable(); visited.add(page.nextCursor); cursor = page.nextCursor;
    } while (true);
    if (!entry) throw unavailable();
    const list = await action.api.list(bookId, entryId); guard();
    const after = await action.journal.book(bookId); guard();
    if (!after || after.revision !== book.revision || list.bookRevision !== book.revision || list.entryRevision !== entry.revision)
      throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
    const source = action.source(), access = maintenanceAttachmentAccess({ member: source.member, book, entry,
      bike: source.bikes.find(bike => bike.id === book.bikeId) ?? null, erased });
    if (!access.read) throw unavailable();
    return { book, entry, list, canAdd: access.add, canRemove: access.remove,
      remaining: Math.max(0, MAINTENANCE_ATTACHMENT_MAX_COUNT - list.items.length - list.pendingCount) };
  };
  const adopt = (next: Awaited<ReturnType<typeof read>>) => { mayAdd = next.canAdd; emit({ ...next, pending: pending(), canAdd: next.canAdd && !attempt && next.remaining > 0 }); };
  const start = (phase: MaintenanceAttachmentPhase, visual = false) => {
    if (busy) throw unavailable(); const context = begin(visual); busy = true; const token = ++operation;
    emit({ phase, error: null, obscured: phase === 'picking' || phase === 'handoff' });
    return { ...context, token };
  };
  const current = (run: Action & { token: number }) => run.captured === epoch && run.token === operation;
  const end = (run: Action & { token: number }) => { if (current(run)) { busy = false; emit({ obscured: false }); } };
  const fail = (run: Action & { token: number }, error: unknown, uncertain = false) => {
    if (!current(run)) return;
    if (uncertain && attempt) pendingStatus = 'uncertain';
    emit({ pending: pending(), phase: uncertain ? 'uncertain' : attempt ? 'ready' : 'idle',
      error: uncertain ? 'The upload result is not known. Check this request before trying again.' : error instanceof Error ? error.message : MAINTENANCE_ATTACHMENT_UNAVAILABLE });
  };
  const settle = (result: MaintenanceAttachmentRequestState) => {
    if (result.state === 'saved' || result.state === 'removed') { clearAttempt(); emit({ pending: null, phase: 'idle', error: result.state === 'removed' ? 'This upload was removed.' : null }); return true; }
    pendingStatus = result.state; emit({ pending: pending(), phase: result.state === 'absent' ? 'uncertain' : 'ready',
      error: result.state === 'absent' ? 'No result is recorded yet. An earlier upload may still finish. Retry keeps the same request.' : null }); return false;
  };
  const refreshAfter = async (run: Action & { token: number }) => {
    run.guard(); await clearPreview(); run.guard();
    try { adopt(await read(run)); } catch (error) { fail(run, error); }
    // A committed mutation may outlive its session. Only the initiating lifetime
    // can return a success to the screen after the parent refresh finishes.
    run.guard();
  };
  const upload = async () => {
    if (!attempt || busy) return false;
    let run: ReturnType<typeof start> | undefined;
    try {
      run = start('uploading'); const saved = attempt;
      if (!dispatched) {
        const parent = await read(run); run.guard();
        if (!parent.canAdd || !parent.remaining || parent.book.revision !== saved.intent.bookRevision || parent.entry.revision !== saved.intent.entryRevision)
          throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
      }
      run.guard(); dispatched = true; pendingStatus = 'pending'; emit({ pending: pending() });
      const result = await run.action.api.upload(saved); run.guard(); const known = settle(result);
      await refreshAfter(run); return known && result.state === 'saved';
    } catch (error) { if (run) fail(run, error, dispatched); return false; }
    finally { if (run) end(run); }
  };
  return {
    bookId, entryId, snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async load() {
      if (busy) return false; let run: ReturnType<typeof start> | undefined;
      try { run = start('loading'); await clearPreview(); run.guard(); adopt(await read(run)); run.guard(); emit({ phase: attempt ? pendingStatus === 'uncertain' || pendingStatus === 'absent' ? 'uncertain' : 'ready' : 'idle' }); return true; }
      catch (error) { if (run) { fail(run, error); if (current(run)) emit({ book: null, entry: null, list: null, canAdd: false, canRemove: false, remaining: 0 }); } return false; }
      finally { if (run) end(run); }
    },
    async prepare(source: MaintenanceAttachmentSource) {
      if (attempt || busy || !focused || !active) return false;
      let run: ReturnType<typeof start> | undefined, selected: Awaited<ReturnType<MaintenanceAttachmentFiles['pick']>> = null;
      try {
        run = start('picking', true); const closing = clearPreview();
        let parent: Awaited<ReturnType<typeof read>>;
        if (state.book && state.entry && state.list) {
          const currentSource = run.action.source();
          const access = maintenanceAttachmentAccess({ member: currentSource.member, book: state.book, entry: state.entry,
            bike: currentSource.bikes.find(bike => bike.id === state.book!.bikeId) ?? null, erased });
          parent = { book: state.book, entry: state.entry, list: state.list, canAdd: access.add, canRemove: access.remove, remaining: state.remaining };
        } else parent = await read(run);
        run.guard(); if (!parent.canAdd || !parent.remaining) throw unavailable(); adopt(parent);
        // A loaded screen already captured exact parent revisions. Preserve its picker gesture,
        // then re-read authoritative parents before retaining any selected request or bytes.
        selected = await run.io.files.pick(source, run.guard); if (selected) transient.add(selected.bytes); run.guard();
        await closing; run.guard();
        if (!selected) { emit({ phase: 'idle' }); return false; }
        emit({ phase: 'preparing', obscured: true });
        const sha256 = await run.io.digest(selected.bytes); run.guard();
        const after = await read(run); run.guard();
        if (!after.canAdd || !after.remaining || after.book.revision !== parent.book.revision || after.entry.revision !== parent.entry.revision)
          throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
        attempt = captureMaintenanceAttachmentAttempt({ requestId: run.io.newId(), bookId, entryId,
          bookRevision: parent.book.revision, entryRevision: parent.entry.revision, name: selected.name,
          contentType: selected.contentType, byteSize: selected.bytes.byteLength, sha256 }, selected.bytes);
        pendingStatus = 'prepared'; dispatched = false; adopt(after); emit({ phase: 'ready', pending: pending(), canAdd: false }); return true;
      } catch (error) { if (run) fail(run, error); return false; }
      finally { if (selected) { selected.bytes.fill(0); transient.delete(selected.bytes); } if (run) end(run); }
    },
    add: upload, retry: upload,
    async check() {
      if (!attempt || busy) return false; let run: ReturnType<typeof start> | undefined;
      try { run = start('checking'); const result = await run.action.api.check(bookId, entryId, attempt.intent.requestId); run.guard();
        const known = settle(result); await refreshAfter(run); return known; }
      catch (error) { if (run) fail(run, error, dispatched); return false; }
      finally { if (run) end(run); }
    },
    cancelPrepared() {
      if (!attempt || dispatched || busy) return false;
      try { begin().guard(); } catch { return false; }
      clearAttempt(); emit({ pending: null, phase: 'idle', canAdd: mayAdd && !!state.book && !!state.entry && state.remaining > 0, error: null }); return true;
    },
    async remove(id: string) {
      if (busy || !state.list?.items.some(item => item.id === id)) return false;
      const expected = { bookRevision: state.list.bookRevision, entryRevision: state.list.entryRevision };
      let run: ReturnType<typeof start> | undefined;
      try { run = start('removing'); await clearPreview(); const parent = await read(run); run.guard();
        if (parent.book.revision !== expected.bookRevision || parent.entry.revision !== expected.entryRevision) throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
        await run.action.api.remove(bookId, entryId, id, expected); run.guard();
        emit({ phase: 'idle' }); await refreshAfter(run); return true; }
      catch (error) { if (run) fail(run, error); return false; }
      finally { if (run) end(run); }
    },
    async preview(id: string) {
      if (busy || !focused || !active || !state.list?.items.some(item => item.id === id)) return false;
      let run: ReturnType<typeof start> | undefined, opened: DisposableMaintenanceAttachment | null = null;
      try { run = start('reading', true); await clearPreview(); const parent = await read(run); run.guard();
        opened = await run.action.api.read(bookId, entryId, id); owned.add(opened); run.guard();
        const after = await read(run); run.guard();
        if (parent.book.revision !== after.book.revision || parent.entry.revision !== after.entry.revision || !after.list.items.some(row => row.id === id)) throw unavailable();
        file = opened; emit({ preview: { attachment: opened.attachment, uri: opened.uri }, phase: 'preview' }); opened = null; return true; }
      catch (error) { if (run) fail(run, error); return false; }
      finally { await dispose(opened); if (run) end(run); }
    },
    async closePreview() { view++; await clearPreview(); if (!busy) emit({ phase: attempt ? 'ready' : 'idle' }); },
    async handoff(id: string) {
      if (busy || !focused || !active || file?.attachment.id !== id) return false;
      let run: ReturnType<typeof start> | undefined, selected: DisposableMaintenanceAttachment | null = null;
      try { run = start('handoff', true); selected = file; file = null; emit({ preview: null });
        // Keep the explicit browser gesture: no token, file read or other await before this call.
        const handed = run.io.files.handoff(selected!, run.guard); await handed; run.guard(); emit({ phase: attempt ? 'ready' : 'idle' }); return true; }
      catch (error) { if (run) fail(run, error); return false; }
      finally { await dispose(selected); if (run) end(run); }
    },
    setFocused(next: boolean) { if (focused === next) return; focused = next; if (!next) { view++; void clearPreview(); } },
    setActive(next: boolean) { if (active === next) return; active = next; if (!next) {
      // OS picker/share presentation may background the app; its explicit guarded return is allowed.
      if (state.phase !== 'picking' && state.phase !== 'preparing' && state.phase !== 'handoff') view++;
      void clearPreview();
    } },
    invalidateView() { view++; void clearPreview(); },
    retire(erase = false) {
      epoch++; operation++; view++; busy = false; mayAdd = false;
      for (const bytes of transient) bytes.fill(0); transient.clear();
      if (erase) { erased = true; clearAttempt(); }
      file = null; for (const item of owned) void dispose(item);
      state = initial(); emit({ phase: erase ? 'unavailable' : 'idle' });
    },
  };
}
