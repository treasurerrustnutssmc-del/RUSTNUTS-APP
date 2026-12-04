import assert from 'node:assert/strict';
import test from 'node:test';
import { settleActing } from '../domain/acting';
import { melbourneDate } from '../domain/rides';
import type { ActionItem, ClubData } from '../domain/types';
import { buildDemoData } from './demoData';
import { performOfficerPracticeStep, readOfficerPractice, removeOfficerPractice, type OfficerPracticeScenario } from './officerPractice';

const seed = buildDemoData(new Date('2026-12-04T02:00:00.000Z'));
const fromActionClock = (data: ClubData, now: string) => {
  const today = melbourneDate(now);
  return { data: settleActing(data, today), now, today, me: data.members.find(member => member.id === 'm-rusty')! };
};
const afterSeed = '2027-02-03T14:15:00.000Z'; // 4 February in Melbourne, 3 February in UTC.
const start = (scenario: OfficerPracticeScenario, clock = afterSeed) =>
  performOfficerPracticeStep({ id: 1, scenario }, fromActionClock(seed, clock))!;

test('meeting dates use the action day and saved action IDs establish the exact owner and meeting', () => {
  assert.equal(start('meeting', '2026-12-04T02:00:00.000Z').run.meeting?.at, '2026-12-19T08:00:00.000Z');
  const meeting = start('meeting');
  assert.equal(meeting.run.meeting?.at, '2027-02-19T08:00:00.000Z');
  const assignment = performOfficerPracticeStep(meeting.run, fromActionClock(meeting.data, afterSeed))!;
  const progress = readOfficerPractice(assignment.run, fromActionClock(assignment.data, afterSeed));
  assert.equal(progress.meeting?.id, meeting.run.meeting?.id);
  assert.equal(progress.action?.id, assignment.run.actionId);
  assert.equal(progress.action?.meetingId, progress.meeting?.id);
  assert.equal(progress.action?.chapterId, 'ch-west');
  assert.equal(progress.action?.ownerId, 'm-torque');
  assert.equal(progress.action?.title, 'Book the meeting room');
  assert.equal(progress.complete, true);
  const missing = { ...assignment.data, actionItems: assignment.data.actionItems!.filter(row => row.id !== progress.action!.id) };
  assert.equal(readOfficerPractice(assignment.run, fromActionClock(missing, afterSeed)).complete, false);
  assert.throws(() => performOfficerPracticeStep(assignment.run, fromActionClock(missing, afterSeed)), /practice records changed/);
});

test('the accepted open seat vote retains its real electorate, quorum and ballot ruling', () => {
  const result = start('election');
  const progress = readOfficerPractice(result.run, fromActionClock(result.data, afterSeed));
  const vote = progress.vote;
  assert.ok(vote);
  assert.equal(vote.id, result.run.vote?.id);
  assert.equal(vote.closesAt, '2027-02-11T08:00:00.000Z');
  assert.equal(vote.openedAt, afterSeed);
  assert.deepEqual([vote.chapterId, vote.subjectMemberId, vote.subjectRole, vote.electorate, vote.threshold, vote.secret],
    [null, 'm-torque', 'nec_secretary', 'nec', 'two_thirds', true]);
  assert.ok(vote.electorIds.length > 0);
  assert.equal(vote.quorum, Math.ceil(vote.electorIds.length * 0.51));
  assert.deepEqual(vote.ballots, []);
  assert.deepEqual(vote.votedIds, []);
  assert.equal(vote.result, null);
  assert.equal(vote.closedAt, null);
  assert.equal(progress.ballotProblem, 'You’re not on this vote.');
  assert.equal(readOfficerPractice(result.run, fromActionClock(result.data, vote.closesAt)).complete, false);
  assert.deepEqual(result.data.positions.filter(row => row.role === 'nec_secretary'), seed.positions.filter(row => row.role === 'nec_secretary'));
});

