import { canonicaliseMaintenanceAttachment, MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES } from '../_shared/maintenanceAttachmentBinary.ts';

export const MAINTENANCE_ATTACHMENT_BUCKET = 'maintenance-attachments';
export const MAINTENANCE_ATTACHMENT_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-maintenance-attachment',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-expose-headers': 'x-maintenance-attachment, content-type, content-length',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};
const HEADER = 'x-maintenance-attachment';
const HEADER_LIMIT = 4096;
const MAX_REVISION = 2147483646;
type EdgeError = 'invalid' | 'unavailable' | 'changed' | 'retry_conflict' | 'capacity' | 'account_changed' | 'uncertain';
type Intent = { request_id: string; book_id: string; entry_id: string; book_revision: number; entry_revision: number; name: string; content_type: 'image/jpeg' | 'application/pdf'; byte_size: number; sha256: string };
type Attachment = { id: string; book_id: string; entry_id: string; name: string; content_type: Intent['content_type']; byte_size: number; created_at: string };
type RequestResult =
  | { owner_id: string; request_id: string; state: 'removed' }
  | { owner_id: string; request_id: string; state: 'pending'; intent: Intent }
  | { owner_id: string; request_id: string; state: 'saved'; attachment: Attachment; book_revision: number; entry_revision: number };
type ReadResult = { owner_id: string; attachment: Attachment };
type Manifest = Intent & { id: string; owner_id: string; intent_fingerprint: string; object_path: string; state: 'pending' | 'saved'; created_at: string; expires_at: string | null; published_at: string | null; result_book_revision: number | null; result_entry_revision: number | null };
const intentKeys = ['request_id', 'book_id', 'entry_id', 'book_revision', 'entry_revision', 'name', 'content_type', 'byte_size', 'sha256'] as const;
const fileKeys = ['id', 'book_id', 'entry_id', 'name', 'content_type', 'byte_size', 'created_at'] as const;
const manifestKeys = [...intentKeys, 'id', 'owner_id', 'intent_fingerprint', 'object_path', 'state', 'created_at', 'expires_at', 'published_at', 'result_book_revision', 'result_entry_revision'] as const;
export const MAINTENANCE_ATTACHMENT_MANIFEST_COLUMNS = manifestKeys.join(',');

export type AttachmentRpcResult = { data: unknown; error: { message?: string; code?: string } | null; status?: number };
export type AttachmentManifestQuery = { ownerId: string; requestId?: string; attachmentId?: string };
export type AttachmentUploadMetadata = { attachment_id: string; request_id: string; owner_id: string; sha256: string; intent_fingerprint: string };
export interface MaintenanceAttachmentHandlerDeps {
  userId(): Promise<string | null>;
  rpc(name: string, args: Record<string, unknown>): Promise<AttachmentRpcResult>;
  manifest(query: AttachmentManifestQuery): Promise<AttachmentRpcResult>;
  upload(path: string, bytes: Uint8Array, contentType: string, metadata: AttachmentUploadMetadata): Promise<{ error: unknown | null }>;
  download(path: string): Promise<{ data: ReadableStream<Uint8Array> | null; error: unknown | null }>;
  digest(bytes: Uint8Array): Promise<string>;
  now?(): number;
}

class Refusal extends Error {
  constructor(readonly code: EdgeError) { super(code); }
}
const refuse = (code: EdgeError): never => { throw new Refusal(code); };
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const sha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const revision = (value: unknown, max = MAX_REVISION): value is number => Number.isInteger(value) && Number(value) > 0 && Number(value) <= max;
const size = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0 && Number(value) <= MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES;
const mime = (value: unknown): value is Intent['content_type'] => value === 'image/jpeg' || value === 'application/pdf';
const name = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && [...value].length <= 120
  && value === value.trim() && value !== '.' && value !== '..' && !/[\\/]|\p{Cc}|[\uD800-\uDFFF]/u.test(value);
const utcTime = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value)
  && Number(value.slice(0, 4)) > 0 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value.slice(0, 10);
// PostgREST uses +00:00 while the public SQL DTO uses Z and six fractional digits.
const utcTimeKey = (value: string): string => value.replace(/\+00:00$/, 'Z').replace(/(?:\.(\d{1,6}))?Z$/, (_, fraction: string | undefined) => `.${(fraction ?? '').padEnd(6, '0')}Z`);
const object = (raw: unknown, keys: readonly string[], code: EdgeError): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refuse(code);
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) refuse(code);
  return value;
};
const pick = (value: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.map(key => [key, value[key]]));
const sameIntent = (left: Intent, right: Intent): boolean => intentKeys.every(key => left[key] === right[key]);
const canonicalIntent = (value: Intent): string => JSON.stringify(intentKeys.map(key => value[key]));
const sameManifest = (left: Manifest, right: Manifest): boolean => manifestKeys.every(key => left[key] === right[key]);
const sameReservation = (left: Manifest, right: Manifest): boolean => sameIntent(left, right)
  && (['id', 'owner_id', 'intent_fingerprint', 'object_path', 'created_at'] as const).every(key => left[key] === right[key])
  && (left.state === 'saved' || left.expires_at === right.expires_at);
