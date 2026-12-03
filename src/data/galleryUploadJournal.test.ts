import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';
import { createGalleryUploadNamespace, createGalleryUploadPlan, galleryUploadNamespaceKey } from '../domain/galleryUploadJournal';
import { createGalleryUploadLocalAdapters } from './galleryUploadJournal';
import { digest, diskFixture, guard, id } from './galleryUploadLocal.testkit';

const namespace = createGalleryUploadNamespace('https://example.supabase.co', id(1));
test('committed corruption is visible after restart even without any in-memory batch', async () => {
  const f = await diskFixture(); try {
    const key = await galleryUploadNamespaceKey(namespace, digest);
    await f.disk.mkdir(`${key}/journal`);
    await f.disk.writeNew(`${key}/journal/b-0000000001-${id(60)}.json`, '{');
    const result = await createGalleryUploadLocalAdapters(f.disk, f.preparation).journal.hydrate(namespace, guard);
    assert.equal(result.kind, 'quarantined');
  } finally { await f.close(); }
});
async function setup() {
  const fixture = await diskFixture();
  const adapters = () => createGalleryUploadLocalAdapters(fixture.disk, fixture.preparation);
  const first = adapters();
  const file = await first.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: await fixture.source() }, guard);
  const plan = createGalleryUploadPlan({ namespace, batchId: id(2), draftId: id(4), requestId: id(5), createdAt: '2026-12-03T01:02:03.000Z',
    rideId: null, caption: 'Original caption', websiteOk: false, consent: false, requireRecentAlbum: false, files: [file] });
  return { ...fixture, adapters, first, file, plan };
}

test('a new adapter reads exact sealed bytes from disk without preparation, writes or network', async () => {
  const f = await setup(); try {
    const record = await f.first.journal.seal(f.plan, guard); f.calls.length = 0;
    const result = await f.adapters().journal.hydrate(namespace, guard);
    assert.equal(result.kind, 'pending'); if (result.kind !== 'pending') return;
    assert.deepEqual(result.record, record); assert.equal(result.resume, 'upload');
    assert.equal(f.calls.some(call => /^(write|move|copy|photo|remove)/.test(call)), false);
    assert.equal(new TextDecoder().decode(await f.adapters().files.read(namespace, id(2), f.file.main, guard)), 'original-body');
  } finally { await f.close(); }
});

test('a separate Node process recovers the exact request from the same real directory', async () => {
  const f = await setup(); try {
    const record = await f.first.journal.seal(f.plan, guard);
    const code = `import { createGalleryUploadLocalAdapters } from ${JSON.stringify(new URL('./galleryUploadJournal.ts', import.meta.url).href)};
      import { diskFixture } from ${JSON.stringify(new URL('./galleryUploadLocal.testkit.ts', import.meta.url).href)};
      const f = await diskFixture(process.argv[1]);
      const result = await createGalleryUploadLocalAdapters(f.disk, f.preparation).journal.hydrate(JSON.parse(process.argv[2]), () => {});
      process.stdout.write(JSON.stringify(result));`;
    const child = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code, f.root, JSON.stringify(namespace)], { windowsHide: true });
    const recovered = JSON.parse(child.stdout); assert.equal(recovered.kind, 'pending');
    assert.deepEqual(recovered.record, record);
  } finally { await f.close(); }
});

