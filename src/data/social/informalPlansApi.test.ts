import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFromJson, createPlanSubmissions, PlanCreateRefused } from './informalPlansApi';
const input = { title: 'Coffee', details: '', place: 'Cafe', startsAt: '2026-12-02T02:00:00Z', endsAt: '2026-12-02T04:00:00Z', audienceChapterId: null };
test('malformed details and counts fail closed', () => {
  assert.equal(planFromJson(null), null);
  assert.throws(() => planFromJson({ id: 'p', title: 'Leaked partial' }), /could not be read/);
});
test('uncertain creation keeps its exact receipt across screen/account changes and retries; changed input is refused', async () => {
  const state = createPlanSubmissions(); let calls = 0;
  const create = async (key: string) => { calls++; if (calls === 1) throw new Error('Lost response'); return key; };
  await assert.rejects(state.submit('a', input, () => 'one', () => true, create), /Lost response/);
  assert.equal(state.pending('a')?.requestId, 'one'); assert.equal(state.pending('b'), null);
  await assert.rejects(state.submit('a', { ...input, title: 'Other' }, () => 'two', () => true, create), /Finish the pending/);
  assert.equal(await state.submit('a', input, () => 'two', () => true, create), 'one');
  assert.equal(state.pending('a'), null); assert.equal(calls, 2);
});
test('late create success cannot complete or navigate for a later account; original receipt stays retryable', async () => {
  const state = createPlanSubmissions(); let current = true; let finish!: (id: string) => void;
  const result = state.submit('a', input, () => 'one', () => current, () => new Promise(resolve => { finish = resolve; }));
  current = false; finish('id'); await assert.rejects(result, /account changed/i);
  assert.equal(state.pending('a')?.requestId, 'one');
});
test('a definitive refusal after receipt lookup releases the draft for correction', async () => {
  const state=createPlanSubmissions();
  await assert.rejects(state.submit('a',input,()=> 'one',()=>true,async()=>{throw new PlanCreateRefused('Choose a start time now or later.');}));
  assert.equal(state.pending('a'),null);
});
