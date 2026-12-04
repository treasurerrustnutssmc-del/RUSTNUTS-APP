import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { captureMaintenanceAttachmentAttempt } from '../domain/maintenanceAttachments';
import { createMaintenanceAttachmentsLiveApi } from './maintenanceAttachmentsLive';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import { MAINTENANCE_ATTACHMENT_METADATA_HEADER as HEADER } from './maintenanceAttachmentsApi';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), book = id(2), entry = id(3), request = id(4), file = id(5);
const attachment = { id: file, book_id: book, entry_id: entry, name: 'Receipt.pdf', content_type: 'application/pdf', byte_size: 4, created_at: '2026-12-03T01:00:00Z' };
const intent = { requestId: request, bookId: book, entryId: entry, bookRevision: 3, entryRevision: 2, name: attachment.name,
  contentType: 'application/pdf' as const, byteSize: 4, sha256: 'a'.repeat(64) };
const list = { owner_id: owner, book_id: book, entry_id: entry, book_revision: 3, entry_revision: 2, pending_count: 0, items: [attachment] };
const saved = { owner_id: owner, request_id: request, state: 'saved', attachment, book_revision: 4, entry_revision: 3 };
const readHeaders = () => ({ 'content-type': 'application/pdf', [HEADER]: encodeURIComponent(JSON.stringify({ owner_id: owner, attachment })) });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };
function fixture() {
  let current = true, sessionOwner = owner, sessionError: unknown = null, beforeSession: (() => Promise<void>) | undefined;
  const calls: { url: string; init?: RequestInit }[] = [], opened: Uint8Array[] = []; let disposed = 0;
  let respond: (url: string, init?: RequestInit) => Promise<Response> = async () => Response.json(list);
  let onOpen: (() => Promise<void>) | undefined;
  const files: MaintenanceAttachmentFiles = { pick: async () => null, startup: async () => {}, handoff: async () => {},
    open: async (meta, bytes) => { opened.push(bytes.slice()); await onOpen?.(); return { attachment: meta, uri: 'blob:private-fixture', dispose: async () => { disposed++; } }; } };
  const api = createMaintenanceAttachmentsLiveApi({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic', files,
    auth: { getSession: async () => { await beforeSession?.(); return { data: { session: { user: { id: sessionOwner }, access_token: `token-${sessionOwner}` } }, error: sessionError }; } },
    fetcher: async (input, init) => { calls.push({ url: String(input), init }); return respond(String(input), init); },
  }, owner, () => current);
  return { api, calls, opened, get disposed() { return disposed; }, retire: () => { current = false; }, owner: (next: string) => { sessionOwner = next; },
    respond: (fn: typeof respond) => { respond = fn; }, beforeSession: (fn: typeof beforeSession) => { beforeSession = fn; }, onOpen: (fn: typeof onOpen) => { onOpen = fn; }, authError: (error: unknown) => { sessionError = error; } };
}

