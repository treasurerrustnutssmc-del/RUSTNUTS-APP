import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareRideInPost, rideInChangeMessage } from './rideInTogetherUi';
import type { RideInOffer } from '../domain/rideInTogether';

test('the typed public place and Melbourne departure are the values sent, even on the day before a ride', () => {
  const post = prepareRideInPost('  Library forecourt  ', '08/12/2026', '7:45', null);
  assert.ok(typeof post === 'object');
  assert.equal(post.place, 'Library forecourt');
  assert.equal(post.departsAt, '2026-12-07T20:45:00.000Z');
});

test('an unanswered post can be retried under the same request, but a changed request needs a fresh reference', () => {
  const first = prepareRideInPost('Library forecourt', '08/12/2026', '07:45', null);
  assert.ok(typeof first === 'object');
  assert.equal(prepareRideInPost('Library forecourt ', '08/12/2026', '7:45', first), first);
  const changed = prepareRideInPost('Station car park', '08/12/2026', '07:45', first);
  assert.ok(typeof changed === 'object');
  assert.notEqual(changed.requestId, first.requestId);
});

test('a missing date, invalid date, 24:10 and a skipped Melbourne clock hour cannot be posted', () => {
  for (const [date, time] of [['', '14:00'], ['31/09/2026', '12:00'], ['04/10/2026', '24:10'], ['04/10/2026', '02:30']]) {
    assert.equal(typeof prepareRideInPost('Library forecourt', date, time, null), 'string');
  }
});

test('a join error remains explainable when a host calls off the meet-up and the refreshed list loses its card', () => {
  const change = { kind: 'join' as const, offerId: 'gone' };
  for (const message of ['That meet-up was called off.', 'No connection. Check your signal.']) {
    assert.equal(rideInChangeMessage({ change, error: new Error(message) }, [], 'rider'), 'This meet-up is no longer available.');
  }
});

test('a read-back that confirms the change clears an uncertain reply; an unchanged row keeps the refusal', () => {
  const offer: RideInOffer = { id: 'a', place: 'Town square', departsAt: '2026-12-03T20:00Z', hostId: 'host', guests: ['rider'], cancelledAt: null };
  const error = new Error('No connection.');
  const join = { change: { kind: 'join' as const, offerId: 'a' }, error };
  assert.equal(rideInChangeMessage(join, [offer], 'rider'), null);
  assert.equal(rideInChangeMessage(join, [{ ...offer, guests: [] }], 'rider'), error.message);
});
