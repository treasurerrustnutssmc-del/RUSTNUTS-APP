import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { canonicaliseMaintenanceAttachment } from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import type { MaintenanceAttachmentHandlerDeps, AttachmentUploadMetadata } from '../../supabase/functions/maintenance-attachment/handler';
import { maintenanceAttachmentIntentFromJson, maintenanceAttachmentIntentToDto, type MaintenanceAttachmentIntentDto } from './maintenanceAttachmentsApi';
import { canonicalMaintenanceAttachmentIntent } from '../domain/maintenanceAttachments';

export const OWNER = '10000000-0000-0000-0000-000000000001';
export const OTHER = '20000000-0000-0000-0000-000000000002';
export const BOOK = '30000000-0000-0000-0000-000000000003';
export const ENTRY = '40000000-0000-0000-0000-000000000004';
export const REQUEST = '50000000-0000-0000-0000-000000000005';
export const ATTACHMENT = '60000000-0000-0000-0000-000000000006';
export const NOW = Date.parse('2026-12-03T12:00:00.000Z');
export const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
export const fixture = (name = 'receipt-table.pdf'): Uint8Array => new Uint8Array(readFileSync(new URL(`./fixtures/maintenanceAttachments/${name}`, import.meta.url)));
export const clone = <T>(value: T): T => structuredClone(value);
export const fingerprint = (intent: MaintenanceAttachmentIntentDto): string => hash(new TextEncoder().encode(canonicalMaintenanceAttachmentIntent(maintenanceAttachmentIntentFromJson(intent))));
export type StoredObject = { bytes: Uint8Array; contentType: string; metadata: AttachmentUploadMetadata };