test('interrupted acknowledged-history cleanup preserves a contiguous terminal tail for a fresh process', async () => {
  const f = await setup(); try {
    let record = await f.first.journal.seal(f.plan, guard);
    for (const kind of ['object-started', 'object-present'] as const) record = await f.first.journal.checkpoint(record, { kind, path: f.plan.objects[0].remotePath }, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'dispatch' }, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'receipt', receipt: { count: 1 } }, guard);
    assert.equal((await f.first.journal.cleanupLocal(record, guard)).kind, 'complete');
    const cleaned = await f.first.journal.hydrate(namespace, guard);
    assert.equal(cleaned.kind, 'confirmed'); if (cleaned.kind !== 'confirmed') return;
    await f.first.journal.checkpoint(cleaned.record, { kind: 'acknowledge' }, guard);
    const file = await f.first.files.prepare(namespace, id(20), { id: id(21), label: 'Next photo', media: await f.source('next-body') }, guard);
    const next = createGalleryUploadPlan({ namespace, batchId: id(20), draftId: id(22), requestId: id(23), createdAt: '2026-12-03T02:00:00.000Z',
      rideId: null, caption: 'Next batch', websiteOk: false, consent: false, requireRecentAlbum: false, files: [file] });
    let removals = 0;
    f.fault((operation, name) => { if (operation === 'remove' && name.includes('/journal/') && ++removals === 2) throw Error('Interrupted history cleanup'); });
    await assert.rejects(f.first.journal.seal(next, guard), /Interrupted history cleanup/); f.fault();
    const code = `import { createGalleryUploadLocalAdapters } from ${JSON.stringify(new URL('./galleryUploadJournal.ts', import.meta.url).href)};
      import { diskFixture } from ${JSON.stringify(new URL('./galleryUploadLocal.testkit.ts', import.meta.url).href)};
      const f = await diskFixture(process.argv[1]);
      const result = await createGalleryUploadLocalAdapters(f.disk, f.preparation).journal.hydrate(JSON.parse(process.argv[2]), () => {});
      process.stdout.write(JSON.stringify(result));`;
    const child = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code, f.root, JSON.stringify(namespace)], { windowsHide: true });
    assert.equal(JSON.parse(child.stdout).kind, 'acknowledged');
    assert.equal((await f.first.journal.seal(next, guard)).plan.attempt.requestId, next.attempt.requestId);
  } finally { await f.close(); }
});

test('validated compaction keeps bounded generations without losing the latest immutable request', async () => {
  const f = await setup(); try {
    let record = await f.first.journal.seal(f.plan, guard);
    for (let i = 0; i < 70; i++) record = await f.first.journal.checkpoint(record, { kind: 'object-started', path: f.plan.objects[0].remotePath }, guard);
    const key = await galleryUploadNamespaceKey(namespace, digest);
    const retained = (await f.disk.list(`${key}/journal`)).filter(e => e.name.startsWith('b-'));
    assert.ok(retained.length <= 64, `Retained ${retained.length} generations`);
    assert.ok(retained.length >= 2);
    const recovered = await f.adapters().journal.hydrate(namespace, guard);
    assert.equal(recovered.kind, 'pending'); if (recovered.kind === 'pending') assert.deepEqual(recovered.record, record);
  } finally { await f.close(); }
});

test('torn temporary writes stay uncommitted; a moved snapshot survives lost final readback', async () => {
  const f = await setup(); try {
    const write = f.disk.writeNew;
    f.disk.writeNew = async (name) => write(name, '{');
    await assert.rejects(f.first.journal.seal(f.plan, guard), /readback/);
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'empty');
    f.disk.writeNew = write;
    f.fault((operation, name) => { if (operation === 'readText' && name.includes('/b-')) throw Error('lost committed readback'); });
    await assert.rejects(f.first.journal.seal(f.plan, guard), /lost committed/); f.fault();
    const recovered = await f.adapters().journal.hydrate(namespace, guard); assert.equal(recovered.kind, 'pending');
    if (recovered.kind === 'pending') assert.deepEqual(recovered.record.plan.attempt, f.plan.attempt);
  } finally { await f.close(); }
});

test('receipt write failure keeps Check; successful receipt precedes retryable body cleanup and acknowledgement', async () => {
  const f = await setup(); try {
    let record = await f.first.journal.seal(f.plan, guard);
    for (const kind of ['object-started', 'object-present'] as const) record = await f.first.journal.checkpoint(record, { kind, path: f.plan.objects[0].remotePath }, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'dispatch' }, guard);
    f.fault(operation => { if (operation === 'writeNew') throw Error('receipt disk failure'); });
    await assert.rejects(f.first.journal.checkpoint(record, { kind: 'receipt', receipt: { count: 1 } }, guard)); f.fault();
    const uncertain = await f.adapters().journal.hydrate(namespace, guard); assert.equal(uncertain.kind, 'pending'); if (uncertain.kind === 'pending') assert.equal(uncertain.resume, 'check');
    record = await f.first.journal.checkpoint(record, { kind: 'receipt', receipt: { count: 1 } }, guard);
    f.fault(operation => { if (operation === 'remove') throw Error('cleanup disk failure'); });
    assert.equal((await f.first.journal.cleanupLocal(record, guard)).kind, 'pending'); f.fault();
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'confirmed');
    assert.equal((await f.first.journal.cleanupLocal(record, guard)).kind, 'complete');
    const cleaned = await f.adapters().journal.hydrate(namespace, guard); assert.equal(cleaned.kind, 'confirmed'); if (cleaned.kind !== 'confirmed') return;
    assert.equal(cleaned.record.progress.localCleaned, true);
    await f.first.journal.checkpoint(cleaned.record, { kind: 'acknowledge' }, guard);
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'acknowledged');
  } finally { await f.close(); }
});

