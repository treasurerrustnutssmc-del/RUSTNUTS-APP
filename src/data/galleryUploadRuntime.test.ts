import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import test from 'node:test';
import { createGalleryUploadNamespace, createGalleryUploadPlan } from '../domain/galleryUploadJournal';
import { createGalleryUploadLocalAdapters } from './galleryUploadJournal';
import { diskFixture, guard, id } from './galleryUploadLocal.testkit';
import { createGalleryUploadRuntime } from './galleryUploadRuntime';

async function fixture() {
  const disk = await diskFixture(), adapters = createGalleryUploadLocalAdapters(disk.disk, disk.preparation);
  const namespace = createGalleryUploadNamespace('https://synthetic.invalid', id(1));
  const file = await adapters.files.prepare(namespace, id(2), { id: id(3), label: 'Saved photo', media: await disk.source() }, guard);
  const plan = createGalleryUploadPlan({ namespace, batchId: id(2), draftId: id(4), requestId: id(5), createdAt: '2026-12-03T00:00:00.000Z',
    rideId: null, caption: 'Keep my pending batch', websiteOk: false, consent: false, requireRecentAlbum: false, files: [file] });
  await adapters.journal.seal(plan, guard);
  const runtime = createGalleryUploadRuntime(adapters);
  return { ...disk, adapters, namespace, file, plan, runtime };
}
test('preparing deletion synchronously retires callbacks while keeping saved bodies and attempt', async () => {
  const f = await fixture(); try {
    const previous = f.runtime.capture(f.namespace, guard);
    const preparing = f.runtime.deletion(f.namespace)!.prepare(guard);
    assert.throws(previous, /account|retired/i);
    const local = await preparing;
    assert.equal((await f.adapters.journal.hydrate(f.namespace, guard)).kind, 'deletion-pending');
    await local.failed('refused');
    const state = await f.adapters.journal.hydrate(f.namespace, guard);
    assert.equal(state.kind, 'pending'); if (state.kind === 'pending') assert.deepEqual(state.record.plan.attempt, f.plan.attempt);
    assert.ok((await f.adapters.files.read(f.namespace, id(2), f.file.main, guard)).byteLength > 0);
    assert.throws(previous); f.runtime.capture(f.namespace, guard)();
  } finally { await f.close(); }
});
test('uncertain deletion survives a new runtime and retains files without cleanup or fresh upload', async () => {
  const f = await fixture(); try {
    const local = await f.runtime.deletion(f.namespace)!.prepare(guard); await local.failed('uncertain');
    const fresh = await diskFixture(f.root), adapters = createGalleryUploadLocalAdapters(fresh.disk, fresh.preparation);
    const state = await adapters.journal.hydrate(f.namespace, guard);
    assert.equal(state.kind, 'deletion-pending');
    assert.equal(fresh.calls.some(call => call.startsWith('remove:')), false);
    const next = createGalleryUploadRuntime(adapters);
    const retried = await next.deletion(f.namespace)!.prepare(guard);
    await retried.failed('refused'); // A later refusal cannot prove the earlier uncertain attempt failed.
    const retained = await adapters.journal.hydrate(f.namespace, guard);
    assert.equal(retained.kind, 'deletion-pending'); if (retained.kind === 'deletion-pending') assert.equal(retained.deletion.outcome, 'uncertain');
  } finally { await f.close(); }
});
test('confirmed owner A cleanup works after identity replacement and leaves owner B untouched', async () => {
  const f = await fixture(); try {
    const b = createGalleryUploadNamespace(f.namespace.project, id(9));
    const bFile = await f.adapters.files.prepare(b, id(10), { id: id(11), label: 'B photo', media: await f.source('owner-b-body') }, guard);
    let active = true; const initiating = () => { if (!active) throw Error('Replacement'); };
    const local = await f.runtime.deletion(f.namespace)!.prepare(initiating); active = false;
    assert.equal(await local.confirmed(), true);
    assert.equal((await f.adapters.journal.hydrate(f.namespace, guard)).kind, 'erased');
    await assert.rejects(f.adapters.files.read(f.namespace, id(2), f.file.main, guard));
    assert.equal((await f.adapters.files.read(b, id(10), bFile.main, guard)).byteLength, 'owner-b-body'.length);
    assert.equal(await local.confirmed(), true);
  } finally { await f.close(); }
});
test('a recovered prepared intent remains uncertain when a later delete request is refused', async () => {
  const f = await fixture(); try {
    await f.runtime.deletion(f.namespace)!.prepare(guard);
    const fresh = createGalleryUploadRuntime(f.adapters);
    const retry = await fresh.deletion(f.namespace)!.prepare(guard); await retry.failed('refused');
    const state = await f.adapters.journal.hydrate(f.namespace, guard);
    assert.equal(state.kind, 'deletion-pending');
  } finally { await f.close(); }
});
test('a late confirmed server deletion supersedes an explicitly released local intent', async () => {
  const f = await fixture(); try {
    const local = await f.runtime.deletion(f.namespace)!.prepare(guard);
    const state = await f.adapters.journal.hydrate(f.namespace, guard);
    assert.equal(state.kind, 'deletion-pending'); if (state.kind !== 'deletion-pending') return;
    await f.adapters.journal.settleDeletion(state.deletion, 'validated', guard);
    assert.equal(await local.confirmed(), true);
    assert.equal((await f.adapters.journal.hydrate(f.namespace, guard)).kind, 'erased');
  } finally { await f.close(); }
});
test('confirmed tombstone readback failure remains retryable local cleanup without repeating deletion', async () => {
  const f = await fixture(); try {
    const local = await f.runtime.deletion(f.namespace)!.prepare(guard); let failed = false;
    f.fault(async (operation, name) => {
      if (!failed && operation === 'readText' && /\/d-/.test(name)) {
        const raw = await fs.readFile(f.resolve(name), 'utf8');
        if (JSON.parse(raw).outcome === 'confirmed') { failed = true; throw Error('Final readback lost'); }
      }
    });
    assert.equal(await local.confirmed(), false); assert.equal(failed, true);
    f.fault(); assert.equal((await f.adapters.journal.hydrate(f.namespace, guard)).kind, 'erased');
    assert.equal(await local.confirmed(), true);
  } finally { await f.close(); }
});
test('web/demo runtime has no disk participant and keeps identity guard semantics', () => {
  const runtime = createGalleryUploadRuntime(null); const n = createGalleryUploadNamespace('https://synthetic.invalid', id(1));
  assert.equal(runtime.deletion(n), undefined); let valid = true;
  const captured = runtime.capture(n, () => { if (!valid) throw Error('Changed'); }); captured(); valid = false; assert.throws(captured);
});