export function harness(mime: 'image/jpeg' | 'application/pdf' = 'application/pdf') {
  const bytes = canonicaliseMaintenanceAttachment(fixture(mime === 'image/jpeg' ? 'receipt-baseline.jpg' : 'receipt-table.pdf'), mime).bytes;
  const intent: MaintenanceAttachmentIntentDto = { request_id: REQUEST, book_id: BOOK, entry_id: ENTRY,
    book_revision: 1, entry_revision: 1, name: mime === 'image/jpeg' ? 'Receipt.jpg' : 'Receipt.pdf', content_type: mime,
    byte_size: bytes.byteLength, sha256: hash(bytes) };
  const state = {
    user: OWNER as string | null, account: true, available: true, approved: true, archived: false,
    bookRevision: 1, entryRevision: 1, now: NOW,
    row: null as Record<string, unknown> | null, original: null as MaintenanceAttachmentIntentDto | null,
    request: 'absent' as 'absent' | 'pending' | 'saved' | 'removed',
    objects: new Map<string, StoredObject>(), queued: [] as string[], events: [] as string[],
    uploads: 0, downloads: 0, finalizations: 0,
  };
  const error = (message = 'This receipt is unavailable. Refresh the service entry.') => ({ data: null, error: { message, code: 'P0001' }, status: 400 });
  const remove = () => {
    if (state.row) state.queued.push(String(state.row.object_path));
    state.row = null;
    state.request = state.account ? 'removed' : 'absent';
  };
  const reconcile = () => {
    if (state.request === 'pending' && (!state.available || state.archived || state.bookRevision !== state.original!.book_revision ||
      state.entryRevision !== state.original!.entry_revision || Number(Date.parse(String(state.row?.expires_at))) <= state.now)) remove();
  };
  const attachment = () => ({ id: ATTACHMENT, book_id: BOOK, entry_id: ENTRY, name: state.original!.name,
    content_type: state.original!.content_type, byte_size: state.original!.byte_size, created_at: state.row!.published_at });
  const objectMatches = () => {
    if (!state.row) return false;
    const stored = state.objects.get(String(state.row.object_path));
    const expected = { attachment_id: ATTACHMENT, request_id: REQUEST, owner_id: OWNER, sha256: state.row.sha256, intent_fingerprint: state.row.intent_fingerprint };
    return !!stored && stored.bytes.length === state.row.byte_size && stored.contentType === state.row.content_type
      && Object.keys(stored.metadata).length === 5 && Object.entries(expected).every(([key, value]) => stored.metadata[key as keyof AttachmentUploadMetadata] === value);
  };
  const result = () => state.request === 'saved'
    ? { owner_id: OWNER, request_id: REQUEST, state: 'saved', attachment: attachment(), book_revision: 2, entry_revision: 2 }
    : state.request === 'pending'
      ? { owner_id: OWNER, request_id: REQUEST, state: 'pending', intent: clone(state.original) }
      : { owner_id: OWNER, request_id: REQUEST, state: state.request };
  const reserve = (next = intent) => {
    state.original = clone(next); state.request = 'pending';
    state.row = { id: ATTACHMENT, owner_id: OWNER, request_id: REQUEST, book_id: BOOK, entry_id: ENTRY,
      book_revision: next.book_revision, entry_revision: next.entry_revision, name: next.name, content_type: next.content_type,
      byte_size: next.byte_size, sha256: next.sha256, intent_fingerprint: fingerprint(next), object_path: ATTACHMENT + (next.content_type === 'image/jpeg' ? '.jpg' : '.pdf'),
      state: 'pending', created_at: new Date(NOW).toISOString(), expires_at: new Date(NOW + 86400000).toISOString(),
      published_at: null, result_book_revision: null, result_entry_revision: null };
  };
  const ports: MaintenanceAttachmentHandlerDeps = {
    userId: async () => { state.events.push('user'); return state.user; },
    digest: async value => hash(value), now: () => state.now,
    rpc: async (name, args) => {
      state.events.push(name);
      if (!state.account || state.user !== OWNER) return error('This service history is unavailable.');
      if (name === 'reserve_bike_maintenance_attachment') {
        const next = maintenanceAttachmentIntentToDto(maintenanceAttachmentIntentFromJson(args.p_intent));
        if (state.original && fingerprint(state.original) !== fingerprint(next)) return error('This request was already used. Check your service history.');
        reconcile();
        if (state.request === 'absent') {
          if (!state.available) return error();
          if (!state.approved) return error('Only approved owners can add or change service history.');
          if (state.archived) return error('This bike was removed. You can read or delete its history.');
          if (next.book_revision !== state.bookRevision || next.entry_revision !== state.entryRevision) return error('This record changed. Refresh it and try again.');
          reserve(next);
        }
        return { data: result(), error: null };
      }
      if (name === 'bike_maintenance_attachment_request') { reconcile(); return { data: result(), error: null }; }
      if (name === 'finalize_bike_maintenance_attachment') {
        state.finalizations++; reconcile();
        if (state.request === 'removed') return { data: result(), error: null };
        if (!state.row || !objectMatches()) return error();
        if (state.request === 'pending') {
          if (!state.approved) return error('Only approved owners can add or change service history.');
          state.request = 'saved'; state.row.state = 'saved'; state.row.expires_at = null;
          state.row.published_at = new Date(NOW + 1000).toISOString(); state.row.result_book_revision = 2; state.row.result_entry_revision = 2;
          state.bookRevision++; state.entryRevision++;
        }
        return { data: result(), error: null };
      }
      if (name === 'bike_maintenance_attachment') {
        if (!state.available || state.request !== 'saved' || !state.row || !objectMatches()) return error();
        return { data: { owner_id: OWNER, attachment: attachment() }, error: null };
      }
      throw new Error(`Unexpected test RPC ${name}`);
    },
    manifest: async query => {
      state.events.push('manifest');
      return { data: query.ownerId === OWNER && (!query.requestId || query.requestId === REQUEST) && (!query.attachmentId || query.attachmentId === ATTACHMENT) ? clone(state.row) : null, error: null };
    },
    upload: async (path, body, contentType, metadata) => {
      state.events.push('upload'); state.uploads++;
      if (state.objects.has(path)) return { error: { statusCode: '409', message: 'exists' } };
      state.objects.set(path, { bytes: new Uint8Array(body), contentType, metadata: clone(metadata) });
      return { error: null };
    },
    download: async path => {
      state.events.push('download'); state.downloads++;
      const object = state.objects.get(path);
      return object ? { data: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(object.bytes)); controller.close(); } }), error: null }
        : { data: null, error: { statusCode: '404' } };
    },
  };
  return { bytes, intent, state, ports, reserve, remove, result, error };
}

export function uploadRequest(intent: MaintenanceAttachmentIntentDto, bytes: Uint8Array, headers: Record<string, string> = {}): Request {
  return new Request('https://fixture.invalid/maintenance-attachment?action=upload', { method: 'POST',
    headers: { authorization: 'Bearer fixture.jwt.signature', 'content-type': intent.content_type,
      'x-maintenance-attachment': encodeURIComponent(JSON.stringify(intent)), ...headers }, body: new Uint8Array(bytes) });
}
export const readRequest = (body: Record<string, unknown> = { book_id: BOOK, entry_id: ENTRY, attachment_id: ATTACHMENT }): Request => new Request('https://fixture.invalid/maintenance-attachment?action=read', {
  method: 'POST', headers: { authorization: 'Bearer fixture.jwt.signature', 'content-type': 'application/json' }, body: JSON.stringify(body),
});
