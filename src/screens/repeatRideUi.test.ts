import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepeatSession, createRepeatSubmission, pastRideAuthorityKey, reviewedRepeat } from './repeatRideUi';
import { RepeatRideError } from '../data/repeatRideApi';
import { planningClub, who } from '../domain/planning.testkit';
import { repeatRideDraft, type RepeatRideSource } from '../domain/repeatRide';
import { createRepeatRideDemo, demoRepeatSource } from '../data/repeatRideDemo';

const source: RepeatRideSource = { ride: planningClub().rides[0], route: null, routeId: null, stops: [], planUpdatedAt: null };
const input = { ...repeatRideDraft(source), startsAt: '2026-12-12T00:00:00Z' };
const choices = { routeId: null, copyStops: false, planUpdatedAt: null };

test('review captures an independent cleaned draft and request id', () => {
  const a = reviewedRepeat(source, input, choices);
  const b = reviewedRepeat(source, input, choices);
  assert.notEqual(a.requestId, b.requestId);
  assert.notEqual(a.input, input);
  assert.notEqual(a.input.labels, input.labels);
  assert.equal(a.sourceId, source.ride.id);
});

test('synchronous double press creates once and a confirmed id survives loading retries', async () => {
  const control = createRepeatSubmission();
  const a = reviewedRepeat(source, input, choices);
  let finish!: (id: string) => void;
  let calls = 0;
  const save = async () => { calls++; return new Promise<string>(resolve => { finish = resolve; }); };
  const first = control.submit(a, save);
  assert.equal(control.state.busy, true);
  assert.equal(await control.submit(a, save), null);
  finish('saved');
  assert.equal(await first, 'saved');
  assert.equal(await control.submit(a, save), 'saved');
  assert.equal(calls, 1);
});

test('uncertain retry stays on original attempt while confirmed refusal permits a new review', async () => {
  const control = createRepeatSubmission();
  const a = reviewedRepeat(source, input, choices);
  const b = reviewedRepeat(source, { ...input, title: 'Changed title' }, choices);
  await assert.rejects(control.submit(a, async () => { throw new RepeatRideError('No connection', 'uncertain'); }));
  assert.equal(control.state.uncertain, true);
  await assert.rejects(control.submit(b, async () => { throw new RepeatRideError('Sign in first.', 'refused'); }));
  assert.equal(control.state.uncertain, true, 'later refusal cannot disprove the earlier uncertain commit');
  assert.equal(control.state.attempt, a);
  await control.submit(b, async sent => { assert.equal(sent, a); return 'original'; });
  const refused = createRepeatSubmission();
  await assert.rejects(refused.submit(a, async () => { throw new RepeatRideError('Archived route', 'refused'); }));
  assert.equal(refused.state.attempt, null);
  assert.equal(refused.state.uncertain, false);
  await refused.submit(b, async sent => { assert.equal(sent, b); return 'corrected'; });
});

test('permission loss while a committed response is in flight hides the draft and restores the same receipt', async () => {
  const data = planningClub();
  const me = who(data, 'sec');
  const ctx = { me, data, today: '2026-12-02', now: '2026-12-02T00:00:00Z' };
  const original = demoRepeatSource(ctx, 'r-west');
  const request = reviewedRepeat(original, { ...repeatRideDraft(original), startsAt: '2026-12-12T00:00:00Z' }, choices);
  const session = createRepeatSession(me.id, original.ride.id);
  const save = createRepeatRideDemo();
  const committed = save(ctx, request);
  let loseResponse!: () => void;
  const pending = session.submission.submit(request, async () => new Promise<string>((_resolve, reject) => {
    loseResponse = () => reject(new RepeatRideError('Lost response', 'uncertain'));
  }));
  const deniedData = { ...committed.data, positions: [] };
  assert.notEqual(session.accessProblem(me, original, deniedData), null, 'unauthorized presentation is hidden');
  assert.equal(session.submission.state.busy, true, 'in-flight request remains owned above the permission gate');
  loseResponse();
  await assert.rejects(pending);
  assert.equal(session.submission.state.attempt, request);
  assert.equal(session.submission.state.uncertain, true);
  assert.notEqual(session.accessProblem(null, original, committed.data), null, 'temporarily unavailable account cannot see draft');
  assert.notEqual(session.accessProblem(who(data, 'rider'), original, committed.data), null, 'another account cannot inherit draft');
  assert.equal(session.accessProblem(me, original, committed.data), null);
  const remountDraft = reviewedRepeat(original, { ...request.input, title: 'Changed after role restore' }, choices);
  const receipt = await session.submission.submit(remountDraft, async exact => {
    assert.equal(exact, request);
    const retry = save({ ...ctx, data: committed.data }, exact);
    assert.equal(retry.data.rides.length, data.rides.length + 1);
    return retry.id;
  });
  assert.equal(receipt, committed.id, 'restored access resolves original committed ride');
  assert.equal(session.submission.state.savedId, committed.id);
  assert.notEqual(session.accessProblem(me, original, deniedData), null, 'confirmed id must not navigate while authority is absent');
});

test('past-ride scope changes when West is lost while North remains, and when account approval changes', () => {
  const data = planningClub();
  const me = who(data, 'sec');
  const both = { ...data, positions: [...data.positions, { id: 'north-manager', memberId: me.id, chapterId: 'north', role: 'ride_committee' as const, startedOn: '2025-01-01', endedOn: null }] };
  const northOnly = { ...both, positions: both.positions.filter(p => p.memberId !== me.id || p.chapterId === 'north') };
  assert.notEqual(pastRideAuthorityKey(me, both), pastRideAuthorityKey(me, northOnly));
  assert.notEqual(pastRideAuthorityKey(me, both), pastRideAuthorityKey({ ...me, approval: 'suspended' }, both));
  assert.notEqual(pastRideAuthorityKey(me, both), pastRideAuthorityKey(null, both));
  assert.equal(pastRideAuthorityKey(me, both), pastRideAuthorityKey(me, { ...both, rides: [] }), 'unrelated refresh does not restart paging');
});
