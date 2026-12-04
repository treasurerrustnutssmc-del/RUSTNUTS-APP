import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Category, ChoiceChange, ChoiceSnapshot } from '../domain/chosenReminders';
import type { Member } from '../domain/types';
import {
  ChosenReminderRefusal, createChosenRemindersDemo, type ChosenRemindersDemoState,
} from './chosenRemindersDemo';
import { reminderActors } from './chosenRemindersParity.testkit';

const early = '2026-12-03T21:59:59.999Z';
const later = '2026-12-03T22:00:00.000Z';
const epoch = (sequence: number) => `00000000-0000-4000-8000-${sequence.toString(16).padStart(12, '0')}`;
const change = (snapshot: ChoiceSnapshot, category: Category, enabled: boolean): ChoiceChange => ({
  category, enabled, expectedEpoch: snapshot.consentEpoch, expectedRevision: snapshot.revision,
});
const { owner, family, borrower } = reminderActors('2026-12-04');

function setup(member = owner) {
  const state: ChosenRemindersDemoState = { authority: new Map(), prefs: new Map(), erased: new Set() };
  let actor = { member, hasAuth: true };
  let now = early;
  let generation = 1;
  let sequence = 0;
  const store = createChosenRemindersDemo({ newId: () => epoch(++sequence), now: () => now }, state);
  const bind = (memberId = member.id) => {
    const bound = generation;
    return store.bind({
      memberId, readActor: () => actor,
      guard: () => { if (bound !== generation) throw new Error('Retired binding.'); },
    });
  };
  return {
    store, state, bind, api: bind(),
    commit(next: Member, hasAuth = true) {
      const nextActor = { member: next, hasAuth };
      store.reconcile(member.id, actor, nextActor);
      actor = nextActor;
    },
    setInstant(value: string) { now = value; },
    switchActor(next: Member) { actor = { member: next, hasAuth: true }; },
    retire() { generation++; },
  };
}

test('a direct read issues only authority and a demo key is always unavailable', async () => {
  const { api, state } = setup();
  const first = await api.read(null);
  assert.deepEqual(first, {
    memberId: owner.id, consentEpoch: epoch(1), revision: 0,
    service: false, borrowed: false, delivery: 'held', tap: 'direct',
  });
  assert.equal(state.authority.get(owner.id), first.consentEpoch);
  assert.equal(state.prefs.has(owner.id), false);
  assert.deepEqual(await api.read(epoch(50)), { ...first, tap: 'unavailable' });
  assert.deepEqual(await api.read(null), first);
});

test('a first write cannot use an unissued epoch even if it matches the newly issued value', async () => {
  const { api, state } = setup();
  const first = await api.set({ category: 'service', enabled: true, expectedEpoch: epoch(1), expectedRevision: 0 });
  assert.deepEqual(first, {
    outcome: 'conflict', snapshot: {
      memberId: owner.id, consentEpoch: epoch(1), revision: 0,
      service: false, borrowed: false, delivery: 'held', tap: 'direct',
    },
  });
  assert.equal(state.prefs.has(owner.id), false);
  assert.equal((await api.set(change(await api.read(null), 'service', true))).outcome, 'saved');
});

test('approval loss and restoration rotate issued consent even with no preferences', async () => {
  const { api, state, commit } = setup();
  const first = await api.read(null);
  commit({ ...owner, approval: 'suspended' });
  assert.equal(state.authority.get(owner.id), epoch(2));
  await assert.rejects(api.read(null), { code: 'D09_ACCOUNT' });
  commit(owner);
  assert.equal(state.authority.get(owner.id), epoch(3));
  const stale = await api.set(change(first, 'service', true));
  assert.deepEqual(stale, { outcome: 'conflict', snapshot: { ...first, consentEpoch: epoch(3) } });
  assert.equal(state.prefs.has(owner.id), false);
  const renewed = await api.set(change(stale.snapshot, 'service', true));
  assert.equal(renewed.outcome, 'saved');
  assert.equal(renewed.snapshot.service, true);
  assert.equal(renewed.snapshot.revision, 1);
});

