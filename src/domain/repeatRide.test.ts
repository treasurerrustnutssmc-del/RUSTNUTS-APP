import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planningClub, ROUTE, who } from './planning.testkit';
import { NOT_CHAPTER_RIDE_MANAGER, NOT_RIDE_MANAGER, RIDE_GONE, RIDE_START } from './newRide';
import { repeatedStops, repeatRideDraft, repeatRideProblem, repeatSourceProblem, REPEAT_PLAN_CHANGED, REPEAT_ROUTE_CHANGED, type RepeatRideSource } from './repeatRide';

const data = planningClub();
const me = who(data, 'sec');
const now = '2026-12-02T00:00:00Z';
const source: RepeatRideSource = {
  ride: { ...data.rides.find(r => r.id === 'r-west')!, title: 'Old coast ride', notes: 'Old instructions', labels: ['west', 'club'], guestsWelcome: true, website: true, cancelledAt: now },
  routeId: ROUTE.id, route: ROUTE,
  stops: [{ name: 'Coffee', kind: 'coffee', km: 15, time: '09:30' }], planUpdatedAt: now,
};
const choices = { routeId: ROUTE.id, copyStops: true, planUpdatedAt: now };
const scheduled = () => ({ ...repeatRideDraft(source), startsAt: '2026-12-10T22:00:00Z' });

test('repeat draft uses an explicit allowlist, with blank schedule and publication off', () => {
  const draft = repeatRideDraft(source);
  assert.deepEqual(draft, { title: 'Old coast ride', notes: 'Old instructions', category: 'west', labels: ['west', 'club'], guestsWelcome: true, location: source.ride.location, startsAt: '', endsAt: null, allDay: false, website: false });
  assert.equal(repeatRideProblem(me, source, draft, choices, data, now), RIDE_START);
  assert.equal(repeatRideProblem(me, source, scheduled(), choices, data, now), null, 'past cancelled feed source is reusable');
  draft.labels!.push('supported');
  assert.deepEqual(source.ride.labels, ['west', 'club']);
});

test('repeated stops retain only name, kind and km, in order, and clear every old clock time', () => {
  assert.deepEqual(repeatedStops(source.stops), [{ name: 'Coffee', kind: 'coffee', km: 15, time: null }]);
  assert.equal(source.stops[0].time, '09:30');
});

test('source and destination need current manager authority, including a missing source', () => {
  assert.equal(repeatSourceProblem(null, source.ride, data), 'Sign in first.');
  assert.equal(repeatSourceProblem(who(data, 'rider'), source.ride, data), NOT_RIDE_MANAGER);
  assert.equal(repeatSourceProblem(me, undefined, data), RIDE_GONE);
  assert.equal(repeatSourceProblem(me, { ...source.ride, category: 'north' }, data), NOT_CHAPTER_RIDE_MANAGER);
  assert.equal(repeatRideProblem(me, source, { ...scheduled(), category: 'north', labels: ['north'] }, choices, data, now), NOT_CHAPTER_RIDE_MANAGER);
  assert.equal(repeatSourceProblem(me, source.ride, { ...data, positions: [] }), NOT_RIDE_MANAGER);
});

test('optional selections are independent; changed, missing or archived route and stale stops refuse', () => {
  assert.equal(repeatRideProblem(me, source, scheduled(), { routeId: null, copyStops: false, planUpdatedAt: null }, data, now), null);
  assert.equal(repeatRideProblem(me, source, scheduled(), { ...choices, routeId: null }, data, now), null);
  assert.equal(repeatRideProblem(me, source, scheduled(), { ...choices, copyStops: false, planUpdatedAt: null }, data, now), null);
  assert.equal(repeatRideProblem(me, { ...source, routeId: 'other' }, scheduled(), choices, data, now), REPEAT_ROUTE_CHANGED);
  assert.equal(repeatRideProblem(me, { ...source, route: null }, scheduled(), choices, data, now), 'That route no longer exists.');
  assert.equal(repeatRideProblem(me, { ...source, route: { ...ROUTE, archivedAt: now } }, scheduled(), choices, data, now), 'That route has been archived.');
  assert.equal(repeatRideProblem(me, { ...source, planUpdatedAt: null }, scheduled(), choices, data, now), REPEAT_PLAN_CHANGED);
  assert.equal(repeatRideProblem(me, source, scheduled(), { ...choices, planUpdatedAt: '2026-12-01T00:00:00Z' }, data, now), REPEAT_PLAN_CHANGED);
});