test('event completion requires actual crew and Going for the same unpublished event', () => {
  const event = start('event', '2026-12-04T02:00:00.000Z');
  assert.equal(event.run.ride?.at, '2026-12-22T08:00:00.000Z');
  const crewNow = '2026-12-04T02:11:00.000Z';
  const result = performOfficerPracticeStep(event.run, fromActionClock(event.data, crewNow))!;
  const ride = result.data.rides.find(row => row.id === result.run.ride?.id);
  assert.deepEqual([ride?.source, ride?.category, ride?.website], ['app', 'west', false]);
  const spot = result.data.crew!.find(row => row.rideId === ride?.id);
  assert.deepEqual(spot, { rideId: ride?.id, memberId: 'm-spanner', role: 'tail_gunner', assignedBy: 'm-rusty', assignedAt: crewNow });
  assert.deepEqual(result.data.rsvps.find(row => row.rideId === ride?.id),
    { rideId: ride?.id, memberId: 'm-spanner', answer: 'going', updatedAt: crewNow });
  const withoutReply = { ...result.data, rsvps: result.data.rsvps.filter(row => row.rideId !== ride?.id) };
  const extraLookalike = { ...withoutReply, rides: [...withoutReply.rides, { ...ride!, id: 'ordinary-lookalike' }] };
  assert.equal(readOfficerPractice(result.run, fromActionClock(extraLookalike, crewNow)).complete, false);
  const cleaned = removeOfficerPractice(extraLookalike, result.run);
  assert.deepEqual(cleaned.rides.filter(row => row.title === ride?.title).map(row => row.id), ['ordinary-lookalike']);
  assert.deepEqual(cleaned.rsvps, seed.rsvps);
  assert.deepEqual(cleaned.crew, seed.crew);
  assert.strictEqual(removeOfficerPractice(cleaned, result.run), cleaned);
});

test('a months-old demo seed can schedule a February event but leaves expired Road Rules enforcement to setCrew', () => {
  const event = start('event');
  assert.equal(event.run.ride?.at, '2027-02-22T08:00:00.000Z');
  assert.throws(() => performOfficerPracticeStep(event.run, fromActionClock(event.data, afterSeed)), /haven’t signed the Road Rules/);
  assert.equal(readOfficerPractice(event.run, fromActionClock(event.data, afterSeed)).complete, false);
});

test('an event cleanup never interprets an unrecorded meeting ID as a dirty ordinary row’s link', () => {
  const event = start('event', '2026-12-04T02:00:00.000Z');
  const { meetingId: _link, ...dirty } = seed.actionItems![0];
  const ordinary = { ...dirty, id: 'ordinary-missing-meeting-link' } as ActionItem;
  const withOrdinary = { ...event.data, actionItems: [...event.data.actionItems!, ordinary] };
  const cleaned = removeOfficerPractice(withOrdinary, event.run);
  assert.strictEqual(cleaned.actionItems, withOrdinary.actionItems);
});

test('an ID-less lookalike cannot complete an unassigned meeting action', () => {
  const meeting = start('meeting');
  const ordinary = {
    meetingId: meeting.run.meeting!.id, chapterId: 'ch-west', title: 'Book the meeting room',
    ownerId: 'm-torque', dueOn: null, doneOn: null,
  } as ActionItem;
  const dirty = { ...meeting.data, actionItems: [...meeting.data.actionItems!, ordinary] };
  const progress = readOfficerPractice(meeting.run, fromActionClock(dirty, afterSeed));
  assert.equal(progress.complete, false);
  assert.equal(progress.action, undefined);
  const assigned = performOfficerPracticeStep(meeting.run, fromActionClock(dirty, afterSeed));
  assert.ok(assigned?.run.actionId);
  assert.ok(assigned.data.actionItems?.includes(ordinary));
});

for (const collection of ['meetings', 'votes', 'rides'] as const) {
  test(`fresh practice ignores an ID-less ordinary row in ${collection}`, () => {
    const rows = seed[collection]!;
    const { id: recordedId, ...rest } = rows[0];
    assert.ok(recordedId);
    const dirty = { ...seed, [collection]: [rest, ...rows] };
    const scenario = collection === 'meetings' ? 'meeting' : collection === 'votes' ? 'election' : 'event';
    const progress = readOfficerPractice({ id: 1, scenario }, fromActionClock(dirty, afterSeed));
    assert.equal(progress.changed, false);
    assert.equal(progress.complete, false);
    assert.ok(performOfficerPracticeStep({ id: 1, scenario }, fromActionClock(dirty, afterSeed)));
  });
}
