import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENDA_ANSWERED,
  AGENDA_DETAILS_MAX,
  AGENDA_FAMILY,
  AGENDA_NOTE_MAX,
  AGENDA_REQUEST_GONE,
  AGENDA_STARTED,
  AGENDA_STARTED_ADD,
  AGENDA_TITLE_MAX,
  AGENDA_TOO_MANY,
  AGENDA_WAITING_MAX,
  LONG_AGENDA_DETAILS,
  LONG_AGENDA_NOTE,
  LONG_AGENDA_TITLE,
  NO_AGENDA_TITLE,
  NO_SUCH_MEETING,
  addedAgendaItem,
  agendaRequestsSeenBy,
  answerAgendaProblem,
  askAgendaProblem,
  canAskForAgendaItem,
  waitingFor,
  withdrawAgendaProblem,
  type AgendaRequest,
} from './agendaRequests';
import type { Meeting, Member, Position } from './types';

const member = (m: Partial<Member> & Pick<Member, 'id'>): Member =>
  ({
    chapterId: 'ch-west',
    fullName: `${m.id} Surname`,
    roadName: null,
    status: 'full',
    approval: 'approved',
    joinedOn: null,
    patchedOn: null,
    fngStartedOn: null,
    bio: null,
    sharePhone: false,
    appliedOn: null,
    onHiatus: false,
    ...m,
  }) as Member;
const seat = (memberId: string, role: Position['role'], chapterId: string | null = 'ch-west'): Position => ({
  id: `p-${memberId}-${role}`,
  memberId,
  chapterId,
  role,
  startedOn: '2025-01-01',
  endedOn: null,
});

const sec = member({ id: 'sec' }); // West Secretary
const chair = member({ id: 'chair', chapterId: 'ch-north' }); // NEC Chairman
const nell = member({ id: 'nell', roadName: 'Nell' });
const north = member({ id: 'north', chapterId: 'ch-north' });
const fam = member({ id: 'fam', status: 'family' });
const pending = member({ id: 'pending', approval: 'pending' });
const positions = [seat('sec', 'secretary'), seat('chair', 'nec_chair', null)];

const NOW = '2026-12-02T01:00:00.000Z';
const meeting = (m: Partial<Meeting> = {}): Meeting => ({
  id: 'mt-1',
  chapterId: 'ch-west',
  kind: 'general',
  title: 'December general meeting',
  startsAt: '2026-12-09T08:30:00.000Z',
  location: 'Clubhouse',
  agenda: [],
  minutes: null,
  minutesApprovedAt: null,
  minutesApprovedBy: null,
  cancelledAt: null,
  createdBy: 'sec',
  ...m,
});
const request = (r: Partial<AgendaRequest> = {}): AgendaRequest => ({
  id: 'ar-1',
  meetingId: 'mt-1',
  chapterId: 'ch-west',
  memberId: 'nell',
  memberName: 'Nell',
  title: 'New club banner',
  details: null,
  status: 'waiting',
  note: null,
  answeredAt: null,
  createdAt: '2026-12-01T01:00:00.000Z',
  ...r,
});
const ask = (title = 'New club banner', details = '') => ({ title, details });

test('a member asks for an item on a meeting still to come', () => {
  assert.equal(askAgendaProblem(nell, meeting(), ask(), positions, NOW, 0), null);
  assert.equal(askAgendaProblem(north, meeting(), ask(), positions, NOW, 0), null, 'another chapter’s members’ meeting is open to them too');
  assert.equal(askAgendaProblem(chair, meeting({ chapterId: null, kind: 'agm' }), ask(), positions, NOW, 0), null, 'the AGM');
});

test('asking: refusals in the database’s order', () => {
  assert.equal(askAgendaProblem(null, meeting(), ask(), positions, NOW, 0), 'Sign in first.');
  assert.equal(askAgendaProblem(pending, meeting(), ask(), positions, NOW, 0), 'Only approved members can do that.');
  assert.equal(askAgendaProblem(fam, meeting(), ask(), positions, NOW, 0), AGENDA_FAMILY);
  assert.equal(askAgendaProblem(nell, null, ask(), positions, NOW, 0), NO_SUCH_MEETING);
  assert.equal(askAgendaProblem(nell, meeting({ kind: 'board' }), ask(), positions, NOW, 0), NO_SUCH_MEETING, 'a board meeting is the board’s');
  assert.equal(askAgendaProblem(nell, meeting({ cancelledAt: NOW }), ask(), positions, NOW, 0), 'That meeting was cancelled.');
  assert.equal(askAgendaProblem(nell, meeting({ startsAt: NOW }), ask(), positions, NOW, 0), AGENDA_STARTED);
  assert.equal(askAgendaProblem(nell, meeting(), ask('   '), positions, NOW, 0), NO_AGENDA_TITLE);
  assert.equal(askAgendaProblem(nell, meeting(), ask('x'.repeat(AGENDA_TITLE_MAX + 1)), positions, NOW, 0), LONG_AGENDA_TITLE);
  assert.equal(askAgendaProblem(nell, meeting(), ask(' ' + 'x'.repeat(AGENDA_TITLE_MAX) + ' '), positions, NOW, 0), null, 'trimmed first');
  assert.equal(askAgendaProblem(nell, meeting(), ask('Banner', 'x'.repeat(AGENDA_DETAILS_MAX + 1)), positions, NOW, 0), LONG_AGENDA_DETAILS);
  assert.equal(askAgendaProblem(nell, meeting(), ask(), positions, NOW, AGENDA_WAITING_MAX), AGENDA_TOO_MANY);
  assert.equal(askAgendaProblem(nell, meeting(), ask(), positions, NOW, AGENDA_WAITING_MAX - 1), null);
});

