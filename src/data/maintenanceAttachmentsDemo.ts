import { canonicaliseMaintenanceAttachment } from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import { MAINTENANCE_ACCOUNT, MAINTENANCE_CHANGED, MAINTENANCE_GONE, MaintenanceError } from '../domain/bikeMaintenance';
import { MAINTENANCE_ATTACHMENT_INVALID, MAINTENANCE_ATTACHMENT_UNAVAILABLE, MAINTENANCE_ATTACHMENT_MAX_REVISION, canonicalMaintenanceAttachmentIntent,
  maintenanceAttachmentAccess, maintenanceAttachmentCapacityAvailable, maintenanceAttachmentRetryDecision, maintenanceAttachmentRevisionValid,
  type DisposableMaintenanceAttachment, type MaintenanceAttachment, type MaintenanceAttachmentIntent,
  type MaintenanceAttachmentRequestRecord, type MaintenanceAttachmentUploadResult, type MaintenanceAttachmentsApi } from '../domain/maintenanceAttachments';
import type { MaintenanceDemoSource, MaintenanceDemoStore } from './bikeMaintenanceDemo';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';

interface Options {
  files: MaintenanceAttachmentFiles;
  digest(bytes: Uint8Array): Promise<string>;
  newId(): string;
  now(): string;
  /** Synthetic delayed Storage boundary; no canonical journal lock is held across this await. */
  afterReserve?(intent: Readonly<MaintenanceAttachmentIntent>): Promise<void>;
}
type Stored = { ownerId: string; requestId: string; bookId: string; entryId: string; fingerprint: string;
  state: 'pending' | 'saved' | 'removed'; intent: MaintenanceAttachmentIntent | null; bytes: Uint8Array | null;
  attachment: MaintenanceAttachment | null; attachmentId: string | null; result: MaintenanceAttachmentUploadResult | null };
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const unavailable = () => new MaintenanceError(MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable');

/** Private synthetic bytes belong to this canonical journal instance, never ClubData or a cache. */
export function createMaintenanceAttachmentsDemoStore(journal: MaintenanceDemoStore, options: Options) {
  const requests = new Map<string, Stored>(), inflight = new Map<string, Promise<MaintenanceAttachmentUploadResult>>();
  const opened = new Map<DisposableMaintenanceAttachment, Stored>(); const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(fn => { try { fn(); } catch { /* Observers do not own canonical commits. */ } });
  const dispose = (file: DisposableMaintenanceAttachment) => { try { void file.dispose().catch(() => {}); } catch { /* Keep the exact handle for a later cleanup retry. */ } };
  const remove = (row: Stored) => {
    row.bytes?.fill(0); row.bytes = null; row.intent = null; row.attachment = null; row.state = 'removed'; row.result = { state: 'removed', requestId: row.requestId };
    for (const [file, parent] of opened) if (parent === row) dispose(file);
  };
  const sync = () => {
    const state = journal.inspect(), owners = new Set([...state.books.map(b => b.ownerId), ...state.receipts.map(r => r.ownerId)]);
    let changed = false;
    for (const [key, row] of requests) {
      if (!owners.has(row.ownerId)) { remove(row); requests.delete(key); changed = true; continue; }
      const book = state.books.find(b => b.id === row.bookId), entry = state.entries.find(e => e.id === row.entryId && e.bookId === row.bookId);
      if (row.state !== 'removed' && (!book || !entry || row.state === 'pending' && (!row.intent || book.archivedAt !== null || book.revision !== row.intent.bookRevision || entry.revision !== row.intent.entryRevision))) {
        remove(row); changed = true;
      }
    }
    if (changed) notify();
  };
  const unsubscribe = journal.subscribe(sync);
  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    inspect: () => ({ items: [...requests.values()].flatMap(r => r.attachment ? [copy(r.attachment)] : []), openFiles: opened.size,
      bodyBytes: [...requests.values()].reduce((total, r) => total + (r.bytes?.byteLength ?? 0), 0),
      requests: [...requests.values()].map(r => ({ ownerId: r.ownerId, requestId: r.requestId, state: r.state, fingerprint: r.fingerprint })) }),
    eraseOwner(ownerId: string) { for (const [key, row] of requests) if (row.ownerId === ownerId) { remove(row); requests.delete(key); } notify(); },
    dispose() { unsubscribe(); for (const row of requests.values()) remove(row); for (const file of opened.keys()) dispose(file); requests.clear(); listeners.clear(); },
    api(getSource: () => MaintenanceDemoSource, guard: () => void = () => {}): MaintenanceAttachmentsApi {
      const owner = getSource().me?.id;
      const check = () => { guard(); if (!owner || getSource().me?.id !== owner) throw new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed'); };
      const active = async () => { check(); await journal.api(getSource, check).listBooks(); check(); sync(); };
      const scope = (bookId: string, entryId: string) => {
        check(); const state = journal.inspect(), source = getSource();
        const book = state.books.find(b => b.id === bookId) ?? null, entry = state.entries.find(e => e.id === entryId && e.bookId === bookId) ?? null;
        if (!maintenanceAttachmentAccess({ member: source.me, book, entry, bike: source.bikes.find(b => b.id === book?.bikeId) ?? null, erased: false }).read) throw new MaintenanceError(MAINTENANCE_GONE, 'unavailable');
        return { book: book!, entry: entry! };
      };
      const requestRecord = (row: Stored | undefined, requestId: string): MaintenanceAttachmentRequestRecord => !row ? { state: 'absent', requestId } :
        row.state === 'removed' ? { state: 'removed', requestId, intentFingerprint: row.fingerprint } : { state: row.state, intent: row.intent! };
      return {
        async list(bookId, entryId) {
          await active(); const { book, entry } = scope(bookId, entryId);
          const rows = [...requests.values()].filter(r => r.ownerId === owner && r.bookId === bookId && r.entryId === entryId);
          return { bookId, entryId, bookRevision: book.revision, entryRevision: entry.revision, pendingCount: rows.filter(r => r.state === 'pending').length,
            items: rows.flatMap(r => r.attachment ? [copy(r.attachment)] : []) };
        },
        async upload(attempt) {
          check(); const intent = { ...attempt.intent }, raw = attempt.readBytes(); let bytes: Uint8Array;
          try { bytes = canonicaliseMaintenanceAttachment(raw, intent.contentType).bytes; }
          catch { raw.fill(0); throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid'); }
          try {
            const digest = await options.digest(bytes); check();
            if (bytes.byteLength !== intent.byteSize || digest !== intent.sha256) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
            const fingerprint = await options.digest(new TextEncoder().encode(canonicalMaintenanceAttachmentIntent(intent))); check(); await active();
            const key = `${owner}:${intent.requestId}`; let row = requests.get(key);
            const decision = maintenanceAttachmentRetryDecision(requestRecord(row, intent.requestId), intent, fingerprint);
            if (decision === 'saved' || decision === 'removed') return copy(row!.result!);
            const prior = inflight.get(key); if (prior) { const result = await prior; check(); return copy(result); }
            const retained = bytes.slice();
            const work = (async (): Promise<MaintenanceAttachmentUploadResult> => {
              try {
                await journal.mutateAttachment(getSource, check, intent.bookId, intent.entryId, intent, true, () => {
                  const existing = requests.get(key);
                  if (!existing) {
                    const occupied = [...requests.values()].filter(r => r.ownerId === owner && r.entryId === intent.entryId && r.state !== 'removed').length;
                    if (!maintenanceAttachmentCapacityAvailable(occupied)) throw new MaintenanceError('This service entry already has three receipts or pending uploads.', 'changed');
                    row = { ownerId: owner!, requestId: intent.requestId, bookId: intent.bookId, entryId: intent.entryId, fingerprint,
                      state: 'pending', intent, bytes: retained, attachment: null, attachmentId: null, result: null }; requests.set(key, row);
                  } else row = existing;
                  return false;
                }); check(); notify(); await options.afterReserve?.(Object.freeze({ ...intent })); check(); sync();
                if (!requests.has(key)) throw unavailable();
                if (row!.state === 'removed') return { state: 'removed', requestId: intent.requestId };
                const revisions = await journal.mutateAttachment(getSource, check, intent.bookId, intent.entryId, intent, true, () => {
                  if (row!.state !== 'pending' || !row!.bytes) throw unavailable();
                  const attachment: MaintenanceAttachment = { id: options.newId(), bookId: intent.bookId, entryId: intent.entryId,
                    name: intent.name, contentType: intent.contentType, byteSize: intent.byteSize, createdAt: options.now() };
                  row!.state = 'saved'; row!.attachment = attachment; row!.attachmentId = attachment.id;
                  row!.result = { state: 'saved', requestId: intent.requestId, attachment,
                    bookRevision: intent.bookRevision + 1, entryRevision: intent.entryRevision + 1 }; return true;
                }); check(); notify();
                return { state: 'saved', requestId: intent.requestId, attachment: copy(row!.attachment!), ...revisions };
              } catch (error) {
                if (row?.state === 'pending' && error instanceof MaintenanceError && error.code !== 'uncertain') { remove(row); notify(); }
                throw error;
              } finally { if (row?.bytes !== retained) retained.fill(0); }
            })();
            inflight.set(key, work);
            try { const result = await work; check(); return copy(result); } finally { if (inflight.get(key) === work) inflight.delete(key); }
          } finally { raw.fill(0); bytes.fill(0); }
        },
        async check(bookId, entryId, requestId) {
          await active(); const row = requests.get(`${owner}:${requestId}`);
          if (!row) { scope(bookId, entryId); return { state: 'absent', requestId }; }
          if (row.state === 'removed') return { state: 'removed', requestId };
          if (row.bookId !== bookId || row.entryId !== entryId) throw unavailable(); scope(bookId, entryId);
          return row.state === 'saved' ? copy(row.result!) : { state: 'pending', requestId, intent: copy(row.intent!) };
        },
        async read(bookId, entryId, attachmentId) {
          await active(); const before = scope(bookId, entryId);
          const row = [...requests.values()].find(r => r.ownerId === owner && r.bookId === bookId && r.entryId === entryId && r.attachment?.id === attachmentId && r.state === 'saved');
          if (!row?.bytes || !row.attachment) throw unavailable();
          const bytes = row.bytes.slice(); let file: DisposableMaintenanceAttachment | undefined;
          try {
            file = await options.files.open(copy(row.attachment), bytes, check, () => { if (file) opened.delete(file); });
            opened.set(file, row); check(); const after = scope(bookId, entryId);
            if (row.state !== 'saved' || before.book.revision !== after.book.revision || before.entry.revision !== after.entry.revision) throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
            return file;
          } catch (error) { if (file) await file.dispose(); throw error; } finally { bytes.fill(0); }
        },
        async remove(bookId, entryId, attachmentId, expected) {
          const captured = { ...expected };
          await active();
          if (![captured.bookRevision, captured.entryRevision].every(value => maintenanceAttachmentRevisionValid(value) && value < MAINTENANCE_ATTACHMENT_MAX_REVISION)) {
            throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
          }
          const state = journal.inspect(), book = state.books.find(b => b.id === bookId), entry = state.entries.find(e => e.id === entryId && e.bookId === bookId);
          if (book && book.ownerId !== owner) throw new MaintenanceError(MAINTENANCE_GONE, 'unavailable');
          if (!book || !entry) return { state: 'removed', attachmentId, changed: false, bookRevision: null, entryRevision: null };
          const row = [...requests.values()].find(r => r.ownerId === owner && r.bookId === bookId && r.entryId === entryId && r.attachmentId === attachmentId);
          if (!row || row.state === 'removed') {
            if (book.revision < captured.bookRevision || entry.revision < captured.entryRevision) throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
            return { state: 'removed', attachmentId, changed: false, bookRevision: book.revision, entryRevision: entry.revision };
          }
          const result = await journal.mutateAttachment(getSource, check, bookId, entryId, captured, false, () => { remove(row); return true; }); check(); notify();
          return { state: 'removed', attachmentId, changed: true, ...result };
        },
      };
    },
  };
}
