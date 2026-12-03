import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planningClub } from '../domain/planning.testkit';
import { captureMaintenanceAttachmentAttempt } from '../domain/maintenanceAttachments';
import type { Bike, Member } from '../domain/types';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceAttachmentsDemoStore } from './maintenanceAttachmentsDemo';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import { MAINTENANCE_GONE } from '../domain/bikeMaintenance';

const digest = async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const pdf = new Uint8Array(readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-table.pdf', import.meta.url)));
const work = { performedOn: '2026-12-03', kind: 'service' as const, summary: 'Synthetic oil service', odometerKm: 1000, parts: '', notes: '' };
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };
async function fixture() {
  let member: Member = { ...planningClub().members[0], id: 'm-ben', status: 'family', approval: 'approved' };
  const bike: Bike = { id: 'synthetic-bike', memberId: member.id, make: 'Honda', model: 'CB', year: 2010, nickname: null, isProject: false };
  let bikes = [bike]; const source = () => ({ me: member, bikes });
  const journal = createMaintenanceDemoStore({ newId: randomUUID, sha256: async text => digest(new TextEncoder().encode(text)), now: () => '2026-12-03T00:00:00Z', today: () => '2026-12-03' });
  const base = journal.api(source), book = await base.openBike(bike.id); await base.recordWork(book.id, randomUUID(), work); const entry = (await base.entries(book.id)).items[0];
  let afterReserve: (() => Promise<void>) | undefined, afterOpen: (() => Promise<void>) | undefined, disposed = 0, refuseDispose = false;
  const files: MaintenanceAttachmentFiles = { pick: async () => null, startup: async () => {}, handoff: async () => {},
    open: async (attachment, bytes, _guard, onDisposed) => { assert.deepEqual(bytes, pdf); await afterOpen?.(); let done = false; return { attachment, uri: `synthetic:${attachment.id}`, dispose: async () => { if (refuseDispose) throw Error('Synthetic cleanup failure'); if (!done) { done = true; disposed++; onDisposed?.(); } } }; } };
  const store = createMaintenanceAttachmentsDemoStore(journal, { files, digest, newId: randomUUID, now: () => '2026-12-03T00:00:00Z', afterReserve: async () => afterReserve?.() });
  const api = store.api(source);
  const attempt = async (requestId = randomUUID(), name = 'Receipt.pdf') => {
    const list = await api.list(book.id, entry.id);
    return captureMaintenanceAttachmentAttempt({ requestId, bookId: book.id, entryId: entry.id, bookRevision: list.bookRevision,
      entryRevision: list.entryRevision, name, contentType: 'application/pdf', byteSize: pdf.length, sha256: await digest(pdf) }, pdf);
  };
  return { journal, base, book, entry, store, api, files, attempt, disposed: () => disposed,
    wait: (fn?: () => Promise<void>) => { afterReserve = fn; },
    waitOpen: (fn?: () => Promise<void>) => { afterOpen = fn; },
    refuseDispose: (value: boolean) => { refuseDispose = value; },
    suspend: () => { member = { ...member, approval: 'suspended' }; }, archive: () => { journal.archiveBike(bike); bikes = []; },
    replace: () => { member = { ...member, id: 'board-not-owner', status: 'full' }; } };
}

test('canonical Family journal attachment adds exactly once, reads privately and retains its removed fingerprint', async () => {
  const f = await fixture(); const attempt = await f.attempt(), result = await f.api.upload(attempt);
  assert.equal(result.state, 'saved'); assert.deepEqual(await f.api.upload(attempt), result);
  const list = await f.api.list(f.book.id, f.entry.id); assert.equal(list.items.length, 1); assert.equal(list.entryRevision, attempt.intent.entryRevision + 1);
  const file = await f.api.read(f.book.id, f.entry.id, list.items[0].id); await file.dispose(); assert.equal(f.disposed(), 1);
  await f.api.remove(f.book.id, f.entry.id, list.items[0].id, list);
  assert.equal((await f.api.check(f.book.id, f.entry.id, attempt.intent.requestId)).state, 'removed');
  assert.equal((await f.api.upload(attempt)).state, 'removed'); assert.equal(f.store.inspect().bodyBytes, 0);
  const changed = captureMaintenanceAttachmentAttempt({ ...attempt.intent, name: 'Different.pdf' }, attempt.readBytes());
  await assert.rejects(f.api.upload(changed), /already used/i);
});

