import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { digest } from './galleryUploadLocal.testkit';
import { galleryUploadNamespaceKey, createGalleryUploadNamespace } from '../domain/galleryUploadJournal';
import { closeInstallation, deferred, demoProviderFixture, deviceOperations, guard, id, providerFixture, tick, until } from './galleryUploadProvider.testkit';

after(closeInstallation);

test('actual native provider discovers a saved batch without a share inbox and hydration never calls Storage or publication', async t => {
  const h = await providerFixture(); t.after(h.close); const record = await h.seed(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  assert.equal(h.share().state.active, null); assert.deepEqual(h.calls, []);
  const pending = h.chat().galleryUnsettled(); assert.ok(pending); assert.equal(pending.draftId, record.plan.draftId);
  assert.deepEqual(pending.session.snapshot().attempt, record.plan.attempt);
  assert.equal(pending.session.snapshot().draft.files[0].media, null);
  h.navigate(); assert.equal(h.chat().galleryUnsettled()?.session, pending.session); assert.deepEqual(h.calls, []);
});

test('approved Introduced provider resumes through real native files and SDK while Home Safe remains unavailable', async t => {
  const h = await providerFixture('introduced'); t.after(h.close); const record = await h.seed(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  assert.equal(h.chat().homeSafe.capture()(), false);
  const pending = h.chat().galleryUnsettled()!;
  assert.equal((await pending.session.resume())?.count, 1, pending.session.snapshot().error ?? undefined);
  await tick(); assert.equal(h.chat().galleryRecovery.state.status, 'confirmed');
  assert.equal(h.receipts.size, 1); assert.equal(h.objects.size, 1);
  assert.equal([...h.objects.keys()][0], record.plan.objects[0].remotePath);
  assert.ok(h.calls.every(call => call.token === `Bearer synthetic-${h.a}`));
  assert.equal(h.ordinaryCalls.includes('submit_gallery_batch'), false, 'Gallery must use its initiating-token SDK transport');
});

test('same-owner session-only sign-out/sign-in retires delayed native continuation before any gallery dispatch', async t => {
  const h = await providerFixture(); t.after(h.close); await h.seed(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  const session = h.chat().galleryUnsettled()!.session, captured = session.capture();
  const entered = deferred<void>(), wait = deferred<void>();
  h.beforeSession(async () => { entered.resolve(); await wait.promise; });
  const work = session.resume(); await Promise.race([entered.promise, work.then(() => { throw Error('Session lookup was never reached'); })]);
  h.sameOwnerCycle(); assert.throws(captured, /account|access/i); h.beforeSession(); wait.resolve();
  assert.equal(await work, null); assert.deepEqual(h.calls, []);
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  assert.equal((await h.chat().galleryUnsettled()!.session.resume())?.count, 1);
});

test('unreadable native hydration blocks a new incoming batch and retries without network', async t => {
  const h = await providerFixture(); t.after(h.close);
  h.disk.fault((operation, name) => { if (operation === 'list' && name.endsWith('/journal')) throw Error('Device read failed'); });
  h.mount(); await until(() => h.chat().galleryRecovery.state.status === 'unreadable');
  const session = h.chat().gallerySession(id(70), { rideId: null, albumChosen: true, caption: 'Incoming replacement', websiteOk: false, consent: false,
    requireRecentAlbum: false, files: [{ id: id(71), label: 'Shared photo', media: await h.disk.source() }] });
  assert.equal(await session.submit(), null); assert.deepEqual(h.calls, []); assert.equal(session.edit({ caption: 'Changed' }), false);
  h.disk.fault(); await h.chat().galleryRecovery.reload(); await tick(); assert.equal(h.chat().galleryRecovery.state.status, 'empty'); assert.deepEqual(h.calls, []);
});

test('unmount/reopen restores the same pending batch and account B cannot see or clean account A bytes', async t => {
  const h = await providerFixture(); t.after(h.close); const record = await h.seed(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending'); const retained = h.chat().galleryUnsettled()!.session;
  h.signIn(h.b); await until(() => h.chat().galleryRecovery.state.status === 'empty');
  assert.equal(h.chat().galleryUnsettled(), null); assert.equal(h.chat().galleryRecovery.state.pending, null);
  assert.equal(await retained.cleanup(), false); assert.deepEqual(h.calls, []);
  await h.local.files.verify(h.namespace, record.plan.batchId, record.plan.objects[0].body, guard);
  h.signIn(h.a); await until(() => h.chat().galleryRecovery.state.status === 'pending'); h.unmount(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  assert.deepEqual(h.chat().galleryUnsettled()!.session.snapshot().attempt, record.plan.attempt); assert.deepEqual(h.calls, []);
});

test('confirmed pending cleanup is owner-scoped and reopened provider does not republish', async t => {
  const h = await providerFixture(); t.after(h.close); await h.seed(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending');
  h.disk.fault((operation, name) => { if (operation === 'remove' && name.endsWith('-main.jpg')) throw Error('Device cleanup unavailable'); });
  assert.equal((await h.chat().galleryUnsettled()!.session.resume())?.count, 1); await tick();
  assert.equal(h.chat().galleryRecovery.state.status, 'confirmed');
  const original = h.chat().galleryUnsettled()!.session.snapshot().durable.record!;
  assert.equal(original.progress.localCleaned, false); h.signIn(h.b); await until(() => h.chat().galleryRecovery.state.status === 'empty');
  const bScope = createGalleryUploadNamespace(h.namespace.project, h.b); assert.equal((await h.local.journal.hydrate(bScope, guard)).kind, 'empty');
  h.signIn(h.a); await until(() => h.chat().galleryRecovery.state.status === 'confirmed'); h.unmount(); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'confirmed');
  assert.equal(h.calls.filter(c => c.path.endsWith('/submit_gallery_batch')).length, 1);
  h.disk.fault(); const restored = h.chat().galleryUnsettled()!.session;
  assert.equal(await restored.cleanup(), true); assert.equal(await restored.acknowledge(), true);
  assert.equal(h.calls.filter(c => c.path.endsWith('/submit_gallery_batch')).length, 1);
});

test('recovered uncertain account deletion stays hidden until explicit actual server owner and eligibility validation', async t => {
  const h = await providerFixture(); t.after(h.close); const saved = await h.seed();
  const intent = await h.local.journal.prepareDeletion(h.namespace, id(80), guard);
  await h.local.journal.settleDeletion(intent, 'uncertain', guard); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'deletion-pending'); assert.deepEqual(h.calls, []);
  const session = h.chat().gallerySession(id(81), { rideId: null, albumChosen: false, caption: '', websiteOk: false, consent: false, requireRecentAlbum: false, files: [] });
  h.denyRecovery(); assert.equal(await session.validateRecovery(), false);
  assert.equal((await h.local.journal.hydrate(h.namespace, guard)).kind, 'deletion-pending');
  h.denyRecovery(false); assert.equal(await session.validateRecovery(), true); await tick();
  assert.deepEqual(session.snapshot().attempt, saved.plan.attempt);
  assert.ok(h.calls.some(c => c.path === '/auth/v1/user')); assert.ok(h.calls.some(c => c.path === '/rest/v1/members'));
  assert.equal(h.calls.some(c => c.path.startsWith('/storage/') || c.path.endsWith('/submit_gallery_batch')), false);
});

test('stale locally approved membership cannot reveal a retained deletion batch after server eligibility changes', async t => {
  const h = await providerFixture(); t.after(h.close); const saved = await h.seed();
  const intent = await h.local.journal.prepareDeletion(h.namespace, id(80), guard);
  await h.local.journal.settleDeletion(intent, 'uncertain', guard); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'deletion-pending');
  const session = h.chat().gallerySession(id(81), { rideId: null, albumChosen: false, caption: '', websiteOk: false, consent: false, requireRecentAlbum: false, files: [] });
  for (const membership of [{ approval: 'pending', status: 'introduced', account_deleted_on: null },
    { approval: 'approved', status: 'family', account_deleted_on: null },
    { approval: 'approved', status: 'introduced', account_deleted_on: '2026-12-03' }]) {
    h.serverEligibility(membership); assert.equal(await session.validateRecovery(), false);
    assert.equal((await h.local.journal.hydrate(h.namespace, guard)).kind, 'deletion-pending');
    assert.equal(session.snapshot().draft.caption, ''); assert.deepEqual(session.snapshot().draft.files, []);
  }
  h.serverEligibility({ approval: 'approved', status: 'introduced', account_deleted_on: null });
  assert.equal(await session.validateRecovery(), true); assert.deepEqual(session.snapshot().attempt, saved.plan.attempt);
  assert.equal(h.calls.some(c => c.path.endsWith('/gallery_albums') || c.path.startsWith('/storage/') || c.path.endsWith('/submit_gallery_batch')), false);
});

test('native demo remains honestly session-only and never reads the live upload journal', async () => {
  const before = (await deviceOperations()).length;
  const h = demoProviderFixture();
  try { h.signIn('m-ben'); await tick(); assert.equal(h.chat().galleryRecovery.state.status, 'session-only');
    assert.equal(h.chat().homeSafe.capture()(), false); await h.chat().galleryRecovery.reload(); assert.equal(h.chat().galleryRecovery.state.status, 'session-only');
    assert.equal((await deviceOperations()).length, before); }
  finally { h.close(); }
});

test('suspended or Family intervals hide retained native captions and files without erasing the original owner batch', async t => {
  const h = await providerFixture(); t.after(h.close); const saved = await h.seed(h.a, 'Private caption through access change'); h.mount();
  await until(() => h.chat().galleryRecovery.state.status === 'pending'); const session = h.chat().galleryUnsettled()!.session, old = session.capture();
  h.eligibility('suspended'); await tick(); assert.equal(h.chat().galleryUnsettled(), null);
  assert.deepEqual(session.snapshot().draft.files, []); assert.equal(session.snapshot().draft.caption, ''); assert.throws(old, /account|access/i);
  assert.equal(await session.resume(), null); assert.deepEqual(h.calls, []);
  h.eligibility('approved', 'family'); await tick(); assert.equal(h.chat().galleryUnsettled(), null); assert.equal(await session.resume(), null);
  await h.local.files.verify(h.namespace, saved.plan.batchId, saved.plan.objects[0].body, guard);
  h.eligibility('approved', 'introduced'); await until(() => h.chat().galleryRecovery.state.status === 'pending');
  assert.deepEqual(h.chat().galleryUnsettled()!.session.snapshot().attempt, saved.plan.attempt); assert.deepEqual(h.calls, []);
});

test('provider hydration respects a corrupt committed record instead of replacing it with a fresh batch', async t => {
  const h = await providerFixture(); t.after(h.close); const key = await galleryUploadNamespaceKey(h.namespace, digest);
  await h.disk.disk.mkdir(`${key}/journal`); await h.disk.disk.writeNew(`${key}/journal/b-0000000001-${id(90)}.json`, '{broken');
  h.mount(); await until(() => h.chat().galleryRecovery.state.status === 'quarantined'); assert.deepEqual(h.calls, []);
  const session = h.chat().gallerySession(id(91), { rideId: null, albumChosen: true, caption: 'Cannot replace', websiteOk: false, consent: false, requireRecentAlbum: false, files: [] });
  assert.equal(await session.submit(), null); assert.deepEqual(h.calls, []); assert.equal(h.chat().galleryUnsettled(), null);
});
