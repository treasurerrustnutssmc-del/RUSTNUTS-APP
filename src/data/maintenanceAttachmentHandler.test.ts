import assert from 'node:assert/strict';
import test from 'node:test';
import { maintenanceAttachmentHandler as handle } from '../../supabase/functions/maintenance-attachment/handler';
import { MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES as MAX_BYTES } from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import { maintenanceAttachmentIntentFromJson, maintenanceAttachmentReadFromJson, maintenanceAttachmentUploadResultFromJson } from './maintenanceAttachmentsApi';
import { ATTACHMENT, BOOK, ENTRY, OWNER, OTHER, REQUEST, fingerprint, fixture, harness, hash, readRequest, uploadRequest } from './maintenanceAttachmentHandler.testkit';

const scope = { ownerId: OWNER, bookId: BOOK, entryId: ENTRY };
async function failure(response: Response, code: string, status?: number) {
  if (status !== undefined) assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { error: code });
  assert.equal(response.headers.get('cache-control'), 'no-store');
}

for (const mime of ['image/jpeg', 'application/pdf'] as const) {
  test(`uploads actual canonical ${mime} with pinned owner, exact metadata and public-only result`, async () => {
    const h = harness(mime);
    const response = await handle(uploadRequest(h.intent, h.bytes), h.ports);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    const parsed = maintenanceAttachmentUploadResultFromJson(body, scope, maintenanceAttachmentIntentFromJson(h.intent));
    assert.equal(parsed.state, 'saved');
    assert.equal(h.state.uploads, 1); assert.equal(h.state.finalizations, 1);
    const object = h.state.objects.get(String(h.state.row!.object_path))!;
    assert.deepEqual(object.bytes, h.bytes);
    assert.equal(object.contentType, mime);
    assert.deepEqual(object.metadata, { attachment_id: ATTACHMENT, request_id: REQUEST, owner_id: OWNER, sha256: hash(h.bytes), intent_fingerprint: fingerprint(h.intent) });
    assert.equal('object_path' in body, false); assert.equal('intent_fingerprint' in body, false);
  });
}

test('rejects a JPEG tuple captured before metadata stripping, instead of changing the frozen digest', async () => {
  const h = harness('image/jpeg'), original = fixture('receipt-baseline.jpg');
  await failure(await handle(uploadRequest({ ...h.intent, byte_size: original.length, sha256: hash(original) }, original), h.ports), 'invalid', 400);
  assert.equal(h.state.uploads, 0); assert.equal(h.state.request, 'absent');
});

test('bounds actual streamed upload bytes and cancels an oversized body despite false content-length', async () => {
  const h = harness(); let cancelled = false, pulls = 0;
  const body = new ReadableStream<Uint8Array>({ pull(controller) { pulls++; controller.enqueue(new Uint8Array(1024 * 1024)); }, cancel() { cancelled = true; } });
  const request = new Request('https://fixture.invalid/maintenance-attachment?action=upload', { method: 'POST', headers: {
    authorization: 'Bearer fixture.jwt.signature', 'content-type': 'application/pdf', 'content-length': '1', 'x-maintenance-attachment': encodeURIComponent(JSON.stringify(h.intent)),
  }, body, duplex: 'half' } as RequestInit);
  await failure(await handle(request, h.ports), 'invalid', 400);
  assert.equal(cancelled, true); assert.ok(pulls <= 12); assert.equal(h.state.uploads, 0); assert.equal(h.state.request, 'absent');
});