const sameAttachment = (left: Attachment, right: Attachment): boolean => fileKeys.every(key => left[key] === right[key]);

// Kept Deno-local: the app parser imports extensionless app modules. Contract tests round-trip these DTOs through that parser.
function parseIntent(raw: unknown, code: EdgeError): Intent {
  const value = object(raw, intentKeys, code);
  if (![value.request_id, value.book_id, value.entry_id].every(uuid) || !revision(value.book_revision) || !revision(value.entry_revision)
    || !name(value.name) || !mime(value.content_type) || !size(value.byte_size) || !sha256(value.sha256)) refuse(code);
  return pick(value, intentKeys) as Intent;
}
function parseAttachment(raw: unknown, book: string, entry: string, code: EdgeError): Attachment {
  const value = object(raw, fileKeys, code);
  if (!uuid(value.id) || value.book_id !== book || value.entry_id !== entry || !name(value.name) || !mime(value.content_type)
    || !size(value.byte_size) || !utcTime(value.created_at)) refuse(code);
  return pick(value, fileKeys) as Attachment;
}
function parseRequest(raw: unknown, owner: string, intent: Intent): RequestResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refuse('uncertain');
  const state = (raw as Record<string, unknown>).state;
  const value = object(raw, state === 'saved' ? ['owner_id', 'request_id', 'state', 'attachment', 'book_revision', 'entry_revision']
    : state === 'pending' ? ['owner_id', 'request_id', 'state', 'intent'] : ['owner_id', 'request_id', 'state'], 'uncertain');
  if (value.owner_id !== owner || value.request_id !== intent.request_id) refuse('uncertain');
  if (state === 'removed') return { owner_id: owner, request_id: intent.request_id, state };
  if (state === 'pending') {
    const actual = parseIntent(value.intent, 'uncertain');
    if (!sameIntent(actual, intent)) refuse('uncertain');
    return { owner_id: owner, request_id: intent.request_id, state, intent: actual };
  }
  if (state !== 'saved') return refuse('uncertain'); // Absence after dispatch never authorizes another request.
  const attachment = parseAttachment(value.attachment, intent.book_id, intent.entry_id, 'uncertain');
  if (attachment.name !== intent.name || attachment.content_type !== intent.content_type || attachment.byte_size !== intent.byte_size
    || value.book_revision !== intent.book_revision + 1 || value.entry_revision !== intent.entry_revision + 1) refuse('uncertain');
  return { owner_id: owner, request_id: intent.request_id, state, attachment, book_revision: value.book_revision as number, entry_revision: value.entry_revision as number };
}
function parseRead(raw: unknown, owner: string, book: string, entry: string, id: string): ReadResult {
  const value = object(raw, ['owner_id', 'attachment'], 'unavailable');
  if (value.owner_id !== owner) refuse('unavailable');
  const attachment = parseAttachment(value.attachment, book, entry, 'unavailable');
  if (attachment.id !== id) refuse('unavailable');
  return { owner_id: owner, attachment };
}
function parseManifest(raw: unknown, owner: string, code: EdgeError): Manifest {
  const value = object(raw, manifestKeys, code);
  const intent = parseIntent(pick(value, intentKeys), code);
  if (!uuid(value.id) || value.owner_id !== owner || !sha256(value.intent_fingerprint) || !utcTime(value.created_at)
    || value.object_path !== value.id + (intent.content_type === 'image/jpeg' ? '.jpg' : '.pdf')) refuse(code);
  if (value.state === 'pending') {
    if (!utcTime(value.expires_at) || value.published_at !== null || value.result_book_revision !== null || value.result_entry_revision !== null) refuse(code);
  } else if (value.state === 'saved') {
    if (value.expires_at !== null || !utcTime(value.published_at) || value.result_book_revision !== intent.book_revision + 1 || value.result_entry_revision !== intent.entry_revision + 1) refuse(code);
  } else refuse(code);
  return pick(value, manifestKeys) as Manifest;
}

