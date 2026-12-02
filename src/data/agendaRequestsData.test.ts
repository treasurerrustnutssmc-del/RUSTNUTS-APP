import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAgendaRequests, demoAnswer, demoAsk, demoWithdraw, toAgendaRequests } from './agendaRequestsData';
import { buildDemoData } from './demoData';
import { STORY_NOW } from './demoStory.testkit';
import { canAskForAgendaItem } from '../domain/agendaRequests';

test('rows from the database become requests', () => {
  const [r] = toAgendaRequests([{
    id: 'a1', meeting_id: 'mt', chapter_id: null, member_id: 'm1', member_name: 'Nell', title: 'Banner', details: 'Old one’s torn',
    status: 'declined', note: 'Next month', answered_at: '2026-12-02T00:00:00Z', created_at: '2026-12-01T00:00:00Z',
  }]);
  assert.deepEqual(r, {
    id: 'a1', meetingId: 'mt', chapterId: null, memberId: 'm1', memberName: 'Nell', title: 'Banner', details: 'Old one’s torn',
    status: 'declined', note: 'Next month', answeredAt: '2026-12-02T00:00:00Z', createdAt: '2026-12-01T00:00:00Z',
  });
});

test('the demo requests sit on a West members’ meeting still to come, and the added one is on its agenda', () => {
  const data = buildDemoData(STORY_NOW);
  const list = demoAgendaRequests(STORY_NOW);
  const meeting = data.meetings!.find((m) => m.id === 'mt-5')!;
  assert.ok(meeting, 'mt-5 exists');
  assert.equal(meeting.kind, 'general');
  assert.equal(meeting.chapterId, 'ch-west');
  assert.ok(new Date(meeting.startsAt).getTime() > STORY_NOW.getTime(), 'still to come');
  for (const r of list) assert.equal(r.chapterId, meeting.chapterId);
  const added = list.find((r) => r.status === 'added')!;
  assert.ok(meeting.agenda.some((a) => a.title === added.title && a.notes === `Raised by ${added.memberName}.`), 'on the agenda as added');
  assert.equal(list.filter((r) => r.status === 'waiting').length, 1);
  const chook = data.members.find((m) => m.id === 'm-chook')!;
  assert.equal(canAskForAgendaItem(chook, meeting, data.positions, STORY_NOW.toISOString()), true, 'a member can ask in the demo');
});

test('demo actions: ask, withdraw, add, decline', () => {
  const now = '2026-12-02T01:00:00.000Z';
  const asked = demoAsk([], { id: 'm-gravel', name: 'Gravel' }, { id: 'mt-5', chapterId: 'ch-west' }, { title: '  Banner ', details: '  ' }, now);
  assert.equal(asked.length, 1);
  assert.deepEqual({ ...asked[0], id: 'x' }, {
    id: 'x', meetingId: 'mt-5', chapterId: 'ch-west', memberId: 'm-gravel', memberName: 'Gravel', title: 'Banner', details: null,
    status: 'waiting', note: null, answeredAt: null, createdAt: now,
  });
  assert.deepEqual(demoWithdraw(asked, asked[0].id), []);
  const added = demoAnswer(asked, asked[0].id, true, 'ignored', now)[0];
  assert.equal(added.status, 'added');
  assert.equal(added.note, null);
  const declined = demoAnswer(asked, asked[0].id, false, '  Next month ', now)[0];
  assert.equal(declined.status, 'declined');
  assert.equal(declined.note, 'Next month');
  assert.equal(declined.answeredAt, now);
});
