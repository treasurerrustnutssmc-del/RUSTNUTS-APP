import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatArea, chatAreaColor, CHAT_AREA_LABEL, GROUP_AREAS, sendButtonColor, setGroupAreaProblem } from './chatArea';
import type { Conversation } from './chat';
import { chatAreaColors, colors, rideColors } from '../brand';
import type { ClubData, Member, Position, Ride } from './types';

const member = (id: string, over: Partial<Member> = {}): Member => ({
  id, chapterId: 'ch-west', fullName: `Name ${id}`, roadName: id, status: 'full', approval: 'approved',
  joinedOn: '2024-01-01', patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null,
  onHiatus: false, ...over,
});
const seat = (id: string, memberId: string, chapterId: string | null, role: Position['role']): Position => ({
  id, memberId, chapterId, role, startedOn: '2025-01-01', endedOn: null,
});
const ride = (id: string, category: Ride['category']): Ride => ({
  id, title: id, startsAt: '2026-12-06T00:00:00Z', endsAt: null, allDay: false, location: null, notes: null,
  category, cancelledAt: null, source: 'feed', website: true,
});

const data: ClubData = {
  chapters: [
    { id: 'ch-west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
    { id: 'ch-north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
    { id: 'ch-east', slug: 'east', name: 'East', area: 'Eastern Melbourne', state: 'VIC' },
  ],
  members: [
    member('westie'), member('secretary'), member('westie2'),
    member('northie', { chapterId: 'ch-north' }), member('northie2', { chapterId: 'ch-north' }),
  ],
  privates: [], bikes: [], registrations: [], emergencyContacts: [],
  positions: [seat('p1', 'secretary', 'ch-west', 'secretary')],
  rides: [ride('r-north', 'north'), ride('r-supported', 'supported')], rsvps: [],
};

const chat = (over: Partial<Conversation> & Pick<Conversation, 'kind'>): Conversation => ({
  id: `c-${over.kind}`, chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null, ...over,
});

test('chapter and big table chats take their chapter’s ride colour', () => {
  assert.equal(chatArea(chat({ kind: 'chapter', chapterId: 'ch-west' }), data), 'west');
  assert.equal(chatArea(chat({ kind: 'board', chapterId: 'ch-north' }), data), 'north');
  // A chapter with no ride colour of its own reads as the whole club.
  assert.equal(chatArea(chat({ kind: 'chapter', chapterId: 'ch-east' }), data), 'club');
});

test('whole-club chats are Rustnuts; the NEC is gold', () => {
  for (const kind of ['club', 'family', 'boards', 'committee'] as const) assert.equal(chatArea(chat({ kind }), data), 'club', kind);
  assert.equal(chatArea(chat({ kind: 'nec' }), data), 'nec');
});

test('a ride chat takes its ride’s colour', () => {
  assert.equal(chatArea(chat({ kind: 'ride', rideId: 'r-north' }), data), 'north');
  assert.equal(chatArea(chat({ kind: 'ride', rideId: 'r-x' }), data, ride('r-x', 'non_nuts')), 'non_nuts', 'the chat list carries the ride');
  assert.equal(chatArea(chat({ kind: 'ride', rideId: 'r-supported' }), data), 'supported');
  assert.equal(chatArea(chat({ kind: 'ride', rideId: 'gone' }), data), 'club', 'ride not found');
});

test('a group goes by who’s in it unless the board picked a colour', () => {
  assert.equal(chatArea(chat({ kind: 'group', memberIds: ['westie', 'secretary'] }), data), 'west');
  assert.equal(chatArea(chat({ kind: 'group', memberIds: ['northie', 'northie2'] }), data), 'north');
  assert.equal(chatArea(chat({ kind: 'group', memberIds: ['westie', 'northie'] }), data), 'club', 'mixed');
  assert.equal(chatArea(chat({ kind: 'group', memberIds: ['westie', 'gone'] }), data), 'west', 'unknown people don’t count');
  assert.equal(chatArea(chat({ kind: 'group', memberIds: [] }), data), 'club');
  assert.equal(chatArea(chat({ kind: 'group', memberIds: ['westie', 'northie'], area: 'north' }), data), 'north', 'board’s pick wins');
});

test('a topic takes its chat’s colour; private chats have none', () => {
  const nec = chat({ kind: 'nec' });
  assert.equal(chatArea(chat({ kind: 'topic', parentId: nec.id, parent: nec }), data), 'nec');
  assert.equal(chatArea(chat({ kind: 'topic', parentId: 'gone' }), data), null);
  assert.equal(chatArea(chat({ kind: 'direct', memberIds: ['westie', 'northie'] }), data), null);
});

test('each area has a colour and a name; rides keep their own colours', () => {
  for (const a of [...GROUP_AREAS, 'nec'] as const) {
    assert.ok(chatAreaColor(a).bg && chatAreaColor(a).fg, a);
    assert.ok(CHAT_AREA_LABEL[a], a);
  }
  // Jeff, 1 Dec 2026: whole-club chats are grey, not the white of Rustnuts rides, and not Non-Nuts grey.
  for (const k of ['north', 'west', 'supported', 'non_nuts'] as const) assert.deepEqual(chatAreaColors[k], rideColors[k], k);
  assert.notEqual(chatAreaColors.club.bg, rideColors.club.bg);
  assert.notEqual(chatAreaColors.club.bg, rideColors.non_nuts.bg);
  assert.equal(CHAT_AREA_LABEL.club, 'Whole club');
  assert.equal(CHAT_AREA_LABEL.nec, 'NEC');
});

test('only board members and the NEC in the group pick its colour', () => {
  const g = chat({ kind: 'group', memberIds: ['secretary', 'westie'] });
  const me = (id: string) => data.members.find((m) => m.id === id)!;
  assert.equal(setGroupAreaProblem(me('secretary'), g, 'north', data), null);
  assert.equal(setGroupAreaProblem(me('secretary'), g, null, data), null, 'back to automatic');
  assert.equal(setGroupAreaProblem(me('westie'), g, 'north', data), 'Only board members and the NEC can change a group’s colour.');
  assert.equal(setGroupAreaProblem(me('secretary'), g, 'nec' as never, data), 'Pick one of the ride colours.');
  assert.equal(setGroupAreaProblem(me('secretary'), chat({ kind: 'club' }), 'north', data), 'That’s not a group chat.');
});

test('the send button wears the chat’s colour; private chats keep the club red', () => {
  assert.deepEqual(sendButtonColor('west'), chatAreaColors.west);
  assert.deepEqual(sendButtonColor('nec'), chatAreaColors.nec);
  assert.deepEqual(sendButtonColor('club'), chatAreaColors.club);
  assert.deepEqual(sendButtonColor(null), { bg: colors.redBright, fg: colors.bone });
});
