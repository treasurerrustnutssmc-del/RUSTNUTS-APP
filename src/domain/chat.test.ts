import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockProblem,
  canModerate,
  canSeeReport,
  addToGroupProblem,
  canRunGroups,
  createGroupProblem,
  leaveGroupProblem,
  removeFromGroupProblem,
  renameGroupProblem,
  pinProblem,
  reportProblem,
  chatTitle,
  dayLabel,
  directProblem,
  editProblem,
  editableUntil,
  EDIT_MINUTES,
  findLinks,
  groupMessages,
  mediaProblem,
  mediaKindWord,
  mediaSpoken,
  mediaSummary,
  messageSpoken,
  quoteWords,
  postProblem,
  reactProblem,
  readProblem,
  removeProblem,
  rideChatListed,
  unknownAuthors,
  canRunTopic,
  closeTopicProblem,
  hasTopics,
  renameTopicProblem,
  reopenTopicProblem,
  startTopicProblem,
  topicNameProblem,
  topicParentTitle,
  type Conversation,
  type Message,
  type PickedMedia,
} from './chat';
import type { ClubData, Member, Position, Ride } from './types';

const member = (id: string, over: Partial<Member> = {}): Member => ({
  id, chapterId: 'ch-west', fullName: `Name ${id}`, roadName: id, status: 'full', approval: 'approved',
  joinedOn: '2024-01-01', patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null,
  onHiatus: false, ...over,
});

const seat = (id: string, memberId: string, chapterId: string | null, role: Position['role']): Position => ({
  id, memberId, chapterId, role, startedOn: '2025-01-01', endedOn: null,
});

const westie = member('westie');
const secretary = member('secretary'); // West board
const northie = member('northie', { chapterId: 'ch-north' });
const northPres = member('northpres', { chapterId: 'ch-north' }); // on the NEC
const legacy = member('legacy', { status: 'legacy' });
const applicant = member('applicant', { status: 'introduced', approval: 'pending' });

