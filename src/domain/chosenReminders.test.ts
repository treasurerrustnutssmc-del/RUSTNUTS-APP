import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  borrowedDueOn, chosenReminderCapabilities, chosenReminderWindow, serviceDueOn,
} from './chosenReminders';
import {
  reminderActors, reminderLoan, reminderService,
} from '../data/chosenRemindersParity.testkit';

const day = '2026-12-04';

test('today’s active linked service task qualifies without a kilometre reading', async () => {
  const { owner, family } = reminderActors(day);
  for (const actor of [owner, family]) {
    const source = await reminderService(day, actor);
    assert.ok(source.book && source.task);
    assert.equal(source.book.odometerKm, null);
    assert.equal(source.task.dueKm, 12000);
    assert.equal(chosenReminderCapabilities(actor, true).service, true);
    assert.equal(serviceDueOn(day, actor.id, source.book, source.task, source.bikeOwnerId), true);
  }
});

test('service reminders require today’s date, own active book, linked bike and an unfinished task', async () => {
  const { owner, borrower } = reminderActors(day);
  for (const scenario of [
    'distance-only', 'due-yesterday', 'due-tomorrow', 'wrong-owner', 'wrong-bike-owner',
    'missing-bike', 'detached', 'archived', 'completed', 'another-book', 'erased',
  ] as const) {
    const { book, task, bikeOwnerId } = await reminderService(day, owner, scenario, borrower.id);
    assert.equal(serviceDueOn(day, owner.id, book, task, bikeOwnerId), false, scenario);
  }
});

test('a same-day physical loan qualifies only in full borrower view', async () => {
  const { owner, borrower, other } = reminderActors(day);
  for (const scenario of ['out', 'paused', 'dated-out'] as const) {
    const { view, pairAllowed } = await reminderLoan(day, borrower, owner, scenario);
    assert.equal(pairAllowed, true, scenario);
    assert.equal(view?.visibility, 'participant', scenario);
    assert.ok(view?.handedOverAt, scenario);
    assert.equal(borrowedDueOn(day, view), true, scenario);
  }
  const { view: ownerView } = await reminderLoan(day, owner, owner, 'out', borrower);
  assert.equal(ownerView?.role, 'owner');
  assert.equal(borrowedDueOn(day, ownerView), false);
  assert.equal(borrowedDueOn(day, (await reminderLoan(day, other, owner, 'out', borrower)).view), false);
});

test('nonphysical, returned, private or restricted loans do not qualify', async () => {
  const { owner, borrower } = reminderActors(day);
  for (const scenario of [
    'reserved', 'missing-handover', 'return-claimed', 'returned', 'hidden', 'hidden-history', 'lender-blocks',
    'borrower-blocks', 'lender-reports', 'borrower-reports', 'wrong-chapter', 'taken-down',
    'erased-lender', 'erased-borrower', 'dated-held', 'dated-expired', 'due-yesterday',
  ] as const) {
    const { view } = await reminderLoan(day, borrower, owner, scenario);
    assert.equal(borrowedDueOn(day, view), false, scenario);
  }
});

test('only known roster statuses receive personal reminder capabilities', () => {
  const {owner} = reminderActors(day);
  for (const status of ['introduced','fng','full','nomad','supporter','family','legacy'] as const) {
    const member = {...owner,status};
    assert.deepEqual(chosenReminderCapabilities(member,true),{service:true,borrowed:status !== 'family'},status);
    assert.deepEqual(chosenReminderCapabilities({...member,postingRulesAcceptedOn:null},true),
      {service:status === 'family',borrowed:false},status);
  }
  for (const status of [undefined,null,'future-status','constructor']) {
    const member = {...owner};
    Reflect.set(member,'status',status);
    assert.deepEqual(chosenReminderCapabilities(member,true),{service:false,borrowed:false},String(status));
  }
});

test('current approval, auth and posting-rules agreement gate the appropriate categories', () => {
  const { owner, family } = reminderActors(day);
  const neither = { service: false, borrowed: false };
  assert.deepEqual(chosenReminderCapabilities(owner, true), { service: true, borrowed: true });
  assert.deepEqual(chosenReminderCapabilities({ ...family, postingRulesAcceptedOn: null }, true), { service: true, borrowed: false });
  assert.deepEqual(chosenReminderCapabilities(null, true), neither);
  assert.deepEqual(chosenReminderCapabilities(owner, false), neither);
  for (const approval of ['pending', 'suspended', 'declined'] as const) {
    assert.deepEqual(chosenReminderCapabilities({ ...owner, approval }, true), neither);
  }
  for (const postingRulesAcceptedOn of [null, undefined, '', 'invalid']) {
    assert.deepEqual(chosenReminderCapabilities({ ...owner, postingRulesAcceptedOn }, true), neither);
  }
});

test('Melbourne morning bounds follow each clock change and exclude 09:15', () => {
  for (const [day, start, end] of [
    ['2026-10-04', '2026-10-03T22:00:00.000Z', '2026-10-03T22:15:00.000Z'],
    ['2026-04-05', '2026-04-04T23:00:00.000Z', '2026-04-04T23:15:00.000Z'],
  ]) {
    const startsAt = Date.parse(start);
    const endsAt = Date.parse(end);
    assert.equal(chosenReminderWindow(new Date(startsAt - 1).toISOString()), null);
    assert.deepEqual(chosenReminderWindow(start), { day, startsAt, endsAt });
    assert.deepEqual(chosenReminderWindow(new Date(endsAt - 1).toISOString()), { day, startsAt, endsAt });
    assert.equal(chosenReminderWindow(end), null);
  }
});
