// Test-only shared fixture adapter. Executes the real notebook store, not a second rule model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { addDays } from '../domain/dates';
import { MAINTENANCE_GONE, type MaintenanceWorkInput } from '../domain/bikeMaintenance';
import type { Bike, Member } from '../domain/types';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import type { ParityCase } from './parityFixture.testkit';

export async function maintenanceParityAnswer(c: ParityCase, data: { members: Member[]; bikes: Bike[] }, today: string): Promise<string|null> {
  const owner = data.members.find(m => m.id === String(c.owner ?? 'spanner'))!;
  const actor = data.members.find(m => m.id === c.as) ?? null;
  const me = actor && c.actorApproval ? { ...actor, approval: c.actorApproval as Member['approval'] } : actor;
  const bike: Bike = { ...data.bikes[0], id: 'maintenance-bike', memberId: owner.id, nickname: 'Test bike' };
  let bikes = [bike];
  let sequence = 0;
  const store = createMaintenanceDemoStore({
    sha256: async value => createHash('sha256').update(value).digest('hex'),
    newId: () => `maintenance-${++sequence}`, now: () => `${today}T01:00:00.000Z`, today: () => today,
  });
  // Setup represents existing own history before the account's approval changed.
  const seed = store.api(() => ({ me: { ...owner, approval: 'approved' }, bikes }));
  const book = await seed.openBike(bike.id);
  const work: MaintenanceWorkInput = {
    performedOn: String(c.performedOn ?? addDays(today, Number(c.performedDays ?? 0))),
    kind: 'service', summary: 'Oil changed', odometerKm: c.workKm === undefined ? null : Number(c.workKm), parts: '', notes: '',
  };
  if (c.reading !== undefined) await seed.setReading(book.id, book.revision, { odometerKm: Number(c.reading), observedOn: today, correction: false });
  if (c.seedWork) await seed.recordWork(book.id, 'seed-work', { ...work, performedOn: today });
  const task = c.action === 'maintenanceSummary' || c.action === 'maintenanceComplete'
    ? await seed.createTask(book.id, 'seed-task', {
      title: 'Check tyres', dueOn: c.dueDays === undefined ? (c.action === 'maintenanceComplete' ? today : null) : addDays(today, Number(c.dueDays)),
      dueKm: c.dueKm === undefined ? null : Number(c.dueKm),
    }) : null;
  if (c.archived) { store.archiveBike({ ...bike, nickname: 'Final bike label' }); bikes = []; }
  if (c.accountDeleted) store.eraseOwner(owner.id);
  const api = store.api(() => ({ me, bikes }));
  try {
    if (c.action === 'maintenanceOpen') await api.openBike(bike.id);
    else if (c.action === 'maintenanceRead') {
      const loaded = await api.book(book.id);
      if (!loaded) return MAINTENANCE_GONE;
      if (c.archived) { assert.equal(loaded.nickname, 'Final bike label'); assert.ok(loaded.archivedAt); assert.equal(loaded.bikeId, null); }
    } else if (c.action === 'maintenanceWork') {
      await api.recordWork(book.id, 'work-request', work);
      assert.equal((await api.book(book.id))?.odometerKm, c.reading === undefined ? null : Number(c.reading));
    } else if (c.action === 'maintenanceTask') {
      await api.createTask(book.id, 'task-request', { title: 'Check tyres', dueOn: null, dueKm: null });
    } else if (c.action === 'maintenanceSummary') {
      assert.deepEqual((await api.book(book.id))?.taskSummary, { open: 1, due: Number(c.expectedDue), readingNeeded: Number(c.expectedMissing) });
    } else if (c.action === 'maintenanceReading') {
      const current = await api.book(book.id);
      await api.setReading(book.id, current!.revision, { odometerKm: Number(c.newReading), observedOn: today, correction: !!c.correction });
    } else if (c.action === 'maintenanceErase') {
      const current = await api.book(book.id);
      await api.eraseBook(book.id, Number(c.expectedRevision ?? current!.revision));
      assert.equal(await api.book(book.id), null);
    } else if (c.action === 'maintenanceComplete') {
      await api.recordWork(book.id, 'complete-request', work, { taskId: task!.taskId!, revision: Number(c.expectedRevision ?? 1) });
    } else if (c.action === 'maintenanceRetry') {
      const first = await api.recordWork(book.id, 'retry-request', work);
      if (c.erasedResult) await api.removeEntry(first.entryId!, 1);
      const second = await api.recordWork(book.id, 'retry-request', c.changedPayload ? { ...work, summary: 'Changed work' } : work);
      if (c.erasedResult) { assert.equal(second.outcome, 'removed'); assert.equal(second.entryId, null); }
      else assert.deepEqual(second, first);
      assert.equal((await api.entries(book.id)).items.length, c.erasedResult ? 0 : 1);
    } else throw new Error(`Unknown maintenance parity action: ${String(c.action)}`);
    return null;
  } catch (error) { return error instanceof Error ? error.message : String(error); }
}
