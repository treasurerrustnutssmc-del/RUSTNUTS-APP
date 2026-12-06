import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { editMinutes, keepMinutesDraft, readMinutes } from './meetingMinutesEditor';

test('refresh preserves unsaved text, including a deliberate deletion, until an officer chooses a version', () => {
  for (const text of ['My notes', '']) {
    const original = readMinutes('First version');
    const local = editMinutes(original, text);
    const conflict = readMinutes('Second version', local);
    assert.equal(conflict.draft, text);
    assert.equal(conflict.latest, 'Second version');
    assert.equal(conflict.conflict, true);
    const newer = readMinutes('Third version', conflict);
    assert.equal(newer.draft, text);
    assert.equal(newer.conflict, true);
    const kept = keepMinutesDraft(newer);
    assert.equal(kept.draft, text);
    assert.equal(kept.conflict, false);
    assert.equal(readMinutes('Fourth version', kept).conflict, true);
    const loaded = readMinutes(newer.latest);
    assert.equal(loaded.latest, 'Third version');
    assert.equal(loaded.draft, null);
  }
});

test('clean editors follow refreshes and an identical saved version acknowledges the draft', () => {
  const original = readMinutes('Original');
  const local = editMinutes(original, 'My notes');
  assert.deepEqual(editMinutes(local, 'Original'), original);
  assert.deepEqual(readMinutes('New', original), readMinutes('New'));
  const acknowledged = readMinutes('My notes', local);
  assert.deepEqual(acknowledged, readMinutes('My notes'));
  assert.deepEqual(readMinutes('', acknowledged), readMinutes(''));
});

test('the meeting screen blocks writes on conflict and requires a saved draft for sharing or confirmation', async () => {
  const require = createRequire(import.meta.url);
  const host: typeof import('../data/chosenRemindersProvider.testkit.cjs') = require('../data/chosenRemindersProvider.testkit.cjs');
  Object.assign(host.native, { StyleSheet: { create: (styles: unknown) => styles }, Text: host.boundary('Text') });
  const ui = host.req('../ui/primitives');
  for (const name of ['Chip', 'ConfirmButton', 'Field', 'H1', 'Ionicons']) ui[name] = host.boundary(name);
  const refresh = async () => {};
  host.substitute('./agendaRequests', { useAgendaRequests: () => ({ requests: [], ready: true, refresh }) });
  const { DEMO_DATA } = host.req('./demoStory.testkit');
  const meeting = { id: 'minutes-test', title: 'General meeting', kind: 'general', chapterId: 'ch-west',
    startsAt: '2020-11-03T08:30:00Z', minutes: 'Original', agenda: [] };
  const me = DEMO_DATA.members.find((member: { id: string }) => member.id === 'm-torque');
  const data = { ...DEMO_DATA, meetings: [meeting], actionItems: [], votes: [] };
  const writes: string[] = [];
  host.substitute('./ClubStore', { useClub: () => ({
    me, data, saveMinutes: async (_id: string, text: string) => { writes.push(text); meeting.minutes = text; },
    shareMinutes: async () => { writes.push('shared'); }, approveMinutes: async () => { writes.push('approved'); },
  }) });
  const { MeetingScreen } = host.req('../screens/business');
  const root = host.createRoot(host.container());
  const render = () => host.flushSync(() => root.render(host.el(MeetingScreen,
    { route: { params: { meetingId: meeting.id } }, navigation: host.navigation })));
  const control = (label: string) => [...host.controls.values()].find(node => node.label === label);
  try {
    render();
    host.flushSync(() => control('Draft minutes').onChangeText('My draft'));
    meeting.minutes = 'Remote minutes';
    render();
    assert.equal(control('Your unsaved draft')?.value, 'My draft');
    assert.ok([...host.controls.values()].some(node => node.kind === 'Body' && node.children === 'Remote minutes'));
    assert.equal(control('Save draft').disabled, true);
    control('Save draft').onPress();
    assert.equal(control('Share draft with members'), undefined);
    assert.equal(control('Confirm minutes'), undefined);
    assert.deepEqual(writes, []);
    host.flushSync(() => control('Keep my draft').onPress());
    assert.equal(control('Draft minutes').value, 'My draft');
    assert.equal(control('Share draft with members'), undefined);
    await control('Save draft').onPress();
    render();
    await control('Share draft with members').onConfirm();
    render();
    assert.deepEqual(writes, ['My draft', 'shared']);
    host.flushSync(() => control('Draft minutes').onChangeText('Second draft'));
    meeting.minutes = 'Latest revision';
    render();
    host.flushSync(() => control('Load latest').onConfirm());
    assert.equal(control('Draft minutes').value, 'Latest revision');
    await control('Confirm minutes').onConfirm();
    assert.deepEqual(writes, ['My draft', 'shared', 'approved']);
  } finally {
    host.flushSync(() => root.unmount());
  }
});