const sqlErrors: Record<string, EdgeError> = {
  'Choose a JPEG photo or PDF receipt up to 10 MiB.': 'invalid',
  'This receipt is unavailable. Refresh the service entry.': 'unavailable',
  'This service history is unavailable.': 'unavailable',
  'Only approved owners can add or change service history.': 'changed',
  'This bike was removed. You can read or delete its history.': 'changed',
  'This record changed. Refresh it and try again.': 'changed',
  'This request was already used. Check your service history.': 'retry_conflict',
  'This service entry already has three receipts or pending uploads.': 'capacity',
};
function rpcData(result: AttachmentRpcResult): unknown {
  if (result.error) {
    if (result.error.code === 'P0001' && (result.status ?? 400) < 500 && typeof result.error.message === 'string' && Object.hasOwn(sqlErrors, result.error.message)) refuse(sqlErrors[result.error.message]);
    refuse('uncertain');
  }
  return result.data;
}
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: MAINTENANCE_ATTACHMENT_CORS });
const statuses: Record<EdgeError, number> = { invalid: 400, unavailable: 404, changed: 409, retry_conflict: 409, capacity: 409, account_changed: 401, uncertain: 503 };

/** Grow one bounded buffer; tiny chunks cannot amplify memory into millions of retained views. */
async function readBounded(stream: ReadableStream<Uint8Array> | null, limit: number, code: EdgeError, signal?: AbortSignal): Promise<Uint8Array> {
  if (signal?.aborted) return refuse('uncertain');
  if (!stream) return refuse(code);
  const reader = stream.getReader();
  let bytes = new Uint8Array(Math.min(limit, 16384)), length = 0;
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      const next = await reader.read();
      if (signal?.aborted) refuse('uncertain');
      if (next.done) break;
      if (!(next.value instanceof Uint8Array) || next.value.length > limit - length) { cancel(); refuse(code); }
      const needed = length + next.value.length;
      if (needed > bytes.length) {
        const grown = new Uint8Array(Math.min(limit, Math.max(needed, bytes.length * 2)));
        grown.set(bytes.subarray(0, length)); bytes = grown;
      }
      bytes.set(next.value, length); length = needed;
    }
    if (!length) refuse(code);
    return bytes.slice(0, length);
  } catch (error) {
    cancel();
    if (error instanceof Refusal) throw error;
    // An interrupted transport proves neither changed bytes nor an unavailable receipt.
    return refuse('uncertain');
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
function requestLength(request: Request, max: number): void {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) refuse('invalid');
}

