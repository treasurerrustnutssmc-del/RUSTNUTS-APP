import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { galleryDraftLocked, GallerySubmissionError } from './gallerySubmission';
import { galleryUploadNamespaceKey } from './galleryUploadJournal';
import { digest, guard } from '../data/galleryUploadLocal.testkit';
import { deferred, id, restartFixture } from './gallerySubmissionRestart.testkit';

test('native Add seals the complete exact plan before any PUT and retains its confirmed result until acknowledgement', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  assert.equal((await a.session.submit())?.count, 1);
  assert.equal(f.publications.length, 1);
  const state = a.session.snapshot(); assert.equal(state.durable.status, 'confirmed');
  assert.equal(state.durable.record?.progress.localCleaned, true);
  assert.equal(a.registry.unsettled(f.namespace.ownerId)?.session, a.session);
  assert.equal(await a.session.acknowledge(), true);
  assert.equal(a.registry.unsettled(f.namespace.ownerId), null);
});

test('real disk restart restores immutable content without picker/share state and sends nothing until Resume', async t => {
  const f = await restartFixture(); t.after(f.close); f.pause(); const a = f.boot();
  await a.registry.hydrate(f.namespace.ownerId);
  assert.equal(a.session.edit({ albumTitle: 'Original Otways Ride' }), true);
  await a.session.submit(); const original = a.session.snapshot().attempt;
  assert.ok(original); assert.equal(a.session.edit({ caption: 'Changed' }), false);
  a.registry.retire(f.namespace.ownerId); f.events.length = 0;
  await fs.rm(fileURLToPath(f.initial.files[0].media!.uri));
  const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.deepEqual(f.events, []); assert.deepEqual(b.session.snapshot().attempt, original);
  assert.equal(b.session.snapshot().draft.files[0].media, null);
  assert.equal(b.session.snapshot().draft.albumTitle, 'Original Otways Ride');
  assert.equal(b.session.snapshot().draft.consent, true); assert.equal(galleryDraftLocked(b.session.snapshot()), true);
  f.pause(false); assert.equal((await b.session.resume())?.count, 1);
  assert.deepEqual(f.publications[0], original);
});

test('lost PUT reply restarts on the original path and request', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.onPut(async () => { throw Error('Reply lost'); }); await a.session.submit();
  const original = a.session.snapshot().attempt!; assert.equal(f.publications.length, 0);
  a.registry.retire(f.namespace.ownerId); f.onPut(); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal(f.puts.length, 1); assert.equal((await b.session.resume())?.count, 1);
  assert.equal(new Set(f.puts).size, 1); assert.deepEqual(f.publications[0], original);
});

test('lost RPC receipt checks exact request before album validation or media repair even after local files vanish', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.onPublish(async () => { throw new GallerySubmissionError('Lost receipt', 'uncertain'); }); await a.session.submit();
  const record = a.session.snapshot().durable.record!; const key = await galleryUploadNamespaceKey(f.namespace, digest);
  for (const object of record.plan.objects) await fs.rm(f.disk.resolve(`${key}/bodies/${record.plan.batchId}/${object.body.basename}`));
  a.registry.retire(f.namespace.ownerId); f.onPublish(); f.onValidate(async () => { throw Error('Album was deleted'); });
  const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId); assert.equal(f.publications.length, 1);
  assert.equal((await b.session.check())?.count, 1, b.session.snapshot().error ?? undefined);
  assert.equal(f.puts.length, 1); assert.equal(f.receipts.size, 1); assert.deepEqual(f.publications[1], f.publications[0]);
});

test('a definite initial RPC refusal retains the frozen native attempt and forbids discard', async t => {
  const f = await restartFixture(); t.after(f.close); f.refuse(); const a = f.boot(); await a.session.submit();
  assert.equal(a.session.snapshot().phase, 'uncertain'); assert.ok(a.session.snapshot().attempt);
  assert.equal(a.session.edit({ consent: false }), false); assert.equal(await a.session.discardSaved(), false);
  f.refuse(false); assert.equal((await a.session.check())?.count, 1); assert.deepEqual(f.publications[1], f.publications[0]);
});

