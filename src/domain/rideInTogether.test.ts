import assert from 'node:assert/strict';
import { test } from 'node:test';
import { club, member, ride } from './stage4.testkit';
import { rideInDetailsProblem, rideInOfferOpen, rideInOpen, type RideInContext, type RideInOffer } from './rideInTogether';
import type { RideCall } from './types';

const now = new Date('2026-11-07T06:00:00Z');
const run = ride('run');
const ctx: RideInContext = { me: member('pat'), ride: run, data: club({ rides: [run] }) };
const departure = '2026-11-07T09:00:00.000Z'; // 8 pm on the evening before the official start.
const offer: RideInOffer = { id: 'offer', hostId: 'sam', place: 'Station', departsAt: departure, cancelledAt: null, guests: [] };

test('opening requires an approved club member and the exact ride still in their calendar', () => {
  assert.ok(rideInOpen(ctx, now));
  for (const me of [null, member('family', { status: 'family' }), member('new', { approval: 'pending' }), member('away', { approval: 'suspended' })]) {
    assert.equal(rideInOpen({ ...ctx, me }, now), false);
  }
  assert.equal(rideInOpen({ ...ctx, data: club({ rides: [] }) }, now), false);
  const cancelled = { ...run, cancelledAt: now.toISOString() };
  assert.equal(rideInOpen({ ...ctx, data: club({ rides: [cancelled] }) }, now), false);
  for (const state of ['off', 'postponed', 'on'] as const) {
    const call: RideCall = { rideId: run.id, state, calledAt: now.toISOString(), calledBy: null, reason: '', newDay: null };
    assert.equal(rideInOpen({ ...ctx, data: { ...ctx.data, rideCalls: [call] } }, now), state === 'on');
    assert.ok(rideInOpen({ ...ctx, data: { ...ctx.data, rideCalls: [{ ...call, rideId: 'another' }] } }, now));
  }
});

test('departures must be in the future and strictly before the current ride cutoff', () => {
  assert.equal(rideInDetailsProblem(ctx, 'Station', departure, now), null);
  for (const invalid of [now.toISOString(), run.startsAt, 'bad time', '']) {
    assert.ok(rideInDetailsProblem(ctx, 'Station', invalid, now));
  }
  assert.equal(rideInOpen(ctx, new Date(run.startsAt)), false);
  assert.ok(rideInOfferOpen(ctx, offer, now));
  assert.equal(rideInOfferOpen(ctx, offer, new Date(departure)), false);
  assert.equal(rideInOfferOpen(ctx, { ...offer, cancelledAt: now.toISOString() }, now), false);
  const earlier = { ...run, startsAt: departure };
  assert.equal(rideInOfferOpen({ ...ctx, data: club({ rides: [earlier] }) }, offer, now), false);
});

test('all-day rides use the end of their first Melbourne day, including when daylight saving starts', () => {
  const allDay = ride('spring', { allDay: true, startsAt: '2026-10-03T14:00:00Z', endsAt: '2026-10-06T13:00:00Z' });
  const day = { ...ctx, ride: allDay, data: club({ rides: [allDay] }) };
  const morning = new Date('2026-10-04T00:00:00Z');
  assert.equal(rideInDetailsProblem(day, 'Library', '2026-10-04T12:59:59Z', morning), null);
  assert.ok(rideInDetailsProblem(day, 'Library', '2026-10-04T13:00:00Z', morning));
  assert.equal(rideInOpen(day, new Date('2026-10-04T13:00:00Z')), false);
});

test('place is trimmed and measured in Unicode characters', () => {
  assert.equal(rideInDetailsProblem(ctx, '  ' + '🏍'.repeat(160) + '\n', departure, now), null);
  assert.ok(rideInDetailsProblem(ctx, '🏍'.repeat(161), departure, now));
  assert.ok(rideInDetailsProblem(ctx, '\t \n', departure, now));
});
