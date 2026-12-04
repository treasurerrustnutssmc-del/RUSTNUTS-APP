import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  borrowedDueOn, chosenReminderCapabilities, chosenReminderWindow, serviceDueOn,
  type Category, type ChoiceChange, type ChoiceSnapshot,
} from '../domain/chosenReminders';
import {
  ChosenReminderRefusal, createChosenRemindersDemo, type ChosenReminderActor, type ChosenRemindersDemoState,
} from './chosenRemindersDemo';
import type { ParityCase } from './parityFixture.testkit';
import { addDays } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import {
  applyLoanAction, eraseLendingAccount, lendingPairAllowed, loanView, newLoan, setItemState,
  type LendingContext, type LendingItem, type LendingStoredLoan, type LoanAction,
} from '../domain/lending';
import type { Bike, Member } from '../domain/types';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { buildDemoData } from './demoData';
import { createLendingDemoStore } from './lending/lendingDemo';
import type { LendingCommand } from './lending/lendingSession';

const digest = async (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const at = (day: string) => `${day}T01:00:00.000Z`;

export function reminderActors(day: string) {
  const { members } = buildDemoData(new Date(at(day)));
  const byId = (id: string) => {
    const member = members.find(row => row.id === id);
    assert.ok(member);
    return member;
  };
  return { owner: byId('m-torque'), borrower: byId('m-rusty'), other: byId('m-ace'), family: byId('m-kerry') };
}

const serviceScenarios = [
  'due', 'distance-only', 'due-yesterday', 'due-tomorrow', 'wrong-owner', 'wrong-bike-owner',
  'missing-bike', 'detached', 'archived', 'completed', 'another-book', 'erased',
] as const;
type ServiceScenario = typeof serviceScenarios[number];

export async function reminderService(day: string, recipient: Member, scenario: ServiceScenario = 'due', otherId = 'other') {
  const owner = scenario === 'wrong-owner' ? { ...recipient, id: otherId } : recipient;
  const bike: Bike = {
    id: 'd09-bike', memberId: owner.id, make: 'Fixture', model: 'Bike', year: 2020, nickname: null, isProject: false,
  };
  let bikes = [bike];
  let sequence = 0;
  const store = createMaintenanceDemoStore({
    now: () => at(day), today: () => day, newId: () => `d09-service-${++sequence}`, sha256: digest,
  });
  const api = store.api(() => ({ me: owner, bikes }));
  const book = await api.openBike(bike.id);
  const offset = scenario === 'due-yesterday' ? -1 : scenario === 'due-tomorrow' ? 1 : 0;
  const saved = await api.createTask(book.id, 'd09-create-task', {
    title: 'Oil change', dueOn: scenario === 'distance-only' ? null : addDays(day, offset), dueKm: 12000,
  });
  if (scenario === 'completed') {
    assert.ok(saved.taskId);
    await api.recordWork(book.id, 'd09-complete-task', {
      performedOn: day, kind: 'service', summary: 'Oil changed', odometerKm: null, parts: '', notes: '',
    }, { taskId: saved.taskId, revision: 1 });
  }
  if (scenario === 'archived') store.archiveBike(bike);
  if (scenario === 'erased') store.eraseOwner(owner.id);
  if (scenario === 'wrong-bike-owner') bikes = [{ ...bike, memberId: otherId }];
  if (scenario === 'missing-bike') bikes = [];
  const stored = store.inspect();
  const active = stored.books[0] ?? null;
  const task = stored.tasks[0] ?? null;
  return {
    book: active && scenario === 'detached' ? { ...active, bikeId: null } : active,
    task: task && scenario === 'another-book' ? { ...task, bookId: 'd09-unrelated-book' } : task,
    bikeOwnerId: bikes.find(b => b.id === active?.bikeId)?.memberId ?? null,
  };
}

const loanScenarios = [
  'out', 'paused', 'reserved', 'missing-handover', 'return-claimed', 'returned', 'hidden', 'hidden-history',
  'lender-blocks', 'borrower-blocks', 'lender-reports', 'borrower-reports', 'wrong-chapter', 'taken-down',
  'erased-lender', 'erased-borrower', 'dated-held', 'dated-expired', 'dated-out', 'due-yesterday',
] as const;
type LoanScenario = typeof loanScenarios[number];

export async function reminderLoan(day: string, recipient: Member, owner: Member, scenario: LoanScenario, borrower = recipient) {
  const origin = addDays(day, -3);
  const dueOn = scenario === 'due-yesterday' || scenario === 'dated-expired' ? addDays(day, -1) : day;
  const members = [owner, borrower];
  let authIds = members.map(m => m.id);
  if (!authIds.includes(recipient.id)) authIds.push(recipient.id);
  const context = (me: Member, today = day): LendingContext => ({
    me, today, members, authIds, blocks: [], reports: [],
  });
  const fixture: LendingItem = {
    id: 'd09-loan-item', category: 'tools', title: 'Torque wrench', description: '', area: '',
    ownerId: owner.id, audienceChapterId: borrower.chapterId, state: 'listed', revision: 1,
    createdAt: at(origin), updatedAt: at(origin), takenDownAt: null,
  };
  let item = fixture;
  let loan: LendingStoredLoan;
  if (scenario === 'dated-held' || scenario === 'dated-expired' || scenario === 'dated-out') {
    let active = context(borrower, origin);
    let sequence = 0;
    const state = { items: [item], loans: [] as LendingStoredLoan[], receipts: new Map() };
    const store = createLendingDemoStore({
      now: () => at(active.today), context: () => active, newId: () => `d09-lending-${++sequence}`, sha256: digest,
    }, state);
    const send = (me: Member, today: string, command: Omit<LendingCommand, 'requestId'>) => {
      active = context(me, today);
      return store.execute({ ...command, requestId: `d09-request-${++sequence}` }, () => {});
    };
    const pickupOn = addDays(origin, 1);
    const { reservationId } = await send(borrower, origin, {
      operation: 'request_dates', itemId: item.id, input: { pickupOn, dueOn, expectedItemRevision: 1, expectedDay: origin },
    });
    assert.ok(reservationId);
    const action = (
      actor: Member, today: string, operation: 'accept_dates' | 'agree_dates' | 'handover_dates', expectedRevision: number,
    ) => send(actor, today, { operation, loanId: reservationId, expectedRevision, input: { expectedDay: today } });
    await action(owner, origin, 'accept_dates', 1);
    await action(borrower, origin, 'agree_dates', 2);
    if (scenario === 'dated-out') await action(owner, pickupOn, 'handover_dates', 3);
    loan = state.loans[0];
    active = context(borrower, day);
    const reservation = store.getReservation(loan.id);
    assert.equal(reservation?.kind, scenario === 'dated-out' ? 'loan' : 'reservation');
    if (reservation?.kind === 'reservation') {
      assert.equal(reservation.timing, scenario === 'dated-expired' ? 'window_ended' : 'after_planned_pickup');
    }
  } else {
    loan = newLoan(context(borrower, origin), item, { dueOn, expectedItemRevision: 1 }, 'd09-loan', at(origin));
    const step = (me: Member, operation: LoanAction, today = origin) => {
      ({ item, loan } = applyLoanAction(context(me, today), item, loan, operation, {}, [loan], at(today)));
    };
    step(owner, 'accept');
    step(borrower, 'acknowledge');
    if (scenario !== 'reserved') step(owner, 'handover');
    if (scenario === 'paused') ({ item } = setItemState(context(owner), item, [loan], 'paused', at(day)));
    if (scenario === 'missing-handover') loan = { ...loan, handedOverAt: null };
    if (scenario === 'return-claimed' || scenario === 'returned' || scenario === 'hidden-history') step(borrower, 'claim_return', day);
    if (scenario === 'returned' || scenario === 'hidden-history') step(owner, 'confirm_return', day);
    if (scenario === 'hidden-history') step(borrower, 'remove_my_history', day);
    if (scenario === 'hidden') loan = { ...loan, borrowerVisible: false };
  }

  const erased = scenario === 'erased-lender' ? owner.id : scenario === 'erased-borrower' ? borrower.id : null;
  if (erased) {
    authIds = authIds.filter(id => id !== erased);
    const data = eraseLendingAccount(erased, [item], [loan], at(day));
    item = data.items[0];
    loan = data.loans[0];
  }
  const reader: LendingContext = {
    ...context(scenario === 'wrong-chapter' ? { ...recipient, chapterId: 'different-chapter' } : recipient),
    blocks: scenario === 'lender-blocks' ? [{ blockerId: owner.id, blockedId: borrower.id }]
      : scenario === 'borrower-blocks' ? [{ blockerId: borrower.id, blockedId: owner.id }] : [],
    reports: scenario === 'lender-reports' ? [{ targetId: item.id, reporterId: owner.id }]
      : scenario === 'borrower-reports' ? [{ targetId: item.id, reporterId: borrower.id }] : [],
  };
  if (scenario === 'taken-down') item = { ...item, takenDownAt: at(day) };
  return { view: loanView(reader, item, loan), pairAllowed: lendingPairAllowed(reader, item, loan) };
}

const parityId = (sequence: number) => `00000000-0000-4000-8000-${sequence.toString(16).padStart(12, '0')}`;
const command = (snapshot: ChoiceSnapshot, category: Category, enabled: boolean): ChoiceChange => ({
  category, enabled, expectedEpoch: snapshot.consentEpoch, expectedRevision: snapshot.revision,
});

export async function chosenReminderAnswer(
  c: ParityCase,
  data: { members: Member[] },
  day: string,
  createStore = createChosenRemindersDemo,
): Promise<string | null> {
  const byId = (id: string | null) => data.members.find(member => member.id === id) ?? null;
  const member = byId(c.as);
  let actor: ChosenReminderActor = {
    member: member && {
      ...member,
      approval: c.familyApproval === true ? 'approved' : member.approval,
      postingRulesAcceptedOn: c.rulesNotAgreed === true ? null : member.postingRulesAcceptedOn,
    },
    hasAuth: member !== null,
  };

  if (c.action === 'chosenReminderWindow') {
    const window = chosenReminderWindow(String(c.at));
    if (window === null) return 'D09_OUTSIDE_WINDOW';
    assert.deepEqual(window, { day: c.day, startsAt: Date.parse(String(c.start)), endsAt: Date.parse(String(c.end)) });
    return null;
  }

  const capable = chosenReminderCapabilities(actor.member, actor.hasAuth);
  if (c.action === 'chosenReminderService' || c.action === 'chosenReminderBorrowed') {
    assert.ok(actor.member);
    const { member: recipient } = actor;
    if (c.action === 'chosenReminderService') {
      assert.ok(serviceScenarios.includes(c.scenario as ServiceScenario), `Unknown service scenario: ${String(c.scenario)}`);
      const { book, task, bikeOwnerId } = await reminderService(day, recipient, c.scenario as ServiceScenario, 'torque');
      return capable.service && serviceDueOn(day, recipient.id, book, task, bikeOwnerId) ? null : 'D09_NO_DUE_SOURCE';
    }
    assert.ok(loanScenarios.includes(c.scenario as LoanScenario), `Unknown loan scenario: ${String(c.scenario)}`);
    const lender = byId('torque');
    const borrower = c.borrower ? byId(String(c.borrower)) : recipient;
    assert.ok(lender && borrower && lender.id !== borrower.id);
    const { view } = await reminderLoan(day, recipient, lender, c.scenario as LoanScenario, borrower);
    return capable.borrowed && borrowedDueOn(day, view) ? null : 'D09_NO_DUE_SOURCE';
  }

  let sequence = 0;
  let now = at(day);
  const state: ChosenRemindersDemoState = { authority: new Map(), prefs: new Map(), erased: new Set() };
  const store = createStore({ newId: () => parityId(++sequence), now: () => now }, state);
  const bind = () => store.bind({ memberId: c.as ?? '', readActor: () => actor, guard: () => {} });
  const api = bind();
  if (c.erased && c.as) store.erase(c.as);
  const initial: ChoiceSnapshot = {
    memberId: c.as ?? '', consentEpoch: parityId(1), revision: 0,
    service: false, borrowed: false, delivery: 'held', tap: 'direct',
  };

  try {
    if (c.action === 'chosenReminderUnissued') {
      const write = await api.set(command(initial, 'service', true));
      assert.deepEqual(write, { outcome: 'conflict', snapshot: initial });
      assert.equal(state.prefs.size, 0);
      assert.equal((await api.set(command(await api.read(null), 'service', true))).outcome, 'saved');
      return null;
    }
    const first = await api.read(c.unknownKey ? parityId(99) : null);
    assert.deepEqual(first, { ...initial, tap: c.unknownKey ? 'unavailable' : 'direct' });
    assert.equal(state.prefs.size, 0);
    if (c.action === 'chosenReminderRead') return null;

    if (c.action === 'chosenReminderSet') {
      assert.ok(c.category === 'service' || c.category === 'borrowed');
      const write = await api.set(command(first, c.category, true));
      assert.deepEqual(write, { outcome: 'saved', snapshot: { ...initial, revision: 1, [c.category]: true } });
      return null;
    }
    if (c.action === 'chosenReminderSameChoice') {
      const change = command(first, 'service', true);
      const writes = await Promise.all([api.set(change), bind().set(change)]);
      const current = { ...initial, service: true, revision: 1 };
      assert.deepEqual(writes, [{ outcome: 'saved', snapshot: current }, { outcome: 'conflict', snapshot: current }]);
      return null;
    }
    if (c.action !== 'chosenReminderTransition') throw new Error(`Unknown chosen reminder parity action: ${String(c.action)}`);

    assert.ok(actor.member && c.as);
    assert.ok(c.category === 'service' || c.category === 'borrowed');
    assert.ok(c.transition === 'approval' || c.transition === 'family');
    assert.ok(c.seed === 'absent' || c.seed === 'all-off' || c.seed === 'service-on');
    let newBorrowingInstant: string | null = null;
    if (c.seed === 'service-on') {
      const { serviceEnabledAt, borrowedEnabledAt } = c;
      assert.ok(typeof serviceEnabledAt === 'string');
      now = serviceEnabledAt;
      if (c.transition === 'family') {
        assert.equal(c.category, 'borrowed');
        assert.ok(typeof borrowedEnabledAt === 'string');
        const morning = chosenReminderWindow(borrowedEnabledAt);
        assert.ok(morning, 'The renewed borrowing choice must be within the Melbourne morning window.');
        assert.equal(melbourneDate(serviceEnabledAt), morning.day);
        assert.ok(Date.parse(serviceEnabledAt) < morning.startsAt && Date.parse(borrowedEnabledAt) > morning.startsAt);
        newBorrowingInstant = borrowedEnabledAt;
      }
    }
    let retained = first;
    if (c.seed !== 'absent') {
      retained = (await api.set(command(first, 'service', true))).snapshot;
      if (c.seed === 'all-off') retained = (await api.set(command(retained, 'service', false))).snapshot;
    }
    const prefs = state.prefs.get(c.as);
    if (c.seedRevision !== undefined) {
      assert.equal(c.seedRevision, 2147483647);
      assert.ok(prefs);
      prefs.revision = 2147483647;
      retained = await api.read(null);
      assert.equal(retained.revision, 2147483647);
      await assert.rejects(api.set(command(retained, c.category, true)), { code: 'D09_INVALID' });
    }
    const serviceEnabledAt = prefs?.service;
    if (c.seed === 'service-on') assert.equal(serviceEnabledAt, c.serviceEnabledAt);
    const expectedService = c.transition === 'approval' && prefs ? null : serviceEnabledAt;
    const restoredPrefs = prefs && { revision: c.revision, service: expectedService, borrowed: null };
    if (newBorrowingInstant !== null) {
      assert.equal(serviceEnabledAt, now, 'Service consent must record the original pre-morning instant.');
      now = newBorrowingInstant;
    }
    const approved = actor;
    const restricted: ChosenReminderActor = {
      ...actor,
      member: c.transition === 'approval' ? { ...actor.member, approval: 'suspended' }
        : { ...actor.member, status: 'family' },
    };
    store.reconcile(c.as, actor, restricted);
    actor = restricted;
    assert.equal(state.prefs.get(c.as)?.service, expectedService, 'Service consent changed on capability loss.');
    assert.deepEqual(state.prefs.get(c.as), restoredPrefs);
    assert.equal(state.authority.get(c.as), parityId(2));
    if (c.transition === 'approval') await assert.rejects(api.read(null), { code: 'D09_ACCOUNT' });
    store.reconcile(c.as, actor, approved);
    actor = approved;
    assert.equal(state.authority.get(c.as), parityId(3));
    assert.equal(state.prefs.get(c.as)?.service, expectedService, 'Service consent changed on capability restoration.');
    assert.deepEqual(state.prefs.get(c.as), restoredPrefs);

    const lost = await api.set(command(retained, c.category, true));
    assert.deepEqual(lost, {
      outcome: 'conflict',
      snapshot: { ...initial, consentEpoch: parityId(3), revision: c.revision, service: c.service },
    });
    assert.equal(state.prefs.get(c.as)?.service, expectedService, 'Service consent changed on conflict.');
    assert.deepEqual(state.prefs.get(c.as), restoredPrefs);
    const saved = await api.set(command(await api.read(null), c.category, true));
    assert.deepEqual(saved, {
      outcome: 'saved',
      snapshot: { ...lost.snapshot, revision: lost.snapshot.revision + 1, [c.category]: true },
    });
    if (newBorrowingInstant !== null) {
      const current = state.prefs.get(c.as);
      assert.equal(current?.service, serviceEnabledAt, 'Service consent changed on the renewed borrowing save.');
      assert.equal(current?.borrowed, newBorrowingInstant, 'Borrowing consent must record the later instant.');
    }
    return null;
  } catch (error) {
    if (error instanceof ChosenReminderRefusal) return error.code;
    throw error;
  }
}