test('discard commits first, preserves unresolved cleanup, and never publishes', async t => {
  const f = await restartFixture(); t.after(f.close); f.pause(); const a = f.boot(); await a.session.submit();
  f.cleanupPending(); assert.equal(await a.session.discardSaved(), true);
  assert.equal(a.session.snapshot().durable.status, 'discarded');
  assert.equal(a.session.snapshot().durable.record?.progress.localCleaned, true);
  assert.equal(a.registry.unsettled(f.namespace.ownerId)?.session, a.session);
  a.registry.retire(f.namespace.ownerId); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  f.cleanupPending(false); assert.equal(await b.session.cleanup(), true);
  assert.equal(b.registry.unsettled(f.namespace.ownerId), null); assert.equal(f.publications.length, 0);
});

test('retirement during a platform boundary cannot revive after the same owner signs in again', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot(); const wait = deferred<void>(), entered = deferred<void>();
  f.onPut(async () => { entered.resolve(); await wait.promise; }); const work = a.session.submit();
  await Promise.race([entered.promise, work.then(() => { throw Error('The native staging boundary was never reached.'); })]);
  a.registry.retire(f.namespace.ownerId); a.authority.update(null, false); a.authority.update(f.namespace.ownerId, true, f.namespace.project);
  wait.resolve(); await work; assert.equal(f.publications.length, 0);
  assert.equal(a.session.snapshot().attempt, null);
  f.onPut(); await a.registry.hydrate(f.namespace.ownerId); assert.ok(a.session.snapshot().attempt);
  assert.equal((await a.session.resume())?.count, 1);
});

test('quarantined committed history blocks both hydration and a fresh Add', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot(); const key = await galleryUploadNamespaceKey(f.namespace, digest);
  await fs.mkdir(f.disk.resolve(`${key}/journal`), { recursive: true });
  await fs.writeFile(f.disk.resolve(`${key}/journal/b-0000000001-${id(99)}.json`), '{broken');
  await a.registry.hydrate(f.namespace.ownerId); assert.equal(a.registry.snapshot().status, 'quarantined');
  await a.session.submit(); assert.deepEqual(f.events, []); assert.equal(a.session.edit({ caption: 'Replacement' }), false);
  assert.equal((await a.local.journal.hydrate(f.namespace, guard)).kind, 'quarantined');
});

test('captured gallery work is synchronously retired even when the same IO remains bound', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  const captured = a.session.capture(); a.registry.retire(f.namespace.ownerId);
  assert.throws(captured, /account|access/i); assert.doesNotThrow(a.session.capture());
});

test('prepared or uncertain deletion survives restart; release requires an explicit fresh server check and never publishes', async t => {
  const f = await restartFixture(); t.after(f.close); f.pause(); const a = f.boot(); await a.session.submit();
  const original = a.session.snapshot().attempt;
  const intent = await a.local.journal.prepareDeletion(f.namespace, id(90), guard);
  await a.local.journal.settleDeletion(intent, 'uncertain', guard); a.registry.retire(f.namespace.ownerId);
  const b = f.boot(); let validated = 0;
  b.io.durable!.validateRecovery = async check => { check(); validated++; };
  f.events.length = 0; await b.registry.hydrate(f.namespace.ownerId);
  assert.equal(b.registry.snapshot().status, 'deletion-pending'); assert.equal(b.registry.snapshot().pending, null);
  assert.equal(b.session.snapshot().attempt, null); assert.deepEqual(b.session.snapshot().draft.files, []);
  assert.equal(validated, 0); await b.session.resume(); assert.equal(validated, 0); assert.deepEqual(f.events, []);
  assert.equal(await b.session.validateRecovery(), true); assert.equal(validated, 1);
  assert.deepEqual(b.session.snapshot().attempt, original); assert.deepEqual(f.events, []);
  f.pause(false); assert.equal((await b.session.resume())?.count, 1);
});

test('refused or stale recovery validation cannot release an account deletion intent', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  await a.local.journal.prepareDeletion(f.namespace, id(90), guard);
  a.io.durable!.validateRecovery = async () => { throw Error('Server denied access'); };
  assert.equal(await a.session.validateRecovery(), false);
  assert.equal((await a.local.journal.hydrate(f.namespace, guard)).kind, 'deletion-pending');
  a.io.durable!.validateRecovery = async () => { a.authority.invalidate(); };
  assert.equal(await a.session.validateRecovery(), false);
  assert.equal((await a.local.journal.hydrate(f.namespace, guard)).kind, 'deletion-pending');
});