test('confirmed cleanup failure is retryable after restart and refuses pending deletion erasure', async () => {
  const f = await setup(); try {
    await f.first.journal.seal(f.plan, guard);
    const intent = await f.first.journal.prepareDeletion(namespace, id(50), guard);
    await assert.rejects(f.first.journal.eraseConfirmed(intent));
    const confirmed = await f.first.journal.settleDeletion(intent, 'confirmed', guard);
    f.fault(operation => { if (operation === 'remove') throw Error('cannot delete now'); });
    assert.equal((await f.first.journal.eraseConfirmed(confirmed)).kind, 'pending'); f.fault();
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'erased');
    assert.equal((await f.adapters().journal.eraseConfirmed(confirmed)).kind, 'complete');
  } finally { await f.close(); }
});

for (const boundary of ['writeNew', 'moveNew', 'readText']) test(`failed ${boundary} barrier never claims a local save; next adapter reads only committed generations`, async () => {
  const f = await setup(); try {
    let failed = false;
    f.fault((operation) => { if (!failed && operation === boundary) { failed = true; throw Error('simulated interrupted commit'); } });
    await assert.rejects(f.first.journal.seal(f.plan, guard), /interrupted/); f.fault();
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'empty');
  } finally { await f.close(); }
});

test('dispatch has a separate durable anchor; corrupted anchor cannot restore an editable batch', async () => {
  const f = await setup(); try {
    let record = await f.first.journal.seal(f.plan, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'object-started', path: f.plan.objects[0].remotePath }, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'object-present', path: f.plan.objects[0].remotePath }, guard);
    record = await f.first.journal.checkpoint(record, { kind: 'dispatch' }, guard);
    const read = await f.adapters().journal.hydrate(namespace, guard); assert.equal(read.kind, 'pending');
    if (read.kind === 'pending') { assert.equal(read.resume, 'check'); assert.deepEqual(read.record.plan, record.plan); }
    const anchor = f.calls.find(call => call.startsWith('moveNew:') && call.includes('/a-'))!;
    assert.ok(anchor); await fs.writeFile(f.resolve(anchor.slice('moveNew:'.length)), '{');
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'quarantined');
    await assert.rejects(f.adapters().journal.seal(f.plan, guard));
  } finally { await f.close(); }
});

test('concurrent independent mounts cannot seal two batches or fork a journal generation', async () => {
  const f = await setup(); try {
    const results = await Promise.allSettled([f.first.journal.seal(f.plan, guard), f.adapters().journal.seal(f.plan, guard)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const read = await f.adapters().journal.hydrate(namespace, guard); assert.equal(read.kind, 'pending'); if (read.kind !== 'pending') return;
    const event = { kind: 'object-started' as const, path: f.plan.objects[0].remotePath };
    const updated = await Promise.allSettled([f.first.journal.checkpoint(read.record, event, guard), f.adapters().journal.checkpoint(read.record, event, guard)]);
    assert.equal(updated.filter(r => r.status === 'fulfilled').length, 1);
  } finally { await f.close(); }
});

test('prepared deletion retains media; uncertain intent stays hidden across restart; fresh validated owner can recover', async () => {
  const f = await setup(); try {
    await f.first.journal.seal(f.plan, guard);
    let intent = await f.first.journal.prepareDeletion(namespace, id(50), guard);
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'deletion-pending');
    await assert.rejects(f.first.journal.eraseConfirmed(intent));
    intent = await f.first.journal.settleDeletion(intent, 'uncertain', guard);
    await assert.rejects(f.first.journal.settleDeletion(intent, 'refused', guard));
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'deletion-pending');
    await f.adapters().journal.settleDeletion(intent, 'validated', guard);
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'pending');
    assert.equal(new TextDecoder().decode(await f.adapters().files.read(namespace, id(2), f.file.main, guard)), 'original-body');
  } finally { await f.close(); }
});