test('live receipt list uses the initiating token and strict own parent DTO through the real SDK', async () => {
  const h = fixture(); const result = await h.api.list(book, entry);
  assert.equal(result.items[0].id, file); assert.equal(h.calls.length, 1);
  const call = h.calls[0]; assert.equal(new URL(call.url).pathname, '/rest/v1/rpc/bike_maintenance_attachments');
  assert.equal(new Headers(call.init?.headers).get('Authorization'), `Bearer token-${owner}`);
  assert.deepEqual(JSON.parse(String(call.init?.body)), { p_book: book, p_entry: entry });
});
test('account replacement or retirement during token lookup never dispatches', async () => {
  for (const replace of [true, false]) {
    const h = fixture(), wait = deferred(); h.beforeSession(() => wait.promise);
    const work = h.api.list(book, entry); if (replace) h.owner(id(9)); else h.retire(); wait.resolve();
    await assert.rejects(work, /account/i); assert.equal(h.calls.length, 0);
  }
});
test('raw non-success or malformed RPC replies never become an empty or successful result', async () => {
  for (const status of [403, 404, 500]) {
    const h = fixture(); h.respond(async () => Response.json(null, { status })); await assert.rejects(h.api.list(book, entry));
  }
  const h = fixture(); h.respond(async () => Response.json({ ...list, owner_id: id(9) })); await assert.rejects(h.api.list(book, entry));
});
test('upload retries use identical frozen raw bytes and metadata without disposing the retained attempt', async () => {
  const h = fixture(), attempt = captureMaintenanceAttachmentAttempt(intent, new Uint8Array([1, 2, 3, 4])); let sent = 0;
  h.respond(async (url, init) => { assert.equal(new URL(url).pathname, '/functions/v1/maintenance-attachment'); assert.equal(new URL(url).search, '?action=upload');
    assert.equal(new Headers(init?.headers).get('Content-Type'), 'application/pdf');
    assert.deepEqual([...new Uint8Array(init?.body as ArrayBuffer)], [1, 2, 3, 4]);
    assert.equal(JSON.parse(decodeURIComponent(new Headers(init?.headers).get(HEADER)!)).request_id, request);
    if (++sent === 1) throw Error('Lost reply'); return Response.json(saved);
  });
  await assert.rejects(h.api.upload(attempt)); assert.equal(attempt.disposed, false);
  assert.equal((await h.api.upload(attempt)).state, 'saved'); assert.equal(attempt.disposed, false);
  assert.equal(new Headers(h.calls[0].init?.headers).get(HEADER), new Headers(h.calls[1].init?.headers).get(HEADER));
  attempt.dispose(); await assert.rejects(h.api.upload(attempt)); assert.equal(h.calls.length, 2);
});
test('read validates exact metadata and MIME before making a private local artifact', async () => {
  for (const headers of [ { ...readHeaders(), 'content-type': 'text/html' },
    { ...readHeaders(), [HEADER]: encodeURIComponent(JSON.stringify({ owner_id: id(9), attachment })) },
    { ...readHeaders(), [HEADER]: 'x'.repeat(4097) } ]) {
    const h = fixture(); h.respond(async () => new Response(new Uint8Array([1, 2, 3, 4]), { headers }));
    await assert.rejects(h.api.read(book, entry, file)); assert.equal(h.opened.length, 0);
  }
  const h = fixture(); h.respond(async () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: readHeaders() }));
  const opened = await h.api.read(book, entry, file); assert.equal(opened.uri, 'blob:private-fixture');
  assert.deepEqual([...h.opened[0]], [1, 2, 3, 4]); assert.equal(h.calls.length, 1);
  assert.deepEqual(JSON.parse(String(h.calls[0].init?.body)), { book_id: book, entry_id: entry, attachment_id: file });
  await opened.dispose(); assert.equal(h.disposed, 1);
});
test('short and overlong actual read streams are refused and cancelled before local open', async () => {
  for (const length of [3, 5, 11 * 1024 * 1024]) {
    const h = fixture(); let cancelled = 0, read = 0;
    h.respond(async () => new Response(new ReadableStream({ pull(controller) { if (read++ === 0) controller.enqueue(new Uint8Array(length)); else controller.close(); }, cancel() { cancelled++; } }, { highWaterMark: 0 }), { headers: readHeaders() }));
    await assert.rejects(h.api.read(book, entry, file)); assert.equal(h.opened.length, 0);
    if (length > 4) assert.ok(cancelled > 0);
  }
});
test('retirement after remote read or while local materialization waits cannot reveal a preview', async () => {
  const first = fixture(); first.respond(async () => { first.retire(); return new Response(new Uint8Array([1, 2, 3, 4]), { headers: readHeaders() }); });
  await assert.rejects(first.api.read(book, entry, file)); assert.equal(first.opened.length, 0);
  const h = fixture(), wait = deferred(), entered = deferred(); h.respond(async () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: readHeaders() }));
  h.onOpen(async () => { entered.resolve(); await wait.promise; }); const work = h.api.read(book, entry, file); await entered.promise; h.retire(); wait.resolve();
  await assert.rejects(work); assert.equal(h.disposed, 1);
});
test('unknown remote error text is hidden; documented refusal codes remain actionable', async () => {
  for (const response of [() => Response.json({ error: 'changed' }, { status: 409 }), () => Response.json({ error: 'PRIVATE SERVER SECRET' }, { status: 500 })]) {
    const h = fixture(); h.respond(async () => response());
    await assert.rejects(h.api.upload(captureMaintenanceAttachmentAttempt(intent, new Uint8Array(4))), error =>
      error instanceof Error && !error.message.includes('PRIVATE SERVER SECRET'));
  }
});
test('removal freezes both parent revisions before token lookup', async () => {
  const h = fixture(), wait = deferred(), expected = { bookRevision: 3, entryRevision: 2 }; h.beforeSession(() => wait.promise);
  h.respond(async (_url, init) => { assert.deepEqual(JSON.parse(String(init?.body)), { p_book: book, p_entry: entry, p_attachment: file, p_book_revision: 3, p_revision: 2 });
    return Response.json({ owner_id: owner, book_id: book, entry_id: entry, attachment_id: file, state: 'removed', changed: true, book_revision: 4, entry_revision: 3 }); });
  const work = h.api.remove(book, entry, file, expected); expected.bookRevision = 9; expected.entryRevision = 8; wait.resolve();
  assert.equal((await work).changed, true);
});
test('check is metadata-only and preserves an absent result without uploading replacement bytes', async () => {
  const h = fixture(); h.respond(async () => Response.json({ owner_id: owner, request_id: request, state: 'absent' }));
  assert.deepEqual(await h.api.check(book, entry, request), { state: 'absent', requestId: request });
  assert.equal(h.calls.length, 1); assert.ok(h.calls[0].url.endsWith('/rpc/bike_maintenance_attachment_request')); assert.equal(h.opened.length, 0);
});
test('RPC replies are bounded and an unavailable service is not retried automatically', async () => {
  for (const response of [() => Response.json(null, { status: 503 }), () => new Response(' '.repeat(65537))]) {
    const h = fixture(); h.respond(async () => response()); await assert.rejects(h.api.list(book, entry));
    assert.equal(h.calls.length, 1);
  }
});
test('an Auth service failure keeps the live account request uncertain', async () => {
  const h = fixture(); h.authError(new AuthRetryableFetchError('Synthetic Auth outage', 503));
  await assert.rejects(h.api.list(book, entry), (error: any) => error.code === 'uncertain'); assert.equal(h.calls.length, 0);
});
test('only matching HTTP status and documented SQL provenance produce definitive refusals', async () => {
  for (const [status, code, expected] of [[503, 'P0001', 'uncertain'], [400, '23505', 'uncertain'], [400, 'P0001', 'changed']] as const) {
    const h = fixture(); h.respond(async () => Response.json({ code, message: 'This record changed. Refresh it and try again.' }, { status }));
    await assert.rejects(h.api.list(book, entry), (error: any) => error.code === expected);
  }
  const h = fixture(); h.respond(async () => Response.json({ error: 'changed' }, { status: 503 }));
  const attempt = captureMaintenanceAttachmentAttempt(intent, new Uint8Array(4));
  await assert.rejects(h.api.upload(attempt), (error: any) => error.code === 'uncertain'); assert.equal(attempt.disposed, false);
});
