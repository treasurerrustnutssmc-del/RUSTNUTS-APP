/* global __dirname */
const { Buffer } = require('node:buffer');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const kit = require(path.resolve(__dirname, './maintenanceAttachmentHandler.testkit.ts'));
const sdk = require('@supabase/supabase-js');
const api = require(path.resolve(__dirname, './maintenanceAttachmentsApi.ts'));
const realFetch = global.fetch;
const API = 'https://synthetic.invalid';
const ANON = 'synthetic-anon-key', SERVICE = 'synthetic-service-key';
let handler, h, token = 'fixture.jwt.signature', authStatus = 200, authThrows = false, calls = [], uploadError = false, authErrorCode = '';
let streamed = false, cancelled = false, oversized = false, authFailOnCall = 0, authCalls = 0;
let allowedTokens = new Set([token]), authBarrier = null;
const boundaryProblems = [];
function check(value, label) { if (!value) boundaryProblems.push(label); }
function reset(mime = 'application/pdf') {
  h = kit.harness(mime); authStatus = 200; authThrows = false; calls = []; uploadError = false;
  authErrorCode = '';
  streamed = false; cancelled = false; oversized = false; authFailOnCall = 0; authCalls = 0; boundaryProblems.length = 0;
  allowedTokens = new Set([token]); authBarrier = null;
}
global.fetch = async (input, init) => {
  const req = new Request(input, init), url = new URL(req.url);
  check(url.origin === API, 'unexpected network origin');
  calls.push({ path: url.pathname, method: req.method, authorization: req.headers.get('authorization') });
  const member = url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/rpc/');
  check(member ? allowedTokens.has(req.headers.get('authorization')?.slice(7)) : req.headers.get('authorization') === `Bearer ${SERVICE}`, 'wrong user/service bearer');
  check(req.headers.get('apikey') === (member ? ANON : SERVICE), 'wrong API key');
  if (url.pathname === '/auth/v1/user') {
    authCalls++;
    if (authBarrier && req.headers.get('authorization') === `Bearer ${token}`) {
      const held = authBarrier; authBarrier = null; held.enter(); await held.promise;
    }
    if (authThrows) throw new TypeError('Synthetic offline auth backend');
    const status = authFailOnCall === authCalls ? 503 : authStatus;
    if (status !== 200) return Response.json({ error_code: authErrorCode || (status === 401 ? 'bad_jwt' : 'unexpected_failure'), message: 'Synthetic private auth detail' }, { status });
    return Response.json({ id: kit.OWNER, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-03T00:00:00Z' });
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.split('/').at(-1), result = await h.ports.rpc(name, await req.json());
    return result.error ? Response.json(result.error, { status: result.status ?? 400 }) : Response.json(result.data);
  }
  if (url.pathname === '/rest/v1/bike_maintenance_attachments') {
    check(url.searchParams.get('owner_id') === `eq.${kit.OWNER}`, 'manifest not owner filtered');
    const request = url.searchParams.get('request_id'), attachment = url.searchParams.get('id');
    check((request === `eq.${kit.REQUEST}` && !attachment) || (attachment === `eq.${kit.ATTACHMENT}` && !request), 'manifest missing exact request/file filter');
    check(url.searchParams.get('select')?.includes('intent_fingerprint'), 'manifest selection missing contract fields');
    return Response.json(h.state.row ? [structuredClone(h.state.row)] : []);
  }
  const prefix = '/storage/v1/object/maintenance-attachments/';
  if (url.pathname.startsWith(prefix)) {
    const file = decodeURIComponent(url.pathname.slice(prefix.length));
    check(file === kit.ATTACHMENT + (h.intent.content_type === 'image/jpeg' ? '.jpg' : '.pdf'), 'nonopaque or wrong Storage path');
    if (req.method === 'POST') {
      check(req.headers.get('x-upsert') === 'false', 'Storage mutation is not immutable');
      check(req.headers.get('cache-control') === 'max-age=0', 'Storage cache policy drift');
      check(req.headers.get('content-type') === h.intent.content_type, 'Storage MIME drift');
      const bytes = new Uint8Array(await req.arrayBuffer());
      check(Buffer.from(bytes).equals(Buffer.from(h.bytes)), 'SDK changed raw body bytes');
      const metadata = JSON.parse(Buffer.from(req.headers.get('x-metadata'), 'base64').toString('utf8'));
      check(JSON.stringify(Object.keys(metadata).sort()) === JSON.stringify(['attachment_id','request_id','owner_id','sha256','intent_fingerprint'].sort()), 'wrong metadata keys');
      await h.ports.upload(file, bytes, h.intent.content_type, metadata);
      if (uploadError) return Response.json({ statusCode: '409', message: 'Synthetic exists' }, { status: 409 });
      return Response.json({ Id: kit.ATTACHMENT, Key: `maintenance-attachments/${file}` });
    }
    check(req.method === 'GET', 'unexpected privileged Storage operation');
    check(req.cache === 'no-store', 'Storage download cache must be no-store');
    const object = h.state.objects.get(file);
    if (!object) return Response.json({ statusCode: '404', message: 'Synthetic missing' }, { status: 404 });
    const bytes = oversized ? new Uint8Array(h.bytes.length + 1) : object.bytes;
    const stream = new ReadableStream({ start(controller) { streamed = true; controller.enqueue(bytes); if (!oversized) controller.close(); }, cancel() { cancelled = true; } });
    const response = new Response(stream, { headers: { 'content-type': object.contentType } });
    response.blob = async () => { throw Error('SDK unexpectedly buffered a Blob before bounded handler'); };
    response.arrayBuffer = async () => { throw Error('SDK unexpectedly buffered an ArrayBuffer'); };
    return response;
  }
  throw Error(`Unexpected synthetic SDK request ${url.pathname}`);
};
global.Deno = { env: { get(name) { return { SUPABASE_URL: API, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE }[name]; } }, serve(fn) { handler = fn; } };
const oldLoad = Module._load;
Module._load = function (name, ...args) { return name === 'npm:@supabase/supabase-js@2.118.0' ? sdk : oldLoad.call(this, name, ...args); };
require(path.resolve(__dirname, '../../supabase/functions/maintenance-attachment/index.ts'));
Module._load = oldLoad;

test.before(() => {
  // The real Edge entrypoint shares the synthetic RPC clock in this child process.
  test.mock.method(Date, 'now', () => h?.state.now ?? kit.NOW);
});

for (const mime of ['application/pdf', 'image/jpeg']) test(`actual SDK ${mime} upload pins credentials, opaque filters and immutable raw bytes`, async () => {
  reset(mime);
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.equal(api.maintenanceAttachmentUploadResultFromJson(await response.json(), { ownerId: kit.OWNER, bookId: kit.BOOK, entryId: kit.ENTRY }, api.maintenanceAttachmentIntentFromJson(h.intent)).state, 'saved');
  assert.deepEqual(boundaryProblems, []); assert.equal(h.state.finalizations, 1); assert.equal(h.state.uploads, 1);
  assert.equal(calls.at(-1).path, '/rest/v1/rpc/finalize_bike_maintenance_attachment');
});

test('actual SDK pending intent saves one millisecond before expiry', async () => {
  reset();
  h.reserve();
  h.state.now = Date.parse(h.state.row.expires_at) - 1;
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).state, 'saved');
  assert.equal(h.state.uploads, 1);
  assert.equal(h.state.finalizations, 1);
  assert.deepEqual(boundaryProblems, []);
});

