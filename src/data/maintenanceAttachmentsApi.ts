import {
  MAINTENANCE_ACCOUNT, MAINTENANCE_CHANGED, MAINTENANCE_CONFLICT, MaintenanceError, type MaintenanceErrorCode,
} from '../domain/bikeMaintenance';
import { isRealIsoDate } from '../domain/dates';
import {
  MAINTENANCE_ATTACHMENT_INVALID, MAINTENANCE_ATTACHMENT_MAX_COUNT, MAINTENANCE_ATTACHMENT_MAX_REVISION,
  MAINTENANCE_ATTACHMENT_UNAVAILABLE, assertMaintenanceAttachmentIntent, canonicalMaintenanceAttachmentIntent,
  maintenanceAttachmentContentTypeValid, maintenanceAttachmentIdValid, maintenanceAttachmentNameValid,
  maintenanceAttachmentRevisionValid, maintenanceAttachmentSizeValid,
  type MaintenanceAttachment, type MaintenanceAttachmentContentType, type MaintenanceAttachmentIntent,
  type MaintenanceAttachmentList, type MaintenanceAttachmentRemoval, type MaintenanceAttachmentRequestState,
  type MaintenanceAttachmentRevisions, type MaintenanceAttachmentUploadResult,
} from '../domain/maintenanceAttachments';

export const MAINTENANCE_ATTACHMENTS_ENDPOINT = 'maintenance-attachment';
export const MAINTENANCE_ATTACHMENTS_RPC = Object.freeze({
  list: 'bike_maintenance_attachments', check: 'bike_maintenance_attachment_request', remove: 'remove_bike_maintenance_attachment',
});
export const MAINTENANCE_ATTACHMENT_METADATA_HEADER = 'x-maintenance-attachment';
export const MAINTENANCE_ATTACHMENT_HEADER_MAX_BYTES = 4096;
export const MAINTENANCE_ATTACHMENT_DTO_ERROR = 'The receipts could not be read. Refresh the service entry.';
export type MaintenanceAttachmentScope = { ownerId: string; bookId: string; entryId: string };
export type MaintenanceAttachmentDto = {
  id: string; book_id: string; entry_id: string; name: string;
  content_type: MaintenanceAttachmentContentType; byte_size: number; created_at: string;
};
export type MaintenanceAttachmentIntentDto = {
  request_id: string; book_id: string; entry_id: string; book_revision: number; entry_revision: number; name: string;
  content_type: MaintenanceAttachmentContentType; byte_size: number; sha256: string;
};
export type MaintenanceAttachmentListDto = {
  owner_id: string; book_id: string; entry_id: string; book_revision: number; entry_revision: number;
  pending_count: number; items: MaintenanceAttachmentDto[];
};
export type MaintenanceAttachmentRequestDto =
  | { owner_id: string; request_id: string; state: 'absent' | 'removed' }
  | { owner_id: string; request_id: string; state: 'pending'; intent: MaintenanceAttachmentIntentDto }
  | { owner_id: string; request_id: string; state: 'saved'; attachment: MaintenanceAttachmentDto; book_revision: number; entry_revision: number };
