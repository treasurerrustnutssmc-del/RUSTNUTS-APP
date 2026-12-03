import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createGalleryAuthority } from '../../domain/gallerySubmission';
import { advanceGalleryBatchRecord, createGalleryBatchRecord, createGalleryUploadNamespace, createGalleryUploadPlan, galleryUploadLocalName, type GalleryUploadFilesPort } from '../../domain/galleryUploadJournal';
import { galleryTransport } from './galleryTransport';
import { createGalleryUploadStage } from './galleryUploadStage';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const digest = async (bytes: ArrayBuffer) => createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
const textDigest = async (value: string) => createHash('sha256').update(value).digest('hex');
const namespace = createGalleryUploadNamespace('https://synthetic.invalid', id(1));
const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
const sha256 = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
function plan() {
  return createGalleryUploadPlan({ namespace, batchId: id(2), draftId: id(3), requestId: id(4), createdAt: '2026-12-03T00:00:00.000Z',
    rideId: null, caption: 'Original', websiteOk: false, consent: false, requireRecentAlbum: false,
    files: [{ id: id(5), label: 'Photo', kind: 'photo', poster: null, main: { basename: galleryUploadLocalName(id(5), 'main', 'image/jpeg'),
      bytes: 4, sha256, mimeType: 'image/jpeg', width: 2, height: 2, durationMs: null } }] });
}
function fixture() {
  const authority = createGalleryAuthority(); authority.update(namespace.ownerId, true, 'live');
  const objects = new Map<string, { bytes: ArrayBuffer; mime: string; metadata: Record<string, unknown> }>();
  const calls: { path: string; method: string; headers: Headers }[] = [];
  let losePut = false, infoStatus = 0, failRead = false, missingFile = false, oversizedRead = false;
  let afterRead = () => {}, afterInfo = () => {}; let cancelled = 0;
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input)), method = init?.method ?? 'GET', headers = new Headers(init?.headers);
    calls.push({ path: url.pathname, method, headers });
    assert.equal(headers.get('authorization'), 'Bearer initiating-token');
    const path = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\/object\/(?:info\/)?chat-media\/?/, ''));
    if (url.pathname.includes('/object/info/')) {
      if (infoStatus) return json({ statusCode: String(infoStatus), error: 'denied', message: 'Cannot inspect' }, infoStatus);
      const object = objects.get(path); afterInfo();
      return object ? json({ id: id(6), name: path, bucket_id: 'chat-media', size: object.bytes.byteLength, content_type: object.mime, metadata: object.metadata })
        : json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 404);
    }
    if (method === 'POST') {
      assert.equal(headers.get('x-upsert'), 'false');
      if (objects.has(path)) return json({ statusCode: '409', error: 'duplicate', message: 'Already exists' }, 409);
      objects.set(path, { bytes: (init!.body as ArrayBuffer).slice(0), mime: headers.get('content-type')!,
        metadata: JSON.parse(Buffer.from(headers.get('x-metadata')!, 'base64').toString('utf8')) });
      if (losePut) throw new Error('Lost PUT reply');
      return json({ Id: id(6), Key: `chat-media/${path}` });
    }
    if (method === 'DELETE') {
      const paths = JSON.parse(String(init!.body)).prefixes as string[];
      const removed = paths.filter(p => objects.delete(p)).map(name => ({ name })); return json(removed);
    }
    const object = objects.get(path);
    if (!object) return json({ statusCode: '404', error: 'not_found', message: 'Gone' }, 404);
    if (failRead) throw new Error('Cannot read');
    let sent = false;
    return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
      if (sent) { if (!oversizedRead) controller.close(); return; } sent = true;
      controller.enqueue(oversizedRead ? new Uint8Array(5) : new Uint8Array(object.bytes)); afterRead();
    }, cancel() { cancelled++; } }), { headers: { 'content-type': object.mime } });
  };
  const files = { read: async () => { if (missingFile) throw new Error('Saved file is missing'); return bytes.slice(0); } } as unknown as GalleryUploadFilesPort;
  const adapter = createGalleryUploadStage({ namespace, files, digest,
    client: async guard => { guard(); return galleryTransport(namespace.project, 'sb_publishable_synthetic', 'initiating-token', guard, fetcher); } });
  const value = plan(); const object = value.objects[0];
  const setRemote = (body = bytes, metadata: Record<string, unknown> = {}) => objects.set(object.remotePath, { bytes: body, mime: 'image/jpeg', metadata });
  return { adapter, value, object, calls, objects, setRemote, guard: () => authority.capture(namespace.ownerId),
    loseReply: () => { losePut = true; }, deny: (status: number) => { infoStatus = status; }, failRead: () => { failRead = true; },
    missingFile: () => { missingFile = true; }, oversizedRead: () => { oversizedRead = true; }, cancelled: () => cancelled,
    afterInfo: (fn: () => void) => { afterInfo = fn; }, afterRead: (fn: () => void) => { afterRead = fn; },
    retire: () => { authority.update(null, false, 'live'); authority.update(namespace.ownerId, true, 'live'); } };
}