test('demo removal captures the displayed revision pair before its first await', async () => {
  const f = await fixture(); await f.api.upload(await f.attempt());
  const list = await f.api.list(f.book.id, f.entry.id), expected = { bookRevision: list.bookRevision, entryRevision: list.entryRevision };
  const removing = f.api.remove(f.book.id, f.entry.id, list.items[0].id, expected);
  expected.bookRevision = 999; expected.entryRevision = 999;
  assert.equal((await removing).changed, true); assert.equal((await f.api.list(f.book.id, f.entry.id)).items.length, 0);
});
test('demo removal matches canonical already-removed and missing-parent outcomes', async () => {
  const f = await fixture(); await f.api.upload(await f.attempt());
  const list = await f.api.list(f.book.id, f.entry.id), file = list.items[0];
  const absent = await f.api.remove(f.book.id, f.entry.id, randomUUID(), list);
  assert.equal(absent.changed, false); assert.equal(absent.bookRevision, list.bookRevision);
  await assert.rejects(f.api.remove(f.book.id, f.entry.id, randomUUID(), { bookRevision: 999, entryRevision: 999 }), /record changed/i);
  await f.base.removeEntry(f.entry.id, list.entryRevision);
  assert.deepEqual(await f.api.remove(f.book.id, f.entry.id, file.id, list), {
    state: 'removed', attachmentId: file.id, changed: false, bookRevision: null, entryRevision: null,
  });
});

test('reservations count toward three; a fourth concurrent upload is refused before finalization', async () => {
  const f = await fixture(), wait = deferred(); const attempts = await Promise.all([f.attempt(), f.attempt(), f.attempt(), f.attempt()]);
  let reached = 0; const reserved = deferred(); f.wait(async () => { if (++reached === 3) reserved.resolve(); await wait.promise; });
  const first = attempts.slice(0, 3).map(a => f.api.upload(a).catch(error => error)); await reserved.promise;
  assert.equal((await f.api.list(f.book.id, f.entry.id)).pendingCount, 3);
  await assert.rejects(f.api.upload(attempts[3]), /three/i); wait.resolve(); const results = await Promise.all(first);
  assert.equal(results.filter(r => !(r instanceof Error) && r.state === 'saved').length, 1);
  const list = await f.api.list(f.book.id, f.entry.id); assert.equal(list.items.length, 1); assert.equal(list.pendingCount, 0);
});

test('archived and unapproved retained owners can read/remove but cannot reserve another receipt', async () => {
  for (const archive of [false, true]) {
    const f = await fixture(), saved = await f.api.upload(await f.attempt()); assert.equal(saved.state, 'saved');
    if (archive) f.archive(); else f.suspend();
    const list = await f.api.list(f.book.id, f.entry.id); assert.equal(list.items.length, 1);
    await assert.rejects(f.api.upload(await f.attempt()), /approved|removed/i);
    assert.ok(await f.api.read(f.book.id, f.entry.id, list.items[0].id));
    await f.api.remove(f.book.id, f.entry.id, list.items[0].id, list); assert.equal(f.store.inspect().bodyBytes, 0);
  }
});

test('a different present member cannot read the owner list, body, request or remove it', async () => {
  const f = await fixture(), attempt = await f.attempt(); await f.api.upload(attempt); const item = (await f.api.list(f.book.id, f.entry.id)).items[0]; f.replace();
  await assert.rejects(f.api.list(f.book.id, f.entry.id)); await assert.rejects(f.api.read(f.book.id, f.entry.id, item.id));
  await assert.rejects(f.api.check(f.book.id, f.entry.id, attempt.intent.requestId)); await assert.rejects(f.api.remove(f.book.id, f.entry.id, item.id, { bookRevision: 3, entryRevision: 2 }));
});

