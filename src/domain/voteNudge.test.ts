import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_DATA } from '../data/demoStory.testkit';
import { patchVotesWaiting, popupShows } from './voteNudge';
import { notificationTarget } from './notifications';

const d = DEMO_DATA;
const me = (id: string) => d.members.find((m) => m.id === id)!;
const NOW = '2026-10-24T02:00:00.000Z';

test('a patch vote waiting on me is listed with the FNG’s name and when it closes', () => {
  const waiting = patchVotesWaiting(me('m-spanner'), d, NOW);
  assert.deepEqual(waiting.map((w) => w.vote.id), ['v-1']);
  assert.equal(waiting[0].fngName, 'Throttle');
  assert.match(waiting[0].closes, /^\w{3} \d{2}\/\d{2}\/\d{4} at \d{1,2}:\d{2} [ap]m$/);
});

test('not once I’ve voted, not a board vote, and nothing signed out', () => {
  assert.deepEqual(patchVotesWaiting(me('m-torque'), d, NOW), [], 'Torque voted; the gazebo vote isn’t a patch vote');
  assert.deepEqual(patchVotesWaiting(null, d, NOW), []);
});

test('not once the vote’s time is up', () => {
  assert.deepEqual(patchVotesWaiting(me('m-spanner'), d, '2026-11-05T00:00:00.000Z'), []);
});

test('the pop-up shows until put away, and not over the vote itself', () => {
  assert.equal(popupShows({ waiting: 1, dismissed: false, screen: 'Home' }), true);
  assert.equal(popupShows({ waiting: 1, dismissed: true, screen: 'Home' }), false);
  assert.equal(popupShows({ waiting: 0, dismissed: false, screen: 'Home' }), false);
  assert.equal(popupShows({ waiting: 1, dismissed: false, screen: 'Vote' }), false);
});

test('a vote push opens the vote', () => {
  assert.deepEqual(notificationTarget({ kind: 'vote', voteId: 'v-1' }), { screen: 'Vote', params: { voteId: 'v-1' } });
  assert.equal(notificationTarget({ kind: 'vote' }), null);
});