test('the board meeting’s own board may ask too (the rule allows it; the screen offers Edit meeting instead)', () => {
  assert.equal(askAgendaProblem(sec, meeting({ kind: 'board' }), ask(), positions, NOW, 0), null);
});

test('canAskForAgendaItem: whether to offer the button at all', () => {
  assert.equal(canAskForAgendaItem(nell, meeting(), positions, NOW), true);
  assert.equal(canAskForAgendaItem(fam, meeting(), positions, NOW), false);
  assert.equal(canAskForAgendaItem(nell, meeting({ startsAt: '2026-11-01T00:00:00Z' }), positions, NOW), false);
  assert.equal(canAskForAgendaItem(nell, meeting({ cancelledAt: NOW }), positions, NOW), false);
  assert.equal(canAskForAgendaItem(sec, meeting(), positions, NOW), false, 'whoever runs it edits the agenda instead');
});

test('withdrawing: your own, while it waits', () => {
  assert.equal(withdrawAgendaProblem(nell, request()), null);
  assert.equal(withdrawAgendaProblem(null, request()), 'Sign in first.');
  assert.equal(withdrawAgendaProblem(nell, null), AGENDA_REQUEST_GONE);
  assert.equal(withdrawAgendaProblem(north, request()), AGENDA_REQUEST_GONE, 'someone else’s is not there for you');
  assert.equal(withdrawAgendaProblem(nell, request({ status: 'added' })), AGENDA_ANSWERED);
  assert.equal(withdrawAgendaProblem(fam, request({ memberId: 'fam' })), 'Only approved members can do that.', 'Family, as the database');
});

test('answering: whoever runs the meeting, while it waits', () => {
  const m = meeting();
  assert.equal(answerAgendaProblem(sec, request(), m, true, '', positions, NOW), null);
  assert.equal(answerAgendaProblem(sec, request(), m, false, 'Next month', positions, NOW), null);
  assert.equal(answerAgendaProblem(null, request(), m, true, '', positions, NOW), 'Sign in first.');
  assert.equal(answerAgendaProblem(sec, null, m, true, '', positions, NOW), AGENDA_REQUEST_GONE);
  assert.equal(answerAgendaProblem(nell, request(), m, true, '', positions, NOW), 'Only that chapter’s board can do that.');
  assert.equal(answerAgendaProblem(chair, request(), m, true, '', positions, NOW), 'Only that chapter’s board can do that.');
  const club = meeting({ chapterId: null, kind: 'agm' });
  assert.equal(answerAgendaProblem(chair, request({ chapterId: null }), club, true, '', positions, NOW), null, 'the NEC runs club meetings');
  assert.equal(answerAgendaProblem(sec, request({ chapterId: null }), club, true, '', positions, NOW), 'Only the NEC can do that.');
  assert.equal(answerAgendaProblem(sec, request({ status: 'declined' }), m, true, '', positions, NOW), AGENDA_ANSWERED);
  assert.equal(answerAgendaProblem(sec, request(), meeting({ cancelledAt: NOW }), true, '', positions, NOW), 'That meeting was cancelled.');
  assert.equal(answerAgendaProblem(sec, request(), meeting({ cancelledAt: NOW }), false, '', positions, NOW), null, 'a cancelled meeting’s can be declined');
  assert.equal(answerAgendaProblem(fam, request(), m, false, '', positions, NOW), 'Only approved members can do that.', 'Family, as the database');
  assert.equal(answerAgendaProblem(sec, request(), meeting({ startsAt: NOW }), true, '', positions, NOW), AGENDA_STARTED_ADD);
  assert.equal(answerAgendaProblem(sec, request(), meeting({ startsAt: NOW }), false, '', positions, NOW), null, 'it can still be declined');
  assert.equal(answerAgendaProblem(sec, request(), m, false, 'x'.repeat(AGENDA_NOTE_MAX + 1), positions, NOW), LONG_AGENDA_NOTE);
});

test('who sees which requests: your own, or all of a meeting you run; waiting first, oldest first', () => {
  const list = [
    request({ id: 'a', createdAt: '2026-12-01T03:00:00Z', status: 'added' }),
    request({ id: 'b', createdAt: '2026-12-01T02:00:00Z' }),
    request({ id: 'c', memberId: 'north', memberName: 'North', createdAt: '2026-12-01T01:00:00Z' }),
    request({ id: 'd', chapterId: null, meetingId: 'mt-9', memberId: 'north', createdAt: '2026-12-01T00:00:00Z' }),
  ];
  assert.deepEqual(agendaRequestsSeenBy(nell, positions, list).map((r) => r.id), ['b', 'a']);
  assert.deepEqual(agendaRequestsSeenBy(sec, positions, list).map((r) => r.id), ['c', 'b', 'a']);
  assert.deepEqual(agendaRequestsSeenBy(chair, positions, list).map((r) => r.id), ['d']);
  assert.deepEqual(agendaRequestsSeenBy(null, positions, list), []);
  assert.equal(waitingFor('mt-1', 'nell', list), 1);
});

test('an added item: the title, and who raised it with their details as the notes', () => {
  assert.deepEqual(addedAgendaItem(request()), { title: 'New club banner', notes: 'Raised by Nell.' });
  assert.deepEqual(addedAgendaItem(request({ details: 'Ours is falling apart.' })), {
    title: 'New club banner',
    notes: 'Raised by Nell. Ours is falling apart.',
  });
});