test('a completed upload can be acknowledged and followed by a different native batch', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  await a.session.submit(); await a.session.acknowledge();
  const next = a.registry.get(f.namespace.ownerId, id(40), { ...f.initial, caption: 'Another ride' });
  assert.notEqual(next, a.session); assert.equal(next.edit({ caption: 'Next batch' }), true);
  assert.equal((await next.submit())?.count, 1); assert.equal(f.receipts.size, 2);
  assert.notEqual(f.publications[0].requestId, f.publications[1].requestId);
  assert.notEqual(f.publications[0].items[0].path, f.publications[1].items[0].path);
});

test('a committed local save with a lost readback is recovered without uploading or re-preparing', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot(); let failed = false;
  f.disk.fault((operation, name) => { if (!failed && operation === 'readText' && /\/b-0000000001-/.test(name)) { failed = true; throw Error('Save readback lost'); } });
  await a.session.submit(); assert.equal(f.puts.length, 0); assert.equal(a.session.snapshot().durable.status, 'pending');
  const original = a.session.snapshot().attempt; const preparations = f.disk.calls.filter(c => c.startsWith('photo:')).length;
  f.disk.fault(); a.registry.retire(f.namespace.ownerId); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal((await b.session.resume())?.count, 1); assert.deepEqual(f.publications[0], original);
  assert.equal(f.disk.calls.filter(c => c.startsWith('photo:')).length, preparations);
});

test('failed dispatch barrier sends no RPC; committed anchor with a lost reply resumes as Check', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.disk.fault((operation, name) => { if (operation === 'moveNew' && /\/a-/.test(name)) throw Error('Anchor move failed'); });
  await a.session.submit(); assert.equal(f.publications.length, 0); const original = a.session.snapshot().attempt;
  let failed = false;
  f.disk.fault((operation, name) => { if (!failed && operation === 'readText' && /\/a-/.test(name)) { failed = true; throw Error('Anchor readback lost'); } });
  await a.session.resume(); assert.equal(f.publications.length, 0); assert.equal(a.session.snapshot().durable.resume, 'check');
  f.disk.fault(); f.onValidate(async () => { throw Error('Album disappeared'); });
  a.registry.retire(f.namespace.ownerId); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal((await b.session.check())?.count, 1); assert.deepEqual(f.publications[0], original); assert.equal(f.puts.length, 1);
});

test('RPC commit before receipt-write failure retains local bodies and retries the exact receipt after restart', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.disk.fault((operation, name) => { if (operation === 'moveNew' && /\/b-0000000005-/.test(name)) throw Error('Receipt write failed'); });
  await a.session.submit(); assert.equal(f.receipts.size, 1); assert.equal(a.session.snapshot().receipt, null);
  assert.equal(a.session.snapshot().durable.resume, 'check');
  const saved = a.session.snapshot().durable.record!;
  await a.local.files.verify(f.namespace, saved.plan.batchId, saved.plan.objects[0].body, guard);
  f.disk.fault(); a.registry.retire(f.namespace.ownerId); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal((await b.session.check())?.count, 1); assert.equal(f.receipts.size, 1); assert.deepEqual(f.publications[1], f.publications[0]);
});

test('receipt persisted before a lost readback remains confirmed and never republishes', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot(); let failed = false;
  f.disk.fault((operation, name) => { if (!failed && operation === 'readText' && /\/b-0000000005-/.test(name)) { failed = true; throw Error('Receipt readback lost'); } });
  await a.session.submit(); assert.equal(a.session.snapshot().durable.status, 'confirmed');
  f.disk.fault(); a.registry.retire(f.namespace.ownerId); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal((await b.session.check())?.count, 1); assert.equal(f.publications.length, 1);
  assert.equal(await b.session.cleanup(), true); assert.equal(await b.session.acknowledge(), true);
});

