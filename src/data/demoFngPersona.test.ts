// The demo's FNG persona: Cruiser, a West FNG whose 6-month review fell due yesterday, with every
// meeting attended. Shows what an FNG sees (and doesn't) while the chapter votes on him.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { businessFor } from '../domain/business';
import { daysBetween } from '../domain/dates';
import { fngDue } from '../domain/joining';
import { melbourneDate } from '../domain/rides';
import { standingOf } from '../domain/standing';
import type { ClubData, Member } from '../domain/types';
import { canSeeVote } from '../domain/votes';
import { DEMO_PERSONAS } from './demoData';
import { INSTANTS, STORY_NOW, builtFor } from './demoStory.testkit';

const CRUISER = 'm-cruiser';
const cruiserOf = (data: ClubData): Member => data.members.find((m) => m.id === CRUISER)!;
const reviewVote = (data: ClubData) => data.votes!.find((v) => v.id === 'v-cruiser-review')!;
const WEST_FULL = ['m-chook', 'm-diesel', 'm-gravel', 'm-rusty', 'm-spanner', 'm-sparks', 'm-torque'];

/** The story instant, plus a spread of other days, so month ends and the new year are covered. */
const SAMPLE = [STORY_NOW.toISOString(), ...INSTANTS.filter((_, i) => i % 7 === 0)];

test('the demo bar has an FNG persona that opens as Cruiser', () => {
  const persona = DEMO_PERSONAS.find((p) => p.label === 'FNG');
  assert.ok(persona, 'an FNG persona');
  assert.equal(persona.memberId, CRUISER);
  assert.equal(persona.level, 'member');
});

test('Cruiser is an approved West FNG whose 6-month review fell due yesterday', () => {
  for (const instant of SAMPLE) {
    const data = builtFor(instant);
    const today = melbourneDate(instant);
    const me = cruiserOf(data);
    assert.equal(me.status, 'fng', instant);
    assert.equal(me.approval, 'approved', instant);
    assert.equal(me.chapterId, 'ch-west', instant);
    assert.equal(me.onHiatus, false, instant);
    const due = fngDue(me, data.decisions ?? [], today)!;
    assert.equal(due.atMonths, 6, instant);
    assert.equal(due.overdue, true, instant);
    // Yesterday, or up to two days earlier where the start day lands on a short month's end.
    const lateBy = daysBetween(due.date, today);
    assert.ok(lateBy >= 1 && lateBy <= 3, `${instant}: review due ${due.date}, today ${today}`);
  }
});

test('Cruiser is a proper FNG: introduction done first, a full record, fees raised, rules signed', () => {
  const data = builtFor(STORY_NOW.toISOString());
  const me = cruiserOf(data);
  assert.ok(me.joinedOn && me.appliedOn && me.fngStartedOn);
  assert.ok(me.joinedOn < me.fngStartedOn!, 'introduced before the trial started');
  assert.ok(me.postingRulesAcceptedOn);
  const priv = data.privates.find((p) => p.memberId === CRUISER)!;
  assert.ok(priv.email && priv.phone && priv.introducedBy && priv.applicationNote);
  assert.notEqual(priv.licenceClass, 'learner');
  assert.ok(priv.licenceExpiry);
  const bike = data.bikes.find((b) => b.memberId === CRUISER)!;
  assert.ok(bike);
  assert.ok(data.registrations.some((r) => r.bikeId === bike.id));
  assert.ok(data.emergencyContacts.some((e) => e.memberId === CRUISER));
  assert.ok((data.charges ?? []).some((c) => c.memberId === CRUISER && c.kind === 'annual'));
  assert.ok((data.roadRulesSignoffs ?? []).some((s) => s.memberId === CRUISER));
});

test('Cruiser has been to every monthly meeting and the Big 4 since his trial began', () => {
  for (const instant of SAMPLE) {
    const data = builtFor(instant);
    const today = melbourneDate(instant);
    const standing = standingOf(cruiserOf(data), data, today)!;
    const meetings = standing.lines.find((l) => l.key === 'meetings')!;
    // Today's, last month's and the month before always count; older ones only before the club year starts.
    assert.ok(meetings.held >= 3, `${instant}: ${meetings.held} meetings held`);
    if (instant === STORY_NOW.toISOString()) assert.equal(meetings.held, 6, 'six months, six monthly meetings');
    assert.equal(meetings.attended, meetings.held, `${instant}: every meeting attended`);
    assert.equal(meetings.state, 'met', instant);
    const big4 = standing.lines.find((l) => l.key === 'big4')!;
    assert.notEqual(big4.state, 'behind', instant);
  }
});

test('adding him leaves the rest of West as it was: no two meetings on one day, Throttle still on track', () => {
  for (const instant of INSTANTS) {
    const data = builtFor(instant);
    const today = melbourneDate(instant);
    const days = (data.checkinSessions ?? []).filter((s) => s.chapterId === 'ch-west' && s.kind === 'meeting' && s.meetingType === 'ordinary').map((s) => s.heldOn);
    assert.equal(new Set(days).size, days.length, `${instant}: two West monthly meetings on one day`);
    const throttle = standingOf(data.members.find((m) => m.id === 'm-throttle')!, data, today)!;
    for (const line of throttle.lines) assert.notEqual(line.state, 'behind', `${instant}: Throttle ${line.key}`);
  }
});

test('the chapter is voting on him, and he can neither see that nor vote', () => {
  for (const instant of SAMPLE) {
    const data = builtFor(instant);
    const me = cruiserOf(data);
    const v = reviewVote(data);
    assert.equal(v.chapterId, 'ch-west', instant);
    assert.equal(v.closedAt, null, instant);
    assert.equal(v.secret, true, instant);
    assert.deepEqual([...v.electorIds].sort(), WEST_FULL, instant);
    assert.ok(!v.electorIds.includes(CRUISER), instant);
    assert.equal(canSeeVote(me, v, data.positions), false, instant);
    const mine = businessFor(me, data, instant);
    assert.equal(mine.needsMe.length + mine.openVotes.length + mine.closedVotes.length, 0, `${instant}: Cruiser sees no votes`);
    // A voter who hasn't voted yet sees it waiting; one who has doesn't.
    const chook = data.members.find((m) => m.id === 'm-chook')!;
    assert.ok(businessFor(chook, data, instant).needsMe.some((x) => x.id === v.id), instant);
    const spanner = data.members.find((m) => m.id === 'm-spanner')!;
    assert.ok(!businessFor(spanner, data, instant).needsMe.some((x) => x.id === v.id), instant);
  }
});