export type MaintenanceAttachmentRemovalDto = {
  owner_id: string; book_id: string; entry_id: string; attachment_id: string; state: 'removed'; changed: boolean;
  book_revision: number | null; entry_revision: number | null;
};
export type MaintenanceAttachmentReadDto = { owner_id: string; attachment: MaintenanceAttachmentDto };
export type MaintenanceAttachmentEdgeError = 'invalid' | 'unavailable' | 'changed' | 'retry_conflict' | 'capacity' | 'account_changed' | 'uncertain';
const bad = () => new MaintenanceError(MAINTENANCE_ATTACHMENT_DTO_ERROR, 'uncertain');
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad();
  return value as Record<string, unknown>;
};
const exact = (value: Record<string, unknown>, keys: readonly string[]) => {
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw bad();
};
const scopeValid = (scope: MaintenanceAttachmentScope) => {
  if (![scope.ownerId, scope.bookId, scope.entryId].every(maintenanceAttachmentIdValid)) throw bad();
};
const inputIds = (...ids: string[]) => {
  if (!ids.every(maintenanceAttachmentIdValid)) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
};
const inputRevision = (revision: number) => {
  if (!maintenanceAttachmentRevisionValid(revision) || revision === MAINTENANCE_ATTACHMENT_MAX_REVISION) {
    throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
  }
};
const intentKeys = ['request_id', 'book_id', 'entry_id', 'book_revision', 'entry_revision', 'name', 'content_type', 'byte_size', 'sha256'] as const;
const fileKeys = ['id', 'book_id', 'entry_id', 'name', 'content_type', 'byte_size', 'created_at'] as const;
const utcTime = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value)
  && isRealIsoDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));