for (const seed of ['absent', 'all-off', 'service-on'] as const) {
  test(`Family transition and restoration fence borrowing with ${seed} preferences`, async () => {
    const { api, state, commit } = setup();
    let snapshot = await api.read(null);
    if (seed !== 'absent') {
      snapshot = (await api.set(change(snapshot, 'service', true))).snapshot;
      if (seed === 'all-off') snapshot = (await api.set(change(snapshot, 'service', false))).snapshot;
    }
    const before = state.prefs.get(owner.id);
    const expectedZeroOrStored = before && { ...before };
    commit({ ...owner, status: 'family', postingRulesAcceptedOn: null });
    const asFamily = await api.read(null);
    assert.notEqual(asFamily.consentEpoch, snapshot.consentEpoch);
    await assert.rejects(api.set(change(asFamily, 'borrowed', true)), { code: 'D09_CATEGORY' });

    commit(owner);
    const current = await api.read(null);
    assert.notEqual(current.consentEpoch, asFamily.consentEpoch);
    const stale = await api.set(change(snapshot, 'borrowed', true));
    assert.deepEqual(stale, { outcome: 'conflict', snapshot: { ...snapshot, consentEpoch: current.consentEpoch } });
    assert.deepEqual(state.prefs.get(owner.id), expectedZeroOrStored);
    const fresh = await api.set(change(stale.snapshot, 'borrowed', true));
    assert.equal(fresh.outcome, 'saved');
    assert.equal(fresh.snapshot.borrowed, true);
    assert.equal(state.prefs.get(owner.id)?.service, seed === 'service-on' ? early : null);
  });
}

test('only the newly forbidden category is cleared, and restoring capability leaves it Off', async () => {
  const { api, state, commit, setInstant } = setup();
  const service = await api.set(change(await api.read(null), 'service', true));
  setInstant(later);
  const both = await api.set(change(service.snapshot, 'borrowed', true));
  assert.deepEqual(state.prefs.get(owner.id), { revision: 2, service: early, borrowed: later });

  commit({ ...owner, status: 'family' });
  const familySnapshot = await api.read(null);
  assert.deepEqual(familySnapshot, {
    ...both.snapshot, consentEpoch: epoch(2), revision: 3, borrowed: false,
  });
  assert.deepEqual(state.prefs.get(owner.id), { revision: 3, service: early, borrowed: null });

  commit(owner);
  assert.deepEqual(await api.read(null), { ...familySnapshot, consentEpoch: epoch(3) });
  commit({ ...owner, postingRulesAcceptedOn: null });
  await assert.rejects(api.read(null), { code: 'D09_ACCOUNT' });
  assert.deepEqual(state.prefs.get(owner.id), { revision: 4, service: null, borrowed: null });
  commit(owner);
  assert.deepEqual(await api.read(null), { ...familySnapshot, consentEpoch: epoch(5), revision: 4, service: false });
});

test('an exhausted revision is retained for an unchanged capability vector and renewed on gaining borrowing', async () => {
  const { api, state, commit } = setup(family);
  const initial = await api.read(null);
  state.prefs.set(family.id, { revision: 2147483647, service: early, borrowed: null });
  const exhausted = { ...initial, revision: 2147483647, service: true };
  commit({ ...family, fullName: 'Renamed fixture' });
  assert.deepEqual(await api.read(null), exhausted);
  await assert.rejects(api.set(change(exhausted, 'service', false)), { code: 'D09_INVALID' });

  commit({ ...family, status: 'full', postingRulesAcceptedOn: '2026-12-01' });
  const restored = { ...exhausted, consentEpoch: epoch(2), revision: 1 };
  assert.deepEqual(await api.read(null), restored);
  assert.deepEqual(state.prefs.get(family.id), { revision: 1, service: early, borrowed: null });
  assert.deepEqual(await api.set(change(exhausted, 'service', false)), { outcome: 'conflict', snapshot: restored });
  const saved = await api.set(change(restored, 'borrowed', true));
  assert.deepEqual(saved, { outcome: 'saved', snapshot: { ...restored, revision: 2, borrowed: true } });
});

