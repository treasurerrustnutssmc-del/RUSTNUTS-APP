import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_DATA } from '../data/demoStory.testkit';
import { cameBack, isPatchVote, patchVotesWaiting, popupShows } from './voteNudge';
import { notificationTarget } from './notifications';
import { canSeeVote } from './votes';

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

test('the popup shows only when a vote is waiting and the current screen can be covered', () => {
  assert.equal(popupShows({ waiting: 1, screen: 'Home' }), true);
  assert.equal(popupShows({ waiting: 0, screen: 'Home' }), false);
  assert.equal(popupShows({ waiting: 1, screen: 'Vote' }), false);
  for (const screen of ['LiveRide', 'RunCheckin', 'MediaViewer']) {
    assert.equal(popupShows({ waiting: 1, screen }), false, `not over ${screen}`);
  }
});

test('a vote to remove a board member is not a patch vote', () => {
  const patch = d.votes!.find((v) => v.id === 'v-1')!;
  assert.equal(isPatchVote(patch), true);
  assert.equal(isPatchVote({ ...patch, subjectRole: 'treasurer', threshold: 'two_thirds' }), false);
  assert.equal(isPatchVote({ ...patch, threshold: 'two_thirds' }), false);
});

test('a foreground return requires the app to have been in the background', () => {
  assert.equal(cameBack('background', 'active'), true);
  assert.equal(cameBack('inactive', 'active'), false, 'Control Centre or Face ID');
  assert.equal(cameBack('active', 'active'), false);
});

test('a vote push opens the vote', () => {
  assert.deepEqual(notificationTarget({ kind: 'vote', voteId: 'v-1' }), { screen: 'Vote', params: { voteId: 'v-1' } });
  assert.equal(notificationTarget({ kind: 'vote' }), null);
});

test('the FNG the vote is about never sees it, so gets no pop-up', () => {
  const throttle = me('m-throttle');
  const v1 = d.votes!.find((v) => v.id === 'v-1')!;
  assert.equal(throttle.status, 'fng');
  assert.equal(canSeeVote(throttle, v1, d.positions), false);
  assert.deepEqual(patchVotesWaiting(throttle, d, NOW), []);
});

test('Later excludes only snoozed vote IDs on the same Melbourne day', () => {
  const vote = d.votes!.find((v) => v.id === 'v-1')!;
  const another = { ...vote, id: 'another-vote' };
  const data = { ...d, votes: [vote, another] };
  const snooze = { day: '2026-10-24', voteIds: [vote.id] };
  assert.deepEqual(patchVotesWaiting(me('m-spanner'), data, '2026-10-24T12:59:30Z', snooze).map(w => w.vote.id), [another.id]);
  assert.deepEqual(patchVotesWaiting(me('m-spanner'), data, '2026-10-24T13:00:15Z', snooze).map(w => w.vote.id), [vote.id, another.id]);
});