test('actual SDK pending intent refuses upload at expiry', async () => {
  reset();
  h.reserve();
  const deadline = Date.parse(h.state.row.expires_at);
  h.state.now = deadline - 1;
  const rpc = h.ports.rpc;
  h.ports.rpc = async (name, args) => {
    const result = await rpc(name, args);
    // The database observes a pending intent just before the deadline. The Edge receives it at expiry.
    if (name === 'bike_maintenance_attachment_request') h.state.now = deadline;
    return result;
  };
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'changed' });
  assert.equal(calls.at(-1).path, '/rest/v1/rpc/bike_maintenance_attachment_request');
  assert.equal(h.state.request, 'pending');
  assert.equal(h.state.uploads, 0);
  assert.equal(h.state.finalizations, 0);
  assert.deepEqual(boundaryProblems, []);
});

test('actual SDK ambiguous upload obtains a stream and proves exact bytes before finalize', async () => {
  reset(); uploadError = true;
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); assert.ok(streamed); assert.deepEqual(boundaryProblems, []);
});

test('actual SDK saved read streams no-store bytes and ends with the pinned read RPC', async () => {
  reset(); assert.equal((await handler(kit.uploadRequest(h.intent, h.bytes))).status, 200);
  calls = []; const response = await handler(kit.readRequest());
  assert.equal(response.status, 200, response.status === 200 ? '' : JSON.stringify(await response.clone().json()));
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), h.bytes); assert.ok(streamed);
  assert.equal(calls.at(-1).path, '/rest/v1/rpc/bike_maintenance_attachment');
  assert.equal(response.headers.get('cache-control'), 'no-store'); assert.deepEqual(boundaryProblems, []);
});