test('exact plan path, bytes, MIME, metadata and upsert false are used through the actual SDK', async () => {
  const f = fixture(); assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'present');
  const stored = f.objects.get(f.object.remotePath)!;
  assert.deepEqual(stored.bytes, bytes); assert.equal(stored.mime, 'image/jpeg');
  assert.deepEqual(stored.metadata, { batchId: id(2), fileId: id(5), role: 'main', sha256 });
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
});

test('lost PUT reply is reconciled by exact body hash and never by a replacement name', async () => {
  const f = fixture(); f.loseReply();
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'present');
  assert.equal(f.objects.size, 1); assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
  assert.ok(f.calls.some(c => c.method === 'GET' && !c.path.includes('/info/')));
});

test('a matching remote object recovers without reading a missing local body', async () => {
  const f = fixture(); f.setRemote(); f.missingFile();
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'present');
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
});

test('matching size and metadata cannot approve different remote bytes', async () => {
  const f = fixture(); f.setRemote(new Uint8Array([9, 9, 9, 9]).buffer, { sha256 });
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'conflict');
  assert.equal(f.calls.filter(c => ['POST', 'DELETE'].includes(c.method)).length, 0);
});

test('conflicting object metadata stops before downloading or replacing its contents', async () => {
  const f = fixture(); f.setRemote(bytes, { batchId: id(99) });
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'conflict');
  assert.equal(f.calls.length, 1);
});

test('permission and network ambiguity pause without upload, rename or cleanup', async () => {
  for (const status of [401, 403, 500]) {
    const f = fixture(); f.deny(status);
    assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'paused');
    assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0);
  }
  const f = fixture(); f.setRemote(); f.failRead();
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'paused');
});

test('remote read is bounded to the prepared length even when the info result is false', async () => {
  const f = fixture(); f.setRemote(); f.oversizedRead();
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'conflict');
  assert.equal(f.cancelled(), 1);
});

test('a forged plan or object cannot dispatch any request', async () => {
  const f = fixture();
  await assert.rejects(f.adapter.ensureObject(f.value, { ...f.object, body: { ...f.object.body, sha256: 'a'.repeat(64) } }, f.guard()));
  await assert.rejects(f.adapter.ensureObject({ ...f.value, namespace: { ...namespace, ownerId: id(90) } }, f.object, f.guard()));
  assert.equal(f.calls.length, 0);
});

test('same-owner sign-out/sign-in during inspection cannot dispatch a later download or PUT', async () => {
  const f = fixture(); f.setRemote(); f.afterInfo(f.retire);
  await assert.rejects(f.adapter.ensureObject(f.value, f.object, f.guard()), /account or access changed/);
  assert.equal(f.calls.length, 1);
});

test('same-owner identity retirement while reading cancels the stream and cannot return present', async () => {
  const f = fixture(); f.setRemote(); f.afterRead(f.retire);
  await assert.rejects(f.adapter.ensureObject(f.value, f.object, f.guard()), /account or access changed/);
});

test('missing prepared bytes cannot be replaced under the frozen name', async () => {
  const f = fixture(); f.missingFile();
  assert.equal((await f.adapter.ensureObject(f.value, f.object, f.guard())).kind, 'paused');
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
});

test('cleanup cannot remove an undiscarded or possibly published batch', async () => {
  const f = fixture(); let record = await createGalleryBatchRecord(f.value, textDigest);
  await assert.rejects(f.adapter.cleanupDiscarded(record, f.guard()));
  record = await advanceGalleryBatchRecord(record, { kind: 'object-started', path: f.object.remotePath }, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'object-present', path: f.object.remotePath }, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'dispatch' }, textDigest);
  await assert.rejects(f.adapter.cleanupDiscarded({ ...record, progress: { ...record.progress, discarded: true } }, f.guard()));
  assert.equal(f.calls.length, 0);
});

test('discard keeps a cleanup descriptor for ambiguous absence instead of assuming a late PUT cannot arrive', async () => {
  const f = fixture(); let record = await createGalleryBatchRecord(f.value, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'object-started', path: f.object.remotePath }, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'discard' }, textDigest);
  assert.equal((await f.adapter.cleanupDiscarded(record, f.guard())).kind, 'pending');
  f.setRemote(); assert.equal((await f.adapter.cleanupDiscarded(record, f.guard())).kind, 'complete');
  assert.equal(f.objects.size, 0);
});

test('discard refuses to delete a conflicting body at an owned path', async () => {
  const f = fixture(); f.setRemote(new Uint8Array([8, 8, 8, 8]).buffer);
  let record = await createGalleryBatchRecord(f.value, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'object-started', path: f.object.remotePath }, textDigest);
  record = await advanceGalleryBatchRecord(record, { kind: 'discard' }, textDigest);
  assert.equal((await f.adapter.cleanupDiscarded(record, f.guard())).kind, 'pending');
  assert.equal(f.calls.filter(c => c.method === 'DELETE').length, 0);
});
