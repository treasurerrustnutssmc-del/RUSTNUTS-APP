import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRide, upcomingByMonth } from './rides';
import { isMyRide } from './liveRide';
import { saveRideProblem, NOT_CHAPTER_RIDE_MANAGER, type RideInput } from './newRide';
import { planningClub, ride, who } from './planning.testkit';
import { saveRide } from '../data/rideActions';
import { saveRideArgs } from '../data/rideLive';
import { primaryRideCategory, rideLabels, rideLabelsProblem, toggleRideLabel, externalRideLabel } from './rideLabels';
import { designateBig4Problem, BIG4_CLUB_ONLY } from './big4';
import { inviteOutProblem, NOT_OUR_RIDE } from './invites';
import { toRide } from '../data/chat/liveChat';
import { toBragRides } from '../data/social/liveSocial';
import type { RideCategory } from './types';

const now = '2026-11-01T00:00:00.000Z';
const northClub = () => ({ ...ride('both', { category: 'north', source: 'app' }), labels: ['north', 'club'] as const });
const input = (over = {}): RideInput => ({ title: 'Club run', startsAt: '2026-11-08T00:00:00.000Z', endsAt: null, allDay: false,
  category: 'north', location: null, notes: '', website: true, ...over });

test('one North-hosted whole-club ride appears once under West defaults and as the next ride', () => {
  const r = { ...northClub(), labels: ['north', 'club'] as ('north' | 'club')[] };
  assert.deepEqual(upcomingByMonth([r], ['west', 'club', 'supported'], '2026-11-01').flatMap(m => m.rides.map(x => x.id)), ['both']);
  assert.equal(nextRide([r], ['west', 'club', 'supported'], '2026-11-01')?.id, 'both');
  assert.equal(isMyRide(r, 'me', [], ['west', 'club', 'supported']), true);
});

test('Supported remains opt-in for live comms when a chapter hosts it', () => {
  const r = { ...ride('external', { category: 'west' }), labels: ['west', 'supported'] as ('west' | 'supported')[] };
  assert.equal(isMyRide(r, 'me', [], ['west', 'club', 'supported']), false);
  assert.equal(isMyRide(r, 'me', [{ rideId: r.id, memberId: 'me', answer: 'going', updatedAt: now }], ['west']), true);
});

test('label order or a forged primary cannot give West control of a North host', () => {
  const data = planningClub();
  assert.equal(saveRideProblem(who(data, 'sec'), undefined, input({ labels: ['club', 'north'] }), data, now), NOT_CHAPTER_RIDE_MANAGER);
  assert.notEqual(saveRideProblem(who(data, 'sec'), undefined, input({ category: 'club', labels: ['club', 'north'] }), data, now), null);
});

test('saving carries labels and guest information; an older edit preserves both', () => {
  const data = planningClub();
  const fields = input({ category: 'west', labels: ['west', 'club'], guestsWelcome: true });
  const saved = saveRide({ data, me: who(data, 'sec'), now }, fields);
  const r = saved.data.rides.find(x => x.id === saved.id)!;
  assert.deepEqual(r.labels, ['west', 'club']);
  assert.equal(r.guestsWelcome, true);
  const legacy = saveRide({ data: saved.data, me: who(data, 'sec'), now }, input({ category: 'west' }), saved.id);
  assert.deepEqual(legacy.data.rides.find(x => x.id === saved.id)?.labels, ['west', 'club']);
  assert.equal(legacy.data.rides.find(x => x.id === saved.id)?.guestsWelcome, true);
  assert.deepEqual(saveRideArgs(fields, null).p_labels, ['west', 'club']);
  assert.equal(saveRideArgs(fields, null).p_guests_welcome, true);
});

test('legacy defaults, deterministic hosts and checkbox replacements', () => {
  assert.deepEqual(rideLabels({ category: 'north' }), ['north']);
  assert.equal(primaryRideCategory(['supported', 'club', 'north']), 'north');
  assert.deepEqual(toggleRideLabel(['north', 'club'], 'west'), ['west', 'club']);
  assert.deepEqual(toggleRideLabel(['west', 'supported'], 'non_nuts'), ['west', 'non_nuts']);
  assert.deepEqual(toggleRideLabel(['west', 'club'], 'club'), ['west']);
  assert.equal(rideLabelsProblem('north', ['club', 'north']), null);
  for (const labels of [[], ['north', 'west'], ['north', 'north'], ['north', 'supported', 'non_nuts'], ['unknown']]) {
    assert.notEqual(rideLabelsProblem('north', labels as RideCategory[]), null);
  }
});

test('adding Whole club cannot transfer an existing North ride to a West manager', () => {
  const data = planningClub();
  const existing = { ...ride('north', { category: 'north', source: 'app' }), labels: ['north', 'club'] as RideCategory[] };
  assert.equal(saveRideProblem(who(data, 'sec'), existing, input({ category: 'club', labels: ['club'] }), data, now), NOT_CHAPTER_RIDE_MANAGER);
});

test('external labels keep a hosted event out of Big4 and outgoing club invitations', () => {
  const r = { ...ride('external', { category: 'west' }), labels: ['west', 'supported'] as RideCategory[] };
  const data = planningClub({ rides: [r] });
  assert.equal(externalRideLabel(r), 'supported');
  assert.equal(designateBig4Problem(who(data, 'chair'), r.id, null, data, '2026-11-01'), BIG4_CLUB_ONLY);
  assert.equal(inviteOutProblem(who(data, 'sec'), { rideId: r.id, clubId: 'any', note: '' }, [], [], data, '2026-11-01'), NOT_OUR_RIDE);
});

test('chat/album and ride-award adapters retain selected labels and guest information', () => {
  const row = { id: 'r', title: 'Pub run', starts_at: '2026-12-05T09:45:00+11:00', ends_at: null, all_day: false,
    location: null, notes: null, category: 'north' as const, cancelled_at: null, labels: ['north', 'club'] as RideCategory[], guests_welcome: true };
  for (const r of [toRide(row), toBragRides([row])[0]]) {
    assert.deepEqual(r.labels, ['north', 'club']);
    assert.equal(r.guestsWelcome, true);
  }
});

test('an older client intentionally changing category resets labels but retains guest information', () => {
  const r = { ...ride('changing', { category: 'west', source: 'app' }), labels: ['west', 'club'] as RideCategory[], guestsWelcome: true };
  const data = planningClub({ rides: [r] });
  const saved = saveRide({ data, me: who(data, 'sec'), now }, input({ category: 'club' }), r.id).data.rides[0];
  assert.deepEqual(rideLabels(saved), ['club']);
  assert.equal(saved.guestsWelcome, true);
});

test('an explicit edit removes Whole club and guest welcome; saved order stays canonical', () => {
  const data = planningClub();
  const first = saveRide({ data, me: who(data, 'sec'), now }, input({ category: 'west', labels: ['club', 'west'], guestsWelcome: true }));
  assert.deepEqual(first.data.rides.find(r => r.id === first.id)?.labels, ['west', 'club']);
  const changed = saveRide({ data: first.data, me: who(data, 'sec'), now }, input({ category: 'west', labels: ['west'], guestsWelcome: false }), first.id);
  const r = changed.data.rides.find(item => item.id === first.id)!;
  assert.deepEqual(r.labels, ['west']);
  assert.equal(r.guestsWelcome, false);
});