// Pure request builders only: the provider owns pinned transport and current-authority checks.
export function maintenanceAttachmentListArgs(book: string, entry: string) {
  inputIds(book, entry); return { p_book: book, p_entry: entry };
}
export function maintenanceAttachmentCheckArgs(book: string, entry: string, request: string) {
  inputIds(book, entry, request); return { p_book: book, p_entry: entry, p_request: request };
}
export function maintenanceAttachmentRemoveArgs(book: string, entry: string, attachment: string, expected: MaintenanceAttachmentRevisions) {
  inputIds(book, entry, attachment); inputRevision(expected.bookRevision); inputRevision(expected.entryRevision);
  return { p_book: book, p_entry: entry, p_attachment: attachment, p_book_revision: expected.bookRevision, p_revision: expected.entryRevision };
}
/** POST ?action=read JSON; success is raw bytes plus an encoded MaintenanceAttachmentReadDto header. */
export function maintenanceAttachmentReadBody(book: string, entry: string, attachment: string) {
  inputIds(book, entry, attachment); return { book_id: book, entry_id: entry, attachment_id: attachment };
}
export function maintenanceAttachmentIntentToDto(intent: MaintenanceAttachmentIntent): MaintenanceAttachmentIntentDto {
  assertMaintenanceAttachmentIntent(intent);
  return { request_id: intent.requestId, book_id: intent.bookId, entry_id: intent.entryId,
    book_revision: intent.bookRevision, entry_revision: intent.entryRevision,
    name: intent.name, content_type: intent.contentType, byte_size: intent.byteSize, sha256: intent.sha256 };
}
export function maintenanceAttachmentIntentFromJson(raw: unknown): MaintenanceAttachmentIntent {
  const value = record(raw); exact(value, intentKeys);
  const result = { requestId: value.request_id, bookId: value.book_id, entryId: value.entry_id,
    bookRevision: value.book_revision, entryRevision: value.entry_revision,
    name: value.name, contentType: value.content_type, byteSize: value.byte_size, sha256: value.sha256 } as MaintenanceAttachmentIntent;
  try { assertMaintenanceAttachmentIntent(result); } catch { throw bad(); }
  return result;
}
/** POST ?action=upload: actual MIME Content-Type, raw body, URI-encoded JSON metadata header. */
export function maintenanceAttachmentUploadHeader(intent: MaintenanceAttachmentIntent): string {
  const result = encodeURIComponent(JSON.stringify(maintenanceAttachmentIntentToDto(intent)));
  if (result.length > MAINTENANCE_ATTACHMENT_HEADER_MAX_BYTES) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
  return result;
}
export function maintenanceAttachmentIntentFromHeader(raw: unknown): MaintenanceAttachmentIntent {
  if (typeof raw !== 'string' || raw.length > MAINTENANCE_ATTACHMENT_HEADER_MAX_BYTES || !/^[\x20-\x7e]+$/.test(raw)) throw bad();
  try { return maintenanceAttachmentIntentFromJson(JSON.parse(decodeURIComponent(raw))); } catch { throw bad(); }
}
export function maintenanceAttachmentFromJson(raw: unknown, scope: MaintenanceAttachmentScope): MaintenanceAttachment {
  scopeValid(scope); const value = record(raw); exact(value, fileKeys);
  if (!maintenanceAttachmentIdValid(value.id) || value.book_id !== scope.bookId || value.entry_id !== scope.entryId
    || !maintenanceAttachmentNameValid(value.name) || !maintenanceAttachmentContentTypeValid(value.content_type)
    || !maintenanceAttachmentSizeValid(value.byte_size) || !utcTime(value.created_at)) throw bad();
  return { id: value.id, bookId: scope.bookId, entryId: scope.entryId, name: value.name,
    contentType: value.content_type, byteSize: value.byte_size, createdAt: value.created_at };
}
export function maintenanceAttachmentListFromJson(raw: unknown, scope: MaintenanceAttachmentScope): MaintenanceAttachmentList {
  scopeValid(scope); const value = record(raw);
  exact(value, ['owner_id', 'book_id', 'entry_id', 'book_revision', 'entry_revision', 'pending_count', 'items']);
  if (value.owner_id !== scope.ownerId || value.book_id !== scope.bookId || value.entry_id !== scope.entryId
    || !maintenanceAttachmentRevisionValid(value.book_revision) || !maintenanceAttachmentRevisionValid(value.entry_revision)
    || !Array.isArray(value.items) || !Number.isInteger(value.pending_count) || Number(value.pending_count) < 0
    || value.items.length + Number(value.pending_count) > MAINTENANCE_ATTACHMENT_MAX_COUNT) throw bad();
  const items = value.items.map(item => maintenanceAttachmentFromJson(item, scope));
  if (new Set(items.map(item => item.id)).size !== items.length) throw bad();
  return { bookId: scope.bookId, entryId: scope.entryId, bookRevision: value.book_revision,
    entryRevision: value.entry_revision, pendingCount: value.pending_count as number, items };
}
export function maintenanceAttachmentRequestFromJson(raw: unknown, scope: MaintenanceAttachmentScope, request: string, expected?: MaintenanceAttachmentIntent): MaintenanceAttachmentRequestState {
  scopeValid(scope);
  if (!maintenanceAttachmentIdValid(request)) throw bad();
  if (expected) {
    try { assertMaintenanceAttachmentIntent(expected); } catch { throw bad(); }
    if (expected.requestId !== request || expected.bookId !== scope.bookId || expected.entryId !== scope.entryId) throw bad();
  }
  const value = record(raw);
  if (value.owner_id !== scope.ownerId || value.request_id !== request) throw bad();
  if (value.state === 'absent' || value.state === 'removed') {
    exact(value, ['owner_id', 'request_id', 'state']); return { state: value.state, requestId: request };
  }
  if (value.state === 'pending') {
    exact(value, ['owner_id', 'request_id', 'state', 'intent']);
    const intent = maintenanceAttachmentIntentFromJson(value.intent);
    if (intent.requestId !== request || intent.bookId !== scope.bookId || intent.entryId !== scope.entryId
      || expected && canonicalMaintenanceAttachmentIntent(intent) !== canonicalMaintenanceAttachmentIntent(expected)) throw bad();
    return { state: 'pending', requestId: request, intent };
  }
  if (value.state === 'saved') {
    exact(value, ['owner_id', 'request_id', 'state', 'attachment', 'book_revision', 'entry_revision']);
    const attachment = maintenanceAttachmentFromJson(value.attachment, scope);
    if (!maintenanceAttachmentRevisionValid(value.book_revision) || value.book_revision < 2
      || !maintenanceAttachmentRevisionValid(value.entry_revision) || value.entry_revision < 2
      || expected && (attachment.name !== expected.name || attachment.contentType !== expected.contentType
        || attachment.byteSize !== expected.byteSize || value.book_revision !== expected.bookRevision + 1
        || value.entry_revision !== expected.entryRevision + 1)) throw bad();
    return { state: 'saved', requestId: request, attachment, bookRevision: value.book_revision, entryRevision: value.entry_revision };
  }
  throw bad();
}
export function maintenanceAttachmentUploadResultFromJson(raw: unknown, scope: MaintenanceAttachmentScope, intent: MaintenanceAttachmentIntent): MaintenanceAttachmentUploadResult {
  const result = maintenanceAttachmentRequestFromJson(raw, scope, intent.requestId, intent);
  if (result.state === 'absent') throw bad();
  return result;
}
export function maintenanceAttachmentRemovalFromJson(raw: unknown, scope: MaintenanceAttachmentScope, attachment: string, expected: MaintenanceAttachmentRevisions): MaintenanceAttachmentRemoval {
  scopeValid(scope);
  if (!maintenanceAttachmentIdValid(attachment) || !expected
    || !maintenanceAttachmentRevisionValid(expected.bookRevision) || expected.bookRevision === MAINTENANCE_ATTACHMENT_MAX_REVISION
    || !maintenanceAttachmentRevisionValid(expected.entryRevision) || expected.entryRevision === MAINTENANCE_ATTACHMENT_MAX_REVISION) throw bad();
  const value = record(raw);
  exact(value, ['owner_id', 'book_id', 'entry_id', 'attachment_id', 'state', 'changed', 'book_revision', 'entry_revision']);
  if (value.owner_id !== scope.ownerId || value.book_id !== scope.bookId || value.entry_id !== scope.entryId
    || value.attachment_id !== attachment || value.state !== 'removed' || typeof value.changed !== 'boolean') throw bad();
  const erased = value.book_revision === null && value.entry_revision === null;
  if (!erased && (!maintenanceAttachmentRevisionValid(value.book_revision) || !maintenanceAttachmentRevisionValid(value.entry_revision)
    || value.book_revision < expected.bookRevision || value.entry_revision < expected.entryRevision)) throw bad();
  if (value.changed && (erased || value.entry_revision !== expected.entryRevision + 1 || value.book_revision !== expected.bookRevision + 1)) throw bad();
  return { state: 'removed', attachmentId: attachment, changed: value.changed,
    bookRevision: value.book_revision as number | null, entryRevision: value.entry_revision as number | null };
}
export function maintenanceAttachmentReadFromJson(raw: unknown, scope: MaintenanceAttachmentScope, attachment: string): MaintenanceAttachment {
  scopeValid(scope); const value = record(raw); exact(value, ['owner_id', 'attachment']);
  if (value.owner_id !== scope.ownerId || !maintenanceAttachmentIdValid(attachment)) throw bad();
  const result = maintenanceAttachmentFromJson(value.attachment, scope);
  if (result.id !== attachment) throw bad();
  return result;
}
const edgeErrors: Record<MaintenanceAttachmentEdgeError, readonly [string, MaintenanceErrorCode]> = {
  invalid: [MAINTENANCE_ATTACHMENT_INVALID, 'invalid'], unavailable: [MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable'],
  changed: [MAINTENANCE_CHANGED, 'changed'], retry_conflict: [MAINTENANCE_CONFLICT, 'retry_conflict'],
  capacity: ['This service entry already has three receipts or pending uploads.', 'changed'],
  account_changed: [MAINTENANCE_ACCOUNT, 'account_changed'], uncertain: [MAINTENANCE_ATTACHMENT_DTO_ERROR, 'uncertain'],
};
export function maintenanceAttachmentErrorFromJson(raw: unknown): MaintenanceError {
  const value = record(raw); exact(value, ['error']);
  if (typeof value.error !== 'string' || !Object.hasOwn(edgeErrors, value.error)) throw bad();
  const [message, code] = edgeErrors[value.error as MaintenanceAttachmentEdgeError];
  return new MaintenanceError(message, code);
}
