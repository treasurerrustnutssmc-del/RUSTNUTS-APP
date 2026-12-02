import { test } from 'node:test';
import assert from 'node:assert/strict';
import { charityCounts, charityFor, placesLeft, signupsFor } from '../domain/charity';
import { DEMO_DATA } from './demoStory.testkit';

test('the demo: Ride for Kids takes sign-ups, every helper’s job is on its list, and it isn’t full', () => {
  const charity = charityFor('r-6', DEMO_DATA)!;
  assert.ok(charity, 'Ride for Kids is a charity ride');
  for (const s of signupsFor('r-6', DEMO_DATA)) {
    if (s.job !== null) assert.ok(charity.jobs.includes(s.job), `${s.memberId}'s job is listed`);
    assert.ok(s.riding || s.job !== null, `${s.memberId} rides or helps`);
  }
  assert.deepEqual(charityCounts('r-6', DEMO_DATA), { riding: 3, pillions: 1, guests: 3, helping: 3, people: 7 });
  assert.equal(placesLeft('r-6', DEMO_DATA), 51, '60 places, 7 members on bikes, 2 from the website');
  assert.equal(signupsFor('r-6', DEMO_DATA).some((s) => s.memberId === 'm-spanner'), false, 'the demo member can sign up');
});

test('a guest can reserve a bike and passenger once, without signing for either person', async () => {
  const { bookGuestPlace } = await import('./charityActions');
  const { STORY_NOW, STORY_TODAY } = await import('./demoStory.testkit');
  const ctx = { me: null, data: DEMO_DATA, now: STORY_NOW.toISOString(), today: STORY_TODAY };
  const booking = { name: 'Guest rider', email: 'guest@example.invalid', phone: '', riding: true,
    pillion: true, guests: 0, guestNames: '', job: null, notes: '' };
  const saved = bookGuestPlace(ctx, 'r-6', booking);
  assert.equal(placesLeft('r-6', saved), placesLeft('r-6', ctx.data)! - 2);
  assert.equal(saved.charitySignups, ctx.data.charitySignups);
  assert.throws(() => bookGuestPlace({ ...ctx, data: saved }, 'r-6', booking), /already on the list/);
});

test('guest booking refuses unpublished, called-off and postponed rides even when the old website signup switch is on', async () => {
  const { bookGuestPlace } = await import('./charityActions');
  const { STORY_NOW, STORY_TODAY } = await import('./demoStory.testkit');
  const booking = { name: 'Guest helper', email: 'helper@example.invalid', phone: '', riding: false,
    pillion: false, guests: 0, guestNames: '', job: 'BBQ', notes: '' };
  const ctx = { me: null, data: DEMO_DATA, now: STORY_NOW.toISOString(), today: STORY_TODAY };
  const privateRide = { ...DEMO_DATA, rides: DEMO_DATA.rides.map(r => r.id === 'r-6' ? { ...r, source: 'app' as const, website: false } : r) };
  assert.throws(() => bookGuestPlace({ ...ctx, data: privateRide }, 'r-6', booking), /isn’t taking sign-ups/);
  for (const state of ['off', 'postponed'] as const) {
    const data = { ...DEMO_DATA, rideCalls: [{ rideId: 'r-6', state, reason: 'Private organiser reason', newDay: null, calledBy: 'm-torque', calledAt: STORY_NOW.toISOString() }] };
    assert.throws(() => bookGuestPlace({ ...ctx, data }, 'r-6', booking), /isn’t taking sign-ups/);
  }
  const saved = bookGuestPlace(ctx, 'r-6', booking);
  assert.equal(placesLeft('r-6', saved), placesLeft('r-6', DEMO_DATA), 'a helper does not consume bike places');
});
