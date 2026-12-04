import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planningClub, who } from '../planning.testkit';
import { planView, planSaveProblem, planState, type InformalPlan, type PlanInput, type PlanAccess } from './informalPlans';
import { createPlan, editPlan, answerPlan, cancelPlan, emptyPlanStore } from '../../data/social/informalPlansDemo';

const now = '2026-12-02T01:00:00.000Z';
const club = planningClub();
const me = { ...who(club, 'rider'), postingRulesAcceptedOn: '2026-11-01' };
const input: PlanInput = { title: 'Coffee at noon', details: 'Drop in if you can.', place: 'Town cafe',
  startsAt: '2026-12-02T02:00:00.000Z', endsAt: '2026-12-02T04:00:00.000Z', audienceChapterId: 'west' };
const access: PlanAccess = { me, members: [...club.members.filter(m => m.id !== me.id), me], blocks: [], reports: [] };
const other = { ...access, me: who(club, 'sec') };
const make = () => createPlan(emptyPlanStore(), access, 'request-1', input, now);
test('ordinary member creates once with an exact receipt retained after edits and cancellation', () => {
  const made = make();
  assert.equal(made.store.plans.length, 1);
  assert.equal(createPlan(made.store, access, 'request-1', input, now).id, made.id);
  assert.throws(() => createPlan(made.store, access, 'request-1', { ...input, title: 'Changed' }, now), /different catch-up/);
  const edited = editPlan(made.store, access, made.id, 1, { ...input, title: 'Coffee at the cafe' }, now);
  const cancelled = cancelPlan(edited, access, made.id, 2, now);
  assert.equal(createPlan(cancelled, access, 'request-1', input, '2027-01-01T00:00:00Z').id, made.id);
  assert.equal(cancelled.plans.length, 1);
  const sameKeyOtherOwner=createPlan(cancelled,other,'request-1',input,now);
  assert.notEqual(sameKeyOtherOwner.id,made.id,'receipts are scoped to the member');
});
test('audience freezes, and another answer permanently locks the schedule even after clearing', () => {
  const { store, id } = make();
  assert.throws(() => editPlan(store, access, id, 1, { ...input, audienceChapterId: null }, now), /audience/);
  const answered = answerPlan(store, other, id, 1, 'in', now);
  const cleared = answerPlan(answered, other, id, 1, null, now);
  assert.equal(cleared.answers.length, 0);
  assert.throws(() => editPlan(cleared, access, id, 1, { ...input, place: 'Another cafe' }, now), /cancel.*new/i);
  assert.equal(editPlan(cleared, access, id, 1, { ...input, details: 'Look for the red table.' }, now).plans[0].revision, 2);
});
test('answers and cancellation are idempotent, stale revisions and expiry refuse new actions', () => {
  const { store, id } = make();
  const answered = answerPlan(store, other, id, 1, 'maybe', now);
  assert.equal(answerPlan(answered, other, id, 1, 'maybe', now).answers.length, 1);
  const edited = editPlan(answered, access, id, 1, { ...input, details: 'Coffee first.' }, now);
  assert.throws(() => answerPlan(edited, other, id, 1, 'in', now), /changed.*refresh/i);
  assert.throws(() => cancelPlan(edited, access, id, 1, now), /changed.*refresh/i);
  assert.throws(() => cancelPlan(store, other, id, 1, now), /member who posted/);
  const cancelled = cancelPlan(edited, access, id, 2, now);
  assert.deepEqual(cancelPlan(cancelled, access, id, 2, now), cancelled);
  assert.throws(() => answerPlan(cancelled, other, id, 3, 'in', now), /cancelled/);
  assert.equal(planState(store.plans[0], input.endsAt), 'ended');
  assert.throws(() => answerPlan(store, other, id, 1, 'in', input.endsAt), /ended/);
  assert.throws(() => editPlan(store, access, id, 1, input, input.endsAt), /ended/);
});
test('all reads/answers follow current membership, audience, reports and both block directions', () => {
  const { store, id } = make(); const plan = store.plans[0];
  const denied: PlanAccess[] = [ { ...access, me: null }, { ...access, me: { ...me, approval: 'pending' } },
    { ...access, me: { ...me, status: 'family' } }, { ...access, me: who(club, 'northsec') },
    { ...other, blocks: [{ blockerId: me.id, blockedId: other.me.id }] },
    { ...other, blocks: [{ blockerId: other.me.id, blockedId: me.id }] },
    { ...other, reports: [{ kind: 'informal_plan', targetId: id }] },
    { ...other, members: access.members.map(m => m.id === me.id ? { ...m, approval: 'suspended' } : m) } ];
  for (const ctx of denied) {
    assert.equal(planView(plan, [], ctx), null);
    assert.throws(() => answerPlan(store, ctx, id, 1, 'in', now));
  }
  assert.ok(planView(plan, [], { ...access, me: { ...me, chapterId: 'north' } }), 'owner keeps history');
});
test('counts and host names exclude ineligible/blocked respondents; other readers only see their own answer', () => {
  const { store, id } = make();
  const answered = answerPlan(store, other, id, 1, 'in', now);
  const ownerView = planView(answered.plans[0], answered.answers, access)!;
  assert.deepEqual(ownerView.respondents, [{ memberId: 'sec', answer: 'in' }]);
  assert.equal(ownerView.counts.in, 1);
  const otherView = planView(answered.plans[0], answered.answers, other)!;
  assert.deepEqual(otherView.respondents, []);
  assert.equal(otherView.myAnswer, 'in');
  const blocked = planView(answered.plans[0], answered.answers, { ...access, blocks: [{ blockerId: 'sec', blockedId: me.id }] })!;
  assert.equal(blocked.counts.in, 0); assert.deepEqual(blocked.respondents, []);
  const moved = planView(answered.plans[0], answered.answers, { ...access, members: access.members.map(m => m.id === 'sec' ? { ...m, chapterId: 'north' } : m) })!;
  assert.equal(moved.counts.in, 0);
});
test('input bounds use exact instants and reject missing, reversed and past dates', () => {
  assert.equal(planSaveProblem(access.me, input, undefined, null, now), null);
  for (const bad of [{ ...input, title: '' }, { ...input, place: '' }, { ...input, startsAt: 'bad' },
    { ...input, endsAt: input.startsAt }, { ...input, startsAt: '2026-12-01T00:00:00Z' }, { ...input, audienceChapterId: 'north' }]) {
    assert.ok(planSaveProblem(access.me, bad, undefined, null, now));
  }
  const p = { ...input, id: 'p', ownerId: me.id, revision: 1, scheduleLocked: false, cancelledAt: null,
    takenDownAt: null, createdAt: now, updatedAt: now } satisfies InformalPlan;
  assert.equal(planState(p, '2026-12-02T03:59:59.999Z'), 'open');
});
