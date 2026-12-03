import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeCustody, newLoan, type LendingContext, type LendingItem, type LendingStoredLoan } from './lending';
import {
  dateConflict, dateWindowProblem, LendingDateBusinessRefusal, reservationRecord, reservationTiming, sampleLendingInstant, windowsOverlap,
  type LendingDateFailureCode, type LendingWindow, type ReservationRecord,
} from './lendingReservations';
import type { Member } from './types';

const at = '2027-04-02T01:00:00.000Z';
const window = { pickupOn: '2027-04-03', dueOn: '2027-04-05' };
const members = ['owner', 'borrower', 'other'].map((id): Member => ({
  id, chapterId: 'west', fullName: id, roadName: null, status: 'full', approval: 'approved',
  joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false,
}));
const context = (actor: string, today: string): LendingContext => ({
  me: members.find(member => member.id === actor) ?? null, members, authIds: members.map(member => member.id), blocks: [], reports: [], today,
});
const item: LendingItem = {
  id: 'item', ownerId: 'owner', title: 'Torque wrench', category: 'tools', description: 'Wrench and case',
  area: 'Sunshine', state: 'listed', audienceChapterId: 'west', revision: 1, createdAt: at, updatedAt: at, takenDownAt: null,
};
const requested: LendingStoredLoan = {
  ...newLoan(context('borrower', '2027-04-02'), item, {dueOn:window.dueOn, expectedItemRevision:1}, 'dated', at),
  ...window, state: 'date_requested',
};
const unacknowledged: LendingStoredLoan = {
  ...requested, state: 'date_held', acceptedAt: at, acceptedCondition: 'Check the case latch.',
  terms: { title: item.title, description: item.description, category: item.category, area: item.area },
};
const held: LendingStoredLoan = { ...unacknowledged, acknowledgedAt: at };
function record(c: LendingContext, row: LendingStoredLoan, rows: readonly LendingStoredLoan[] = [row], source = item): ReservationRecord {
  const projected = reservationRecord(c, source, row, rows);
  assert.equal(projected?.kind, 'reservation');
  return projected;
}

test('new date requests require a real strictly future pickup and an inclusive return-by date', () => {
  const day = '2027-02-27';
  assert.equal(dateWindowProblem({pickupOn:'2027-02-28', dueOn:'2027-02-28'}, day), null);
  assert.equal(dateWindowProblem({pickupOn:'2028-02-29', dueOn:'9999-12-31'}, day), null);
  const invalid: LendingWindow[] = [
    {pickupOn:day, dueOn:day}, {pickupOn:'2027-02-30', dueOn:'2027-03-01'},
    {pickupOn:'2027-03-01', dueOn:'2027-02-29'}, {pickupOn:'2027-03-02', dueOn:'2027-03-01'},
    {pickupOn:'2027-03-1', dueOn:'2027-03-05'}, {pickupOn:'0000-02-29', dueOn:'2027-03-05'},
    {pickupOn:'2027-03-01\n', dueOn:'2027-03-05'},
  ];
  for (const dates of invalid) assert.ok(dateWindowProblem(dates, day), JSON.stringify(dates));
});

test('closed intervals collide on their shared endpoint and allow adjacent days', () => {
  const sharesEnd = {pickupOn:'2027-04-05', dueOn:'2027-04-05'};
  const nextDay = {pickupOn:'2027-04-06', dueOn:'2027-04-06'};
  assert.equal(windowsOverlap(window, sharesEnd), true);
  assert.equal(windowsOverlap(sharesEnd, window), true);
  assert.equal(windowsOverlap(window, nextDay), false);
  assert.equal(windowsOverlap(nextDay, window), false);
});

test('conflicts include holds and the unsettled slot without inferring custody from dates', () => {
  const d = '2027-04-02';
  const past = {pickupOn:'2027-03-31', dueOn:'2027-04-01'};
  const earlierDue = {pickupOn:'2027-04-02', dueOn:'2027-04-02'};
  const proposed = (row: LendingStoredLoan) => dateConflict(item.id, window, d, [row]);
  assert.equal(activeCustody(held), false);
  const collected: LendingStoredLoan = {...held, state:'out', handedOverAt:at};
  assert.equal(activeCustody(collected), true);
  assert.equal(proposed(held), true);
  assert.equal(proposed({...held, ...past}), false);
  assert.equal(proposed(requested), false);
  assert.equal(proposed({...held, state:'cancelled'}), false);
  assert.equal(proposed({...held, itemId:'elsewhere'}), false);
  assert.equal(dateConflict(item.id, window, d, [held], held.id), false);
  for (const state of ['reserved', 'out', 'return_claimed'] as const) {
    assert.equal(proposed({...collected, state}), true, state);
    assert.equal(proposed({...collected, ...earlierDue, state}), false, state);
    assert.equal(proposed({...collected, ...past, state}), true, state);
  }
  assert.equal(proposed({...collected, ...past, state:'returned'}), false);
});

