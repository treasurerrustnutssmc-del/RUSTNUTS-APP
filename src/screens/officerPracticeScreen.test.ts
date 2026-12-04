import assert from 'node:assert/strict';
import test from 'node:test';
import { mountOfficerPractice } from '../data/officerPracticeProvider.test';
import { settleActing } from '../domain/acting';
import type { ActionItem, ClubData, Meeting } from '../domain/types';

test('a mounted National practice screen books a genuinely future West meeting and assigns its exact action to Torque', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    assert.match(session.text(), /Fictional club · Rusty, National/);
    const before = session.source().read();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const accepted = session.source().read();
    const meeting = accepted.meetings?.find(row => !before.meetings?.some(prior => prior.id === row.id));
    assert.ok(meeting);
    assert.equal(meeting.chapterId, 'ch-west');
    assert.ok(Date.parse(meeting.startsAt) > Date.now());
    assert.equal(meeting.agenda[0]?.title, 'Plan volunteer day');
    session.press('Assign action to Torque');
    const action = session.source().read().actionItems?.find(row => row.meetingId === meeting.id);
    assert.equal(action?.ownerId, 'm-torque');
    assert.match(session.text(), /Action assigned to Torque/);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

const restart = (session: Awaited<ReturnType<typeof mountOfficerPractice>>) => {
  session.press('Start again');
  assert.match(session.text(), /Only this fictional exercise’s records will be cleared/);
  session.press('Clear and start again');
};

test('a December seed opened in February uses the current Melbourne action clock in all three exercises', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    const current = '2027-02-03T14:15:00.000Z';
    session.setClock(current);
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const meeting = session.source().read().meetings!.at(-1)!;
    assert.equal(meeting.startsAt, '2027-02-19T08:00:00.000Z');
    assert.ok(Date.parse(meeting.startsAt) > Date.parse(current));
    session.press('Assign action to Torque');
    assert.equal(session.source().read().actionItems!.at(-1)!.meetingId, meeting.id);

    session.press('Open a seat vote');
    assert.equal(session.source().read().meetings!.some(row => row.id === meeting.id), false);
    session.press('Open National Secretary vote');
    const vote = session.source().read().votes!.at(-1)!;
    assert.equal(vote.openedAt, current);
    assert.equal(vote.closesAt, '2027-02-11T08:00:00.000Z');
    assert.deepEqual([vote.subjectMemberId, vote.subjectRole, vote.electorate, vote.threshold, vote.secret],
      ['m-torque', 'nec_secretary', 'nec', 'two_thirds', true]);
    assert.ok(vote.electorIds.length > 0);
    assert.equal(vote.quorum, Math.ceil(vote.electorIds.length * 0.51));
    assert.deepEqual(vote.votedIds, []);
    assert.deepEqual(vote.ballots, []);
    assert.equal(vote.closedAt, null);
    assert.equal(vote.result, null);
    assert.equal(session.source().read().positions.some(row => row.role === 'nec_secretary' && row.memberId === 'm-torque'), false);
    assert.match(session.text(), /Vote open\. The eligible chapter voter still needs to vote\./);
    assert.match(session.text(), /You’re not on this vote\./);

    session.press('Prepare an event');
    assert.equal(session.source().read().votes!.some(row => row.id === vote.id), false);
    session.press('Create unpublished West event');
    const ride = session.source().read().rides.at(-1)!;
    assert.equal(ride.startsAt, '2027-02-22T08:00:00.000Z');
    assert.deepEqual([ride.source, ride.category, ride.website], ['app', 'west', false]);
    const crewTime = '2027-02-04T02:45:00.000Z';
    session.setClock(crewTime);
    session.press('Assign Spanner as Tail Gunner');
    const accepted = session.source().read();
    assert.equal(accepted.crew?.some(row => row.rideId === ride.id), false);
    assert.equal(accepted.rsvps.some(row => row.rideId === ride.id), false);
    assert.match(session.text(), /They haven’t signed the Road Rules yet\./);
    session.press('Leave practice');
    assert.equal(session.goBacks(), 1);
    assert.deepEqual(session.source().read(), settleActing(before, '2027-02-04'), 'cleanup preserves valid domain housekeeping');
    assert.deepEqual(session.attempts(), []);
    assert.deepEqual(session.modeWrites(), []);
  } finally { session.end(); }
});

