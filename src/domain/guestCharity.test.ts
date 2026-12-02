import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureData } from '../data/parityFixture.testkit';
import * as guest from './guestCharity';
import type { CharityRide, Ride } from './types';
import type { WebsiteSignupInput } from './websiteSignups';

const NOW = '2026-12-02T02:00:00.000Z';
const ride = (id: string, over: Partial<Ride> = {}): Ride => ({
  id, source: 'app', website: true, title: 'Charity ride', startsAt: '2026-12-06T22:00:00.000Z', endsAt: null,
  allDay: false, category: 'north', location: 'Public oval', notes: 'PRIVATE MEMBERS ONLY', cancelledAt: null, ...over,
});
const charity = (rideId: string, over: Partial<CharityRide> = {}): CharityRide => ({
  rideId, website: true, cause: 'Local food relief', about: 'Public event details', closesOn: null,
  jobs: ['BBQ'], places: 10, ...over,
});
const data = () => ({ ...fixtureData(), rides: [ride('public'), ride('private', { website: false }), ride('feed', { source: 'feed', website: false }), ride('off')],
  charityRides: [charity('public'), charity('private'), charity('feed'), charity('off', { website: false })], charitySignups: [], websiteSignups: [], signupCounts: [] });
const input = (over: Partial<WebsiteSignupInput> = {}): WebsiteSignupInput => ({ name: 'Visitor', email: 'visitor@example.com', phone: '', riding: true,
  pillion: false, guests: 0, guestNames: '', job: null, notes: '', ...over });

test('public discovery uses both publication gates and does not depend on declaration readiness', () => {
  const events = guest.publicGuestEvents(data(), NOW, new Set());
  assert.deepEqual(events.map(e => e.rideId).sort(), ['feed', 'public']);
  assert.equal(events[0].declarationAvailable, false);
  assert.equal(JSON.stringify(events).includes('PRIVATE MEMBERS ONLY'), false);
  assert.equal(JSON.stringify(events).includes('visitor@example.com'), false);
  assert.deepEqual(guest.publicGuestEvents(data(), NOW, new Set(), 'private'), []);
});

test('closed and cancelled public events remain understandable without offering bookings or declarations', () => {
  const d = data();
  d.rides[0].cancelledAt = NOW;
  const cancelled = guest.publicGuestEvents(d, NOW, new Set(['public']), 'public')[0];
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.bookingOpen, false);
  assert.equal(cancelled.declarationAvailable, false);
  d.rides[0].cancelledAt = null;
  d.charityRides[0].closesOn = '2026-12-01';
  const closed = guest.publicGuestEvents(d, NOW, new Set(['public']), 'public')[0];
  assert.equal(closed.bookingOpen, false);
  assert.equal(closed.declarationAvailable, true, 'booking and declaration are separate');
});

test('a full bike allocation still permits a listed helper, and passenger places are counted', () => {
  const event = guest.publicGuestEvents(data(), NOW, new Set(), 'public')[0];
  assert.equal(guest.guestBookingProblem({ ...event, placesLeft: 0 }, input({ riding: false, job: 'BBQ' })), null);
  assert.equal(guest.guestBookingProblem({ ...event, placesLeft: 0 }, input()), 'The ride’s full.');
  assert.equal(guest.guestBookingProblem({ ...event, placesLeft: 1 }, input({ pillion: true })), 'The ride’s full.');
  assert.equal(guest.guestBookingProblem(event, input({ riding: false, job: 'Not offered' })), 'That job isn’t on the list.');
  assert.equal(guest.guestBookingProblem({ ...event, bookingOpen: false }, input()), 'Sign-ups have closed.');
});

test('all-day and timed events have honest public time labels', () => {
  const event = guest.publicGuestEvents(data(), NOW, new Set(), 'public')[0];
  assert.match(guest.guestEventWhen(event), /07\/12\/2026/);
  assert.match(guest.guestEventWhen(event), /9:00|09:00/);
  assert.match(guest.guestEventWhen({ ...event, allDay: true }), /All day/);
  assert.doesNotMatch(guest.guestEventWhen({ ...event, allDay: true }), /9:00|09:00/);
  assert.match(guest.guestEventWhen({ ...event, endsAt: '2026-12-07T03:00:00Z' }), /2:00 pm/);
  const allDay = guest.guestEventWhen({ ...event, allDay: true, startsAt: '2026-12-06T13:00:00Z', endsAt: '2026-12-08T13:00:00Z' });
  assert.match(allDay, /07\/12\/2026.*08\/12\/2026/);
  assert.doesNotMatch(allDay, /09\/12\/2026/);
});
