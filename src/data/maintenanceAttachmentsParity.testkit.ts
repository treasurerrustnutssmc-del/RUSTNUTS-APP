// Shared cases execute the real private journal and attachment store, with only the local file boundary injected.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { canonicaliseMaintenanceAttachment } from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import { captureMaintenanceAttachmentAttempt, type MaintenanceAttachmentAttempt } from '../domain/maintenanceAttachments';
import type { Bike, Member } from '../domain/types';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceAttachmentsDemoStore } from './maintenanceAttachmentsDemo';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import type { ParityCase } from './parityFixture.testkit';

export const maintenanceAttachmentsParityPdf = canonicaliseMaintenanceAttachment(
  new Uint8Array(readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-table.pdf', import.meta.url))), 'application/pdf').bytes;
export const maintenanceAttachmentsParityDigest = createHash('sha256').update(maintenanceAttachmentsParityPdf).digest('hex');

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

export async function maintenanceAttachmentsParityAnswer(c: ParityCase, data: { members: Member[]; bikes: Bike[] }, today: string): Promise<string | null> {
  const owner = data.members.find(m => m.id === String(c.owner ?? 'spanner'))!;
  const actor = data.members.find(m => m.id === c.as) ?? null;
  const me = actor && c.actorApproval ? { ...actor, approval: c.actorApproval as Member['approval'] } : actor;
  const approved = { ...owner, approval: 'approved' as const };
  const bike: Bike = { ...data.bikes[0], id: randomUUID(), memberId: owner.id };
  let bikes = [bike], afterReserve: (() => Promise<void>) | undefined;
  const journal = createMaintenanceDemoStore({ newId: randomUUID, sha256: async text => createHash('sha256').update(text).digest('hex'),
    now: () => `${today}T01:00:00.000Z`, today: () => today });
  const source = () => ({ me, bikes }), seedSource = () => ({ me: approved, bikes });
  const base = journal.api(seedSource), book = await base.openBike(bike.id);
  const entryId = (await base.recordWork(book.id, randomUUID(), { performedOn: today, kind: 'service', summary: 'Synthetic receipt service', odometerKm: null, parts: '', notes: '' })).entryId!;
  const files: MaintenanceAttachmentFiles = { pick: async () => null, startup: async () => {}, handoff: async () => {},
    open: async (attachment, bytes, _guard, onDisposed) => { assert.deepEqual(bytes, maintenanceAttachmentsParityPdf); let disposed = false; return { attachment, uri: `synthetic:${attachment.id}`, dispose: async () => { if (!disposed) { disposed = true; onDisposed?.(); } } }; } };
  const store = createMaintenanceAttachmentsDemoStore(journal, { files, newId: randomUUID, now: () => `${today}T01:00:00.000Z`,
    digest: async bytes => createHash('sha256').update(bytes).digest('hex'), afterReserve: async () => afterReserve?.() });
  const seed = store.api(seedSource), api = store.api(source), attempts: MaintenanceAttachmentAttempt[] = [];
  const attempt = async () => {
    const current = await seed.list(book.id, entryId);
    const value = captureMaintenanceAttachmentAttempt({ requestId: randomUUID(), bookId: book.id, entryId,
      bookRevision: current.bookRevision - (c.staleBook ? 1 : 0), entryRevision: current.entryRevision,
      name: 'Synthetic receipt.pdf', contentType: 'application/pdf', byteSize: maintenanceAttachmentsParityPdf.length, sha256: maintenanceAttachmentsParityDigest }, maintenanceAttachmentsParityPdf);
    attempts.push(value); return value;
  };
  try {
    if (c.seedAttachment) await seed.upload(await attempt());
    if (c.archived) { journal.archiveBike(bike); bikes = []; }
    const before = await seed.list(book.id, entryId);
    if (c.action === 'maintenanceAttachmentRead') {
      const read = await api.read(book.id, entryId, before.items[0].id);
      assert.deepEqual(read.attachment, before.items[0]); await read.dispose();
      assert.equal((await api.list(book.id, entryId)).items.length, 1);
    } else if (c.action === 'maintenanceAttachmentRemove') {
      const result = await api.remove(book.id, entryId, before.items[0].id, before);
      assert.equal(result.changed, true); assert.equal(result.bookRevision, before.bookRevision + 1); assert.equal(result.entryRevision, before.entryRevision + 1);
      assert.equal((await api.list(book.id, entryId)).items.length, 0); assert.equal(store.inspect().bodyBytes, 0);
    } else if (c.action === 'maintenanceAttachmentCapacity') {
      const held = await Promise.all([attempt(), attempt(), attempt(), attempt()]), ready = deferred(), release = deferred(); let count = 0;
      afterReserve = async () => { if (++count === 3) ready.resolve(); await release.promise; };
      const pending = held.slice(0, 3).map(a => api.upload(a));
      try {
        await Promise.race([ready.promise, ...pending.map(p => p.then(() => { throw Error('A held reservation finalized before release.'); }))]);
        assert.equal((await api.list(book.id, entryId)).pendingCount, 3);
        await api.upload(held[3]);
      } finally { release.resolve(); await Promise.allSettled(pending); }
    } else if (c.action === 'maintenanceAttachmentAdd' || c.action === 'maintenanceAttachmentRetry') {
      const value = await attempt(), result = await api.upload(value);
      assert.equal(result.state, 'saved'); if (result.state !== 'saved') throw Error('Receipt was not saved.');
      assert.equal(result.bookRevision, value.intent.bookRevision + 1); assert.equal(result.entryRevision, value.intent.entryRevision + 1);
      if (c.action === 'maintenanceAttachmentRetry') {
        if (c.erasedResult === 'entry') await base.removeEntry(entryId, result.entryRevision);
        else if (c.erasedResult === 'attachment') await api.remove(book.id, entryId, result.attachment.id, result);
        let retry = value;
        if (c.changedPayload) {
          retry = captureMaintenanceAttachmentAttempt({ ...value.intent, ...(c.changedPayload === 'name' ? { name: 'Changed receipt.pdf' } : { bookRevision: value.intent.bookRevision + 1 }) }, value.readBytes());
          attempts.push(retry);
        }
        const again = await api.upload(retry);
        if (c.erasedResult) {
          assert.deepEqual(again, { state: 'removed', requestId: value.intent.requestId });
          assert.deepEqual(await api.check(book.id, entryId, value.intent.requestId), again); assert.equal(store.inspect().bodyBytes, 0);
        } else {
          assert.deepEqual(again, result); const list = await api.list(book.id, entryId);
          assert.equal(list.items.length, 1); assert.equal(list.bookRevision, result.bookRevision); assert.equal(list.entryRevision, result.entryRevision);
        }
      } else {
        const list = await api.list(book.id, entryId); assert.equal(list.items.length, 1); assert.equal(list.pendingCount, 0);
        assert.equal(list.items[0].byteSize, maintenanceAttachmentsParityPdf.length);
      }
    } else throw Error(`Unknown attachment parity action: ${String(c.action)}`);
    return null;
  } catch (error) { return error instanceof Error ? error.message : String(error); }
  finally { attempts.forEach(a => a.dispose()); store.dispose(); }
}
