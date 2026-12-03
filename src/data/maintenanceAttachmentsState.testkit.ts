import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { planningClub } from '../domain/planning.testkit';
import type { Bike, Member } from '../domain/types';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceAttachmentsDemoStore } from './maintenanceAttachmentsDemo';
import { createMaintenanceAttachmentsSession, type MaintenanceAttachmentsIO } from './maintenanceAttachmentsState';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
export const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };
export const pdf = new Uint8Array(readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-table.pdf', import.meta.url)));
export const digest = async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function stateFixture() {
  let member: Member = { ...planningClub().members[0], id: 'm-ben', status: 'family', approval: 'approved' }, generation = 0;
  const bike: Bike = { id: 'owned-bike', memberId: member.id, make: 'Honda', model: 'CB', year: 2010, nickname: null, isProject: false };
  const source = () => ({ me: member, bikes: [bike] });
  const journal = createMaintenanceDemoStore({ newId: randomUUID, sha256: async text => digest(new TextEncoder().encode(text)), now: () => '2026-12-03T00:00:00Z', today: () => '2026-12-03' });
  const base = journal.api(source), book = await base.openBike(bike.id);
  const input = { performedOn: '2026-12-03', kind: 'service' as const, summary: 'Synthetic service', odometerKm: 1000, parts: '', notes: '' };
  await base.recordWork(book.id, randomUUID(), input); const entry = (await base.entries(book.id)).items[0];
  let pickWait: (() => Promise<void>) | undefined, readWait: (() => Promise<void>) | undefined, handoffWait: (() => Promise<void>) | undefined;
  let uploadWait: (() => Promise<void>) | undefined, digestWait: (() => Promise<void>) | undefined, lost = false, absent = false, refuseDispose = false;
  const calls = { picks: 0, upload: [] as string[], reads: 0, handoffs: 0, disposals: 0 }; const selected: Uint8Array[] = [];
  const files: MaintenanceAttachmentFiles = {
    startup: async () => {}, pick: async (_source, guard) => { calls.picks++; await pickWait?.(); guard(); const bytes = pdf.slice(); selected.push(bytes); return { name: 'Receipt.pdf', contentType: 'application/pdf', bytes }; },
    open: async (attachment, _bytes, guard, onDisposed) => { calls.reads++; await readWait?.(); guard(); let disposed = false; return { attachment, uri: `synthetic:${attachment.id}`, dispose: async () => { if (refuseDispose) throw Error('Synthetic cleanup unavailable'); if (!disposed) { disposed = true; calls.disposals++; onDisposed?.(); } } }; },
    handoff: async (_file, guard) => { guard(); calls.handoffs++; await handoffWait?.(); guard(); },
  };
  const demo = createMaintenanceAttachmentsDemoStore(journal, { files, digest, newId: randomUUID, now: () => '2026-12-03T00:00:00Z' });
  const io: MaintenanceAttachmentsIO = { files, digest: async bytes => { await digestWait?.(); return digest(bytes); }, newId: randomUUID,
    begin(local) {
      const key = generation, owner = member.id;
      const guard = () => { local?.(); if (key !== generation || member.id !== owner) throw Error('Account changed'); };
      const api = demo.api(source, guard);
      return { guard, source: () => ({ member, bikes: [bike] }), journal: journal.api(source, guard), api: { ...api,
        upload: async attempt => { calls.upload.push(attempt.intent.requestId); await uploadWait?.(); guard(); const result = await api.upload(attempt); if (lost) throw Error('Reply lost'); return result; },
        check: async (...args) => absent ? { state: 'absent', requestId: args[2] } : api.check(...args),
      } };
    },
  };
  const session = createMaintenanceAttachmentsSession(member.id, book.id, entry.id, () => io);
  return { journal, base, source, book, entry, input, demo, session, io, calls, selected,
    lose(value = true) { lost = value; }, absent(value = true) { absent = value; },
    waitPick(fn?: typeof pickWait) { pickWait = fn; }, waitRead(fn?: typeof readWait) { readWait = fn; }, waitUpload(fn?: typeof uploadWait) { uploadWait = fn; }, waitHandoff(fn?: typeof handoffWait) { handoffWait = fn; },
    waitDigest(fn?: typeof digestWait) { digestWait = fn; },
    refuseDispose(value = true) { refuseDispose = value; },
    replace(id: string) { generation++; member = { ...member, id }; session.retire(); },
    approval(approval: Member['approval']) { member = { ...member, approval }; },
    erase() { journal.eraseOwner(member.id); session.retire(true); },
  };
}
