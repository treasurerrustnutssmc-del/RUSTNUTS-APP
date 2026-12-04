import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceReminderLines, serviceReminderTarget } from './serviceRemindersModel';
import { serviceRemindersFor } from '../domain/serviceReminders';
import type { MaintenanceBook, MaintenanceTask } from '../domain/bikeMaintenance';

const book = { id: 'b', ownerId: 'me', nickname: 'Old faithful', archivedAt: null, odometerKm: 9500, odometerOn: '2026-11-01' } as MaintenanceBook;
const task = { id: 't', bookId: 'b', title: 'Oil', dueOn: '2026-12-04', dueKm: 10000, completedAt: null } as MaintenanceTask;
const snapshot = [{ book, tasks: [task] }];

test('remaining kilometres explicitly refer to the entered reading and its date', () => {
  const row = serviceRemindersFor('me', snapshot, '2026-12-03').upcoming[0];
  const lines = serviceReminderLines(row);
  assert.ok(lines.includes('Due 04/12/2026 · 1 day remaining'));
  assert.ok(lines.includes('9,500 km recorded on 01/11/2026'));
  assert.ok(lines.includes('500 km to due at that reading'));
});

test('missing odometer and due today give actionable facts without an all-clear claim', () => {
  const row = serviceRemindersFor('me', [{ book: { ...book, odometerKm: null, odometerOn: null }, tasks: [{ ...task, dueOn: '2026-12-03' }] }], '2026-12-03').due[0];
  assert.ok(serviceReminderLines(row).includes('Due today · 03/12/2026'));
  assert.ok(serviceReminderLines(row).includes('Add an odometer reading to check the kilometre threshold.'));
});

test('no navigation target after account replacement, task completion or source removal', () => {
  assert.deepEqual(serviceReminderTarget(snapshot, () => true, 'b', 't'), { bookId: 'b' });
  assert.equal(serviceReminderTarget(snapshot, () => false, 'b', 't'), null);
  assert.equal(serviceReminderTarget(snapshot, () => true, 'missing', 't'), null);
  assert.equal(serviceReminderTarget(snapshot, () => true, 'b', 'other'), null);
  assert.equal(serviceReminderTarget([{ book: { ...book, archivedAt: '2026-12-03' }, tasks: [task] }], () => true, 'b', 't'), null);
  assert.equal(serviceReminderTarget([{ book, tasks: [{ ...task, completedAt: '2026-12-03' }] }], () => true, 'b', 't'), null);
});