test('cleanup failure is separate from durable success and acknowledgement uses the refreshed cleanup generation', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.disk.fault((operation, name) => { if (operation === 'remove' && name.endsWith('-main.jpg')) throw Error('Phone is busy'); });
  assert.equal((await a.session.submit())?.count, 1); assert.equal(a.session.snapshot().phase, 'complete');
  assert.equal(a.session.snapshot().durable.record?.progress.localCleaned, false); assert.ok(a.session.snapshot().durable.message);
  assert.equal(await a.session.acknowledge(), false);
  a.registry.retire(f.namespace.ownerId); const b = f.boot(); const before = f.disk.calls.length; await b.registry.hydrate(f.namespace.ownerId);
  assert.equal(f.disk.calls.slice(before).some(c => c.startsWith('remove:')), false);
  f.disk.fault(); assert.equal(await b.session.cleanup(), true); assert.equal(await b.session.acknowledge(), true);
  assert.equal(f.publications.length, 1);
});

test('video main and poster retain independent paths across interrupted staging', async t => {
  const f = await restartFixture(true); t.after(f.close); const a = f.boot(); let calls = 0;
  f.onPut(async () => { if (++calls === 2) throw Error('Poster reply lost'); }); await a.session.submit();
  const original = a.session.snapshot().attempt!; assert.equal(f.publications.length, 0);
  a.registry.retire(f.namespace.ownerId); f.onPut(); const b = f.boot(); await b.registry.hydrate(f.namespace.ownerId);
  assert.equal((await b.session.resume())?.count, 1); assert.equal(f.puts.filter(p => p === original.items[0].path).length, 1);
  assert.equal(f.puts.filter(p => p === original.items[0].poster_path).length, 2); assert.deepEqual(f.publications[0], original);
});

test('missing local file before dispatch blocks publication and keeps the saved batch immutable', async t => {
  const f = await restartFixture(); t.after(f.close); f.pause(); const a = f.boot(); await a.session.submit();
  const record = a.session.snapshot().durable.record!, key = await galleryUploadNamespaceKey(f.namespace, digest);
  await fs.rm(f.disk.resolve(`${key}/bodies/${record.plan.batchId}/${record.plan.objects[0].body.basename}`));
  f.pause(false); await a.session.resume(); assert.equal(f.puts.length, 0); assert.equal(f.publications.length, 0);
  assert.equal(a.session.edit({ files: [] }), false); assert.equal(await a.session.discardSaved(), true);
});

test('two mounted forms and repeated taps share the registry operation lane', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  const second = a.registry.get(f.namespace.ownerId, id(41), f.initial), entered = deferred<void>(), wait = deferred<void>();
  f.onValidate(async () => { entered.resolve(); await wait.promise; }); const first = a.session.submit();
  await Promise.race([entered.promise, first.then(() => { throw Error('Validation was never reached'); })]);
  assert.equal(await second.submit(), null); assert.equal(await a.session.submit(), null);
  wait.resolve(); assert.equal((await first)?.count, 1); assert.equal(f.receipts.size, 1); assert.equal(f.puts.length, 1);
});

test('unreadable disk blocks fresh work and an explicit hydrate retries without any network', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  f.disk.fault((operation, name) => { if (operation === 'list' && name.endsWith('/journal')) throw Error('Disk unavailable'); });
  assert.equal((await a.session.hydrate()).status, 'unreadable');
  await a.registry.hydrate(f.namespace.ownerId); assert.equal(a.registry.snapshot().status, 'unreadable');
  await a.session.submit(); assert.deepEqual(f.events, []); assert.equal(a.session.edit({ caption: 'New' }), false);
  f.disk.fault(); await a.registry.hydrate(f.namespace.ownerId); assert.equal(a.registry.snapshot().status, 'empty'); assert.deepEqual(f.events, []);
});

test('throwing observers cannot interrupt saved barriers, durable receipt or acknowledgement', async t => {
  const f = await restartFixture(); t.after(f.close); const a = f.boot();
  a.session.subscribe(() => { throw Error('View observer failed'); }); a.registry.subscribe(() => { throw Error('Registry observer failed'); });
  assert.equal((await a.session.submit())?.count, 1); assert.equal(await a.session.acknowledge(), true); assert.equal(f.receipts.size, 1);
});