test('refuses missing, oversized, malformed or non-exact upload metadata and mismatched MIME', async () => {
  for (const header of ['', 'x'.repeat(4097), '%ZZ', '{}', encodeURIComponent(JSON.stringify({ ...harness().intent, owner_id: OTHER })),
    encodeURIComponent(JSON.stringify({ ...harness().intent, name: '../private.pdf' })), encodeURIComponent(JSON.stringify({ ...harness().intent, request_id: 'bad' }))]) {
    const h = harness();
    await failure(await handle(uploadRequest(h.intent, h.bytes, { 'x-maintenance-attachment': header }), h.ports), 'invalid', 400);
    assert.equal(h.state.uploads, 0); assert.equal(h.state.request, 'absent');
  }
  const h = harness();
  await failure(await handle(uploadRequest(h.intent, h.bytes, { 'content-type': 'application/pdf; charset=utf-8' }), h.ports), 'invalid', 400);
  await failure(await handle(uploadRequest({ ...h.intent, byte_size: h.bytes.length + 1 }, h.bytes), h.ports), 'invalid', 400);
  await failure(await handle(uploadRequest({ ...h.intent, sha256: '0'.repeat(64) }, h.bytes), h.ports), 'invalid', 400);
  await failure(await handle(uploadRequest(h.intent, new Uint8Array([1, 2, 3])), h.ports), 'invalid', 400);
});

test('rejects missing/invalid authentication and replacement owners before reservation', async () => {
  const h = harness();
  await failure(await handle(uploadRequest(h.intent, h.bytes, { authorization: '' }), h.ports), 'account_changed', 401);
  h.state.user = null;
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'account_changed', 401);
  h.state.user = OWNER; h.ports.digest = async bytes => { h.state.user = OTHER; return hash(bytes); };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'account_changed', 401);
  assert.equal(h.state.request, 'absent'); assert.equal(h.state.uploads, 0);
});

test('OPTIONS exposes only the metadata header and rejects unsupported methods/actions', async () => {
  const h = harness();
  const options = await handle(new Request('https://fixture.invalid/maintenance-attachment', { method: 'OPTIONS' }), h.ports);
  assert.equal(options.status, 204);
  assert.ok(options.headers.get('access-control-allow-headers')!.includes('x-maintenance-attachment'));
  assert.ok(options.headers.get('access-control-expose-headers')!.includes('x-maintenance-attachment'));
  assert.deepEqual(h.state.events, []);
  await failure(await handle(new Request('https://fixture.invalid/?action=upload'), h.ports), 'invalid', 405);
  await failure(await handle(new Request('https://fixture.invalid/?action=delete', { method: 'POST' }), h.ports), 'invalid', 400);
});

test('exact saved retry returns the original result while changed identity under the request is rejected', async () => {
  const h = harness();
  const first = await handle(uploadRequest(h.intent, h.bytes), h.ports);
  assert.equal(first.status, 200); const result = await first.json();
  const retry = await handle(uploadRequest(h.intent, h.bytes), h.ports);
  assert.equal(retry.status, 200); assert.deepEqual(await retry.json(), result);
  await failure(await handle(uploadRequest({ ...h.intent, name: 'Changed.pdf' }, h.bytes), h.ports), 'retry_conflict', 409);
  assert.equal(h.state.uploads, 1); assert.equal(h.state.bookRevision, 2); assert.equal(h.state.entryRevision, 2);
});

for (const ambiguous of ['409', 'lost'] as const) {
  test(`an ambiguous ${ambiguous} upload is reconciled only by actual identical bytes`, async () => {
    const h = harness(); const upload = h.ports.upload;
    h.ports.upload = async (...args) => { await upload(...args); if (ambiguous === 'lost') throw new Error('private network detail'); return { error: { statusCode: '409' } }; };
    const response = await handle(uploadRequest(h.intent, h.bytes), h.ports);
    assert.equal(response.status, 200); assert.equal(h.state.request, 'saved'); assert.equal(h.state.downloads, 1);
  });
}

test('a conflicting object with forged matching metadata is not accepted on 409', async () => {
  const h = harness(); const upload = h.ports.upload;
  h.ports.upload = async (...args) => { await upload(...args); h.state.objects.get(args[0])!.bytes[0] ^= 255; return { error: { statusCode: '409' } }; };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'retry_conflict', 409);
  assert.equal(h.state.finalizations, 0); assert.equal(h.state.request, 'pending');
});

