import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { loadServiceReminders } from './serviceReminders';
import { createMaintenanceRead } from './bikeMaintenanceState';
import type { MaintenanceApi, MaintenanceBook, MaintenanceTask } from '../domain/bikeMaintenance';
import { planningClub } from '../domain/planning.testkit';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';

const book = (id: string, extra: Partial<MaintenanceBook> = {}) => ({ id, ownerId: 'me', archivedAt: null, ...extra }) as MaintenanceBook;
const task = (id: string, bookId = 'b', extra: Partial<MaintenanceTask> = {}) => ({ id, bookId, revision: 1, ...extra }) as MaintenanceTask;
const api = (extra: Partial<MaintenanceApi> = {}) => ({
  listBooks: async () => [book('b')], book: async (id: string) => book(id),
  tasks: async () => ({ items: [task('t')], nextCursor: null }), ...extra,
}) as MaintenanceApi;

test('reads every page and returns latest book reading; never reads work entries', async () => {
  const cursors: (string | undefined)[] = [];
  const result = await loadServiceReminders(api({
    tasks: async (_id, cursor) => { cursors.push(cursor); return cursor ? { items: [task('second')], nextCursor: null } : { items: [task('first')], nextCursor: 'next' }; },
    book: async id => book(id, { odometerKm: 12345 }),
    entries: async () => { throw new Error('Must not read work notes'); },
  }), 'me', () => true);
  assert.deepEqual(cursors, [undefined, 'next']);
  assert.deepEqual(result[0].tasks.map(t => t.id), ['first', 'second']);
  assert.equal(result[0].book.odometerKm, 12345);
});

test('skips archived bikes and withdraws a bike removed during collection', async () => {
  const calls: string[] = [];
  const result = await loadServiceReminders(api({
    listBooks: async () => [book('old', { archivedAt: '2026-12-01' }), book('b')],
    tasks: async id => { calls.push(id); return { items: [task('t')], nextCursor: null }; },
    book: async id => book(id, { archivedAt: '2026-12-03' }),
  }), 'me', () => true);
  assert.deepEqual(calls, ['b']);
  assert.deepEqual(result, []);
});

test('foreign owner, changed owner, mismatched source and vanished history fail closed', async () => {
  for (const override of [
    { listBooks: async () => [book('b', { ownerId: 'other' })] },
    { book: async () => book('b', { ownerId: 'other' }) },
    { book: async () => book('different') },
    { book: async () => null },
    { tasks: async () => ({ items: [task('t', 'different')], nextCursor: null }) },
  ]) await assert.rejects(loadServiceReminders(api(override), 'me', () => true), /unavailable|changed/i);
});

test('duplicate books, repeated cursors and repeated task ids are refused, not double counted', async () => {
  for (const override of [
    { listBooks: async () => [book('b'), book('b')] },
    { tasks: async () => ({ items: [task('t')], nextCursor: 'loop' }) },
    { tasks: async () => ({ items: [task('t'), task('t')], nextCursor: null }) },
  ]) await assert.rejects(loadServiceReminders(api(override), 'me', () => true), /refresh/i);
});

test('revoked authority prevents a next request and discards a late response', async () => {
  let current = true;
  let taskCalls = 0;
  await assert.rejects(loadServiceReminders(api({
    listBooks: async () => { current = false; return [book('b')]; },
    tasks: async () => { taskCalls++; return { items: [], nextCursor: null }; },
  }), 'me', () => current), /account changed/i);
  assert.equal(taskCalls, 0);
  current = true;
  await assert.rejects(loadServiceReminders(api({ tasks: async () => { current = false; return { items: [task('t')], nextCursor: null }; } }), 'me', () => current), /account changed/i);
});

test('read failure clears all previous rows and does not return a partially loaded summary', async () => {
  const state = createMaintenanceRead<Awaited<ReturnType<typeof loadServiceReminders>> | null>(null);
  await state.load(() => loadServiceReminders(api(), 'me', () => true));
  assert.equal(state.snapshot().data?.length, 1);
  await state.load(() => loadServiceReminders(api({
    listBooks: async () => [book('b'), book('c')],
    tasks: async id => { if (id === 'c') throw new Error('Connection interrupted'); return { items: [task('t')], nextCursor: null }; },
  }), 'me', () => true));
  assert.equal(state.snapshot().data, null);
  assert.equal(state.snapshot().error, 'Connection interrupted');
});

test('reset during a slow read never republishes a previous session result', async () => {
  let resolve!: (value: MaintenanceBook[]) => void;
  const state = createMaintenanceRead<Awaited<ReturnType<typeof loadServiceReminders>> | null>(null);
  const pending = state.load(() => loadServiceReminders(api({ listBooks: () => new Promise(r => { resolve = r; }) }), 'me', () => true));
  state.reset(); resolve([book('b')]); await pending;
  assert.equal(state.snapshot().data, null);
});

test('task deletion, completion or insertion during collection refuses a mixed revision snapshot', async () => {
  for (const mutation of ['delete', 'complete', 'insert'] as const) {
    const me = { ...planningClub().members[0], id: 'me', approval: 'approved' as const };
    const bikes = [{ id: 'bike', memberId: 'me', make: 'Honda', model: 'CB', year: 2010, nickname: null, isProject: false }];
    const store = createMaintenanceDemoStore({ sha256: async text => createHash('sha256').update(text).digest('hex'), newId: randomUUID, now: () => '2026-12-03T01:00:00Z', today: () => '2026-12-03' });
    const original = store.api(() => ({ me, bikes }));
    const b = await original.openBike('bike');
    await original.createTask(b.id, randomUUID(), { title: 'Oil', dueOn: '2026-12-03', dueKm: null });
    const racing = { ...original, tasks: async (id: string, cursor?: string) => {
      const page = await original.tasks(id, cursor);
      const t = page.items[0];
      if (mutation === 'delete') await original.removeTask(t.id, t.revision);
      else if (mutation === 'complete') await original.recordWork(id, randomUUID(), { performedOn: '2026-12-03', kind: 'service', summary: 'Done', odometerKm: null, parts: '', notes: '' }, { taskId: t.id, revision: t.revision });
      else await original.createTask(id, randomUUID(), { title: 'New task', dueOn: '2026-12-03', dueKm: null });
      return page;
    } };
    await assert.rejects(loadServiceReminders(racing, 'me', () => true), /changed.*refresh/i, mutation);
    const refreshed = await loadServiceReminders(original, 'me', () => true);
    assert.equal(refreshed[0].tasks.filter(t => !t.completedAt).length, mutation === 'insert' ? 2 : 0);
  }
});
