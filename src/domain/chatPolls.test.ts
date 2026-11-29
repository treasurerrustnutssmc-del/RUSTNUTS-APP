import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canEndPoll,
  cleanAnswers,
  endPollProblem,
  nextChoice,
  pollBody,
  pollDraftProblem,
  pollLine,
  pollSpoken,
  startPollProblem,
  tally,
  voteProblem,
  type Poll,
} from './chatPolls';
import type { Conversation, Message } from './chat';
import type { ClubData, Member, Position } from './types';

const member = (id: string, over: Partial<Member> = {}): Member => ({
  id, chapterId: 'ch-west', fullName: `Name ${id}`, roadName: id, status: 'full', approval: 'approved',
  joinedOn: '2024-01-01', patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null,
  onHiatus: false, postingRulesAcceptedOn: '2026-01-01', ...over,
});
const seat = (id: string, memberId: string, chapterId: string | null, role: Position['role']): Position => ({
  id, memberId, chapterId, role, startedOn: '2025-01-01', endedOn: null,
});

const wes = member('wes');
const sue = member('sue'); // West Secretary: moderates the whole-club chat
const nora = member('nora', { chapterId: 'ch-north' });
const nick = member('nick', { status: 'introduced' });
const data: ClubData = {
  chapters: [
    { id: 'ch-west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
    { id: 'ch-north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
  ],
  members: [wes, sue, nora, nick],
  privates: [], bikes: [], registrations: [], emergencyContacts: [],
  positions: [seat('p1', 'sue', 'ch-west', 'secretary')],
  rides: [], rsvps: [],
};
const chat = (over: Partial<Conversation> & Pick<Conversation, 'kind'>): Conversation => ({
  id: `c-${over.kind}`, chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null, ...over,
});
const club = chat({ kind: 'club' });
const west = chat({ kind: 'chapter', id: 'c-west', chapterId: 'ch-west' });
const direct = chat({ kind: 'direct', memberIds: ['wes', 'nora'] });

const poll = (over: Partial<Poll> = {}): Poll => ({
  messageId: 'msg-1', question: 'Brekkie where?', multi: false, closedAt: null, closedBy: null,
  options: [
    { id: 'o0', position: 0, label: 'Maccas' },
    { id: 'o1', position: 1, label: 'Bakery' },
    { id: 'o2', position: 2, label: 'Servo' },
  ],
  votes: [],
  ...over,
});
const message = (p: Poll | null = poll(), over: Partial<Message> = {}): Message => ({
  id: 'msg-1', conversationId: 'c-club', authorId: 'wes', body: '📊 Brekkie where?', createdAt: '2026-11-29T00:00:00.000Z',
  removedAt: null, replyToId: null, media: [], reactions: [], poll: p, ...over,
});

test('the poll’s message reads as a chart mark and the question, so pushes and older phones make sense of it', () => {
  assert.equal(pollBody('  Brekkie where?  '), '📊 Brekkie where?');
});

test('blank answer rows on the form are left out before it’s sent', () => {
  assert.deepEqual(cleanAnswers([' Maccas ', '', '   ', 'Bakery']), ['Maccas', 'Bakery']);
});

test('a poll needs a question, two to ten different answers, and the words fit (the database’s words)', () => {
  assert.equal(pollDraftProblem('Q', ['A', 'B']), null);
  assert.equal(pollDraftProblem('   ', ['A', 'B']), 'Ask a question.');
  assert.equal(pollDraftProblem('q'.repeat(201), ['A', 'B']), 'Keep the question under 200 characters.');
  assert.equal(pollDraftProblem('q'.repeat(200), ['A', 'B']), null);
  assert.equal(pollDraftProblem('🏍️'.repeat(100), ['A', 'B']), null, 'an emoji counts as the database counts it');
  assert.equal(pollDraftProblem('Q', ['A']), 'Give at least two answers.');
  assert.equal(pollDraftProblem('Q', Array.from({ length: 11 }, (_, i) => `${i}`)), 'Up to 10 answers.');
  assert.equal(pollDraftProblem('Q', Array.from({ length: 10 }, (_, i) => `${i}`)), null);
  assert.equal(pollDraftProblem('Q', ['A', '  ']), 'An answer can’t be blank.');
  assert.equal(pollDraftProblem('Q', ['A', 'a'.repeat(81)]), 'Keep each answer under 80 characters.');
  assert.equal(pollDraftProblem('Q', ['Yes', ' yes ']), 'Two answers are the same.');
});

test('whoever can post in a chat starts a poll there; who can’t is told why first', () => {
  assert.equal(startPollProblem(wes, club, 'Q', ['A', 'B'], data), null);
  assert.equal(startPollProblem(nick, club, 'Q', ['A', 'B'], data), null, 'someone who might join posts in the whole-club chat');
  assert.equal(startPollProblem(nora, west, 'Q', ['A', 'B'], data), 'That chat is for West chapter members.');
  assert.equal(startPollProblem(nora, west, '', ['A'], data), 'That chat is for West chapter members.', 'the chat comes before the words');
  assert.equal(startPollProblem(wes, direct, 'Q', ['A', 'B'], data, [{ blockerId: 'nora', blockedId: 'wes' }]), 'You can’t message them.');
  assert.equal(startPollProblem(wes, club, 'Q', ['A'], data), 'Give at least two answers.');
  const closed = chat({ kind: 'topic', id: 'c-topic', parentId: 'c-board', closedAt: '2026-11-28T00:00:00Z',
    parent: chat({ kind: 'board', id: 'c-board', chapterId: 'ch-west' }) });
  assert.equal(startPollProblem(sue, closed, 'Q', ['A', 'B'], data), 'This topic is closed. Reopen it to post.');
  assert.equal(startPollProblem(sue, closed, 'Q', ['A'], data), 'Give at least two answers.', 'the words come before a closed topic');
  assert.equal(startPollProblem(member('new', { postingRulesAcceptedOn: null }), club, 'Q', ['A', 'B'], data),
    'Agree to the club rules for chats and posts first.');
});

test('tapping an answer: one-answer polls move or take back the vote; pick-any polls tick and untick', () => {
  const one = poll({ votes: [{ optionId: 'o1', memberId: 'nora' }] });
  assert.deepEqual(nextChoice(one, 'nora', 'o2'), ['o2']);
  assert.deepEqual(nextChoice(one, 'nora', 'o1'), []);
  assert.deepEqual(nextChoice(one, 'wes', 'o0'), ['o0']);
  const any = poll({ multi: true, votes: [{ optionId: 'o1', memberId: 'nora' }] });
  assert.deepEqual(nextChoice(any, 'nora', 'o2'), ['o1', 'o2']);
  assert.deepEqual(nextChoice(any, 'nora', 'o1'), []);
});

test('who can vote: readers of the chat, on a poll that’s still there and hasn’t ended (the database’s words)', () => {
  assert.equal(voteProblem(nora, club, message(), ['o1'], data), null);
  assert.equal(voteProblem(nick, club, message(), ['o1'], data), null);
  assert.equal(voteProblem(nora, club, message(), [], data), null, 'taking a vote back');
  assert.equal(voteProblem(nora, club, message(), ['o0', 'o1'], data), 'Pick one answer.');
  assert.equal(voteProblem(nora, club, message(poll({ multi: true })), ['o0', 'o1'], data), null);
  assert.equal(voteProblem(nora, club, message(), ['elsewhere'], data), 'That answer isn’t in this poll.');
  assert.equal(voteProblem(nora, club, message(poll({ closedAt: '2026-11-29T01:00:00Z' })), ['o1'], data), 'This poll has ended.');
  assert.equal(voteProblem(nora, club, message(null), [], data), 'That message isn’t a poll.');
  assert.equal(voteProblem(nora, club, message(poll(), { removedAt: '2026-11-29T01:00:00Z' }), [], data), 'That message was removed.');
  assert.equal(voteProblem(nora, west, message(poll(), { conversationId: 'c-west' }), ['o1'], data), 'That chat is for West chapter members.');
  assert.equal(voteProblem(nora, club, undefined, [], data), 'No such message.');
  assert.equal(voteProblem(null, club, message(), [], data), 'Sign in first.');
});

test('the starter or a moderator ends a poll, once', () => {
  assert.equal(endPollProblem(wes, club, message(), data), null);
  assert.equal(endPollProblem(sue, club, message(), data), null, 'a board member moderates the whole-club chat');
  assert.equal(endPollProblem(nora, club, message(), data), 'Only whoever started the poll, or a moderator, can end it.');
  assert.equal(endPollProblem(wes, club, message(poll({ closedAt: '2026-11-29T01:00:00Z' })), data), 'This poll has already ended.');
  assert.equal(endPollProblem(wes, club, message(null), data), 'That message isn’t a poll.');
  assert.equal(canEndPoll(wes, club, message(), data), true);
  assert.equal(canEndPoll(nora, club, message(), data), false);
});

test('the count per answer, my picks, and who voted, leaving out names I shouldn’t see', () => {
  const p = poll({
    multi: true,
    votes: [
      { optionId: 'o0', memberId: 'nora' }, { optionId: 'o1', memberId: 'nora' },
      { optionId: 'o0', memberId: 'wes' }, { optionId: 'o0', memberId: 'cap' },
    ],
  });
  const t = tally(p, 'wes', ['cap']);
  assert.equal(t.voters, 3, 'three people voted');
  assert.deepEqual(t.options.map((o) => o.count), [3, 1, 0], 'everyone counts');
  assert.deepEqual(t.options.map((o) => o.mine), [true, false, false]);
  assert.deepEqual(t.options[0].voterIds, ['nora', 'wes'], 'but a blocked name is left out');
  assert.equal(t.options[0].share, 1, 'the bar: share of the most votes');
  assert.equal(t.options[1].share, 1 / 3);
  assert.equal(tally(poll(), 'wes').options[0].share, 0, 'no votes, no bars');
  // Answers in their order, whatever order they arrived in.
  assert.deepEqual(tally(poll({ options: [...poll().options].reverse() }), 'wes').options.map((o) => o.label), ['Maccas', 'Bakery', 'Servo']);
});

test('the line under a poll, and what a screen reader says', () => {
  assert.equal(pollLine(poll(), 0), 'No votes yet · Pick one');
  assert.equal(pollLine(poll({ multi: true }), 1), '1 voted · Pick any');
  assert.equal(pollLine(poll(), 7), '7 voted · Pick one');
  assert.equal(pollLine(poll({ closedAt: '2026-11-29T01:00:00Z' }), 7), 'Poll ended · 7 voted');
  const p = poll({ votes: [{ optionId: 'o1', memberId: 'nora' }, { optionId: 'o1', memberId: 'wes' }] });
  assert.equal(pollSpoken(p, tally(p, 'wes').options[1]), 'Bakery, 2 votes, your pick');
  assert.equal(pollSpoken(p, tally(p, 'wes').options[0]), 'Maccas, no votes');
  const one = poll({ votes: [{ optionId: 'o2', memberId: 'nora' }] });
  assert.equal(pollSpoken(one, tally(one, 'wes').options[2]), 'Servo, 1 vote');
});