test('identical ambiguous bytes still require authoritative SQL Storage metadata validation', async () => {
  const h = harness(); const upload = h.ports.upload;
  h.ports.upload = async (...args) => { await upload(...args); h.state.objects.get(args[0])!.metadata.owner_id = OTHER; return { error: { statusCode: '409' } }; };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'unavailable', 404);
  assert.equal(h.state.request, 'pending'); assert.equal(h.state.bookRevision, 1);
});

test('a concurrent exact upload can finalize while the fresh manifest is being fetched', async () => {
  const h = harness(); const manifest = h.ports.manifest; let reads = 0;
  h.ports.manifest = async query => {
    if (++reads === 2) await h.ports.rpc('finalize_bike_maintenance_attachment', { p_request: REQUEST });
    return manifest(query);
  };
  const response = await handle(uploadRequest(h.intent, h.bytes), h.ports);
  assert.equal(response.status, 200); assert.equal((await response.json()).state, 'saved');
  assert.equal(h.state.bookRevision, 2); assert.equal(h.state.finalizations, 1);
});

test('an aborted upload cancels the bounded request reader before reservation', async () => {
  const h = harness(), abort = new AbortController(); let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(h.bytes.subarray(0, 10)); }, cancel() { cancelled = true; } });
  const request = new Request('https://fixture.invalid/maintenance-attachment?action=upload', { method: 'POST', signal: abort.signal,
    headers: { authorization: 'Bearer fixture.jwt.signature', 'content-type': h.intent.content_type, 'x-maintenance-attachment': encodeURIComponent(JSON.stringify(h.intent)) }, body: stream, duplex: 'half' } as RequestInit);
  const pending = handle(request, h.ports);
  setTimeout(() => abort.abort(), 0);
  await failure(await pending, 'uncertain', 503);
  assert.equal(cancelled, true); assert.equal(h.state.request, 'absent');
});

test('failed upload with absent object stays uncertain and the same request can resume', async () => {
  const h = harness(); const upload = h.ports.upload;
  h.ports.upload = async () => { throw new Error('private backend failure'); };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
  assert.equal(h.state.request, 'pending'); assert.equal(h.state.finalizations, 0);
  h.ports.upload = upload;
  assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
  assert.equal(h.state.bookRevision, 2);
});

test('ambiguous upload reconciliation bounds actual download bytes before finalization', async () => {
  const h = harness(); let cancelled = false;
  h.ports.upload = async () => ({ error: { statusCode: '409' } });
  h.ports.download = async () => ({ data: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(MAX_BYTES + 1)); }, cancel() { cancelled = true; } }), error: null });
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'retry_conflict', 409);
  assert.equal(cancelled, true); assert.equal(h.state.finalizations, 0);
});

for (const change of ['revision', 'entry', 'archive', 'expiry'] as const) {
  test(`${change} change while the pending manifest is read prevents Storage upload`, async () => {
    const h = harness(); const manifest = h.ports.manifest;
    h.ports.manifest = async query => {
      const value = await manifest(query);
      if (change === 'revision') h.state.entryRevision++;
      if (change === 'entry') h.state.available = false;
      if (change === 'archive') h.state.archived = true;
      if (change === 'expiry') h.state.now += 2 * 86400000;
      return value;
    };
    const response = await handle(uploadRequest(h.intent, h.bytes), h.ports);
    assert.equal(response.status, 200); assert.equal((await response.json()).state, 'removed');
    assert.equal(h.state.uploads, 0); assert.equal(h.state.finalizations, 0);
  });
}

for (const change of ['revision', 'entry', 'account', 'owner'] as const) {
  test(`${change} change during Storage upload cannot publish afterward`, async () => {
    const h = harness(); const upload = h.ports.upload;
    h.ports.upload = async (...args) => {
      if (change === 'revision') h.state.entryRevision++;
      if (change === 'entry') { h.state.available = false; h.remove(); }
      if (change === 'account') { h.state.account = false; h.state.user = null; h.remove(); }
      if (change === 'owner') h.state.user = OTHER;
      return upload(...args);
    };
    const response = await handle(uploadRequest(h.intent, h.bytes), h.ports);
    if (change === 'owner' || change === 'account') await failure(response, 'account_changed', 401);
    else { assert.equal(response.status, 200); assert.equal((await response.json()).state, 'removed'); }
    assert.notEqual(h.state.request, 'saved'); assert.equal(h.state.finalizations, 0);
    assert.equal(h.state.objects.size, 1); // SQL purge/reconciliation owns this late object; Edge never guesses deletion.
  });
}

