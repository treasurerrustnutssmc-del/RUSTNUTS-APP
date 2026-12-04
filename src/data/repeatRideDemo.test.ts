import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planningClub, ride, who } from '../domain/planning.testkit';
import { repeatRideDraft, REPEAT_PLAN_CHANGED, REPEAT_REQUEST_USED, type RepeatRideAttempt } from '../domain/repeatRide';
import { createRepeatRideDemo, listDemoPastRides, demoRepeatSource } from './repeatRideDemo';

const now = '2026-12-02T00:00:00Z';
const sourceId = 'r-west';
const data = planningClub({ ridePlans: [{ rideId: sourceId, stops: [{ name: 'Fuel', kind: 'fuel', km: 40, time: '09:30' }], updatedBy: 'sec', updatedAt: now }] });
const ctx = { data, me: who(data, 'sec'), today: '2026-12-02', now };
function attempt(): RepeatRideAttempt {
  const source = demoRepeatSource(ctx, sourceId);
  return { requestId: '0d5df40b-12ea-4a67-b9c0-ae70192cc094', sourceId, input: { ...repeatRideDraft(source), startsAt: '2026-12-10T22:00:00Z' }, choices: { routeId: source.routeId, copyStops: true, planUpdatedAt: now } };
}

test('demo repeat commits ride, optional route and reset stops together, preserving all historical collections', () => {
  const before = structuredClone(data);
  const result = createRepeatRideDemo()(ctx, attempt());
  const added = result.data.rides.find(r => r.id === result.id)!;
  assert.equal(added.source, 'app');
  assert.equal(added.website, false);
  assert.equal(added.cancelledAt, null);
  assert.equal(result.data.rideRoutes!.find(r => r.rideId === result.id)?.routeId, 'route-1');
  assert.deepEqual(result.data.ridePlans!.find(p => p.rideId === result.id)?.stops, [{ name: 'Fuel', kind: 'fuel', km: 40, time: null }]);
  for (const key of Object.keys(data) as (keyof typeof data)[]) {
    if (!['rides', 'rideRoutes', 'ridePlans'].includes(key)) assert.deepEqual(result.data[key], before[key], key);
  }
  assert.deepEqual(data, before);
  assert.deepEqual(result.data.rides.filter(r => r.id !== result.id), before.rides);
});

test('demo stale plan refuses before any state change; identical retry returns one ride, changed payload refuses', () => {
  const save = createRepeatRideDemo();
  const request = attempt();
  assert.throws(() => save({ ...ctx, data: { ...data, ridePlans: [] } }, request), { message: REPEAT_PLAN_CHANGED });
  const saved = save(ctx, request);
  const retry = save({ ...ctx, data: saved.data }, request);
  assert.equal(retry.id, saved.id);
  assert.equal(retry.data.rides.length, data.rides.length + 1);
  assert.throws(() => save({ ...ctx, data: saved.data }, { ...request, input: { ...request.input, title: 'Different ride' } }), { message: REPEAT_REQUEST_USED });
  assert.throws(() => save({ ...ctx, data: { ...saved.data, positions: [] } }, request));
  assert.equal(createRepeatRideDemo()(ctx, request).data.rides.length, data.rides.length + 1, 'new session has no old receipt');
});

test('demo historical paging is bounded, deterministic and manager filtered', () => {
  const rides = Array.from({ length: 35 }, (_, i) => ride(`past-${String(i).padStart(2, '0')}`, { startsAt: '2026-10-01T00:00:00Z', category: 'west' }));
  rides.push(ride('north-secret', { startsAt: '2026-10-01T00:00:00Z', category: 'north' }));
  const pageCtx = { ...ctx, data: { ...data, rides } };
  const first = listDemoPastRides(pageCtx, null);
  const second = listDemoPastRides(pageCtx, first.at(-1)!);
  assert.equal(first.length, 30);
  assert.equal(second.length, 5);
  assert.equal(new Set([...first, ...second].map(r => r.id)).size, 35);
  assert.ok(!first.some(r => r.id === 'north-secret'));
  assert.throws(() => demoRepeatSource(pageCtx, 'north-secret'));
});