test('changed owner, missing action and cancelled meeting invalidate progress despite an exact-title ordinary record', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const { saveMeeting, saveActionItem, cancelMeeting } = session.club();
    const lookalike = await saveMeeting({ id: null, kind: 'board', chapterId: 'ch-west', title: 'West board meeting practice',
      startsAt: '2026-12-19T08:00:00.000Z', location: null, agenda: [{ title: 'Plan volunteer day', notes: null }] });
    await saveActionItem({ id: null, meetingId: lookalike, chapterId: 'ch-west', title: 'Book the meeting room', ownerId: 'm-torque', dueOn: null });
    const before = session.source().read();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const meeting = session.source().read().meetings!.at(-1)!;
    const assign = session.button('Assign action to Torque');
    session.press('Assign action to Torque');
    const action = session.source().read().actionItems!.at(-1)!;
    await saveActionItem({ id: action.id, meetingId: meeting.id, chapterId: 'ch-west', title: action.title, ownerId: 'm-spanner', dueOn: null });
    session.batch(() => {});
    assert.match(session.text(), /The practice records changed/);
    assert.doesNotMatch(session.text(), /Action assigned to Torque/);
    const changed = session.source().read();
    session.publish({ ...changed, actionItems: changed.actionItems!.filter(row => row.id !== action.id) });
    session.batch(assign);
    assert.equal(session.source().read().actionItems!.some(row => row.meetingId === meeting.id), false);
    await cancelMeeting(meeting.id);
    session.batch(() => {});
    assert.doesNotMatch(session.text(), /Meeting scheduled/);
    assert.match(session.text(), /The practice records changed/);
    restart(session);
    assert.deepEqual(session.source().read(), before);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('an ordinary refusal blocks crew progress and cleanup preserves unrelated ride, crew, RSVP and member writes', async () => {
  const session = await mountOfficerPractice('review');
  try {
    assert.equal(session.mode().reviewing(), true);
    assert.match(session.text(), /Choose National in the Demo strip/);
    session.persona('m-rusty');
    await session.tick();
    const base = session.source().read();
    const match = await session.club().saveRide({ title: 'West volunteer day practice', startsAt: '2026-12-22T08:00:00.000Z', endsAt: null,
      category: 'west', allDay: false, website: false, location: null, notes: 'Ordinary event' });
    await session.club().setCrew(match, 'm-spanner', 'tail_gunner');
    const before = session.source().read();
    session.press('Prepare an event');
    session.press('Create unpublished West event');
    const accepted = session.source().read();
    const ride = accepted.rides.at(-1)!;
    const noRules = { ...accepted, roadRulesSignoffs: accepted.roadRulesSignoffs?.filter(row => row.memberId !== 'm-spanner') };
    session.publish(noRules);
    session.press('Assign Spanner as Tail Gunner');
    assert.match(session.text(), /Road Rules/);
    assert.strictEqual(session.source().read(), noRules);
    assert.equal(noRules.crew?.some(row => row.rideId === ride.id), false);
    assert.equal(noRules.rsvps.some(row => row.rideId === ride.id), false);

    session.publish({ ...noRules, roadRulesSignoffs: before.roadRulesSignoffs });
    const crewTime = '2026-12-04T02:21:00.000Z';
    session.setClock(crewTime);
    session.press('Assign Spanner as Tail Gunner');
    assert.match(session.text(), /Going response recorded/);
    const crewRecorded = session.source().read();
    assert.deepEqual(crewRecorded.crew?.find(row => row.rideId === ride.id),
      { rideId: ride.id, memberId: 'm-spanner', role: 'tail_gunner', assignedBy: 'm-rusty', assignedAt: crewTime });
    assert.deepEqual(crewRecorded.rsvps.find(row => row.rideId === ride.id),
      { rideId: ride.id, memberId: 'm-spanner', answer: 'going', updatedAt: crewTime });
    session.publish({ ...crewRecorded, crew: crewRecorded.crew!.filter(row => row.rideId !== ride.id) });
    assert.doesNotMatch(session.text(), /Going response recorded/);
    assert.match(session.text(), /The practice records changed/);
    session.batch(() => session.club().demoClearBio!('m-spanner'));
    const expected = { ...before, members: before.members.map(member => member.id === 'm-spanner' ? { ...member, bio: null } : member) };
    restart(session);
    assert.deepEqual(session.source().read(), expected);
    assert.strictEqual(session.source().read().rideHubs, base.rideHubs);
    assert.deepEqual(session.attempts(), []);
    assert.deepEqual(session.modeWrites(), []);
  } finally { session.end(); }
});

test('route blur, Android blur and background retire old openers before a new focused run', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    const hubs = session.hubs();
    for (const [hide, show] of [[() => session.focus(false), () => session.focus(true)],
      [() => session.app('blur'), () => session.app('focus')],
      [() => session.app('change', 'background'), () => session.app('change', 'active')]]) {
      const oldOpener = session.button('Prepare an event');
      session.press('Practise a meeting');
      session.press('Schedule a West board meeting');
      const oldAdvance = session.button('Assign action to Torque'), oldLeave = session.button('Leave practice');
      hide();
      assert.deepEqual(session.source().read(), before);
      show();
      await session.tick();
      session.batch(() => { oldOpener(); oldAdvance(); oldLeave(); });
      assert.deepEqual(session.source().read(), before);
      assert.equal(session.goBacks(), 0);
      assert.ok(session.button('Practise a meeting'));
      assert.strictEqual(session.hubs()[0], hubs[0]);
      assert.strictEqual(session.hubs()[1], hubs[1]);
    }
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('Android blur survives a practice screen remount until native focus starts a fresh idle lease', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    session.press('Practise a meeting');
    const previousStep = session.button('Schedule a West board meeting');
    session.app('blur');
    session.render(false);
    session.render(true);
    await session.tick();
    // Exercise any controls that actually reappeared while the native window was blurred.
    if (session.text().includes('Practise a meeting')) {
      session.press('Practise a meeting');
      session.press('Schedule a West board meeting');
    }
    session.batch(previousStep);
    assert.equal(session.source().read().meetings?.length, before.meetings?.length, 'no fixture while the remounted screen is blurred');
    assert.throws(() => session.button('Practise a meeting'), /Button not available/);
    session.app('focus');
    await session.tick();
    assert.match(session.text(), /Choose an exercise/);
    session.press('Practise a meeting');
    session.batch(previousStep);
    assert.strictEqual(session.source().read(), before);
    session.press('Schedule a West board meeting');
    assert.equal(session.source().read().meetings!.length, before.meetings!.length + 1);
    session.press('Leave practice');
    assert.deepEqual(session.source().read(), before);
    assert.deepEqual(session.attempts(), []);
  } finally { session.app('focus'); session.end(); }
});