test('lost reserve/finalize replies do not create replacement identity or repeat a completed revision', async () => {
  for (const lost of ['reserve_bike_maintenance_attachment', 'finalize_bike_maintenance_attachment']) {
    const h = harness(); const rpc = h.ports.rpc; let failed = false;
    h.ports.rpc = async (name, args) => { const result = await rpc(name, args); if (name === lost && !failed) { failed = true; throw new Error('response lost'); } return result; };
    await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
    assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
    assert.equal(h.state.objects.size, 1); assert.equal(h.state.bookRevision, 2); assert.equal(h.state.uploads, 1);
  }
});

test('strict pending DTOs and exact manifest identity reject drift before privileged storage', async () => {
  for (const field of ['owner_id', 'object_path', 'sha256', 'intent_fingerprint', 'request_id', 'book_revision']) {
    const h = harness(); const manifest = h.ports.manifest;
    h.ports.manifest = async query => { const result = await manifest(query); if (result.data) (result.data as Record<string, unknown>)[field] = field === 'book_revision' ? 9 : 'different'; return result; };
    await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
    assert.equal(h.state.uploads, 0);
  }
  const h = harness(); const rpc = h.ports.rpc;
  h.ports.rpc = async (name, args) => { const result = await rpc(name, args); if (name === 'reserve_bike_maintenance_attachment') (result.data as Record<string, unknown>).owner_id = OTHER; return result; };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
  assert.equal(h.state.uploads, 0);
});

test('absence after an ambiguous mutation is uncertain, never a new reservation or success', async () => {
  const h = harness(); const upload = h.ports.upload;
  h.ports.upload = async (...args) => { await upload(...args); h.state.request = 'absent'; h.state.row = null; throw new Error('lost'); };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
  assert.equal(h.state.uploads, 1); assert.equal(h.state.finalizations, 0);
});

test('read returns bounded bytes and a strict encoded DTO only after before/after owner checks', async () => {
  const h = harness(); assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
  h.state.events = []; h.state.archived = true; h.state.approved = false;
  const response = await handle(readRequest(), h.ports);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-length'), String(h.bytes.length));
  const dto = JSON.parse(decodeURIComponent(response.headers.get('x-maintenance-attachment')!));
  assert.equal(maintenanceAttachmentReadFromJson(dto, scope, ATTACHMENT).id, ATTACHMENT);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), h.bytes);
  assert.equal(JSON.stringify(dto).includes('object_path'), false);
  const before = h.state.events.indexOf('bike_maintenance_attachment'), download = h.state.events.indexOf('download'), after = h.state.events.lastIndexOf('bike_maintenance_attachment');
  assert.ok(before < download && after > download);
  // The final owner/parent read must follow all other awaited network checks.
  assert.equal(h.state.events.at(-1), 'bike_maintenance_attachment');
});

test('saved result dates obey the app DTO contract, including rejection of year zero', async () => {
  const h = harness(); const rpc = h.ports.rpc;
  h.ports.rpc = async (name, args) => {
    const result = await rpc(name, args);
    if (name === 'finalize_bike_maintenance_attachment' && result.data) {
      (result.data as { attachment: { created_at: string } }).attachment.created_at = '0000-01-01T00:00:00Z';
    }
    return result;
  };
  await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
});

