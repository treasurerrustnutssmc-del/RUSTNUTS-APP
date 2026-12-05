import assert from 'node:assert/strict';
import test from 'node:test';
import { AFTER_DAY, BEFORE, planningClub, ride, who } from './planning.testkit';
import { canPrepareRide, ridePreparationFor } from './ridePreparation';
import type { Briefing, ClubData } from './types';

const briefing: Briefing = { rideId: 'r-west', hazards: ['Private briefing text'], changes: '', notes: '', updatedAt: '2026-10-30T00:00:00.000Z', updatedBy: 'rc' };
const summary = (data = planningClub(), id = 'sec', now = BEFORE) => ridePreparationFor(who(data, id), 'r-west', data, now)!;

test('preparation is for current managers and this ride’s Road Captain', () => {
  const data = planningClub();
  for (const id of ['sec', 'tre', 'chair', 'rc']) assert.ok(summary(data, id), id);
  for (const id of ['rider', 'tg', 'off', 'northsec', 'auditor', 'applicant']) assert.equal(summary(data, id), null, id);
  assert.equal(ridePreparationFor(null, 'r-west', data, BEFORE), null);
  assert.equal(ridePreparationFor(who(data, 'sec'), 'missing', data, BEFORE), null);
  for (const change of [{ approval: 'suspended' as const }, { approval: 'pending' as const }, { status: 'family' as const }]) {
    assert.equal(ridePreparationFor({ ...who(data, 'sec'), ...change }, 'r-west', data, BEFORE), null);
    assert.equal(ridePreparationFor({ ...who(data, 'rc'), ...change }, 'r-west', data, BEFORE), null);
  }
});

test('losing a chapter role or the Road Captain assignment immediately removes access', () => {
  const data = planningClub();
  assert.equal(summary({ ...data, positions: [] }), null);
  assert.equal(summary({ ...data, crew: [] }, 'rc'), null);
  assert.equal(canPrepareRide(who(data, 'northsec'), data.rides[0], data), false);
});

test('only Road Captain and Tail Gunner are named, with the existing assignment authority', () => {
  const data = planningClub();
  assert.deepEqual(summary(data).crew, [
    { role: 'road_captain', name: 'rc', canAssign: true },
    { role: 'tail_gunner', name: 'tg', canAssign: true },
  ]);
  assert.equal(summary(data, 'rc').crew.every(row => !row.canAssign), true);
  assert.equal(summary(planningClub({ crew: [] })).crew.every(row => row.name === null), true);
});

test('missing, linked and archived routes stay factual and use current route authority', () => {
  const data = planningClub();
  assert.deepEqual(summary(data).route, { state: 'linked', id: 'route-1', name: 'Black Spur', canChoose: true });
  assert.equal(summary(data, 'rc').route.canChoose, false);
  assert.deepEqual(summary({ ...data, rideRoutes: [] }).route, { state: 'none', id: null, name: null, canChoose: true });
  assert.equal(summary({ ...data, routes: [] }).route.state, 'missing');
  assert.equal(summary({ ...data, routes: data.routes!.map(r => ({ ...r, archivedAt: BEFORE })) }).route.state, 'archived');
});

test('planned stops take precedence, route stops are a fallback, and no stops is optional', () => {
  const data = planningClub();
  const planned = { ...data, ridePlans: [{ rideId: 'r-west', stops: [{ kind: 'fuel' as const, name: 'Fuel stop', km: 40, time: '09:30' }], updatedAt: BEFORE, updatedBy: 'rc' }] };
  assert.equal(summary(planned).stops.source, 'plan');
  assert.deepEqual(summary(planned).stops.items, planned.ridePlans[0].stops);
  assert.equal(summary(data).stops.source, 'route');
  assert.deepEqual(summary(data).stops.items.map(s => s.name), ['Healesville', 'Marysville']);
  assert.deepEqual(summary({ ...data, rideRoutes: [] }).stops, { source: 'none', items: [], canEdit: true });
  assert.equal(summary(data, 'rc').stops.canEdit, true);
});