export async function maintenanceAttachmentHandler(request: Request, deps: MaintenanceAttachmentHandlerDeps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: MAINTENANCE_ATTACHMENT_CORS });
  if (request.method !== 'POST') return json({ error: 'invalid' }, 405);
  try {
    const url = new URL(request.url), action = url.searchParams.get('action');
    if ((action !== 'upload' && action !== 'read') || [...url.searchParams.keys()].length !== 1) refuse('invalid');
    const authorization = request.headers.get('authorization');
    if (!authorization || authorization.length > 8192 || !/^Bearer [^\s,]+$/.test(authorization)) refuse('account_changed');
    const owner = await deps.userId();
    if (!uuid(owner)) return refuse('account_changed');
    const currentUser = async () => {
      if (request.signal.aborted || await deps.userId() !== owner) refuse('account_changed');
    };
    const rpc = async (name: string, args: Record<string, unknown>) => {
      // Each user RPC checks the pinned owner/parent in SQL; strict DTOs bind its reply.
      // Keep that authoritative check last, without another network wait before disclosure.
      await currentUser(); return rpcData(await deps.rpc(name, args));
    };
    const manifest = async (query: AttachmentManifestQuery, code: EdgeError) => {
      await currentUser(); const result = await deps.manifest(query); await currentUser();
      if (result.error) refuse('uncertain');
      return result.data === null ? null : parseManifest(result.data, owner, code);
    };
    const download = async (path: string, limit: number, invalid: EdgeError) => {
      await currentUser();
      const result = await deps.download(path);
      try {
        await currentUser();
        if (result.error || !result.data) return refuse('uncertain');
        const bytes = await readBounded(result.data, limit, invalid, request.signal);
        await currentUser(); return bytes;
      } finally {
        if (result.data && !result.data.locked) void result.data.cancel().catch(() => undefined);
      }
    };

    if (action === 'upload') {
      const header = request.headers.get(HEADER);
      if (!header || header.length > HEADER_LIMIT || !/^[\x20-\x7e]+$/.test(header)) return refuse('invalid');
      let intent: Intent;
      try { intent = parseIntent(JSON.parse(decodeURIComponent(header)), 'invalid'); } catch { return refuse('invalid'); }
      if (request.headers.get('content-type') !== intent.content_type) refuse('invalid');
      requestLength(request, MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES);
      const input = await readBounded(request.body, MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES, 'invalid', request.signal);
      let bytes: Uint8Array;
      try { bytes = canonicaliseMaintenanceAttachment(input, intent.content_type).bytes; } catch { return refuse('invalid'); }
      const digest = await deps.digest(bytes);
      const intentFingerprint = await deps.digest(new TextEncoder().encode(canonicalIntent(intent)));
      await currentUser();
      if (bytes.length !== intent.byte_size || digest !== intent.sha256) refuse('invalid');
      if (!sha256(intentFingerprint)) refuse('uncertain');
      const reserved = parseRequest(await rpc('reserve_bike_maintenance_attachment', { p_intent: intent }), owner, intent);
      if (reserved.state !== 'pending') return json(reserved);
      const observe = async () => parseRequest(await rpc('bike_maintenance_attachment_request', {
        p_book: intent.book_id, p_entry: intent.entry_id, p_request: intent.request_id,
      }), owner, intent);
      const pending = async (original?: Manifest): Promise<{ row: Manifest } | { done: RequestResult }> => {
        const row = await manifest({ ownerId: owner, requestId: intent.request_id }, 'uncertain');
        if (row && (!sameIntent(row, intent) || row.intent_fingerprint !== intentFingerprint || original && !sameReservation(row, original))) refuse('uncertain');
        const checked = await observe();
        if (checked.state !== 'pending') return { done: checked };
        if (!row || row.state !== 'pending') return refuse('uncertain');
        if (Date.parse(row.expires_at!) <= (deps.now?.() ?? Date.now())) refuse('changed');
        return { row };
      };
      const prepared = await pending();
      if ('done' in prepared) return json(prepared.done);
      const row = prepared.row;
      let ambiguous = false;
      try {
        const written = await deps.upload(row.object_path, bytes, intent.content_type, {
          attachment_id: row.id, request_id: intent.request_id, owner_id: owner, sha256: digest, intent_fingerprint: intentFingerprint,
        });
        ambiguous = !!written.error;
      } catch { ambiguous = true; }
      const afterWrite = await observe();
      if (afterWrite.state !== 'pending') return json(afterWrite);
      const current = await pending(row);
      if ('done' in current) return json(current.done);
      if (ambiguous) {
        const stored = await download(row.object_path, intent.byte_size, 'retry_conflict');
        if (stored.length !== bytes.length || stored.some((byte, index) => byte !== bytes[index])) refuse('retry_conflict');
        const checked = await pending(row);
        if ('done' in checked) return json(checked.done);
      }
      const result = parseRequest(await rpc('finalize_bike_maintenance_attachment', { p_request: intent.request_id }), owner, intent);
      if (result.state === 'pending') refuse('uncertain');
      return json(result);
    }

    if (request.headers.get('content-type') !== 'application/json') refuse('invalid');
    requestLength(request, HEADER_LIMIT);
    const raw = await readBounded(request.body, HEADER_LIMIT, 'invalid', request.signal);
    let query: Record<string, unknown>;
    try { query = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)), ['book_id', 'entry_id', 'attachment_id'], 'invalid'); } catch { return refuse('invalid'); }
    if (![query.book_id, query.entry_id, query.attachment_id].every(uuid)) refuse('invalid');
    const book = query.book_id as string, entry = query.entry_id as string, id = query.attachment_id as string;
    const read = async () => parseRead(await rpc('bike_maintenance_attachment', { p_book: book, p_entry: entry, p_attachment: id }), owner, book, entry, id);
    const before = await read();
    const row = await manifest({ ownerId: owner, attachmentId: id }, 'unavailable');
    const matches = (value: Manifest | null): value is Manifest => !!value && value.id === id && value.book_id === book && value.entry_id === entry && value.state === 'saved'
      && value.name === before.attachment.name && value.content_type === before.attachment.content_type && value.byte_size === before.attachment.byte_size
      && utcTimeKey(value.published_at!) === utcTimeKey(before.attachment.created_at);
    if (!matches(row)) return refuse('unavailable');
    const intentFingerprint = await deps.digest(new TextEncoder().encode(canonicalIntent(row)));
    if (row.intent_fingerprint !== intentFingerprint) refuse('unavailable');
    const bytes = await download(row.object_path, row.byte_size, 'unavailable');
    const digest = await deps.digest(bytes);
    await currentUser();
    if (bytes.length !== row.byte_size || digest !== row.sha256) refuse('unavailable');
    const refreshed = await manifest({ ownerId: owner, attachmentId: id }, 'unavailable');
    if (!matches(refreshed) || !sameManifest(refreshed, row)) return refuse('unavailable');
    const after = await read();
    if (!sameAttachment(before.attachment, after.attachment)) refuse('unavailable');
    const metadata = encodeURIComponent(JSON.stringify(after));
    if (metadata.length > HEADER_LIMIT) refuse('unavailable');
    return new Response(new Uint8Array(bytes), { status: 200, headers: { ...MAINTENANCE_ATTACHMENT_CORS,
      'content-type': row.content_type, 'content-length': String(bytes.length), [HEADER]: metadata } });
  } catch (error) {
    const code = error instanceof Refusal ? error.code : 'uncertain';
    return json({ error: code }, statuses[code]);
  }
}