test('Melbourne approval and agreement last through return day, with an independent collection window', () => {
  const days = [
    ['2027-04-02T12:59:59.999Z', '2027-04-02', 'upcoming', true, false],
    ['2027-04-02T13:00:00.000Z', '2027-04-03', 'pickup_day', true, true],
    ['2027-04-03T13:00:00.000Z', '2027-04-04', 'after_planned_pickup', true, true],
    ['2027-04-04T14:00:00.000Z', '2027-04-05', 'after_planned_pickup', true, true],
    ['2027-04-05T13:59:59.999Z', '2027-04-05', 'after_planned_pickup', true, true],
    ['2027-04-05T14:00:00.000Z', '2027-04-06', 'window_ended', false, false],
  ] as const;
  for (const [instant, expectedDay, timing, mayAgree, mayCollect] of days) {
    const { day } = sampleLendingInstant(() => instant);
    assert.equal(day, expectedDay);
    const owner = context('owner', day);
    const borrower = context('borrower', day);
    assert.equal(record(owner, requested).timing, timing);
    assert.equal(record(owner, held).timing, timing);
    assert.equal(record(owner, requested).actions.includes('accept_dates'), mayAgree);
    assert.equal(record(borrower, unacknowledged).actions.includes('agree_dates'), mayAgree);
    assert.equal(record(owner, held).actions.includes('handover_dates'), mayCollect);
    assert.equal(record(borrower, held).actions.includes('handover_dates'), false);
    assert.equal(record(owner, unacknowledged).actions.includes('handover_dates'), false);
    assert.deepEqual(record(borrower, requested).actions, ['withdraw_dates']);
    assert.deepEqual(record(owner, {...held, state:'cancelled'}).actions, ['remove_date_history']);
  }
});

test('one-day collections close at the next midnight without an after-pickup period', () => {
  const oneDay = {...held, dueOn:'2027-04-03'};
  for (const [day, timing, approve, handover] of [
    ['2027-04-02', 'upcoming', true, false],
    ['2027-04-03', 'pickup_day', true, true],
    ['2027-04-04', 'window_ended', false, false],
  ] as const) {
    assert.equal(reservationTiming('date_held', oneDay as LendingWindow, day), timing);
    assert.equal(record(context('owner', day), {...requested, dueOn:oneDay.dueOn}).actions.includes('accept_dates'), approve);
    assert.equal(record(context('borrower', day), {...oneDay, acknowledgedAt:null}).actions.includes('agree_dates'), approve);
    assert.equal(record(context('owner', day), oneDay).actions.includes('handover_dates'), handover);
  }
  assert.equal(reservationTiming('cancelled', {...window, dueOn:window.pickupOn}, window.pickupOn), 'ended');
});

test('blocked pickup is visible only after agreement and within the dates to both full participants', () => {
  const occupied = {...held, id:'earlier', pickupOn:null, state:'return_claimed' as const, dueOn:'2027-04-02', handedOverAt:at};
  const paused = {...item, state:'paused' as const, revision:2};
  for (const actor of ['owner', 'borrower']) {
    const actorContext = context(actor, '2027-04-05');
    const restricted = {...actorContext, blocks:[{blockerId:'owner', blockedId:'borrower'}]};
    assert.equal(record(actorContext, held, [held, occupied], paused).pickupBlocked, true);
    assert.equal(record(actorContext, held, [held, occupied], paused).actions.includes('handover_dates'), false);
    assert.equal(record(actorContext, held, [held], paused).pickupBlocked, false);
    assert.equal(record(actorContext, held, [held], paused).actions.includes('handover_dates'), actor === 'owner');
    assert.equal(record(actorContext, requested, [requested, occupied], paused).pickupBlocked, false);
    const notAgreed = record(actorContext, unacknowledged, [unacknowledged, occupied], paused);
    assert.equal(notAgreed.pickupBlocked, false);
    assert.equal(notAgreed.actions.includes('agree_dates'), actor === 'borrower');
    const settlement = record(restricted, held, [held, occupied], paused);
    assert.equal(settlement.pickupBlocked, false);
    assert.equal(settlement.counterparty, null);
    assert.equal(settlement.terms, null);
    assert.equal(settlement.acceptedCondition, actor === 'owner' ? held.acceptedCondition : '');
    assert.deepEqual(settlement.actions, ['cancel_dates']);
    assert.equal(record(context(actor, '2027-04-06'), held, [held, occupied], paused).pickupBlocked, false);
    assert.equal(record(actorContext, {...held, state:'cancelled'}, [occupied], paused).pickupBlocked, false);
  }
  assert.equal(reservationRecord(context('other', '2027-04-05'), item, held, [held]), null);
  assert.equal(reservationRecord(context('borrower', '2027-04-05'), item, {...held, borrowerVisible:false}, [held]), null);
});

test('only a collected dated row projects the same private ordinary-loan pointer', () => {
  const c = context('borrower', '2027-04-05');
  const collected = {...held, state:'out' as const, handedOverAt:at};
  assert.deepEqual(reservationRecord(c, item, collected, [collected]), {kind:'loan', loanId:held.id, ...window});
  assert.equal(reservationRecord(c, item, {...held, handedOverAt:at}, [held]), null);
  assert.equal(reservationRecord(c, item, {...collected, pickupOn:null}, [collected]), null);
  assert.equal(reservationRecord(context('other', c.today), item, collected, [collected]), null);
});

test('a decision reads its clock once and returns the same instant used to derive the Melbourne day', () => {
  const instants = ['2027-04-05T13:59:59.999Z','2027-04-05T14:00:00.000Z'];
  let reads = 0;
  assert.deepEqual(sampleLendingInstant(() => instants[reads++]), {at:instants[0], day:'2027-04-05'});
  assert.equal(reads, 1);
});

test('business refusal preserves its specific code without treating generic errors as business refusals', () => {
  const codes: LendingDateFailureCode[] = [
    'stale_day','stale_revision','overlap','physical_slot','window_closed','window_early','duplicate_request','state_changed',
  ];
  for (const code of codes) {
    const error = new LendingDateBusinessRefusal(code, 'Cannot complete the action.');
    assert.ok(error instanceof Error);
    assert.equal(error.code, code);
    assert.equal(error.message, 'Cannot complete the action.');
  }
  assert.equal(new Error('Cannot complete the action.') instanceof LendingDateBusinessRefusal, false);
  assert.equal({code:'P0001',message:'Cannot complete the action.'} instanceof LendingDateBusinessRefusal, false);
});
