import assert from 'node:assert/strict';
import { test } from 'node:test';
import { myPlansFor } from './myPlans';
import type { ClubData, Member, Ride } from './types';

const me = { id: 'me', approval: 'approved', status: 'full', chapterId: 'west' } as Member;
const ride = (id: string, extra: Partial<Ride> = {}): Ride => ({
  id, title: id, startsAt: '2026-12-05T22:00:00Z', endsAt: null, allDay: false,
  location: null, notes: null, category: 'west', cancelledAt: null, source: 'app', website: false, ...extra,
});
const data = (extra: Partial<ClubData> = {}) => ({ rides: [], rsvps: [], crew: [], positions: [], actionItems: [], ...extra }) as ClubData;
const today = '2026-12-02';

test('plans are private to an approved non-Family member', () => {
  const d = data({ rides: [ride('a')], rsvps: [{ memberId: 'me', rideId: 'a', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' }] });
  for (const viewer of [null, { ...me, approval: 'pending' }, { ...me, status: 'family' }]) {
    assert.deepEqual(myPlansFor(viewer as Member | null, d, today), { rides: [], jobs: [] });
  }
  assert.equal(myPlansFor({ ...me, id: 'other' }, d, today).rides.length, 0);
});

test('latest own RSVP wins; missing, declined and other members answers do not become plans', () => {
  const d = data({ rides: [ride('a'), ride('b'), ride('c')], rsvps: [
    { memberId: 'me', rideId: 'a', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' },
    { memberId: 'me', rideId: 'a', answer: 'no', updatedAt: '2026-12-02T00:00:00Z' },
    { memberId: 'me', rideId: 'b', answer: 'maybe', updatedAt: '2026-12-01T00:00:00Z' },
    { memberId: 'other', rideId: 'c', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' },
    { memberId: 'me', rideId: 'missing', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' },
  ] });
  assert.deepEqual(myPlansFor(me, d, today).rides.map(x => [x.ride.id, x.answer]), [['b', 'maybe']]);
});

test('crew duties are deduplicated on one ride and preserve a conflicting declined answer', () => {
  const spot = { rideId: 'a', memberId: 'me', role: 'officer' as const, assignedBy: null, assignedAt: '2026-12-01T00:00:00Z' };
  const d = data({ rides: [ride('a')], crew: [spot, spot, { ...spot, role: 'tail_gunner' }, { ...spot, memberId: 'other', role: 'road_captain' }],
    rsvps: [{ memberId: 'me', rideId: 'a', answer: 'no', updatedAt: '2026-12-01T00:00:00Z' }] });
  const result = myPlansFor(me, d, today).rides;
  assert.equal(result.length, 1);
  assert.equal(result[0].answer, 'no');
  assert.deepEqual(result[0].roles, ['tail_gunner', 'officer']);
});

test('keeps ongoing multi-day rides, respects all-day exclusive ends, and sorts chronologically', () => {
  const rides = [ride('future'), ride('ongoing', { startsAt: '2026-11-30T22:00:00Z', endsAt: '2026-12-03T02:00:00Z' }),
    ride('over', { startsAt: '2026-11-29T13:00:00Z', endsAt: '2026-12-01T13:00:00Z', allDay: true })];
  const d = data({ rides, rsvps: rides.map(r => ({ rideId: r.id, memberId: 'me', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' })) });
  assert.deepEqual(myPlansFor(me, d, today).rides.map(x => x.ride.id), ['ongoing', 'future']);
  assert.deepEqual(myPlansFor(me, d, '2026-12-04').rides.map(x => x.ride.id), ['future']);
});

test('cancelled rides remain visible so a commitment cannot silently disappear', () => {
  const cancelled = ride('a', { cancelledAt: '2026-12-01T00:00:00Z' });
  const d = data({ rides: [cancelled], rsvps: [{ rideId: 'a', memberId: 'me', answer: 'going', updatedAt: '2026-12-01T00:00:00Z' }] });
  assert.equal(myPlansFor(me, d, today).rides[0].ride.cancelledAt, cancelled.cancelledAt);
});

test('only owned unfinished jobs appear, dated before undated, without changing source arrays', () => {
  const job = { id: 'later', meetingId: null, chapterId: 'west', title: 'Later', ownerId: 'me', dueOn: '2026-12-05', doneOn: null };
  const jobs = [job, { ...job, id: 'undated', dueOn: null }, { ...job, id: 'earlier', dueOn: '2026-12-01' },
    { ...job, id: 'done', doneOn: '2026-12-01' }, { ...job, id: 'other', ownerId: 'other' }];
  const d = data({ actionItems: jobs });
  assert.deepEqual(myPlansFor(me, d, today).jobs.map(x => x.id), ['earlier', 'later', 'undated']);
  assert.deepEqual(jobs.map(x => x.id), ['later', 'undated', 'earlier', 'done', 'other']);
});