test('same-batch actor ABA invalidates old opener, change, step, restart and leave controls', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    const persona = session.lifetime().capturePersona('m-rusty');
    const opener = session.button('Practise a meeting');
    session.press('Prepare an event');
    const change = session.button('Open a seat vote');
    session.press('Create unpublished West event');
    session.press('Start again');
    const reset = session.button('Clear and start again'), leave = session.button('Leave practice');
    const assign = session.button('Assign Spanner as Tail Gunner');
    session.batch(() => { session.club().signInAs('m-torque'); session.club().signInAs('m-rusty'); opener(); change(); assign(); reset(); leave(); });
    assert.equal(persona(), false);
    assert.deepEqual(session.source().read(), before);
    assert.equal(session.goBacks(), 0);
    await session.tick();
    session.press('Prepare an event');
    session.press('Create unpublished West event');
    const replacement = session.source().read();
    session.batch(() => { opener(); change(); assign(); reset(); leave(); });
    assert.strictEqual(session.source().read(), replacement);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('role loss and erasure immediately remove fictional rows and prevent the prior controls from acting', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    session.press('Prepare an event');
    session.press('Create unpublished West event');
    const crew = session.button('Assign Spanner as Tail Gunner');
    const changed = session.source().read();
    const positions = changed.positions.filter(row => row.memberId !== 'm-rusty');
    session.publish({ ...changed, positions });
    session.batch(crew);
    assert.deepEqual(session.source().read(), { ...before, positions });
    assert.match(session.text(), /Choose National in the Demo strip/);
    session.publish(before);
    await session.tick();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const assign = session.button('Assign action to Torque');
    const persona = session.lifetime().capturePersona('m-rusty');
    session.batch(() => { session.lifetime().erase('m-rusty'); assign(); });
    assert.equal(persona(), false);
    assert.deepEqual(session.source().read(), before);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('review sign-out retires only the practice, preserves the ordinary club state and leaves via the existing mode', async () => {
  const session = await mountOfficerPractice('review');
  try {
    session.persona('m-rusty');
    await session.tick();
    const before = session.source().read();
    session.press('Open a seat vote');
    session.press('Open National Secretary vote');
    const leave = session.button('Leave practice'), change = session.button('Practise a meeting');
    await session.club().signOut();
    session.batch(() => { leave(); change(); });
    assert.equal(session.mode().liveDataOn(), true);
    assert.equal(session.goBacks(), 0);
    assert.deepEqual(session.source().read(), before);
    assert.deepEqual(session.modeWrites(), ['remove']);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('screen unmount, provider replacement and a forged live route have no continuing capability', async () => {
  let retiredSource: (() => ClubData) | undefined;
  let expected: ClubData | undefined;
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const original = session.source().read();
    session.press('Prepare an event');
    session.press('Create unpublished West event');
    const staleAssign = session.button('Assign Spanner as Tail Gunner');
    session.render(false);
    session.batch(staleAssign);
    assert.deepEqual(session.source().read(), original);
    session.render(true);
    await session.tick();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const staleLeave = session.button('Leave practice');
    const oldSource = session.source();
    const oldPersona = session.lifetime().capturePersona('m-rusty');
    const hubs = session.hubs();
    session.render(true, 'replacement');
    session.persona('m-rusty');
    await session.tick();
    session.press('Open a seat vote');
    session.press('Open National Secretary vote');
    const replacement = session.source().read();
    session.batch(() => { staleAssign(); staleLeave(); });
    assert.strictEqual(session.source().read(), replacement);
    assert.equal(session.goBacks(), 0);
    assert.notStrictEqual(session.source(), oldSource);
    assert.deepEqual(oldSource.read(), original);
    assert.equal(oldPersona(), true, 'the legacy persona lifetime is independent of the disposed practice capability');
    assert.strictEqual(session.hubs()[0], hubs[0]);
    assert.strictEqual(session.hubs()[1], hubs[1]);
    expected = original;
    retiredSource = session.source().read;
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
  assert.deepEqual(retiredSource?.(), expected);

  const live = await mountOfficerPractice('live');
  try {
    assert.equal(live.club().mode, 'live');
    assert.equal(live.practice(), null);
    assert.match(live.text(), /Practice is available in the fictional demo/);
    assert.throws(() => live.button('Practise a meeting'), /Button not available/);
    assert.deepEqual(live.attempts(), []);
  } finally { live.end(); }
});

test('mounted phone controls use the shared minimum size, focus treatment and unrestricted text', async () => {
  for (const [kind, viewport] of [
    ['demo', { width: 320, height: 700, fontScale: 2 }],
    ['review', { width: 390, height: 844, fontScale: 2 }],
  ] as const) {
    const session = await mountOfficerPractice(kind, viewport);
    try {
      session.persona('m-rusty');
      await session.tick();
      session.press('Practise a meeting');
      session.press('Start again');
      assert.match(session.text(), /Only this fictional exercise’s records will be cleared/);
      const controls = session.controls();
      const buttons = controls.filter(row => row.accessibilityRole === 'button');
      assert.ok(buttons.length >= 5);
      for (const button of buttons) {
        assert.equal(typeof button.onPress, 'function');
        assert.equal(typeof button.style, 'function');
        const focusedStyles = (button.style as (state: { focused: boolean }) => (Record<string, number> | undefined)[])({ focused: true });
        const style = Object.assign({}, ...focusedStyles);
        assert.ok(style.minHeight >= 44);
        assert.ok(style.outlineWidth >= 2);
      }
      assert.ok(controls.every(row => row.numberOfLines === undefined), 'the guide supplies no truncation limits');
      assert.deepEqual(session.attempts(), []);
    } finally { session.end(); }
  }
});

test('fresh selection and genuine assignment ignore ID-less ordinary rows in the mounted accepted source', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const original = session.source().read();
    const { id: originalId, ...remaining } = original.meetings![0];
    assert.ok(originalId);
    const withoutId = remaining as Meeting;
    session.publish({ ...original, meetings: [...original.meetings!, withoutId] });
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const scheduled = session.source().read();
    const meeting = scheduled.meetings!.at(-1)!;
    assert.ok(meeting.id);
    const withoutActionId = {
      meetingId: meeting.id, chapterId: 'ch-west', title: 'Book the meeting room', ownerId: 'm-torque', doneOn: null, dueOn: null,
    } as ActionItem;
    session.publish({ ...scheduled, actionItems: [...scheduled.actionItems!, withoutActionId] });
    assert.doesNotMatch(session.text(), /Action assigned to Torque/);
    session.press('Assign action to Torque');
    assert.match(session.text(), /Action assigned to Torque/);
    const accepted = session.source().read();
    assert.ok(accepted.actionItems!.at(-1)!.id);
    assert.equal(accepted.actionItems!.at(-1)!.meetingId, meeting.id);
    assert.ok(accepted.actionItems!.includes(withoutActionId));
    restart(session);
    assert.deepEqual(session.source().read(), { ...original, meetings: [...original.meetings!, withoutId] });
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('a dismissed reset Confirm is inert while the same run remains selected', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const scheduled = session.source().read();
    session.press('Start again');
    const dismissedConfirm = session.button('Clear and start again');
    session.press('Cancel');
    session.batch(dismissedConfirm);
    assert.strictEqual(session.source().read(), scheduled);
    assert.match(session.text(), /Meeting scheduled/);
    assert.ok(session.button('Assign action to Torque'));
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('dismissed reset Cancel and Confirm are inert while a newer reset presentation is open', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const original = session.source().read();
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const scheduled = session.source().read();
    session.press('Start again');
    const dismissedCancel = session.button('Cancel'), dismissedConfirm = session.button('Clear and start again');
    session.press('Cancel');
    session.press('Start again');
    session.batch(dismissedCancel);
    assert.match(session.text(), /Only this fictional exercise’s records will be cleared/);
    session.batch(dismissedConfirm);
    assert.strictEqual(session.source().read(), scheduled);
    session.press('Clear and start again');
    assert.deepEqual(session.source().read(), original);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});

test('same-batch role loss and restoration reacquires an idle focused lease and retires every previous control', async () => {
  const session = await mountOfficerPractice();
  try {
    session.persona('m-rusty');
    await session.tick();
    const original = session.source().read(), source = session.source();
    const oldOpener = session.button('Practise a meeting');
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const oldStep = session.button('Assign action to Torque'), oldChange = session.button('Prepare an event');
    session.press('Start again');
    const oldConfirm = session.button('Clear and start again'), oldLeave = session.button('Leave practice');
    session.batch(() => {
      const current = source.read();
      source.publish({ ...current, positions: current.positions.filter(position => position.memberId !== 'm-rusty') });
      source.publish({ ...source.read(), positions: original.positions });
      session.club().demoClearBio!('m-spanner');
      oldStep(); oldConfirm(); oldLeave(); oldChange(); oldOpener();
    });
    await session.tick();
    const restored = { ...original, members: original.members.map(member => member.id === 'm-spanner' ? { ...member, bio: null } : member) };
    assert.deepEqual(source.read(), restored);
    assert.equal(session.practice()?.available(), true);
    assert.ok(session.button('Leave practice'));
    session.press('Practise a meeting');
    session.press('Schedule a West board meeting');
    const newMeeting = source.read();
    session.batch(() => { oldStep(); oldConfirm(); oldLeave(); oldChange(); oldOpener(); });
    assert.strictEqual(source.read(), newMeeting);
    assert.equal(session.goBacks(), 0);
    session.press('Assign action to Torque');
    assert.match(session.text(), /Action assigned to Torque/);
    session.press('Leave practice');
    assert.deepEqual(source.read(), restored);
    assert.deepEqual(session.attempts(), []);
  } finally { session.end(); }
});
