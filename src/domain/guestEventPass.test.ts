import assert from 'node:assert/strict';
import { test } from 'node:test';
import { club, member, ride } from './stage4.testkit';
import { guestMeetupCurrent, guestMeetupJoinProblem, guestPassExpiresAt, type GuestMeetupPublication } from './guestEventPass';
const now = '2026-11-01T00:00:00Z';
const event = ride('event');
const offer = { id: 'offer', hostId: 'host', place: 'Public station', departsAt: '2026-11-07T20:00:00Z', cancelledAt: null, guests: [] };
const publication: GuestMeetupPublication = { id: 'pub', offerId: 'offer', rideId: 'event', hostId: 'host', hostName: 'Host', place: offer.place,
  departsAt: offer.departsAt, contactText: 'At the sign', approved: true, withdrawn: false };
const data = club({ rides: [event], members: [member('host')], charityRides: [{ rideId: 'event', cause: 'Good cause', about: '', jobs: [], places: null, closesOn: null, website: true }] });
test('guest publication requires current host, unchanged offer, approval and explicit event publication', () => {
  assert.equal(guestMeetupCurrent(publication, offer, data, now), true);
  for (const changed of [{ ...offer, hostId: 'other' }, { ...offer, place: 'Private new place' }, { ...offer, cancelledAt: now }])
    assert.equal(guestMeetupCurrent(publication, changed, data, now), false);
  assert.equal(guestMeetupCurrent(publication, offer, { ...data, members: [member('host', { approval: 'suspended' })] }, now), false);
  assert.equal(guestMeetupCurrent(publication, offer, { ...data, charityRides: [{ ...data.charityRides![0], website: false }] }, now), false);
  assert.equal(guestMeetupCurrent({ ...publication, withdrawn: true }, offer, data, now), false);
  assert.equal(guestMeetupCurrent(publication, offer, data, '2026-11-08T00:00:00Z'), false);
});
test('guest party includes its booker even when helping; only valid party counts can join', () => {
  assert.equal(guestMeetupJoinProblem(true, 2, 'Guest', 2), null);
  assert.equal(guestMeetupJoinProblem(true, 2, 'Guest', 3), 'Choose a party size within this booking.');
  assert.equal(guestMeetupJoinProblem(false, 2, 'Guest', 2), 'That guest meet-up is unavailable.');
  assert.equal(guestMeetupJoinProblem(true, 1, ' ', 1), 'Enter a name of 1 to 80 characters for the host.');
});
test('expiry is fixed at scheduled end or end of first Melbourne day plus seven days', () => {
  assert.equal(guestPassExpiresAt(event, now), '2026-11-15T13:00:00.000Z');
  assert.equal(guestPassExpiresAt({ ...event, endsAt: '2026-11-08T02:00:00Z' }, now), '2026-11-15T02:00:00.000Z');
  assert.equal(guestPassExpiresAt(event, '2026-11-16T00:00:00Z'), null);
});
