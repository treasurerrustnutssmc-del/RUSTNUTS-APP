import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceRemindersFor } from './serviceReminders';
import type { MaintenanceBook, MaintenanceTask } from './bikeMaintenance';

const book = (id: string, extra: Partial<MaintenanceBook> = {}): MaintenanceBook => ({
  id, ownerId: 'me', bikeId: id, make: 'Honda', model: 'CB', year: 2020, nickname: id,
  archivedAt: null, odometerKm: 10000, odometerOn: '2026-12-01', revision: 1,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  taskSummary: { open: 0, due: 0, readingNeeded: 0 }, ...extra,
});
const task = (id: string, bookId: string, extra: Partial<MaintenanceTask> = {}): MaintenanceTask => ({
  id, bookId, title: id, dueOn: '2026-12-03', dueKm: null, completedAt: null,
  revision: 1, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...extra,
});
const ids = (rows: { task: MaintenanceTask }[]) => rows.map(r => r.task.id);

test('date or recorded kilometres can make a task due, including exact thresholds', () => {
  const result = serviceRemindersFor('me', [{ book: book('b'), tasks: [
    task('date', 'b'), task('km', 'b', { dueOn: '2027-01-01', dueKm: 10000 }),
    task('old', 'b', { dueOn: '2026-11-30' }), task('later', 'b', { dueOn: '2026-12-04', dueKm: 10001 }),
  ] }], '2026-12-03');
  assert.deepEqual(ids(result.due), ['old', 'date', 'km']);
  assert.deepEqual(ids(result.upcoming), ['later']);
  assert.equal(result.upcoming[0].due.kmRemaining, 1);
});

test('missing readings remain visible even when a date threshold has already passed', () => {
  const result = serviceRemindersFor('me', [{ book: book('b', { odometerKm: null, odometerOn: null }), tasks: [
    task('unknown', 'b', { dueOn: null, dueKm: 500 }),
    task('date-due', 'b', { dueKm: 500 }),
  ] }], '2026-12-03');
  assert.deepEqual(ids(result.readingNeeded), ['unknown']);
  assert.deepEqual(ids(result.due), ['date-due']);
  assert.equal(result.due[0].due.readingMissing, true);
});

test('does not infer mileage from the age of a reading or invent an upcoming-date window', () => {
  const result = serviceRemindersFor('me', [{ book: book('b', { odometerOn: '2020-01-01' }), tasks: [
    task('distance', 'b', { dueOn: null, dueKm: 10001 }),
    task('future', 'b', { dueOn: '2029-12-03' }),
  ] }], '2026-12-03');
  assert.deepEqual(ids(result.upcoming), ['future', 'distance']);
  assert.equal(result.upcoming[1].book.odometerOn, '2020-01-01');
});

test('excludes completed, removed-bike, foreign-owner and mismatched-book tasks', () => {
  const result = serviceRemindersFor('me', [
    { book: book('mine'), tasks: [task('active', 'mine'), task('done', 'mine', { completedAt: '2026-12-02T00:00:00Z' }), task('wrong', 'elsewhere')] },
    { book: book('removed', { archivedAt: '2026-12-02T00:00:00Z' }), tasks: [task('paused', 'removed')] },
    { book: book('other', { ownerId: 'someone-else' }), tasks: [task('private', 'other')] },
  ], '2026-12-03');
  assert.deepEqual(ids(result.due), ['active']);
  assert.deepEqual(result.readingNeeded, []);
  assert.deepEqual(result.upcoming, []);
});

test('same thresholds have stable bike/title/id order without mutating inputs', () => {
  const tasks = [task('z', 'b', { title: 'Tyres' }), task('a', 'b', { title: 'Oil' })];
  const snapshot = [{ book: book('b', { nickname: 'Zulu' }), tasks }, { book: book('a', { nickname: 'Alpha' }), tasks: [task('first', 'a')] }];
  const before = structuredClone(snapshot);
  assert.deepEqual(ids(serviceRemindersFor('me', snapshot, '2026-12-03').due), ['first', 'a', 'z']);
  assert.deepEqual(snapshot, before);
});

test('a new Melbourne club date updates due groups and invalid dates are refused', () => {
  const snapshot = [{ book: book('b'), tasks: [task('tomorrow', 'b', { dueOn: '2026-12-04' })] }];
  assert.equal(serviceRemindersFor('me', snapshot, '2026-12-03').due.length, 0);
  assert.equal(serviceRemindersFor('me', snapshot, '2026-12-04').due.length, 1);
  assert.throws(() => serviceRemindersFor('me', snapshot, '2026-02-30'), /date/i);
});