const data: ClubData = {
  chapters: [
    { id: 'ch-west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
    { id: 'ch-north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
  ],
  members: [westie, secretary, northie, northPres, legacy, applicant],
  privates: [], bikes: [], registrations: [], emergencyContacts: [],
  positions: [
    seat('p1', 'secretary', 'ch-west', 'secretary'),
    seat('p2', 'northpres', 'ch-north', 'president'),
    seat('p3', 'westie', 'ch-west', 'ride_committee'),
    seat('p4', 'northie', 'ch-north', 'road_captain'),
  ],
  rides: [], rsvps: [],
};

const chat = (over: Partial<Conversation> & Pick<Conversation, 'kind'>): Conversation => ({
  id: `c-${over.kind}`, chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null, ...over,
});
const club = chat({ kind: 'club' });
const west = chat({ kind: 'chapter', id: 'c-west', chapterId: 'ch-west' });
const north = chat({ kind: 'chapter', id: 'c-north', chapterId: 'ch-north' });
const rideChat = chat({ kind: 'ride', rideId: 'r-1' });
const direct = chat({ kind: 'direct', memberIds: ['westie', 'northie'] });

const message = (over: Partial<Message> = {}): Message => ({
  id: 'msg-1', conversationId: 'c-club', authorId: 'westie', body: 'G’day', createdAt: '2026-11-01T00:00:00.000Z',
  removedAt: null, replyToId: null, media: [], reactions: [], ...over,
});

test('every approved member reads the whole-club and ride chats; nobody else does', () => {
  for (const m of [westie, northie, legacy]) {
    assert.equal(readProblem(m, club, data), null, m.id);
    assert.equal(readProblem(m, rideChat, data), null, m.id);
  }
  assert.equal(readProblem(applicant, club, data), 'Only approved members can do that.');
  assert.equal(readProblem(member('fam', { status: 'family' }), club, data), 'Family can only use the Family chat.', 'family get the Family chat only');
  assert.equal(readProblem(member('gone', { approval: 'suspended' }), club, data), 'Only approved members can do that.');
  assert.equal(readProblem(null, club, data), 'Sign in first.');
  assert.equal(readProblem(westie, undefined, data), 'No such chat.');
});

test('a chapter chat is for its own members and the NEC', () => {
  assert.equal(readProblem(westie, west, data), null);
  assert.equal(readProblem(northPres, west, data), null, 'a sitting president is on the NEC');
  assert.equal(readProblem(northie, west, data), 'That chat is for West chapter members.');
  assert.equal(readProblem(westie, north, data), 'That chat is for North chapter members.');
});

test('an Acting President can’t read West’s chapter chat; a sitting President can', () => {
  // Northie (North's Road Captain) covers the North President's seat while they're away.
  const cover: Position = { ...seat('p5', 'northie', 'ch-north', 'president'), actingUntil: '2026-12-13', covers: 'p2', actingWhy: 'Away' };
  const covered: ClubData = { ...data, positions: [...data.positions, cover] };
  assert.equal(readProblem(northie, west, covered), 'That chat is for West chapter members.', 'another chapter’s chat is member data');
  assert.equal(readProblem(northie, chat({ kind: 'nec' }), covered), null, 'NEC business is theirs');
  assert.equal(readProblem(northPres, west, covered), 'That chat is for West chapter members.', 'covered, so off the NEC');
  assert.equal(readProblem(northPres, west, data), null, 'sitting');
});

test('a private chat is for its two people only', () => {
  assert.equal(readProblem(westie, direct, data), null);
  assert.equal(readProblem(northie, direct, data), null);
  assert.equal(readProblem(northPres, direct, data), 'That’s a private chat.', 'not even the NEC');
});

test('what a message needs', () => {
  assert.equal(postProblem(westie, club, '  \n ', 0, data), 'Write something or add a photo.');
  assert.equal(postProblem(westie, club, '', 1, data), null, 'a photo on its own is fine');
  assert.equal(postProblem(westie, club, 'x'.repeat(4000), 0, data), null);
  assert.equal(postProblem(westie, club, 'x'.repeat(4001), 0, data), 'Keep it under 4,000 characters.');
  assert.equal(postProblem(westie, club, 'pics', 10, data), null);
  assert.equal(postProblem(westie, club, 'pics', 11, data), 'Up to 10 photos or videos at a time.');
  assert.equal(postProblem(northie, west, 'hi', 0, data), 'That chat is for West chapter members.');
});

test('a voice note goes on its own, up to two minutes', () => {
  const voice = (durationMs: number | null) => ({ kind: 'voice' as const, durationMs });
  const pic = { kind: 'photo' as const, durationMs: null };
  assert.equal(postProblem(westie, club, '', [voice(12_000)], data), null);
  assert.equal(postProblem(westie, club, '', [voice(120_000)], data), null, 'two minutes exactly');
  assert.equal(postProblem(westie, club, 'listen', [voice(12_000)], data), 'A voice note goes on its own.');
  assert.equal(postProblem(westie, club, '', [voice(12_000), pic], data), 'A voice note goes on its own.');
  assert.equal(postProblem(westie, club, '', [voice(12_000), voice(3_000)], data), 'A voice note goes on its own.');
  assert.equal(postProblem(westie, club, '  ', [voice(12_000)], data), null, 'blank words are no words');
  assert.equal(postProblem(westie, club, '', [voice(null)], data), 'That voice note didn’t record properly. Try again.');
  assert.equal(postProblem(westie, club, '', [voice(0)], data), 'That voice note didn’t record properly. Try again.');
  assert.equal(postProblem(westie, club, '', [voice(0.4)], data), 'That voice note didn’t record properly. Try again.', 'it would be kept as 0');
  assert.equal(postProblem(westie, club, '', [voice(120_001)], data), 'Voice notes can be up to 2 minutes.');
  assert.equal(postProblem(westie, club, 'x'.repeat(4001), [voice(1_000)], data), 'Keep it under 4,000 characters.', 'the older checks come first');
  assert.equal(postProblem(northie, west, '', [voice(1_000)], data), 'That chat is for West chapter members.');
  assert.equal(postProblem(westie, club, '', [pic, pic], data), null, 'photos as before');
});

test('what a message with no words is called', () => {
  assert.equal(mediaSummary(1, false), 'Photo');
  assert.equal(mediaSummary(3, false), '3 photos');
  assert.equal(mediaSummary(1, true), 'Voice note');
  assert.equal(mediaSummary(0, false), '');
});

test('who can remove a message', () => {
  const mine = message({ authorId: 'westie' });
  const theirs = message({ authorId: 'northie' });
  assert.equal(removeProblem(westie, club, mine, data), null, 'your own, always');
  assert.equal(removeProblem(westie, club, theirs, data), 'You can only remove your own messages.');
  assert.equal(removeProblem(secretary, west, theirs, data), null, 'chapter board in its own chat');
  assert.equal(removeProblem(secretary, club, theirs, data), null, 'any board member in the whole-club chat');
  assert.equal(removeProblem(secretary, rideChat, theirs, data), null, 'and in ride chats');
  assert.equal(removeProblem(secretary, north, theirs, data), 'That chat is for North chapter members.');
  assert.equal(removeProblem(northPres, west, theirs, data), 'You can only remove your own messages.', 'the NEC reads every chat but moderates only its own');
  assert.equal(removeProblem(westie, direct, message({ authorId: 'northie' }), data), 'You can only remove your own messages.');
  assert.equal(removeProblem(westie, club, undefined, data), 'No such message.');
  assert.equal(removeProblem(westie, club, message({ removedAt: '2026-11-01T01:00:00.000Z' }), data), 'That message was removed.');
  assert.equal(canModerate(northPres, direct, data), false, 'nobody moderates a private chat');
});

test('reactions come from the set, on messages still there', () => {
  assert.equal(reactProblem(westie, club, message(), '🍺', data), null);
  assert.equal(reactProblem(westie, club, message(), '🙂', data), 'Pick one of the reactions.');
  assert.equal(reactProblem(westie, club, message({ removedAt: '2026-11-01T01:00:00.000Z' }), '🔥', data), 'That message was removed.');
  assert.equal(reactProblem(northie, west, message(), '🔥', data), 'That chat is for West chapter members.');
});

test('who you can start a private chat with', () => {
  assert.equal(directProblem(westie, northie), null);
  assert.equal(directProblem(westie, westie), 'You can’t message yourself.');
  assert.equal(directProblem(westie, applicant), 'They’re not an approved member.');
  assert.equal(directProblem(westie, undefined), 'That member no longer exists.');
  assert.equal(directProblem(applicant, westie), 'Only approved members can do that.');
  assert.equal(directProblem(null, westie), 'Sign in first.');
});

test('someone who might join gets the whole-club and ride chats only, until they’re an FNG', () => {
  const newbie = member('newbie', { status: 'introduced' });
  const fng = member('fng', { status: 'fng' });
  assert.equal(readProblem(newbie, club, data), null);
  assert.equal(readProblem(newbie, rideChat, data), null);
  assert.equal(postProblem(newbie, club, 'g’day all', 0, data), null);
  assert.equal(readProblem(newbie, west, data), 'Chapter chats open up once you’re an FNG.');
  assert.equal(readProblem(fng, west, data), null);
  assert.equal(directProblem(newbie, westie), 'Private chats open up once you’re an FNG.');
  assert.equal(directProblem(westie, newbie), 'They can’t get private messages until they’re an FNG.');
  assert.equal(directProblem(westie, fng), null);
});

test('a ride chat sits in your list from a week before to three days after, if you’re coming', () => {
  const ride: Ride = {
    id: 'r-1', title: 'Coffee run', startsAt: '2026-11-07T21:30:00.000Z', endsAt: '2026-11-09T13:00:00.000Z', allDay: true,
    location: null, notes: null, category: 'west', cancelledAt: null,
  };
  // Starts 8 Nov Melbourne; an all-day end at midnight after 9 Nov means its last day is 9 Nov.
  assert.equal(rideChatListed(ride, 'going', '2026-11-01'), true, 'start minus 7 days');
  assert.equal(rideChatListed(ride, 'going', '2026-10-31'), false);
  assert.equal(rideChatListed(ride, 'maybe', '2026-11-12'), true, 'last day plus 3');
  assert.equal(rideChatListed(ride, 'maybe', '2026-11-13'), false);
  assert.equal(rideChatListed(ride, 'no', '2026-11-08'), false);
  assert.equal(rideChatListed(ride, null, '2026-11-08'), false);
});

test('day labels in Melbourne time', () => {
  assert.equal(dayLabel('2026-11-07T23:30:00.000Z', '2026-11-08'), 'Today', '10:30 am on the 8th in Melbourne');
  assert.equal(dayLabel('2026-11-07T01:00:00.000Z', '2026-11-08'), 'Yesterday');
  assert.equal(dayLabel('2026-11-06T01:00:00.000Z', '2026-11-08'), '06/11/2026');
});

test('messages group by Melbourne day, then by sender within five minutes', () => {
  const at = (id: string, authorId: string, createdAt: string) => message({ id, authorId, createdAt });
  const groups = groupMessages(
    [
      at('d', 'westie', '2026-11-07T13:30:00.000Z'), // 8 Nov, 12:30 am Melbourne
      at('a', 'westie', '2026-11-07T01:00:00.000Z'),
      at('b', 'westie', '2026-11-07T01:05:00.000Z'), // exactly 5 minutes: same run
      at('c', 'westie', '2026-11-07T01:10:01.000Z'), // over 5 minutes: new run
      at('e', 'northie', '2026-11-07T13:31:00.000Z'),
    ],
    '2026-11-08',
  );
  assert.deepEqual(groups.map((g) => g.day), ['Yesterday', 'Today']);
  assert.deepEqual(groups[0].runs.map((r) => r.messages.map((m) => m.id)), [['a', 'b'], ['c']]);
  assert.deepEqual(groups[1].runs.map((r) => [r.authorId, r.messages.map((m) => m.id)]), [['westie', ['d']], ['northie', ['e']]]);
});

test('links in a message are found, without the punctuation after them', () => {
  assert.deepEqual(findLinks('see https://x.au/a, ok'), [
    { text: 'see ', url: null },
    { text: 'https://x.au/a', url: 'https://x.au/a' },
    { text: ', ok', url: null },
  ]);
  assert.deepEqual(findLinks('www.rustnutssmc.com.au.'), [
    { text: 'www.rustnutssmc.com.au', url: 'https://www.rustnutssmc.com.au' },
    { text: '.', url: null },
  ]);
  assert.deepEqual(findLinks('no links here'), [{ text: 'no links here', url: null }]);
});

test('photos and videos that can go in', () => {
  const picked = (over: Partial<PickedMedia>): PickedMedia => ({
    uri: 'file:///x', kind: 'photo', width: 4000, height: 3000, durationMs: null, fileSize: 6_000_000, mimeType: 'image/jpeg', ...over,
  });
  assert.equal(mediaProblem(picked({})), null, 'a big photo is fine, it gets resized');
  assert.equal(mediaProblem(picked({ kind: 'photo', fileSize: 80 * 1024 * 1024 })), null);
  assert.equal(mediaProblem(picked({ kind: 'video', durationMs: 60_000, mimeType: 'video/mp4' })), null);
  assert.equal(mediaProblem(picked({ kind: 'video', durationMs: 60_001, mimeType: 'video/mp4' })), 'Videos can be up to 60 seconds.');
  assert.equal(
    mediaProblem(picked({ kind: 'video', durationMs: 10_000, fileSize: 50 * 1024 * 1024 + 1, mimeType: 'video/mp4' })),
    'That file is over 50 MB.',
  );
  assert.equal(mediaProblem(picked({ mimeType: 'application/pdf' })), 'Only photos and videos can go in.');
  assert.equal(mediaProblem(picked({ kind: 'video', durationMs: 5_000, mimeType: 'video/quicktime' })), null, 'an iPhone video');
  assert.equal(mediaProblem(picked({ kind: 'video', durationMs: 5_000, mimeType: 'video/webm' })), 'Videos need to be MP4 or MOV.');
  assert.equal(mediaProblem(picked({ kind: 'video', durationMs: 5_000, mimeType: 'video/3gpp' })), 'Videos need to be MP4 or MOV.');
});

test('chat names', () => {
  const ride: Ride = {
    id: 'r-1', title: 'Coffee run', startsAt: '2026-11-07T21:30:00.000Z', endsAt: null, allDay: false,
    location: null, notes: null, category: 'west', cancelledAt: null,
  };
  assert.equal(chatTitle(club, westie, data), 'Whole club');
  assert.equal(chatTitle(west, westie, data), 'West chapter');
  assert.equal(chatTitle(chat({ kind: 'committee', committee: 'ride' }), westie, data), 'Ride committee');
  assert.equal(chatTitle(rideChat, westie, data, ride), 'Coffee run');
  assert.equal(chatTitle(direct, westie, data), 'northie', 'the other person, by road name');
  assert.equal(chatTitle(direct, northie, data), 'westie');
});

const committee = chat({ kind: 'committee', committee: 'ride' });

test('the ride committee chat is for Road Captains, the Ride Committee and the NEC', () => {
  assert.equal(readProblem(westie, committee, data), null, 'ride committee');
  assert.equal(readProblem(northie, committee, data), null, 'road captain');
  assert.equal(readProblem(northPres, committee, data), null, 'NEC');
  assert.equal(readProblem(secretary, committee, data), 'That chat is for the ride committee.');
  const ended = { ...data, positions: data.positions.map((p) => (p.id === 'p3' ? { ...p, endedOn: '2026-01-01' } : p)) };
  assert.equal(readProblem(westie, committee, ended), 'That chat is for the ride committee.', 'only while the seat is held');
  assert.equal(canModerate(northPres, committee, data), true, 'the NEC tidies it');
  assert.equal(canModerate(northie, committee, data), true, 'a Road Captain is on the board and in it');
  assert.equal(canModerate(westie, committee, data), false, 'the Ride Committee is not a board seat');
});

test('a reply answers a message in the same chat', () => {
  assert.equal(postProblem(westie, club, 'yep', 0, data, [], message({ conversationId: 'c-club' })), null);
  assert.equal(postProblem(westie, club, 'yep', 0, data, [], message({ conversationId: 'c-west' })), 'No such message.');
  assert.equal(
    postProblem(westie, club, 'yep', 0, data, [], message({ conversationId: 'c-club', removedAt: '2026-11-01T01:00:00.000Z' })),
    null,
    'replying to a removed message is fine',
  );
});

test('who can pin', () => {
  assert.equal(pinProblem(secretary, west, message({ conversationId: 'c-west' }), data), null);
  assert.equal(pinProblem(westie, west, message({ conversationId: 'c-west' }), data), 'Only moderators can pin messages.');
  assert.equal(pinProblem(westie, direct, message({ conversationId: 'c-direct' }), data), 'Only moderators can pin messages.');
  assert.equal(
    pinProblem(secretary, west, message({ conversationId: 'c-west', removedAt: '2026-11-01T01:00:00.000Z' }), data),
    'That message was removed.',
  );
  assert.equal(pinProblem(secretary, west, undefined, data), null, 'no message = take the pin down');
});

test('reporting a message, and who sees the report', () => {
  const theirs = message({ authorId: 'northie' });
  assert.equal(reportProblem(westie, club, theirs, 'Not on', data), null);
  assert.equal(reportProblem(westie, club, theirs, '', data), null, 'a reason is optional');
  assert.equal(reportProblem(westie, club, message({ authorId: 'westie' }), '', data), 'You can’t report your own message.');
  assert.equal(reportProblem(westie, club, theirs, 'x'.repeat(501), data), 'Keep the reason under 500 characters.');
  assert.equal(reportProblem(northie, west, theirs, '', data), 'That chat is for West chapter members.');
  assert.equal(reportProblem(westie, club, { ...theirs, removedAt: '2026-11-01T01:00:00.000Z' }, '', data), 'That message was removed.');
  assert.equal(canSeeReport(secretary, west, westie, data), true, 'the chapter board, in its chat');
  assert.equal(canSeeReport(westie, west, northie, data), false);
  assert.equal(canSeeReport(secretary, direct, westie, data), true, 'a private chat: the reporter’s chapter board');
  assert.equal(canSeeReport(secretary, direct, northie, data), false, 'not the other chapter’s');
  assert.equal(canSeeReport(northPres, direct, westie, data), false, 'not the NEC without a West seat');
});

test('blocking', () => {
  assert.equal(blockProblem(westie, northie), null);
  assert.equal(blockProblem(westie, westie), 'You can’t block yourself.');
  assert.equal(blockProblem(westie, undefined), 'That member no longer exists.');
  assert.equal(blockProblem(applicant, westie), 'Only approved members can do that.');
  const blocks = [{ blockerId: 'northie', blockedId: 'westie' }];
  assert.equal(directProblem(westie, northie, blocks), 'You can’t message them.', 'blocked by them');
  assert.equal(directProblem(northie, westie, blocks), 'You can’t message them.', 'you blocked them');
  assert.equal(postProblem(westie, direct, 'hi', 0, data, blocks), 'You can’t message them.');
  assert.equal(postProblem(westie, club, 'hi', 0, data, blocks), null, 'group chats carry on');
});

test('each chapter’s big table is for its board and the NEC', () => {
  const westTable = chat({ kind: 'board', id: 'c-west-board', chapterId: 'ch-west' });
  assert.equal(readProblem(secretary, westTable, data), null, 'West board');
  assert.equal(readProblem(northPres, westTable, data), null, 'NEC');
  assert.equal(readProblem(westie, westTable, data), 'That chat is for the West board.', 'a West member');
  assert.equal(readProblem(northie, westTable, data), 'That chat is for the West board.', 'North’s Road Captain');
  assert.equal(canModerate(secretary, westTable, data), true);
  assert.equal(canModerate(westie, westTable, data), false);
  assert.equal(chatTitle(westTable, secretary, data), 'West big table');
});

test('the NEC chat is for the NEC', () => {
  const nec = chat({ kind: 'nec' });
  assert.equal(readProblem(northPres, nec, data), null, 'a sitting President');
  assert.equal(readProblem(secretary, nec, data), 'That chat is for the NEC.');
  assert.equal(canModerate(northPres, nec, data), true);
  assert.equal(chatTitle(nec, northPres, data), 'NEC');
});

test('the charity committee chat is for its members and the NEC', () => {
  const charity = chat({ kind: 'committee', committee: 'charity' });
  const withCharity = { ...data, positions: [...data.positions, seat('p5', 'legacy', 'ch-west', 'charity_committee')] };
  assert.equal(readProblem(legacy, charity, withCharity), null, 'a Charity Committee member');
  assert.equal(readProblem(northPres, charity, withCharity), null, 'the NEC');
  assert.equal(readProblem(westie, charity, withCharity), 'That chat is for the charity committee.', 'the ride committee isn’t on it');
  assert.equal(canModerate(legacy, charity, withCharity), false, 'not a board member');
  assert.equal(chatTitle(charity, legacy, withCharity), 'Charity committee');
});

test('unknownAuthors lists message authors missing from the members list, once each', () => {
  const msgs = [{ authorId: 'wes' }, { authorId: 'roger' }, { authorId: 'roger' }, { authorId: 'gone' }];
  assert.deepEqual(unknownAuthors(msgs, [member('wes')]), ['roger', 'gone']);
  assert.deepEqual(unknownAuthors(msgs, [member('wes'), member('roger'), member('gone')]), []);
  assert.deepEqual(unknownAuthors([], []), []);
});

// Family chat (docs/superpowers/specs/2026-11-03-family-chat-design.md). Mirrors supabase/tests/family_chat_test.sql.
test('the Family chat is for members (FNG and up) and Family; Family get no other chat', () => {
  const familyChat = chat({ kind: 'family' });
  const kerry = member('kerry', { status: 'family', roadName: null });
  const newbie = member('newbie', { status: 'introduced' });
  for (const m of [westie, northie, legacy, secretary, kerry]) assert.equal(readProblem(m, familyChat, data), null, m.id);
  assert.equal(readProblem(newbie, familyChat, data), 'That chat opens up once you’re an FNG.');
  assert.equal(readProblem(member('pam', { status: 'family', approval: 'pending' }), familyChat, data), 'Only approved members can do that.');
  assert.equal(readProblem(member('gone', { status: 'family', approval: 'suspended' }), familyChat, data), 'Only approved members can do that.');
  for (const c of [club, west, rideChat, direct]) assert.equal(readProblem(kerry, c, data), 'Family can only use the Family chat.', c.kind);
  assert.equal(readProblem(kerry, undefined, data), 'No such chat.');
  assert.equal(chatTitle(familyChat, westie, data), 'Family');
});

test('Family post, react, report and block in the Family chat, after agreeing to the club rules', () => {
  const familyChat = chat({ kind: 'family' });
  const kerry = member('kerry', { status: 'family', roadName: null, postingRulesAcceptedOn: '2026-11-03' });
  const theirs = message({ conversationId: 'c-family', authorId: 'westie' });
  const hers = message({ id: 'msg-2', conversationId: 'c-family', authorId: 'kerry' });
  assert.equal(postProblem(kerry, familyChat, 'We’ll bring salad', 0, data), null);
  assert.equal(postProblem({ ...kerry, postingRulesAcceptedOn: null }, familyChat, 'hi', 0, data), 'Agree to the club rules for chats and posts first.');
  assert.equal(postProblem(kerry, club, 'hi', 0, data), 'Family can only use the Family chat.');
  assert.equal(reactProblem(kerry, familyChat, theirs, '👍', data), null);
  assert.equal(reportProblem(kerry, familyChat, theirs, 'Not for the kids', data), null);
  assert.equal(removeProblem(kerry, familyChat, hers, data), null, 'their own');
  assert.equal(removeProblem(kerry, familyChat, theirs, data), 'You can only remove your own messages.');
  assert.equal(blockProblem(kerry, westie), null);
  assert.equal(directProblem(kerry, westie), 'Only approved members can do that.', 'no private chats');
  assert.equal(canModerate(kerry, familyChat, data), false, 'Family never moderate');
  assert.equal(pinProblem(kerry, familyChat, theirs, data), 'Only moderators can pin messages.');
  assert.equal(canModerate(secretary, familyChat, data), true, 'any board member moderates it');
  assert.equal(canModerate(westie, familyChat, data), false);
  assert.equal(canSeeReport(secretary, familyChat, kerry, data), true);
});

// What VoiceOver hears for a message on iPhone, where the message's own stop carries its words and the
// play button, photos and links are stops of their own.
const media = (kind: 'photo' | 'video' | 'gif' | 'voice') => ({ kind });

test('mediaKindWord names a tile as a screen reader hears it', () => {
  assert.equal(mediaKindWord('photo'), 'Photo');
  assert.equal(mediaKindWord('video'), 'Video');
  assert.equal(mediaKindWord('gif'), 'GIF');
  assert.equal(mediaKindWord('voice'), 'Voice note');
});

test('mediaSpoken says what a message holds, by kind', () => {
  assert.equal(mediaSpoken([]), '');
  assert.equal(mediaSpoken([media('voice')]), 'Voice note');
  assert.equal(mediaSpoken([media('photo')]), 'Photo');
  assert.equal(mediaSpoken([media('video')]), 'Video');
  assert.equal(mediaSpoken([media('gif')]), 'GIF');
  assert.equal(mediaSpoken([media('photo'), media('photo')]), '2 photos');
  assert.equal(mediaSpoken([media('photo'), media('video'), media('photo')]), '2 photos, 1 video');
  assert.equal(mediaSpoken([media('gif'), media('gif'), media('gif')]), '3 GIFs');
  assert.equal(mediaSpoken([media('photo'), media('photo'), media('gif')]), '2 photos, 1 GIF', 'GIF keeps its capitals');
  assert.equal(mediaSpoken([media('photo'), media('gif')]), '1 photo, 1 GIF');
});

test('quoteWords: what a reply’s quote says', () => {
  const quoted = (over: Partial<Message>) => ({ body: null, removedAt: null, media: [], ...over }) as Pick<Message, 'body' | 'removedAt' | 'media'>;
  assert.equal(quoteWords(undefined), 'An earlier message');
  assert.equal(quoteWords(quoted({ removedAt: '2026-11-01T00:00:00Z', body: 'gone' })), 'Message removed');
  assert.equal(quoteWords(quoted({ body: 'Who’s keen?' })), 'Who’s keen?');
  assert.equal(quoteWords(quoted({ media: [{ kind: 'voice' }] as Message['media'] })), 'Voice note');
  assert.equal(quoteWords(quoted({ media: [{ kind: 'photo' }, { kind: 'photo' }] as Message['media'] })), '2 photos');
});

test('messageSpoken: the words on a message’s own stop, in the order they sit on screen', () => {
  assert.equal(messageSpoken({ media: [], body: 'North’s coming down in force.' }), 'North’s coming down in force.');
  assert.equal(
    messageSpoken({ author: 'Spanner, Full member', quote: { name: 'Rusty', words: 'Who’s keen?' }, media: [media('photo')], body: 'In.', time: '2:00 pm' }),
    'Spanner, Full member, Replying to Rusty: Who’s keen?, Photo, In., 2:00 pm',
  );
  assert.equal(messageSpoken({ quote: { name: '', words: 'An earlier message' }, media: [], body: 'Yes' }), 'Replying to An earlier message, Yes', 'a quote with no name');
  assert.equal(messageSpoken({ media: [media('voice')], body: null, time: '7:05 pm' }), 'Voice note, 7:05 pm');
  assert.equal(
    messageSpoken({ media: [], body: 'Rego reminder: check yours at https://www.vicroads.vic.gov.au before the ride.' }),
    'Rego reminder: check yours at https://www.vicroads.vic.gov.au before the ride.',
    'a link stays in the words; its own stop follows',
  );
  assert.equal(messageSpoken({ media: [], body: 'Hi' }), 'Hi', 'no time unless it shows');
  assert.equal(messageSpoken({ media: [], body: null }), 'Message', 'never an empty label');
});

// All boards and group chats (docs/superpowers/specs/2026-11-20-chat-groups-design.md), mirroring
// supabase/tests/chat_groups_test.sql.
const allBoards = chat({ kind: 'boards' });
const group = chat({ kind: 'group', id: 'c-group', name: 'Big 4 crew', createdBy: 'secretary', memberIds: ['secretary', 'westie', 'northie'] });

test('All boards is for every chapter’s board and the NEC, following the seats', () => {
  assert.equal(readProblem(secretary, allBoards, data), null, 'West board');
  assert.equal(readProblem(northie, allBoards, data), null, 'North Road Captain');
  assert.equal(readProblem(northPres, allBoards, data), null, 'NEC');
  assert.equal(readProblem(westie, allBoards, data), 'That chat is for board members and the NEC.', 'ride committee isn’t a board');
  assert.equal(readProblem(legacy, allBoards, data), 'That chat is for board members and the NEC.');
  const offBoard = { ...data, positions: data.positions.map((p) => (p.memberId === 'northie' ? { ...p, endedOn: '2025-06-01' } : p)) };
  assert.equal(readProblem(northie, allBoards, offBoard), 'That chat is for board members and the NEC.', 'off the board, out of the chat');
  assert.equal(canModerate(northie, allBoards, data), true, 'anyone in it tidies it');
  assert.equal(chatTitle(allBoards, secretary, data), 'All boards');
});

test('a group is for the people in it only, and nobody moderates it', () => {
  assert.equal(readProblem(westie, group, data), null);
  assert.equal(readProblem(northPres, group, data), 'That’s a private group.', 'not even the NEC');
  assert.equal(readProblem(member('nick', { status: 'introduced' }), group, data), 'Group chats open up once you’re an FNG.');
  assert.equal(canModerate(secretary, group, data), false, 'not even a board member in it');
  assert.equal(chatTitle(group, westie, data), 'Big 4 crew');
  assert.equal(canSeeReport(northPres, group, northie, data), true, 'reports go to the reporter’s chapter board');
  assert.equal(canSeeReport(secretary, group, northie, data), false);
});

test('board members and the NEC start groups; who can be in one', () => {
  const fred = member('fred', { status: 'fng' });
  const nick = member('nick', { status: 'introduced', roadName: 'Nick' });
  const kerry = member('kerry', { status: 'family' });
  const pat = member('pat', { approval: 'pending', roadName: 'Pat' });
  const bob = member('bob', { roadName: 'Bob' });
  const club2 = { ...data, members: [...data.members, fred, nick, kerry, pat, bob] };
  assert.equal(canRunGroups(secretary, club2), true);
  assert.equal(canRunGroups(northPres, club2), true);
  assert.equal(canRunGroups(westie, club2), false);
  assert.equal(createGroupProblem(secretary, 'Big 4 crew', ['westie', 'fred'], club2), null);
  assert.equal(createGroupProblem(northPres, 'x', ['westie'], club2), null);
  assert.equal(createGroupProblem(null, 'x', ['westie'], club2), 'Sign in first.');
  assert.equal(createGroupProblem(westie, 'x', ['northie'], club2), 'Only board members and the NEC can start groups.');
  assert.equal(createGroupProblem(kerry, 'x', ['northie'], club2), 'Only approved members can do that.');
  assert.equal(createGroupProblem(secretary, '   ', ['westie'], club2), 'Give the group a name.');
  assert.equal(createGroupProblem(secretary, 'a'.repeat(41), ['westie'], club2), 'Keep the name to 40 characters.');
  assert.equal(createGroupProblem(secretary, '🏍'.repeat(40), ['westie'], club2), null, 'an emoji counts as one');
  assert.equal(createGroupProblem(secretary, 'x', [], club2), 'Add at least one other person.');
  assert.equal(createGroupProblem(secretary, 'x', ['secretary'], club2), 'Add at least one other person.');
  assert.equal(createGroupProblem(secretary, 'x', ['nick'], club2), 'Nick can’t join groups until they’re an FNG.');
  assert.equal(createGroupProblem(secretary, 'x', ['kerry'], club2), 'Family only use the Family chat, not groups.');
  assert.equal(createGroupProblem(secretary, 'x', ['pat'], club2), 'Pat isn’t an approved member.');
  assert.equal(createGroupProblem(secretary, 'x', ['gone'], club2), 'That member no longer exists.');
  assert.equal(createGroupProblem(secretary, 'x', ['bob'], club2, [{ blockerId: 'secretary', blockedId: 'bob' }]), 'You can’t add Bob.');
  assert.equal(createGroupProblem(secretary, 'x', ['bob'], club2, [{ blockerId: 'bob', blockedId: 'secretary' }]), 'You can’t add Bob.');
  assert.equal(createGroupProblem(secretary, 'x', ['bob', 'westie'], club2, [{ blockerId: 'westie', blockedId: 'bob' }]), null, 'others’ blocks don’t count');
  assert.equal(createGroupProblem(secretary, 'x', Array.from({ length: 100 }, (_, i) => `m${i}`), club2), 'A group can have up to 100 people.');
});

test('board members in a group add people, rename it and take people out; anyone leaves', () => {
  const nick = member('nick', { status: 'introduced', roadName: 'Nick' });
  const club2 = { ...data, members: [...data.members, nick] };
  assert.equal(addToGroupProblem(westie, group, ['legacy'], club2), 'Only board members and the NEC can add people.');
  assert.equal(addToGroupProblem(northPres, group, ['northpres'], club2), 'That’s a private group.', 'a board member outside can’t add themselves');
  assert.equal(addToGroupProblem(secretary, group, ['legacy'], club2), null);
  assert.equal(addToGroupProblem(northie, group, ['nick'], club2), 'Nick can’t join groups until they’re an FNG.');
  assert.equal(addToGroupProblem(secretary, club, ['legacy'], club2), 'That’s not a group chat.');
  assert.equal(renameGroupProblem(westie, group, 'Mine', club2), 'Only board members and the NEC can rename a group.');
  assert.equal(renameGroupProblem(northie, group, 'Big 4 or bust', club2), null);
  assert.equal(renameGroupProblem(northie, group, '', club2), 'Give the group a name.');
  assert.equal(removeFromGroupProblem(westie, group, 'northie', club2), 'Only board members and the NEC can take people out.');
  assert.equal(removeFromGroupProblem(secretary, group, 'secretary', club2), 'Use Leave group to leave.');
  assert.equal(removeFromGroupProblem(northie, group, 'westie', club2), null);
  assert.equal(removeFromGroupProblem(northie, group, 'legacy', club2), 'They’re not in that group.');
  assert.equal(leaveGroupProblem(westie, group, club2), null);
  assert.equal(leaveGroupProblem(legacy, group, club2), 'That’s a private group.');
  assert.equal(leaveGroupProblem(westie, club, club2), 'That’s not a group chat.');
});

// Topics inside board, committee and group chats (docs/superpowers/specs/2026-11-24-chat-topics-design.md),
// mirroring supabase/tests/chat_topics_test.sql.
const westBoard = chat({ kind: 'board', id: 'c-west-board', chapterId: 'ch-west' });
const rideCommittee = chat({ kind: 'committee', id: 'c-ride-committee', committee: 'ride' });
const topic = (parent: Conversation, over: Partial<Conversation> = {}): Conversation =>
  chat({ kind: 'topic', id: `t-${parent.id}`, parentId: parent.id, parent, name: 'Christmas party', createdBy: 'secretary', ...over });

test('a topic is read by whoever reads its chat, in the chat’s words', () => {
  const t = topic(allBoards);
  assert.equal(readProblem(secretary, t, data), null);
  assert.equal(readProblem(northPres, t, data), null);
  assert.equal(readProblem(westie, t, data), 'That chat is for board members and the NEC.');
  assert.equal(readProblem(member('fam', { status: 'family' }), t, data), 'Family can only use the Family chat.');
  assert.equal(readProblem(secretary, chat({ kind: 'topic', parentId: 'gone', name: 'x' }), data), 'No such chat.', 'its chat is gone');
  const gt = topic(group);
  assert.equal(readProblem(westie, gt, data), null, 'in the group');
  assert.equal(readProblem(northPres, gt, data), 'That’s a private group.', 'not in the group');
  assert.equal(chatTitle(t, secretary, data), 'Christmas party');
  assert.equal(topicParentTitle(t, secretary, data), 'All boards');
});

test('which chats have topics', () => {
  for (const c of [westBoard, allBoards, chat({ kind: 'nec' }), rideCommittee, group]) assert.equal(hasTopics(c), true, c.kind);
  for (const c of [club, west, rideChat, direct, chat({ kind: 'family' }), topic(allBoards)]) assert.equal(hasTopics(c), false, c.kind);
});

test('starting a topic: who, its name and how many can be open', () => {
  assert.equal(startTopicProblem(secretary, allBoards, '  Christmas party ', data, 0), null);
  assert.equal(startTopicProblem(westie, rideCommittee, 'Route recce', data, 0), null, 'a committee member not on a board');
  assert.equal(startTopicProblem(null, allBoards, 'x', data, 0), 'Sign in first.');
  assert.equal(startTopicProblem(westie, westBoard, 'x', data, 0), 'That chat is for the West board.');
  assert.equal(startTopicProblem(member('nick', { status: 'introduced' }), westBoard, 'x', data, 0), 'That chat opens up once you’re an FNG.');
  assert.equal(startTopicProblem(secretary, undefined, 'x', data, 0), 'No such chat.');
  assert.equal(startTopicProblem(secretary, club, 'x', data, 0), 'Topics are for board, committee and group chats.');
  assert.equal(startTopicProblem(secretary, topic(allBoards), 'x', data, 0), 'Topics are for board, committee and group chats.', 'no topics in topics');
  assert.equal(startTopicProblem(secretary, allBoards, '   ', data, 0), 'Give the topic a name.');
  assert.equal(startTopicProblem(secretary, allBoards, 'a'.repeat(41), data, 0), 'Keep the name to 40 characters.');
  assert.equal(startTopicProblem(secretary, allBoards, '🏍'.repeat(40), data, 0), null, 'an emoji counts as one');
  assert.equal(startTopicProblem(secretary, allBoards, 'x', data, 50), 'This chat has 50 open topics. Close one first.');
  assert.equal(topicNameProblem('ok'), null);
});

test('the starter, or a board member or the NEC, renames, closes and reopens a topic', () => {
  const t = topic(rideCommittee, { createdBy: 'northie' });
  assert.equal(canRunTopic(northie, t, data), true, 'the starter');
  assert.equal(canRunTopic(northPres, t, data), true, 'the NEC');
  assert.equal(canRunTopic(westie, t, data), false, 'a committee member who didn’t start it');
  assert.equal(renameTopicProblem(westie, t, 'x', data), 'Only whoever started the topic, or a board member or the NEC, can do that.');
  assert.equal(closeTopicProblem(westie, t, data), 'Only whoever started the topic, or a board member or the NEC, can do that.');
  assert.equal(renameTopicProblem(northie, t, '', data), 'Give the topic a name.');
  assert.equal(renameTopicProblem(northie, t, 'Route recce 2', data), null);
  assert.equal(closeTopicProblem(northie, t, data), null);
  assert.equal(closeTopicProblem(legacy, t, data), 'That chat is for the ride committee.', 'outside the chat');
  assert.equal(closeTopicProblem(northie, rideCommittee, data), 'That’s not a topic.');
  const closed = { ...t, closedAt: '2026-11-24T00:00:00.000Z', closedBy: 'northie' };
  assert.equal(closeTopicProblem(northie, closed, data), 'That topic is already closed.');
  assert.equal(reopenTopicProblem(northie, t, data, 0), 'That topic is already open.');
  assert.equal(reopenTopicProblem(northie, closed, data, 0), null);
  assert.equal(reopenTopicProblem(northie, closed, data, 50), 'This chat has 50 open topics. Close one first.');
});

test('nobody posts in a closed topic; moderating and reports follow its chat', () => {
  const t = topic(westBoard);
  const closed = { ...t, closedAt: '2026-11-24T00:00:00.000Z' };
  assert.equal(postProblem(secretary, t, 'hi', 0, data), null);
  assert.equal(postProblem(secretary, closed, 'hi', 0, data), 'This topic is closed. Reopen it to post.');
  assert.equal(postProblem(secretary, closed, '', 0, data), 'Write something or add a photo.', 'the content first, like the database');
  assert.equal(canModerate(secretary, t, data), true, 'West’s board tidies its big table’s topics');
  assert.equal(canModerate(northPres, topic(westBoard), data), false);
  assert.equal(canModerate(secretary, topic(group), data), false, 'nobody moderates a group topic');
  assert.equal(canSeeReport(northPres, topic(group), northie, data), true, 'a group topic’s reports go to the reporter’s board');
  assert.equal(canSeeReport(secretary, topic(group), northie, data), false);
});

test('editing: your own message, for 5 minutes after sending, words only', () => {
  const sent = '2026-11-01T00:00:00.000Z';
  const at = (mins: number) => new Date(Date.parse(sent) + mins * 60_000).toISOString();
  const mine = message({ authorId: 'westie', createdAt: sent });
  assert.equal(EDIT_MINUTES, 5);
  assert.equal(editableUntil(mine), at(5));
  assert.equal(editProblem(westie, club, mine, at(1), data), null);
  assert.equal(editProblem(westie, club, mine, at(1), data, [], 'G’day all'), null);
  assert.equal(editProblem(westie, club, mine, at(5), data), null, 'five minutes exactly');
  assert.equal(editProblem(westie, club, mine, at(5.01), data), 'Messages can only be edited for 5 minutes after sending.');
  assert.equal(editProblem(northie, club, message({ authorId: 'northie', createdAt: sent }), at(1), data), null);
  // Only your own, moderators included.
  assert.equal(editProblem(northie, club, mine, at(1), data), 'You can only edit your own messages.');
  assert.equal(editProblem(secretary, club, mine, at(1), data), 'You can only edit your own messages.', 'a moderator removes, never rewords');
  // The message and its chat come first, like the database.
  assert.equal(editProblem(westie, club, undefined, at(1), data), 'No such message.');
  assert.equal(editProblem(null, club, mine, at(1), data), 'Sign in first.');
  assert.equal(editProblem(westie, north, message({ authorId: 'westie', createdAt: sent }), at(1), data), 'That chat is for North chapter members.');
  assert.equal(editProblem(westie, club, message({ createdAt: sent, removedAt: at(1) }), at(2), data), 'That message was removed.');
  assert.equal(editProblem(northie, club, message({ createdAt: sent, removedAt: at(1) }), at(9), data), 'That message was removed.', 'removed before whose it is');
  // Not a poll or a voice note, and those checks come before the clock.
  const poll = { messageId: 'msg-1', question: 'Brekkie?', multi: false, closedAt: null, closedBy: null, options: [], votes: [] };
  assert.equal(editProblem(westie, club, message({ createdAt: sent, poll }), at(9), data), 'A poll can’t be edited.');
  const voice = { id: 'v', messageId: 'msg-1', kind: 'voice' as const, path: 'c/v.m4a', posterPath: null, width: 0, height: 0, durationMs: 4000, position: 0 };
  assert.equal(editProblem(westie, club, message({ createdAt: sent, body: null, media: [voice] }), at(1), data), 'A voice note can’t be edited.');
  // A private chat once either has blocked the other; a closed topic.
  const dm = message({ conversationId: direct.id, createdAt: sent });
  assert.equal(editProblem(westie, direct, dm, at(1), data), null);
  assert.equal(editProblem(westie, direct, dm, at(1), data, [{ blockerId: 'northie', blockedId: 'westie' }]), 'You can’t message them.');
  const closed = chat({ kind: 'topic', id: 'c-topic', parentId: 'c-club', parent: club, closedAt: at(0), closedBy: 'secretary' });
  assert.equal(editProblem(westie, closed, message({ conversationId: 'c-topic', createdAt: sent }), at(1), data), 'This topic is closed. Reopen it to post.');
  // The new words, when given.
  assert.equal(editProblem(westie, club, mine, at(1), data, [], '  \n '), 'Write something or add a photo.');
  assert.equal(editProblem(westie, club, mine, at(1), data, [], 'x'.repeat(4001)), 'Keep it under 4,000 characters.');
  assert.equal(editProblem(westie, club, mine, at(1), data, [], '🔥'.repeat(4000)), null, 'an emoji is one character');
  const gif = { ...voice, kind: 'gif' as const, path: 'https://media1.giphy.com/media/x/giphy.gif', durationMs: null };
  assert.equal(editProblem(westie, club, message({ createdAt: sent, media: [gif] }), at(1), data, [], ''), null, 'a photo can lose its caption');
});

test('messageSpoken says a message was edited', () => {
  assert.equal(messageSpoken({ media: [], body: 'See you there', time: '9:41 pm', edited: true }), 'See you there, 9:41 pm, edited');
  assert.equal(messageSpoken({ media: [], body: 'See you there', edited: true }), 'See you there, edited');
});
