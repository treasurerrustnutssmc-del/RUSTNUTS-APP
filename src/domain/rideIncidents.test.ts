import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRecordRideIncident, incidentAuthority, incidentProblem, type IncidentInput } from './rideIncidents';
import { makeDemoIncidents } from '../data/rideIncidentsDemo';
import type { ClubData, Member, Position, PositionRole, Ride } from './types';

const today = '2026-12-02';
const ride: Ride = { id: 'ride', title: 'West run', category: 'west', startsAt: today + 'T00:00:00Z', endsAt: null,
  allDay: false, notes: null, location: null, source: 'app', cancelledAt: null, website: false };
const person = (id: string): Member => ({ id, fullName: id, roadName: null, chapterId: 'w', approval: 'approved',
  status: 'full', joinedOn: null, patchedOn: null, fngStartedOn: null, appliedOn: null, bio: null, sharePhone: false, onHiatus: false });
const seat = (memberId: string, role: PositionRole, chapterId: string | null = 'w', extra: Partial<Position> = {}): Position => ({
  id: 'p-' + memberId, memberId, role, chapterId, startedOn: '2025-01-01', endedOn: null, ...extra });
const capt = person('capt'), reliever = person('reliever'), sgt = person('sgt'), rider = person('rider');
const people = [capt, reliever, sgt, rider];
const data: ClubData = {
  chapters: ['west', 'north'].map(slug => ({ slug, id: slug[0], name: slug, state: 'VIC', area: slug })),
  members: people, privates: [], bikes: [], registrations: [], emergencyContacts: [], positions: [
    seat('capt', 'road_captain'), seat('sgt', 'sergeant_at_arms'), seat('north', 'vice_president', 'n'),
    seat('secretary', 'secretary'), seat('committee', 'ride_committee'), seat('chair', 'nec_chair', null),
  ], rides: [ride], rsvps: [], crew: [{ memberId: capt.id, rideId: ride.id, role: 'road_captain', assignedAt: '', assignedBy: null }],
};
const input: IncidentInput = { occurredOn: today, time: 'About 10 am', place: 'Second regroup', facts: 'I saw a rider stop.',
  actions: 'The crew stopped safely.', followUp: '', escalation: '' };

test('only a ride captain or a scoped safety authority can open incident records', () => {
  assert.equal(incidentAuthority(capt, ride, data, today), 'captain');
  assert.equal(incidentAuthority(sgt, ride, data, today), 'escalation');
  assert.equal(incidentAuthority(person('chair'), ride, data, today), 'escalation');
  for (const me of [rider, person('north'), person('secretary'), person('committee'), { ...capt, approval: 'suspended' as const },
    { ...capt, status: 'family' as const }, null]) assert.equal(canRecordRideIncident(me, ride, data, today), false);
  assert.equal(canRecordRideIncident(sgt, { ...ride, category: 'club' }, data, today), false);
  assert.equal(canRecordRideIncident(capt, { ...ride, id: 'other', category: 'north' }, data, today), false);
});

test('NEC escalation needs a national Chair or a sitting or formally acting President (11.2)', () => {
  const positions = [...data.positions, seat('national-sec', 'nec_secretary', null),
    seat('old-president', 'president', 'n'),
    seat('acting-president', 'president', 'n', { covers: 'p-old-president', actingUntil: today })];
  const d = { ...data, positions };
  assert.equal(incidentAuthority(person('national-sec'), ride, d, today), null);
  assert.equal(incidentAuthority(person('north'), ride, d, today), null, 'ordinary Vice President');
  assert.equal(incidentAuthority(person('old-president'), ride, d, today), null, 'covered President');
  assert.equal(incidentAuthority(person('acting-president'), ride, d, today), 'escalation');
  assert.equal(incidentAuthority(person('old-president'), ride, d, '2026-12-03'), 'escalation');
  assert.equal(incidentAuthority(person('acting-president'), ride, d, '2026-12-03'), null);
});