test('latest briefing counts only current reads by members Going on this ride', () => {
  const data = planningClub({ briefings: [briefing], briefingReads: [
    { rideId: 'r-west', memberId: 'rc', readAt: '2026-10-31T00:00:00.000Z' },
    { rideId: 'r-west', memberId: 'tg', readAt: '2026-10-29T00:00:00.000Z' },
    { rideId: 'r-west', memberId: 'sec', readAt: BEFORE },
    { rideId: 'r-club', memberId: 'rider', readAt: BEFORE },
  ] });
  assert.deepEqual(summary(data).briefing, { updatedAt: briefing.updatedAt, counts: { read: 1, going: 4 }, canEdit: true,
    unread: [
      { id: 'off', name: 'off', earlierVersion: false },
      { id: 'rider', name: 'rider', earlierVersion: false },
      { id: 'tg', name: 'tg', earlierVersion: true },
    ] });
  assert.deepEqual(summary({ ...data, briefings: [{ ...briefing, updatedAt: BEFORE }] }).briefing.counts, { read: 0, going: 4 });
  assert.deepEqual(summary({ ...data, rsvps: [] }).briefing.counts, { read: 0, going: 0 });
  assert.deepEqual(summary({ ...data, briefings: [] }).briefing, { updatedAt: null, counts: null, canEdit: true, unread: [] });
});

test('cancelled and finished rides retain facts but close every expired editing action', () => {
  const data = planningClub({ briefings: [briefing] });
  const cancelled = { ...data, rides: [ride('r-west', { cancelledAt: BEFORE })] };
  for (const model of [summary(cancelled), summary(data, 'sec', AFTER_DAY)]) {
    assert.equal(model.status.reference, true);
    assert.equal(model.crew.every(row => !row.canAssign), true);
    assert.equal(model.route.canChoose, false);
    assert.equal(model.stops.canEdit, false);
    assert.equal(model.briefing.canEdit, false);
    assert.equal(model.route.name, 'Black Spur');
    assert.equal(model.briefing.counts?.going, 4);
  }
  assert.equal(summary(cancelled).status.kind, 'cancelled');
  assert.equal(summary(data, 'sec', AFTER_DAY).status.kind, 'past');
});

test('off and postponed calls are prominent reference states without inventing new edit rules', () => {
  for (const state of ['off', 'postponed'] as const) {
    const data = planningClub({ rideCalls: [{ rideId: 'r-west', state, reason: 'Weather', newDay: state === 'postponed' ? '2026-11-15' : null, calledBy: 'rc', calledAt: BEFORE }] });
    const model = summary(data);
    assert.equal(model.status.kind, state);
    assert.equal(model.status.reference, true);
    assert.match(model.status.label, state === 'off' ? /off/ : /15\/11\/2026/);
    assert.equal(model.stops.canEdit, true);
  }
  const data = planningClub({ rideCalls: [{ rideId: 'r-west', state: 'on', reason: '', newDay: null, calledBy: 'rc', calledAt: BEFORE }] });
  assert.equal(summary(data).status.kind, 'scheduled');
});

test('a multi-day ride remains a reference record with first-day editing cutoffs intact', () => {
  const data = planningClub({ rides: [ride('r-west', { endsAt: '2026-11-10T05:00:00.000Z' })] });
  const model = summary(data, 'sec', AFTER_DAY);
  assert.equal(model.status.kind, 'scheduled');
  assert.equal(model.stops.canEdit, false);
  assert.equal(summary(data, 'sec', '2026-11-10T14:00:00.000Z').status.kind, 'past');
});

test('summary projection contains no contact, certification, guest or briefing text and does not mutate records', () => {
  const data: ClubData = planningClub({ briefings: [briefing] });
  const before = JSON.stringify(data);
  const model = summary(data);
  assert.deepEqual(Object.keys(model).sort(), ['briefing', 'crew', 'ride', 'route', 'status', 'stops']);
  assert.deepEqual(Object.keys(model.ride).sort(), ['id', 'startsAt', 'title']);
  assert.equal(JSON.stringify(model).includes('Private briefing text'), false);
  assert.equal(JSON.stringify(model).includes('2030-01-01'), false);
  assert.equal(JSON.stringify(data), before);
});