test('same-value concurrent saves return one success and an explicit caller-bound conflict', async () => {
  const { api, bind, state, setInstant } = setup();
  const first = await api.read(null);
  const command = change(first, 'service', true);
  const [winner, loser] = await Promise.all([api.set(command), bind().set(command)]);
  assert.deepEqual(winner, { outcome: 'saved', snapshot: { ...first, revision: 1, service: true } });
  assert.deepEqual(loser, { outcome: 'conflict', snapshot: winner.snapshot });
  assert.deepEqual(state.prefs.get(owner.id), { revision: 1, service: early, borrowed: null });
  setInstant(later);
  const deliberateSameValue = await api.set(change(loser.snapshot, 'service', true));
  assert.deepEqual(deliberateSameValue, { outcome: 'saved', snapshot: { ...winner.snapshot, revision: 2 } });
  assert.equal(state.prefs.get(owner.id)?.service, early);
  const off = await api.set(change(deliberateSameValue.snapshot, 'service', false));
  const onAgain = await api.set(change(off.snapshot, 'service', true));
  assert.equal(onAgain.snapshot.revision, 4);
  assert.equal(state.prefs.get(owner.id)?.service, later);
});

test('competing category edits require a fresh explicit action and preserve the winning category instant', async () => {
  const { api, bind, state, setInstant } = setup();
  const first = await api.read(null);
  const [winner, loser] = await Promise.all([
    api.set(change(first, 'borrowed', true)), bind().set(change(first, 'service', true)),
  ]);
  assert.deepEqual(winner, { outcome: 'saved', snapshot: { ...first, revision: 1, borrowed: true } });
  assert.deepEqual(loser, { outcome: 'conflict', snapshot: winner.snapshot });
  setInstant(later);
  const renewed = await api.set(change(loser.snapshot, 'service', true));
  assert.equal(renewed.outcome, 'saved');
  assert.deepEqual(state.prefs.get(owner.id), { revision: 2, service: later, borrowed: early });
});

test('a changed account or authority generation cannot use a bound API', async () => {
  const { api, bind, retire, switchActor } = setup();
  const first = await api.read(null);
  await assert.rejects(bind(borrower.id).read(null), { code: 'D09_ACCOUNT' });
  switchActor(borrower);
  await assert.rejects(api.set(change(first, 'service', true)), { code: 'D09_ACCOUNT' });
  switchActor(owner);
  retire();
  await assert.rejects(api.read(null), /Retired binding/);
  await assert.rejects(api.set(change(first, 'service', true)), /Retired binding/);
  assert.deepEqual(await bind().read(null), first);
});

test('erasing settings purges authority and preferences even if an approved roster row remains', async () => {
  const { api, bind, state, store } = setup();
  const first = (await api.set(change(await api.read(null), 'service', true))).snapshot;
  store.erase(owner.id);
  assert.equal(state.authority.has(owner.id), false);
  assert.equal(state.prefs.has(owner.id), false);
  await assert.rejects(api.set(change(first, 'service', true)), { code: 'D09_ACCOUNT' });
  await assert.rejects(bind().read(null), { code: 'D09_ACCOUNT' });
});

test('Family and absent auth cannot use a borrowed command to disclose settings', async () => {
  const { api, state, commit } = setup(family);
  const first = await api.read(null);
  await assert.rejects(api.set(change(first, 'borrowed', false)), ChosenReminderRefusal);
  assert.equal(state.prefs.has(family.id), false);
  const next = await api.set(change(first, 'service', true));
  assert.equal(next.outcome, 'saved');
  assert.equal(next.snapshot.service, true);
  commit(family, false);
  await assert.rejects(api.read(null), { code: 'D09_ACCOUNT' });
});

test('malformed changes never issue or mutate authority', async () => {
  const { api, state } = setup();
  const valid: ChoiceChange = { category: 'service', enabled: true, expectedEpoch: epoch(2), expectedRevision: 0 };
  for (const command of [
    null, { ...valid, category: 'all' }, { ...valid, enabled: 'true' }, { ...valid, expectedEpoch: '' },
    { ...valid, expectedEpoch: epoch(2) + '\n' }, { ...valid, expectedRevision: -1 },
    { ...valid, expectedRevision: 1.5 }, { ...valid, expectedRevision: 2147483648 },
  ]) {
    await assert.rejects(api.set(command as ChoiceChange), { code: 'D09_INVALID' });
  }
  assert.equal(state.authority.size, 0);
  assert.equal(state.prefs.size, 0);
});