test('a scoped stand-in takes the duty only for the effective dates and chapter', () => {
  const positions = [...data.positions, seat('reliever', 'road_captain', 'w', { covers: 'p-capt', startedOn: today, actingUntil: today })];
  const d = { ...data, positions };
  assert.equal(incidentAuthority(reliever, ride, d, today), 'captain');
  assert.equal(incidentAuthority(capt, ride, d, today), null);
  assert.equal(incidentAuthority(reliever, ride, d, '2026-12-03'), null);
  assert.equal(incidentAuthority(capt, ride, d, '2026-12-03'), 'captain');
  assert.equal(incidentAuthority(reliever, ride, d, '2026-12-01'), null);
  assert.equal(incidentAuthority(reliever, { ...ride, id: 'other', category: 'north' }, d, today), null);
});

test('observations, when, where and actions are independently required; follow-up can be empty', () => {
  assert.equal(incidentProblem(input, 'captain', today), null);
  for (const field of ['occurredOn', 'time', 'place', 'facts', 'actions'] as const)
    assert.ok(incidentProblem({ ...input, [field]: '   ' }, 'captain', today), field);
  assert.ok(incidentProblem({ ...input, occurredOn: '2026-02-31' }, 'captain', today));
  assert.ok(incidentProblem({ ...input, occurredOn: '2026-12-03' }, 'captain', today));
  assert.ok(incidentProblem(input, 'escalation', today));
  assert.equal(incidentProblem({ ...input, escalation: 'The captain was involved.' }, 'escalation', today), null);
});

test('a quiet ride has no record; retry saves once; unrelated roles and replacement crew cannot browse records', () => {
  const demo = makeDemoIncidents();
  const ctx = (me: Member, club = data) => ({ me, ride, data: club, today });
  assert.deepEqual(demo.list(ctx(capt)), []);
  assert.throws(() => demo.save(ctx(capt), 'blank', { ...input, facts: '' }));
  assert.deepEqual(demo.list(ctx(capt)), []);
  const reported = { ...input, escalation: 'The captain asked me to step in.' };
  demo.save(ctx(sgt), 'request-a', reported);
  demo.save(ctx(sgt), 'request-a', reported);
  assert.equal(demo.list(ctx(sgt)).length, 1);
  assert.deepEqual(demo.list(ctx(capt)), [], 'an escalation may involve the captain');
  demo.save(ctx(capt), 'request-b', input);
  assert.equal(demo.list(ctx(capt))[0].facts, input.facts);
  assert.throws(() => demo.save(ctx(sgt), 'request-a', { ...reported, facts: 'A different event.' }));
  assert.deepEqual(demo.list(ctx(person('chair'))), []);
  assert.throws(() => demo.list(ctx(rider)));
  const replacement = { ...data, crew: (data.crew ?? []).map(s => ({ ...s, memberId: rider.id })) };
  assert.deepEqual(demo.list(ctx(rider, replacement)), []);
});

test('authorised officers can find a finished ride and read older reports without exposing another chapter or roster', () => {
  const recent = { ...ride, id: 'recent', startsAt: '2026-12-01T00:00:00Z' };
  const older = { ...ride, id: 'older', startsAt: '2026-08-01T00:00:00Z' };
  const other = { ...recent, id: 'other', category: 'north' as const };
  const d = { ...data, rides: [ride, recent, older, other] };
  const db = makeDemoIncidents();
  const club = { me: capt, data: d, today };
  const first = db.earlier(club, null);
  assert.deepEqual(first.rides.map(r => r.id), ['recent']);
  assert.equal(first.earlier, '2026-08-01');
  assert.deepEqual(db.earlier(club, first.earlier).rides.map(r => r.id), ['older']);
  assert.deepEqual(db.earlier({ ...club, me: rider }, null), { rides: [], earlier: null });
  const ctx = { ...club, ride: older };
  db.save(ctx, 'late', { ...input, occurredOn: '2026-08-01' });
  assert.equal(db.list(ctx).length, 1);
  assert.equal(db.earlier(club, null, 'older').rides[0]?.authority, 'captain');
  assert.deepEqual(db.earlier({ ...club, me: rider }, null, 'older').rides, []);
});