test('actual SDK oversized read cancels stream before output', async () => {
  reset(); assert.equal((await handler(kit.uploadRequest(h.intent, h.bytes))).status, 200);
  oversized = true; const response = await handler(kit.readRequest());
  assert.equal(response.status, 404); assert.deepEqual(await response.json(), { error: 'unavailable' }); assert.ok(cancelled); assert.deepEqual(boundaryProblems, []);
});

for (const scenario of ['503', 'network']) test(`actual SDK auth ${scenario} remains uncertain without dispatch`, async () => {
  reset(); if (scenario === '503') authStatus = 503; else authThrows = true;
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.deepEqual(await response.json(), { error: 'uncertain' }); assert.equal(response.status, 503);
  assert.ok(calls.every(call => call.path === '/auth/v1/user')); assert.deepEqual(boundaryProblems, []);
});

test('actual SDK explicit invalid JWT refuses current account without dispatch', async () => {
  reset(); authStatus = 401;
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.deepEqual(await response.json(), { error: 'account_changed' }); assert.equal(response.status, 401);
  assert.ok(calls.every(call => call.path === '/auth/v1/user')); assert.deepEqual(boundaryProblems, []);
});

test('actual SDK definitive session_not_found remains account_changed after SDK normalization', async () => {
  reset(); authStatus = 401; authErrorCode = 'session_not_found';
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.deepEqual(await response.json(), { error: 'account_changed' }); assert.equal(response.status, 401);
  assert.ok(calls.every(call => call.path === '/auth/v1/user')); assert.deepEqual(boundaryProblems, []);
});

test('auth outage after immutable upload preserves one pending request for exact retry', async () => {
  reset(); authFailOnCall = 7;
  const response = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.deepEqual(await response.json(), { error: 'uncertain' }); assert.equal(response.status, 503);
  assert.equal(h.state.uploads, 1); assert.equal(h.state.request, 'pending'); assert.equal(h.state.finalizations, 0);
  authFailOnCall = 0;
  const retry = await handler(kit.uploadRequest(h.intent, h.bytes));
  assert.equal(retry.status, 200); assert.equal(h.state.objects.size, 1); assert.equal(h.state.finalizations, 1);
  assert.equal(h.state.bookRevision, 2); assert.equal(h.state.entryRevision, 2); assert.deepEqual(boundaryProblems, []);
});

test('concurrent same-owner requests retain their initiating token across a real auth await', async () => {
  reset(); const secondToken = 'fixture.second.signature'; allowedTokens.add(secondToken);
  let release, enter;
  const held = new Promise(r => { release = r; }), entered = new Promise(r => { enter = r; });
  authBarrier = { promise: held, enter };
  const first = handler(kit.uploadRequest(h.intent, h.bytes)); await entered;
  const second = await handler(kit.uploadRequest(h.intent, h.bytes, { authorization: `Bearer ${secondToken}` }));
  assert.equal(second.status, 200); release(); assert.equal((await first).status, 200);
  const reserves = calls.filter(call => call.path.endsWith('/reserve_bike_maintenance_attachment'));
  assert.deepEqual(reserves.map(call => call.authorization), [`Bearer ${secondToken}`, `Bearer ${token}`]);
  assert.equal(h.state.uploads, 1); assert.equal(h.state.finalizations, 1); assert.deepEqual(boundaryProblems, []);
});

test.after(() => {
  test.mock.restoreAll();
  global.fetch = realFetch;
  delete global.Deno;
});
