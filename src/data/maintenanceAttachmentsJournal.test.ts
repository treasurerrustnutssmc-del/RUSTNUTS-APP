import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { planningClub } from '../domain/planning.testkit';
import type { Bike, Member } from '../domain/types';
import type { MaintenanceWorkInput } from '../domain/bikeMaintenance';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';

const work: MaintenanceWorkInput = { performedOn: '2026-12-03', kind: 'service', summary: 'Oil service', odometerKm: 1000, parts: '', notes: '' };
async function fixture() {
  let member: Member = { ...planningClub().members[0], id: 'demo-owner', approval: 'approved', status: 'family' };
  const bike: Bike = { id: 'demo-bike', memberId: member.id, make: 'Honda', model: 'CB', year: 2010, nickname: null, isProject: false };
  let bikes = [bike], holdHash: (() => Promise<void>) | undefined;
  const journal = createMaintenanceDemoStore({ sha256: async text => { await holdHash?.(); return createHash('sha256').update(text).digest('hex'); }, newId: randomUUID,
    now: () => '2026-12-03T01:00:00Z', today: () => '2026-12-03' });
  const source = () => ({ me: member, bikes }), api = journal.api(source);
  const book = await api.openBike(bike.id), saved = await api.recordWork(book.id, randomUUID(), work);
  const entry = (await api.entries(book.id)).items[0];
  const expected = { bookRevision: (await api.book(book.id))!.revision, entryRevision: entry.revision };
  return { journal, source, api, book, entry, saved, expected,
    suspend() { member = { ...member, approval: 'suspended' }; },
    replace() { member = { ...member, id: 'other-owner' }; },
    archive() { journal.archiveBike(bike); bikes = []; },
    hashWait(wait: () => Promise<void>) { holdHash = wait; } };
}

test('receipt reservation shares the journal queue without changing revisions; add changes both once', async () => {
  const f = await fixture(); let calls = 0;
  const reserve = await f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, f.expected, true, () => { calls++; return false; });
  assert.deepEqual(reserve, f.expected);
  const saved = await f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, f.expected, true, () => { calls++; return true; });
  assert.deepEqual(saved, { bookRevision: f.expected.bookRevision + 1, entryRevision: f.expected.entryRevision + 1 });
  assert.equal(calls, 2); assert.equal((await f.api.book(f.book.id))!.revision, saved.bookRevision);
  assert.equal((await f.api.entries(f.book.id)).items[0].revision, saved.entryRevision);
});
test('two attachment finalizations at the same entry/book revision cannot both commit', async () => {
  const f = await fixture(); let commits = 0;
  const add = () => f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, f.expected, true, () => { commits++; return true; });
  const results = await Promise.allSettled([add(), add()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(commits, 1);
});
test('a book-only change and an entry removal each prevent a stale attachment callback', async () => {
  for (const remove of [false, true]) {
    const f = await fixture(); let commits = 0;
    if (remove) await f.api.removeEntry(f.entry.id, f.entry.revision);
    else await f.api.recordWork(f.book.id, randomUUID(), { ...work, summary: 'Separate tyre entry' });
    await assert.rejects(f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, f.expected, true, () => { commits++; return true; }));
    assert.equal(commits, 0);
  }
});
test('retained Family history permits receipt removal after suspension or archive but refuses another add', async () => {
  for (const archive of [false, true]) {
    const f = await fixture(); if (archive) f.archive(); else f.suspend();
    const expected = { ...f.expected, bookRevision: (await f.api.book(f.book.id))!.revision };
    await assert.rejects(f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, expected, true, () => true));
    const result = await f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, expected, false, () => true);
    assert.equal(result.entryRevision, expected.entryRevision + 1);
  }
});
test('queued receipt work rechecks initiating owner and confirmed erasure after a journal wait', async () => {
  for (const erased of [false, true]) {
    const f = await fixture(); let release!: () => void, entered!: () => void, commits = 0;
    const wait = new Promise<void>(r => { release = r; }), reached = new Promise<void>(r => { entered = r; });
    f.hashWait(async () => { entered(); await wait; });
    const blocking = f.api.recordWork(f.book.id, randomUUID(), work).catch(() => undefined); await reached;
    const pending = f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, f.expected, true, () => { commits++; return true; });
    if (erased) f.journal.eraseOwner('demo-owner'); else f.replace();
    release(); await blocking; await assert.rejects(pending); assert.equal(commits, 0);
  }
});
test('a caller cannot change captured revisions while the journal mutation waits', async () => {
  const f = await fixture(); let release!: () => void, entered!: () => void, commits = 0;
  const wait = new Promise<void>(r => { release = r; }), reached = new Promise<void>(r => { entered = r; });
  f.hashWait(async () => { entered(); await wait; });
  const blocking = f.api.recordWork(f.book.id, randomUUID(), work); await reached;
  const expected = { ...f.expected };
  const pending = f.journal.mutateAttachment(f.source, () => {}, f.book.id, f.entry.id, expected, true, () => { commits++; return true; });
  expected.bookRevision++; release(); await blocking;
  await assert.rejects(pending); assert.equal(commits, 0);
});
