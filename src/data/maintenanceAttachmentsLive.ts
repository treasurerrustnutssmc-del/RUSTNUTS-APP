import { createClient, isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';
import {
  MAINTENANCE_ACCOUNT, MAINTENANCE_ARCHIVED, MAINTENANCE_CHANGED, MAINTENANCE_CONFLICT,
  MAINTENANCE_GONE, MAINTENANCE_WRITE, MaintenanceError,
} from '../domain/bikeMaintenance';
import {
  MAINTENANCE_ATTACHMENT_INVALID, MAINTENANCE_ATTACHMENT_UNAVAILABLE,
  type DisposableMaintenanceAttachment, type MaintenanceAttachmentsApi,
} from '../domain/maintenanceAttachments';
import type { MaintenanceClient } from './bikeMaintenanceLive';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import {
  MAINTENANCE_ATTACHMENTS_ENDPOINT, MAINTENANCE_ATTACHMENTS_RPC, MAINTENANCE_ATTACHMENT_DTO_ERROR,
  MAINTENANCE_ATTACHMENT_HEADER_MAX_BYTES, MAINTENANCE_ATTACHMENT_METADATA_HEADER,
  maintenanceAttachmentCheckArgs, maintenanceAttachmentErrorFromJson, maintenanceAttachmentListArgs,
  maintenanceAttachmentListFromJson, maintenanceAttachmentReadBody, maintenanceAttachmentReadFromJson,
  maintenanceAttachmentRemovalFromJson, maintenanceAttachmentRemoveArgs, maintenanceAttachmentRequestFromJson,
  maintenanceAttachmentUploadHeader, maintenanceAttachmentUploadResultFromJson,
  type MaintenanceAttachmentEdgeError,
} from './maintenanceAttachmentsApi';

interface Options {
  url: string; key: string; auth: MaintenanceClient['auth']; files: MaintenanceAttachmentFiles;
  fetcher?: typeof fetch;
}
const JSON_LIMIT = 64 * 1024;
const uncertain = () => new MaintenanceError(MAINTENANCE_ATTACHMENT_DTO_ERROR, 'uncertain');
const accountChanged = () => new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed');
const edgeStatus: Record<MaintenanceAttachmentEdgeError, number> = {
  invalid: 400, unavailable: 404, changed: 409, retry_conflict: 409, capacity: 409, account_changed: 401, uncertain: 503,
};
const sqlErrors = new Map<string, MaintenanceAttachmentEdgeError>([
  [MAINTENANCE_ATTACHMENT_INVALID, 'invalid'], [MAINTENANCE_GONE, 'unavailable'],
  [MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable'], [MAINTENANCE_CHANGED, 'changed'],
  [MAINTENANCE_CONFLICT, 'retry_conflict'], [MAINTENANCE_ARCHIVED, 'changed'], [MAINTENANCE_WRITE, 'changed'],
  ['This service entry already has three receipts or pending uploads.', 'capacity'],
]);

/** Private foreground transport. No URL, receipt bytes or metadata enter the shared club cache. */
export function createMaintenanceAttachmentsLiveApi(options: Options, ownerId: string, current: () => boolean): MaintenanceAttachmentsApi {
  const fetcher = options.fetcher ?? fetch;
  const scope = (bookId: string, entryId: string) => ({ ownerId, bookId, entryId });
  const guard = () => { if (!current()) throw accountChanged(); };
  const token = async () => {
    guard(); const { data, error } = await options.auth.getSession(); guard();
    if (error) {
      if (isAuthSessionMissingError(error) || isAuthApiError(error) && [401, 403].includes(error.status)) throw accountChanged();
      throw uncertain();
    }
    if (data.session?.user.id !== ownerId || !data.session.access_token) throw accountChanged();
    return data.session.access_token;
  };
  const safely = async <T>(work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (error) {
      guard(); if (error instanceof MaintenanceError) throw error; throw uncertain();
    }
  };
  const bounded = async (response: Response, limit: number, abort: AbortController, exact = false): Promise<Uint8Array> => {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const bytes = new Uint8Array(limit); let offset = 0, complete = false;
    // Cancel an outstanding stream read as well as its network request on timeout.
    const cancel = () => { void reader?.cancel().catch(() => {}); };
    abort.signal.addEventListener('abort', cancel, { once: true });
    try {
      guard(); if (!response.body || abort.signal.aborted) throw uncertain();
      reader = response.body.getReader();
      while (true) {
        guard(); const next = await reader.read(); guard();
        if (abort.signal.aborted) throw uncertain();
        if (next.done) break;
        if (!(next.value instanceof Uint8Array) || next.value.byteLength > bytes.length - offset) throw uncertain();
        bytes.set(next.value, offset); offset += next.value.byteLength;
      }
      if (exact && offset !== limit) throw uncertain();
      complete = true; return bytes.subarray(0, offset);
    } finally {
      abort.signal.removeEventListener('abort', cancel);
      if (!complete) bytes.fill(0);
      try { await reader?.cancel(); } catch { /* The stream may already be closed. */ }
      reader?.releaseLock();
    }
  };
  const json = async (response: Response, abort: AbortController): Promise<unknown> => {
    const bytes = await bounded(response, JSON_LIMIT, abort);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    finally { bytes.fill(0); }
  };
  const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const pinned = await token(); const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 45_000); let httpStatus = 0;
    try {
      const client = createClient(options.url, options.key, {
        accessToken: async () => pinned,
        global: { fetch: async (input, init) => {
          guard(); const response = await fetcher(input, { ...init, signal: abort.signal, cache: 'no-store' });
          try {
            guard(); httpStatus = response.status;
            const bytes = await bounded(response, JSON_LIMIT, abort);
            try { return new Response(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { status: response.status, headers: response.headers }); }
            finally { bytes.fill(0); }
          } finally { if (!response.body?.locked) await response.body?.cancel().catch(() => {}); }
        } },
      });
      const result = await client.rpc(name, args).setHeader('Authorization', `Bearer ${pinned}`); guard();
      if (result.error) throw maintenanceAttachmentErrorFromJson({ error: httpStatus === 400 && result.error.code === 'P0001'
        ? sqlErrors.get(result.error.message) ?? 'uncertain' : 'uncertain' });
      // PostgREST can normalize a 404/null reply. Only a raw successful HTTP reply may pass.
      if (httpStatus < 200 || httpStatus >= 300) throw uncertain();
      return result.data;
    } finally { clearTimeout(timer); abort.abort(); }
  };
  const edge = async <T>(action: 'read' | 'upload', body: BodyInit, headers: Record<string, string>, consume: (response: Response, abort: AbortController) => Promise<T>): Promise<T> => {
    const pinned = await token(); const abort = new AbortController(); const timer = setTimeout(() => abort.abort(), 45_000);
    let response: Response | undefined;
    try {
      guard(); response = await fetcher(`${options.url.replace(/\/$/, '')}/functions/v1/${MAINTENANCE_ATTACHMENTS_ENDPOINT}?action=${action}`, {
        method: 'POST', cache: 'no-store', signal: abort.signal, body,
        headers: { ...headers, apikey: options.key, Authorization: `Bearer ${pinned}` },
      }); guard();
      if (!response.ok) {
        const raw = await json(response, abort), error = maintenanceAttachmentErrorFromJson(raw);
        if (response.status !== edgeStatus[(raw as { error: MaintenanceAttachmentEdgeError }).error]) throw uncertain();
        throw error;
      }
      return await consume(response, abort);
    } finally {
      clearTimeout(timer); abort.abort();
      if (!response?.body?.locked) await response?.body?.cancel().catch(() => {});
    }
  };
  return {
    list: (book, entry) => safely(async () => {
      const raw = await rpc(MAINTENANCE_ATTACHMENTS_RPC.list, maintenanceAttachmentListArgs(book, entry)); guard();
      return maintenanceAttachmentListFromJson(raw, scope(book, entry));
    }),
    check: (book, entry, request) => safely(async () => {
      const raw = await rpc(MAINTENANCE_ATTACHMENTS_RPC.check, maintenanceAttachmentCheckArgs(book, entry, request)); guard();
      return maintenanceAttachmentRequestFromJson(raw, scope(book, entry), request);
    }),
    upload: attempt => safely(async () => {
      guard(); const intent = attempt.intent; const header = maintenanceAttachmentUploadHeader(intent);
      const bytes = attempt.readBytes();
      try {
        return await edge('upload', bytes.buffer as ArrayBuffer, {
          'Content-Type': intent.contentType, [MAINTENANCE_ATTACHMENT_METADATA_HEADER]: header,
        }, async (response, abort) => {
          const raw = await json(response, abort); guard();
          return maintenanceAttachmentUploadResultFromJson(raw, scope(intent.bookId, intent.entryId), intent);
        });
      } finally { bytes.fill(0); }
    }),
    read: (book, entry, attachmentId) => safely(async () => {
      const body = JSON.stringify(maintenanceAttachmentReadBody(book, entry, attachmentId));
      return edge('read', body, { 'Content-Type': 'application/json' }, async (response, abort) => {
        const header = response.headers.get(MAINTENANCE_ATTACHMENT_METADATA_HEADER);
        if (!header || header.length > MAINTENANCE_ATTACHMENT_HEADER_MAX_BYTES || !/^[\x20-\x7e]+$/.test(header)) throw uncertain();
        const attachment = maintenanceAttachmentReadFromJson(JSON.parse(decodeURIComponent(header)), scope(book, entry), attachmentId);
        if (response.headers.get('Content-Type') !== attachment.contentType) throw uncertain();
        const bytes = await bounded(response, attachment.byteSize, abort, true);
        let opened: DisposableMaintenanceAttachment | undefined;
        try {
          guard(); opened = await options.files.open(attachment, bytes, guard); guard(); return opened;
        } catch (error) {
          await opened?.dispose(); throw error;
        } finally { bytes.fill(0); }
      });
    }),
    remove: (book, entry, attachment, revisions) => safely(async () => {
      const expected = { ...revisions }; const args = maintenanceAttachmentRemoveArgs(book, entry, attachment, expected);
      const raw = await rpc(MAINTENANCE_ATTACHMENTS_RPC.remove, args); guard();
      return maintenanceAttachmentRemovalFromJson(raw, scope(book, entry), attachment, expected);
    }),
  };
}