test('canonical entry edit/archive/removal while upload awaits cannot finalize with new revisions', async () => {
  for (const change of ['edit', 'archive', 'remove', 'erase']) {
    const f = await fixture(), attempt = await f.attempt(), wait = deferred(), entered = deferred();
    f.wait(async () => { entered.resolve(); await wait.promise; }); const uploading = f.api.upload(attempt); const observed = uploading.catch(error => error); await entered.promise;
    if (change === 'edit') await f.base.editWork(f.entry.id, f.entry.revision, { ...work, summary: 'Changed canonical entry' });
    else if (change === 'archive') f.archive();
    else if (change === 'remove') await f.base.removeEntry(f.entry.id, f.entry.revision);
    else f.journal.eraseOwner('m-ben');
    assert.equal(f.store.inspect().bodyBytes, 0); wait.resolve(); const result = await observed;
    assert.ok(result instanceof Error || result.state === 'removed'); assert.equal(f.store.inspect().bodyBytes, 0);
    if (change === 'erase') assert.equal(f.store.inspect().requests.length, 0);
  }
});

test('canonical parent erasure synchronously clears metadata/body and disposes an open private copy', async () => {
  const f = await fixture(); await f.api.upload(await f.attempt()); const list = await f.api.list(f.book.id, f.entry.id);
  await f.api.read(f.book.id, f.entry.id, list.items[0].id); await f.base.removeEntry(f.entry.id, list.entryRevision);
  assert.equal(f.store.inspect().items.length, 0); assert.equal(f.store.inspect().bodyBytes, 0); assert.equal(f.disposed(), 1);
});

test('disposing a preview releases the demo store reference before a later parent erasure', async () => {
  const f = await fixture(); await f.api.upload(await f.attempt()); const list = await f.api.list(f.book.id, f.entry.id);
  const file = await f.api.read(f.book.id, f.entry.id, list.items[0].id); assert.equal(f.store.inspect().openFiles, 1);
  await file.dispose(); assert.equal(f.store.inspect().openFiles, 0); assert.equal(f.store.inspect().items.length, 1);
});

for (const delayed of [false, true]) {
  test(`erasure retains a ${delayed ? 'late' : 'known'} failed file cleanup for store shutdown retry`, async () => {
    const f = await fixture(); await f.api.upload(await f.attempt()); const list = await f.api.list(f.book.id, f.entry.id);
    const entered = deferred(), wait = deferred(); f.refuseDispose(true);
    if (delayed) f.waitOpen(async () => { entered.resolve(); await wait.promise; });
    const reading = f.api.read(f.book.id, f.entry.id, list.items[0].id);
    const observed = reading.catch(error => error);
    if (delayed) await entered.promise; else await reading;
    f.journal.eraseOwner('m-ben'); wait.resolve(); if (delayed) assert.ok(await observed instanceof Error);
    assert.equal(f.store.inspect().requests.length, 0); assert.equal(f.store.inspect().openFiles, 1);
    f.refuseDispose(false); f.store.dispose(); await Promise.resolve();
    assert.equal(f.disposed(), 1); assert.equal(f.store.inspect().openFiles, 0);
  });
}

test('real PDF bytes and computed digest are checked before reservation', async () => {
  const f = await fixture(), valid = await f.attempt();
  const forged = captureMaintenanceAttachmentAttempt({ ...valid.intent, sha256: 'a'.repeat(64) }, valid.readBytes());
  await assert.rejects(f.api.upload(forged), /JPEG|PDF|receipt/i); assert.equal(f.store.inspect().requests.length, 0);
  const bad = new TextEncoder().encode('not a PDF');
  await assert.rejects(f.api.upload(captureMaintenanceAttachmentAttempt({ ...valid.intent, byteSize: bad.length, sha256: await digest(bad) }, bad)));
});

test('missing canonical parent uses the journal refusal while a missing individual receipt uses its own refusal', async () => {
  const f = await fixture();
  await assert.rejects(f.api.list(randomUUID(), f.entry.id), error => error instanceof Error && error.message === MAINTENANCE_GONE);
  await assert.rejects(f.api.read(f.book.id, f.entry.id, randomUUID()), /This receipt is unavailable/);
});