test('read matches PostgREST timestamp offsets to the SQL public DTO without losing microseconds', async () => {
  const h = harness(); assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
  h.state.row!.published_at = '2026-12-03T12:00:01.123456+00:00';
  const rpc = h.ports.rpc;
  h.ports.rpc = async (name, args) => {
    const result = await rpc(name, args);
    if (name === 'bike_maintenance_attachment' && result.data) {
      (result.data as { attachment: { created_at: string } }).attachment.created_at = '2026-12-03T12:00:01.123456Z';
    }
    return result;
  };
  assert.equal((await handle(readRequest(), h.ports)).status, 200);
  h.state.row!.published_at = '2026-12-03T12:00:01.123457+00:00';
  await failure(await handle(readRequest(), h.ports), 'unavailable', 404);
});

for (const change of ['entry', 'account', 'owner', 'manifest'] as const) {
  test(`read discards bytes after ${change} changes during download`, async () => {
    const h = harness(); assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
    const download = h.ports.download;
    h.ports.download = async path => {
      const result = await download(path);
      if (change === 'entry') { h.state.available = false; h.remove(); }
      if (change === 'account') { h.state.account = false; h.state.user = null; h.remove(); }
      if (change === 'owner') h.state.user = OTHER;
      if (change === 'manifest') h.state.row!.sha256 = 'f'.repeat(64);
      return result;
    };
    await failure(await handle(readRequest(), h.ports), change === 'account' || change === 'owner' ? 'account_changed' : 'unavailable');
  });
}

test('read rejects tampered and oversized stored bytes and never exposes a storage path', async () => {
  const h = harness(); assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
  const object = h.state.objects.get(String(h.state.row!.object_path))!; object.bytes[0] ^= 255;
  await failure(await handle(readRequest(), h.ports), 'unavailable', 404);
  let cancelled = false;
  h.ports.download = async () => ({ data: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(MAX_BYTES + 1)); }, cancel() { cancelled = true; } }), error: null });
  await failure(await handle(readRequest(), h.ports), 'unavailable', 404); assert.equal(cancelled, true);
});

test('read body is bounded and exact, with no chosen owner or object path', async () => {
  const h = harness();
  for (const body of [ { book_id: BOOK, entry_id: ENTRY, attachment_id: ATTACHMENT, owner_id: OWNER }, { book_id: BOOK, entry_id: ENTRY, attachment_id: '../private' },
    { book_id: BOOK, entry_id: ENTRY, attachment_id: ATTACHMENT, object_path: 'x'.repeat(5000) } ]) {
    await failure(await handle(readRequest(body), h.ports), 'invalid', 400);
  }
  assert.equal(h.state.downloads, 0);
});

test('only recognized SQL errors become fixed public codes; arbitrary backend details stay private', async () => {
  for (const [message, code] of [
    ['This service entry already has three receipts or pending uploads.', 'capacity'],
    ['This record changed. Refresh it and try again.', 'changed'],
    ['Only approved owners can add or change service history.', 'changed'],
    ['This service history is unavailable.', 'unavailable'],
    ['private owner name/path/debug trace', 'uncertain'],
  ]) {
    const h = harness(); h.ports.rpc = async () => ({ data: null, error: { message, code: 'P0001' }, status: 400 });
    await failure(await handle(uploadRequest(h.intent, h.bytes), h.ports), code);
  }
});

for (const action of ['upload', 'read'] as const) test(`${action} stays uncertain when stored bytes fail mid-stream`, async () => {
  const h = harness();
  if (action === 'read') assert.equal((await handle(uploadRequest(h.intent, h.bytes), h.ports)).status, 200);
  else {
    const upload = h.ports.upload;
    h.ports.upload = async (...args) => { await upload(...args); return { error: { statusCode: '409' } }; };
  }
  h.ports.download = async () => ({ error: null, data: new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(h.bytes.subarray(0, 10)); },
    pull(controller) { controller.error(new Error('Interrupted Storage response')); },
  }) });
  await failure(await handle(action === 'read' ? readRequest() : uploadRequest(h.intent, h.bytes), h.ports), 'uncertain', 503);
  assert.equal(h.state.request, action === 'read' ? 'saved' : 'pending');
  assert.equal(h.state.finalizations, action === 'read' ? 1 : 0);
});