test('confirmed erasure suppresses recovery and deletes only the initiating namespace while retaining its tombstone', async () => {
  const f = await setup(); try {
    await f.first.journal.seal(f.plan, guard);
    const other = createGalleryUploadNamespace(namespace.project, id(9));
    const otherFile = await f.first.files.prepare(other, id(20), { id: id(21), label: 'Other', media: await f.source('other-owner') }, guard);
    const intent = await f.first.journal.prepareDeletion(namespace, id(50), guard);
    const confirmed = await f.first.journal.settleDeletion(intent, 'confirmed', guard);
    assert.deepEqual(await f.adapters().journal.eraseConfirmed(confirmed), { kind: 'complete' });
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'erased');
    assert.equal(new TextDecoder().decode(await f.adapters().files.read(other, id(20), otherFile.main, guard)), 'other-owner');
    await assert.rejects(f.adapters().journal.seal(f.plan, guard));
    await assert.rejects(f.adapters().files.prepare(namespace, id(2), { id: id(3), label: 'old', media: await f.source() }, guard));
  } finally { await f.close(); }
});

test('retiring during preparation prevents the late body promotion and fresh local generation', async () => {
  const f = await diskFixture(); try {
    const adapters = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    let unblock!: () => void, reached!: () => void;
    const waiting = new Promise<void>(resolve => { reached = resolve; });
    const delayed = new Promise<void>(resolve => { unblock = resolve; });
    f.fault(async operation => { if (operation === 'copySource') { reached(); await delayed; } });
    const preparation = adapters.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: await f.source() }, guard);
    await waiting; const deletion = adapters.journal.prepareDeletion(namespace, id(50), guard); unblock();
    await assert.rejects(preparation, /retired|changed/i); await deletion; f.fault();
    assert.equal((await createGalleryUploadLocalAdapters(f.disk, f.preparation).journal.hydrate(namespace, guard)).kind, 'deletion-pending');
    assert.equal(f.calls.some(call => call.startsWith('moveNew:') && call.endsWith('.jpg')), false);
  } finally { await f.close(); }
});

for (const boundary of ['sourceSize', 'photo', 'hash', 'moveNew']) test(`confirmed erasure drains a preparation paused at ${boundary} without resurrection`, async () => {
  const f = await diskFixture(); try {
    const a = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    let unblock!: () => void, reached!: () => void, intercepted = false;
    const waiting = new Promise<void>(resolve => { reached = resolve; });
    const delayed = new Promise<void>(resolve => { unblock = resolve; });
    f.fault(async operation => { if (!intercepted && operation === boundary) { intercepted = true; reached(); await delayed; } });
    const preparing = a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: await f.source() }, guard);
    await waiting; const pending = a.journal.prepareDeletion(namespace, id(50), guard); unblock();
    await assert.rejects(preparing, /retired|changed/); const intent = await pending; f.fault();
    const confirmed = await a.journal.settleDeletion(intent, 'confirmed', guard);
    assert.equal((await a.journal.eraseConfirmed(confirmed)).kind, 'complete');
    assert.equal((await createGalleryUploadLocalAdapters(f.disk, f.preparation).journal.hydrate(namespace, guard)).kind, 'erased');
    const folder = `${await galleryUploadNamespaceKey(namespace, digest)}/bodies/${id(2)}`;
    assert.deepEqual(await f.disk.list(folder), []);
  } finally { await f.close(); }
});

test('positive server deletion can seal its own namespace after session retirement without reviving its old guard', async () => {
  const f = await setup(); try {
    await f.first.journal.seal(f.plan, guard);
    let active = true; const sessionGuard = () => { if (!active) throw Error('old session'); };
    const intent = await f.first.journal.prepareDeletion(namespace, id(50), sessionGuard);
    active = false; f.first.journal.retire(namespace);
    const confirmed = await f.adapters().journal.settleDeletion(intent, 'confirmed', guard);
    await assert.rejects(f.first.files.read(namespace, id(2), f.file.main, sessionGuard), /old session/);
    assert.equal((await f.adapters().journal.eraseConfirmed(confirmed)).kind, 'complete');
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'erased');
  } finally { await f.close(); }
});

test('corrupted or foreign committed snapshots quarantine and unreadable disk stays distinguishable', async () => {
  const f = await setup(); try {
    await f.first.journal.seal(f.plan, guard);
    const key = await galleryUploadNamespaceKey(namespace, digest);
    f.fault(operation => { if (operation === 'list') throw Error('disk denied'); });
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'unreadable'); f.fault();
    await fs.writeFile(f.resolve(`${key}/journal/b-0000000002-${id(60)}.json`), '{"version":999}');
    assert.equal((await f.adapters().journal.hydrate(namespace, guard)).kind, 'quarantined');
  } finally { await f.close(); }
});
