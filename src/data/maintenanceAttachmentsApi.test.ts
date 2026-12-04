import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAINTENANCE_ATTACHMENTS_ENDPOINT, MAINTENANCE_ATTACHMENTS_RPC,
  MAINTENANCE_ATTACHMENT_METADATA_HEADER, maintenanceAttachmentCheckArgs,
  maintenanceAttachmentErrorFromJson, maintenanceAttachmentFromJson,
  maintenanceAttachmentIntentFromHeader, maintenanceAttachmentIntentFromJson,
  maintenanceAttachmentIntentToDto, maintenanceAttachmentListArgs,
  maintenanceAttachmentListFromJson, maintenanceAttachmentReadBody,
  maintenanceAttachmentReadFromJson, maintenanceAttachmentRemovalFromJson,
  maintenanceAttachmentRemoveArgs, maintenanceAttachmentRequestFromJson,
  maintenanceAttachmentUploadHeader, maintenanceAttachmentUploadResultFromJson,
} from './maintenanceAttachmentsApi';
import { MaintenanceError } from '../domain/bikeMaintenance';
import type { MaintenanceAttachmentIntent } from '../domain/maintenanceAttachments';

const id = (n: number) => `d2900000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), book = id(2), entry = id(3), request = id(5), attachment = id(6);
const scope = { ownerId: owner, bookId: book, entryId: entry };
const intent = (): MaintenanceAttachmentIntent => ({ requestId: request, bookId: book, entryId: entry,
  bookRevision: 4, entryRevision: 2, name: 'Workshop receipt.pdf', contentType: 'application/pdf', byteSize: 400, sha256: 'a'.repeat(64) });
const intentDto = () => ({ request_id: request, book_id: book, entry_id: entry, book_revision: 4, entry_revision: 2,
  name: 'Workshop receipt.pdf', content_type: 'application/pdf', byte_size: 400, sha256: 'a'.repeat(64) });
const row = () => ({ id: attachment, book_id: book, entry_id: entry, name: 'Workshop receipt.pdf',
  content_type: 'application/pdf', byte_size: 400, created_at: '2026-12-03T02:03:04.123456+00:00' });
const list = () => ({ owner_id: owner, book_id: book, entry_id: entry, book_revision: 5, entry_revision: 3, pending_count: 0, items: [row()] });
const saved = () => ({ owner_id: owner, request_id: request, state: 'saved', attachment: row(), book_revision: 5, entry_revision: 3 });
const pending = () => ({ owner_id: owner, request_id: request, state: 'pending', intent: intentDto() });
const removal = () => ({ owner_id: owner, book_id: book, entry_id: entry, attachment_id: attachment,
  state: 'removed', changed: true, book_revision: 6, entry_revision: 4 });
const removeRevisions = () => ({ bookRevision: 5, entryRevision: 3 });
const uncertain = (error: unknown) => error instanceof MaintenanceError && error.code === 'uncertain';

test('frozen endpoint and RPC names keep attachments separate from journal mutation receipts', () => {
  assert.equal(MAINTENANCE_ATTACHMENTS_ENDPOINT, 'maintenance-attachment');
  assert.deepEqual(MAINTENANCE_ATTACHMENTS_RPC, {
    list: 'bike_maintenance_attachments', check: 'bike_maintenance_attachment_request', remove: 'remove_bike_maintenance_attachment',
  });
  assert.equal(MAINTENANCE_ATTACHMENT_METADATA_HEADER, 'x-maintenance-attachment');
});

test('pure builders use exact parent and request arguments without owner-controlled input', () => {
  assert.deepEqual(maintenanceAttachmentListArgs(book, entry), { p_book: book, p_entry: entry });
  assert.deepEqual(maintenanceAttachmentCheckArgs(book, entry, request), { p_book: book, p_entry: entry, p_request: request });
  assert.deepEqual(maintenanceAttachmentRemoveArgs(book, entry, attachment, removeRevisions()), { p_book: book, p_entry: entry, p_attachment: attachment, p_book_revision: 5, p_revision: 3 });
  assert.deepEqual(maintenanceAttachmentReadBody(book, entry, attachment), { book_id: book, entry_id: entry, attachment_id: attachment });
  for (const run of [() => maintenanceAttachmentListArgs('', entry), () => maintenanceAttachmentCheckArgs(book, entry, 'bad'),
    () => maintenanceAttachmentRemoveArgs(book, entry, attachment, { bookRevision: 5, entryRevision: 0 }),
    () => maintenanceAttachmentRemoveArgs(book, entry, attachment, { bookRevision: 0, entryRevision: 3 }),
    () => maintenanceAttachmentRemoveArgs(book, entry, attachment, { bookRevision: 2_147_483_647, entryRevision: 3 }),
    () => maintenanceAttachmentReadBody(book, entry, 'bad')]) assert.throws(run);
});

test('upload metadata is small ASCII header JSON while file bytes remain the raw body', () => {
  assert.deepEqual(maintenanceAttachmentIntentToDto(intent()), intentDto());
  assert.deepEqual(maintenanceAttachmentIntentFromJson(intentDto()), intent());
  const unicode = { ...intent(), name: '🔧 Café receipt.pdf' };
  const header = maintenanceAttachmentUploadHeader(unicode);
  assert.match(header, /^[\x20-\x7e]+$/);
  assert.deepEqual(maintenanceAttachmentIntentFromHeader(header), unicode);
  assert.equal(Object.hasOwn(JSON.parse(decodeURIComponent(header)), 'owner_id'), false);
  for (const bad of ['', '%', '%7B', 'x'.repeat(4097), 2, null]) assert.throws(() => maintenanceAttachmentIntentFromHeader(bad), uncertain);
});

test('intent parser refuses unknown fields and invalid request or digest rather than repairing the tuple', () => {
  for (const bad of [null, [], { ...intentDto(), sha256: 'bad' }, { ...intentDto(), owner_id: owner },
    { ...intentDto(), byte_size: '400' }, { ...intentDto(), entry_revision: 0 }, { ...intentDto(), name: ' path/file.pdf' },
    { ...intentDto(), book_revision: undefined }, { ...intentDto(), book_revision: '4' }, { ...intentDto(), book_revision: 0 },
    { ...intentDto(), book_revision: 2_147_483_647 }]) {
    assert.throws(() => maintenanceAttachmentIntentFromJson(bad), uncertain);
  }
});

test('attachment list binds owner/book/entry and exposes ready rows plus pending capacity', () => {
  const parsed = maintenanceAttachmentListFromJson({ ...list(), pending_count: 2 }, scope);
  assert.equal(parsed.pendingCount, 2); assert.equal(parsed.items[0].id, attachment);
  assert.equal(parsed.bookRevision, 5); assert.equal(parsed.entryRevision, 3);
  assert.equal(Object.hasOwn(parsed, 'ownerId'), false);
  assert.deepEqual(maintenanceAttachmentListFromJson({ ...list(), items: [], pending_count: 0 }, scope).items, []);
});

test('lists reject foreign records, duplicate files, excessive combined reservations and malformed revisions', () => {
  for (const bad of [
    { ...list(), owner_id: id(10) }, { ...list(), book_id: id(10) }, { ...list(), entry_id: id(10) },
    { ...list(), items: [{ ...row(), entry_id: id(10) }] }, { ...list(), items: [row(), row()] },
    { ...list(), pending_count: 3 }, { ...list(), pending_count: -1 }, { ...list(), pending_count: 0.5 },
    { ...list(), entry_revision: '3' }, { ...list(), book_revision: 0 }, { ...list(), items: null },
    { ...list(), object_path: 'private/file.pdf' }, { ...list(), owner_email: 'private@example.invalid' },
  ]) assert.throws(() => maintenanceAttachmentListFromJson(bad, scope), uncertain);
});

test('strict file parser accepts real UTC times and rejects misleading bytes, dates, names and links', () => {
  assert.equal(maintenanceAttachmentFromJson(row(), scope).byteSize, 400);
  for (const bad of [
    { ...row(), byte_size: 0 }, { ...row(), byte_size: 10_485_761 }, { ...row(), content_type: 'image/png' },
    { ...row(), created_at: '2026-02-30T02:03:04Z' }, { ...row(), created_at: '2026-12-03T25:03:04Z' },
    { ...row(), created_at: '2026-12-03' }, { ...row(), name: '../receipt.pdf' },
    { ...row(), url: 'https://example.invalid/file' }, { ...row(), path: 'bucket/file' }, { ...row(), owner_id: owner },
  ]) assert.throws(() => maintenanceAttachmentFromJson(bad, scope), uncertain);
});

test('request states remain distinct and removed/absent carry no deleted file metadata', () => {
  for (const state of ['absent', 'removed'] as const) {
    assert.deepEqual(maintenanceAttachmentRequestFromJson({ owner_id: owner, request_id: request, state }, scope, request), { requestId: request, state });
    assert.throws(() => maintenanceAttachmentRequestFromJson({ owner_id: owner, request_id: request, state, attachment: row() }, scope, request), uncertain);
  }
  assert.deepEqual(maintenanceAttachmentRequestFromJson(pending(), scope, request), { state: 'pending', requestId: request, intent: intent() });
  assert.equal(maintenanceAttachmentRequestFromJson(saved(), scope, request).state, 'saved');
  for (const bad of [null, { ...saved(), state: 'ready' }, { ...saved(), request_id: id(8) }, { ...saved(), owner_id: id(8) },
    { ...pending(), intent: { ...intentDto(), entry_id: id(8) } }, { ...pending(), intent: { ...intentDto(), request_id: id(8) } }]) {
    assert.throws(() => maintenanceAttachmentRequestFromJson(bad, scope, request), uncertain);
  }
});

test('upload reply must be pending/saved/removed and match the exact supplied attempt', () => {
  assert.equal(maintenanceAttachmentUploadResultFromJson(saved(), scope, intent()).state, 'saved');
  assert.equal(maintenanceAttachmentUploadResultFromJson(pending(), scope, intent()).state, 'pending');
  assert.equal(maintenanceAttachmentUploadResultFromJson({ owner_id: owner, request_id: request, state: 'removed' }, scope, intent()).state, 'removed');
  for (const bad of [
    { owner_id: owner, request_id: request, state: 'absent' },
    { ...pending(), intent: { ...intentDto(), sha256: 'b'.repeat(64) } },
    { ...pending(), intent: { ...intentDto(), book_revision: 5 } },
    { ...saved(), entry_revision: 2 }, { ...saved(), entry_revision: 4 }, { ...saved(), book_revision: 1 },
    { ...saved(), book_revision: 4 }, { ...saved(), book_revision: 6 },
    { ...saved(), attachment: { ...row(), name: 'Other.pdf' } },
    { ...saved(), attachment: { ...row(), byte_size: 401 } },
  ]) assert.throws(() => maintenanceAttachmentUploadResultFromJson(bad, scope, intent()), uncertain);
});

test('request validation never silently accepts an expectation from another parent or owner', () => {
  assert.throws(() => maintenanceAttachmentUploadResultFromJson(saved(), { ...scope, bookId: id(9) }, intent()), uncertain);
  assert.throws(() => maintenanceAttachmentUploadResultFromJson(saved(), { ...scope, ownerId: 'bad' }, intent()), uncertain);
  assert.throws(() => maintenanceAttachmentRequestFromJson(pending(), scope, request, { ...intent(), entryId: id(9) }), uncertain);
});

test('remove distinguishes a new revision bump from already-removed or parent-erased outcomes', () => {
  assert.deepEqual(maintenanceAttachmentRemovalFromJson(removal(), scope, attachment, removeRevisions()),
    { state: 'removed', attachmentId: attachment, changed: true, bookRevision: 6, entryRevision: 4 });
  assert.equal(maintenanceAttachmentRemovalFromJson({ ...removal(), changed: false, entry_revision: 8 }, scope, attachment, removeRevisions()).entryRevision, 8);
  assert.deepEqual(maintenanceAttachmentRemovalFromJson({ ...removal(), changed: false, entry_revision: null, book_revision: null }, scope, attachment, removeRevisions()),
    { state: 'removed', attachmentId: attachment, changed: false, entryRevision: null, bookRevision: null });
  for (const bad of [
    { ...removal(), attachment_id: id(30) }, { ...removal(), owner_id: id(30) },
    { ...removal(), entry_revision: 3 }, { ...removal(), entry_revision: 5 },
    { ...removal(), book_revision: 5 }, { ...removal(), book_revision: 7 },
    { ...removal(), entry_revision: null }, { ...removal(), changed: false, entry_revision: 2 },
    { ...removal(), changed: false, book_revision: 4 },
    { ...removal(), changed: false, entry_revision: null }, { ...removal(), path: 'private/file.pdf' },
  ]) assert.throws(() => maintenanceAttachmentRemovalFromJson(bad, scope, attachment, removeRevisions()), uncertain);
});

test('captured book revision is required in the wire intent and survives a header round trip', () => {
  assert.equal(maintenanceAttachmentIntentToDto(intent()).book_revision, 4);
  assert.equal(maintenanceAttachmentIntentFromHeader(maintenanceAttachmentUploadHeader(intent())).bookRevision, 4);
  const oldWire = { ...intentDto() } as Record<string, unknown>; delete oldWire.book_revision;
  assert.throws(() => maintenanceAttachmentIntentFromJson(oldWire), uncertain);
  assert.throws(() => maintenanceAttachmentIntentFromHeader(encodeURIComponent(JSON.stringify(oldWire))), uncertain);
});

test('saved result must bump the captured book and entry pair exactly once', () => {
  assert.equal(maintenanceAttachmentUploadResultFromJson(saved(), scope, intent()).state, 'saved');
  for (const book_revision of [4, 6]) {
    assert.throws(() => maintenanceAttachmentUploadResultFromJson({ ...saved(), book_revision }, scope, intent()), uncertain);
  }
});

test('binary read metadata binds the exact current file without returning a bearer URL', () => {
  assert.equal(maintenanceAttachmentReadFromJson({ owner_id: owner, attachment: row() }, scope, attachment).id, attachment);
  for (const bad of [{ owner_id: id(30), attachment: row() }, { owner_id: owner, attachment: { ...row(), id: id(30) } },
    { owner_id: owner, attachment: row(), url: 'https://example.invalid/file' }]) {
    assert.throws(() => maintenanceAttachmentReadFromJson(bad, scope, attachment), uncertain);
  }
});

test('Edge error codes have fixed messages; untrusted text and unknown categories cannot enter UI', () => {
  for (const [wire, code] of [['invalid', 'invalid'], ['unavailable', 'unavailable'], ['changed', 'changed'],
    ['retry_conflict', 'retry_conflict'], ['capacity', 'changed'], ['account_changed', 'account_changed'], ['uncertain', 'uncertain']]) {
    assert.equal(maintenanceAttachmentErrorFromJson({ error: wire }).code, code);
  }
  for (const bad of [{ error: 'private filename' }, { error: 'invalid', message: 'Private text' }, { message: 'bad' }, null]) {
    assert.throws(() => maintenanceAttachmentErrorFromJson(bad), uncertain);
  }
});
