import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestPassFields, type GuestPassState } from '../../supabase/functions/_shared/guestEventPass';
import {
  guestRideBuddyDetails, guestRideBuddyExtension, readGuestRideBuddyReview,
} from '../../supabase/functions/_shared/guestRideBuddy';

const id = (tail: string) => `00000000-0000-4000-8000-${tail.padStart(12, '0')}`;
const publication = id('a');
const selection = id('b');
const request = id('c');
const recognition = id('d');
const now = Date.parse('2026-11-01T00:00:00Z');
const departsAt = '2026-11-07T20:00:00Z';
const card = { id: publication, hostName: 'Chosen host name', place: 'Public station', departsAt,
  contactText: 'At the sign', recognition: { id: recognition, description: 'Blue bike',
    portrait: { id: id('e'), width: 800, height: 1000 }, bike: { id: id('f'), width: 1200, height: 800 } } };
const pass: GuestPassState = {
  reference: id('1'), rideId: 'event', expiresAt: '2026-11-16T00:00:00Z',
  booking: { status: 'reserved', riding: false, pillion: false, guests: 1, partySize: 2, job: 'Helper' },
  eventStatus: 'on', event: { rideId: 'event', title: 'Charity ride', startsAt: '2026-11-07T21:00:00Z',
    endsAt: null, allDay: false, location: 'Official start', cause: 'Good cause', about: null, closesOn: null,
    jobs: ['Helper'], places: null, placesLeft: null, bookingOpen: true, status: 'on', declarationAvailable: true },
  meetups: [card], meetup: { id: publication, status: 'joined', displayName: 'Chosen adult name', people: 2 },
};
const confirmed = { selection, publication, request, status: 'confirmed', recognition } as const;

test('the optional extension preserves the ordinary pass when Buddy is missing, malformed or unsupported', () => {
  const original = structuredClone(pass);
  const expected = guestPassFields(pass);
  const invalid = [undefined, null, [], {}, 'confirmed',
    { ...confirmed, status: 'future-version' }, { ...confirmed, request: 'not-a-request' },
    { ...confirmed, publication: id('2') }, { ...confirmed, recognition: id('3') },
    { ...confirmed, email: 'private@example.test' }, { ...confirmed, bookingId: 'private-booking' }];
  for (const value of invalid) {
    assert.deepEqual(guestRideBuddyExtension(value, pass, now), {});
    assert.deepEqual({ ...guestPassFields(pass), ...guestRideBuddyExtension(value, pass, now) }, expected);
  }
  assert.deepEqual(pass, original);
});

test('a valid optional extension returns only the current personal state in canonical form', () => {
  const upperCase = { ...confirmed, selection: selection.toUpperCase(), publication: publication.toUpperCase(),
    request: request.toUpperCase(), recognition: recognition.toUpperCase() };
  assert.deepEqual(guestRideBuddyExtension(upperCase, pass, now), { buddy: confirmed });
  assert.deepEqual(guestRideBuddyExtension({ status: 'ended' }, { ...pass, meetup: null }, now),
    { buddy: { status: 'ended' } });
  assert.deepEqual(guestRideBuddyExtension(confirmed, pass, Date.parse(departsAt)), {});
});

test('official-start-only and closed passes keep their existing event and booking fields', () => {
  for (const parent of [{ ...pass, meetup: null }, { ...pass, eventStatus: 'cancelled' as const },
    { ...pass, expiresAt: new Date(now).toISOString() }]) {
    const base = guestPassFields(parent);
    assert.deepEqual({ ...base, ...guestRideBuddyExtension(confirmed, parent, now) }, base);
    assert.equal(base.event?.location, 'Official start');
    assert.equal(base.booking.status, 'reserved');
  }
});

test('a name-only welcome never borrows the general card photo version', () => {
  const nameOnly = { selection, publication, request, status: 'confirmed' } as const;
  assert.deepEqual(guestRideBuddyExtension(nameOnly, pass, now), { buddy: nameOnly });
  assert.deepEqual(guestRideBuddyDetails(nameOnly, pass, now),
    { hostName: 'Chosen host name', place: 'Public station', departsAt });
});

const review = { request, publication, status: 'requested', displayName: 'Chosen adult name', people: 2 } as const;

test('member review parsing accepts only the chosen adult display name and exact optional offer version', () => {
  assert.deepEqual(readGuestRideBuddyReview(review), review);
  for (const status of ['offered', 'confirmed'] as const) {
    assert.deepEqual(readGuestRideBuddyReview({ ...review, status }), { ...review, status });
    assert.deepEqual(readGuestRideBuddyReview({ ...review, status, recognition }), { ...review, status, recognition });
  }
  assert.deepEqual(readGuestRideBuddyReview({ ...review, request: request.toUpperCase(), publication: publication.toUpperCase(),
    displayName: ' Chosen adult name ' }), review);
  assert.deepEqual(readGuestRideBuddyReview({ ...review, status: 'offered', recognition: recognition.toUpperCase() }),
    { ...review, status: 'offered', recognition });
});

test('member review parsing rejects ended rows, partial choices and unrelated identity or contact fields', () => {
  for (const value of [undefined, null, [], 'requested', {}, Object.create(review),
    { ...review, status: 'ended' }, { ...review, status: 'future-version' },
    { ...review, recognition }, { ...review, status: 'offered', recognition: null },
    { ...review, status: 'offered', recognition: 'not-a-version' },
    { ...review, request: 'not-a-request' }, { ...review, publication: 'not-a-publication' },
    { request, publication, status: 'requested', people: 2 },
    ...['hostId', 'memberId', 'bookingId', 'token', 'email', 'phone', 'child', 'declaration', 'portrait'].map(
      key => ({ ...review, [key]: 'Unrelated private value' }))]) {
    assert.equal(readGuestRideBuddyReview(value), undefined);
  }
});

test('member review names and party counts must be usable without inferring a booking identity', () => {
  for (const displayName of ['', '  ', 'x'.repeat(81), null, 42]) {
    assert.equal(readGuestRideBuddyReview({ ...review, displayName }), undefined);
  }
  for (const people of [undefined, null, '2', 0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(readGuestRideBuddyReview({ ...review, people }), undefined);
  }
  const displayName = '🏍'.repeat(80);
  assert.deepEqual(readGuestRideBuddyReview({ ...review, displayName, people: 1 }), { ...review, displayName, people: 1 });
});
