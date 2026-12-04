import { createContext } from 'react';
import { accessLevel } from '../domain/access';
import { settleActing } from '../domain/acting';
import { melbourneInstant } from '../domain/business';
import { addDays } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import type { ClubData, Member } from '../domain/types';
import { castProblem, defaultQuorum, electorsFor } from '../domain/votes';
import * as business from './businessActions';
import { setCrew, type DemoCtx } from './demoActions';
import { saveRide } from './rideActions';

const RUSTY = 'm-rusty';
const TORQUE = 'm-torque';
const SPANNER = 'm-spanner';
const WEST = 'ch-west';
const MEETING_TITLE = 'West board meeting practice';
const AGENDA = 'Plan volunteer day';
const ACTION_TITLE = 'Book the meeting room';
const VOTE_QUESTION = 'Elect Torque as National Secretary?';
const RIDE_TITLE = 'West volunteer day practice';
const CHANGED = 'The practice records changed. Start again to continue.';

export type OfficerPracticeScenario = 'meeting' | 'election' | 'event';
type Fixture = { id: string; at: string };
type VoteFixture = Fixture & { quorum: number; electors: readonly string[] };
export type OfficerPracticeRun = Readonly<{
  id: number;
  scenario: OfficerPracticeScenario;
  meeting?: Fixture;
  actionId?: string;
  vote?: VoteFixture;
  ride?: Fixture;
  crewAt?: string;
}>;

function actor(data: ClubData, selected: string | null): Member | null {
  if (selected !== RUSTY) return null;
  const member = data.members.find(row => row.id === selected) ?? null;
  return accessLevel(member, data.positions) === 'national' ? member : null;
}

export function isOfficerPracticeActor(data: ClubData, selected: string | null, now: string): boolean {
  return actor(settleActing(data, melbourneDate(now)), selected) !== null;
}

/** Only existing source rows with the recorded identity can establish progress. */
export function readOfficerPractice(run: OfficerPracticeRun, current: DemoCtx & { now: string }) {
  const { data, me, now } = current;
  const { meeting: scheduled, vote: opened, ride: event, actionId } = run;
  const meeting = scheduled?.id ? data.meetings?.find(row => row.id === scheduled.id && row.startsAt === scheduled.at &&
    row.chapterId === WEST && row.kind === 'board' && row.createdBy === RUSTY && row.title === MEETING_TITLE &&
    row.cancelledAt === null && Date.parse(row.startsAt) > Date.parse(now) && row.agenda.some(item => item.title === AGENDA)) : undefined;
  const action = actionId && meeting ? data.actionItems?.find(row => row.id === actionId && row.meetingId === meeting.id &&
    row.chapterId === WEST && row.title === ACTION_TITLE && row.ownerId === TORQUE && row.doneOn === null) : undefined;
  const vote = opened?.id ? data.votes?.find(row => row.id === opened.id && row.closesAt === opened.at &&
    row.chapterId === null && row.meetingId === null && row.subjectMemberId === TORQUE && row.subjectRole === 'nec_secretary' &&
    row.createdBy === RUSTY && row.question === VOTE_QUESTION && row.electorate === 'nec' && row.threshold === 'two_thirds' &&
    row.secret && row.quorum === opened.quorum && row.electorIds.length === opened.electors.length &&
    opened.electors.every(id => row.electorIds.includes(id)) && row.closedAt === null && row.result === null &&
    Date.parse(row.closesAt) > Date.parse(now)) : undefined;
  const ride = event?.id ? data.rides.find(row => row.id === event.id && row.startsAt === event.at && row.category === 'west' &&
    row.source === 'app' && row.title === RIDE_TITLE && row.website === false && row.cancelledAt === null) : undefined;
  const crew = ride && run.crewAt && data.crew?.some(row => row.rideId === ride.id && row.memberId === SPANNER &&
    row.role === 'tail_gunner' && row.assignedBy === RUSTY && row.assignedAt === run.crewAt) &&
    data.rsvps.some(row => row.rideId === ride.id && row.memberId === SPANNER && row.answer === 'going');
  const changed = !!((run.meeting && !meeting) || (run.actionId && !action) || (run.vote && !vote) ||
    (run.ride && !ride) || (run.crewAt && !crew));
  const deadline = vote?.closesAt ?? meeting?.startsAt;
  return { meeting, action, vote, ballotProblem: vote ? castProblem(me, vote, now, data) : null, ride,
    crew: Boolean(crew), changed, complete: !changed && Boolean(action || vote || crew),
    millisecondsLeft: deadline ? Date.parse(deadline) - Date.parse(now) : null };
}

const afterDays = (today: string, days: number) => melbourneInstant(addDays(today, days), '19:00')!;

export function performOfficerPracticeStep(run: OfficerPracticeRun, current: DemoCtx & { now: string }) {
  const { today, data, now } = current;
  const progress = readOfficerPractice(run, current);
  if (progress.changed) throw new Error(CHANGED);
  if (progress.complete) return null;
  switch (run.scenario) {
    case 'meeting': {
      if (progress.meeting) {
        const result = business.saveActionItem(current, { id: null, meetingId: progress.meeting.id, chapterId: WEST,
          title: ACTION_TITLE, ownerId: TORQUE, dueOn: null });
        return { data: result.data, run: { ...run, actionId: result.id } };
      }
      const at = afterDays(today, 15);
      const result = business.saveMeeting(current, { id: null, kind: 'board', chapterId: WEST, title: MEETING_TITLE,
        startsAt: at, location: null, agenda: [{ title: AGENDA, notes: null }] });
      return { data: result.data, run: { ...run, meeting: { id: result.id, at } } };
    }
    case 'election': {
      const at = afterDays(today, 7);
      const electors = electorsFor('nec', null, data, { memberId: TORQUE, role: 'nec_secretary' });
      const quorum = defaultQuorum('nec', electors.length);
      const result = business.openVote(current, { chapterId: null, meetingId: null, subjectMemberId: TORQUE,
        subjectRole: 'nec_secretary', question: VOTE_QUESTION, details: null, electorate: 'nec', quorum,
        threshold: 'two_thirds', secret: true, closesAt: at });
      return { data: result.data, run: { ...run, vote: { id: result.id, at, quorum, electors } } };
    }
    case 'event': {
      if (progress.ride) {
        return { data: setCrew(current, progress.ride.id, SPANNER, 'tail_gunner'), run: { ...run, crewAt: now } };
      }
      const at = afterDays(today, 18);
      const result = saveRide(current, { title: RIDE_TITLE, category: 'west', startsAt: at, endsAt: null,
        allDay: false, location: null, notes: '', website: false });
      return { data: result.data, run: { ...run, ride: { id: result.id, at } } };
    }
  }
}

function withoutRows<T>(rows: T[], remove: (row: T) => boolean): T[] {
  return rows.some(remove) ? rows.filter(row => !remove(row)) : rows;
}

export function removeOfficerPractice(data: ClubData, run: OfficerPracticeRun | null): ClubData {
  if (!run) return data;
  const meetingId = run.meeting?.id, voteId = run.vote?.id, rideId = run.ride?.id;
  const matches = (id: string | undefined, rowId: string | null) => id !== undefined && rowId === id;
  const meetings = data.meetings && withoutRows(data.meetings, row => matches(meetingId, row.id));
  const actionItems = data.actionItems && withoutRows(data.actionItems, row => matches(run.actionId, row.id) || matches(meetingId, row.meetingId));
  const votes = data.votes && withoutRows(data.votes, row => matches(voteId, row.id) || matches(meetingId, row.meetingId));
  const rides = withoutRows(data.rides, row => matches(rideId, row.id));
  const crew = data.crew && withoutRows(data.crew, row => matches(rideId, row.rideId));
  const rsvps = withoutRows(data.rsvps, row => matches(rideId, row.rideId));
  if (meetings === data.meetings && actionItems === data.actionItems && votes === data.votes && rides === data.rides &&
    crew === data.crew && rsvps === data.rsvps) return data;
  return { ...data, ...(meetings && { meetings }), ...(actionItems && { actionItems }), ...(votes && { votes }),
    rides, ...(crew && { crew }), rsvps };
}

// Stamps are opaque to callers. The instance compares identity, including after an idle reset.
type Stamp = Readonly<{ generation: number }>;
type PracticeView = {
  stamp: Stamp;
  scenario: OfficerPracticeScenario | null;
  progress: ReturnType<typeof readOfficerPractice> | null;
  error: string | null;
};
type PracticeCommand = { choose: OfficerPracticeScenario } | 'step' | 'reset' | 'leave';

export type OfficerPracticeFocus = {
  read(): PracticeView | null;
  apply(stamp: Stamp, command: PracticeCommand): boolean;
  detach(): void;
};

type PracticePorts = {
  read(): ClubData;
  commit(data: ClubData): void;
  discard(data: ClubData): void;
  now(): string;
  selected(): string | null;
  capturePersona(id: string): () => boolean;
  mounted(): boolean;
};

type FocusState = {
  visible(): boolean;
  persona(): boolean;
  stamp: Stamp;
  run: OfficerPracticeRun | null;
  error: string | null;
};

export function createOfficerPractice(ports: PracticePorts) {
  let active: FocusState | null = null;
  let generation = 0, version = 0, working = false;
  const listeners = new Set<() => void>();
  const stamp = () => Object.freeze({ generation: ++generation });
  const signal = () => {
    version++;
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* A view observer cannot undo a committed command. */ }
    }
  };
  const current = (data: ClubData, now: string) => {
    const today = melbourneDate(now);
    const settled = settleActing(data, today);
    return { data: settled, me: actor(settled, ports.selected()), today, now };
  };
  const available = () => ports.mounted() && ports.capturePersona(RUSTY)() && current(ports.read(), ports.now()).me !== null;
  const owns = (focus: FocusState) => active === focus && ports.mounted() && focus.persona() && focus.visible();
  const retire = (data: ClubData) => {
    const run = active?.run ?? null;
    active = null;
    generation++;
    return removeOfficerPractice(data, run);
  };
  const publish = (before: ClubData, next: ClubData, write: PracticePorts['commit']) => {
    if (next === before) return;
    try { write(next); }
    catch (error) {
      // The accepted source publishes before notifying all subscribers. A subscriber may also
      // commit another ordinary write. Leave that newest snapshot in place and project from it.
      if (ports.read() === before) throw error;
    }
  };
  const detach = (focus: FocusState, write = ports.commit) => {
    if (active !== focus) return;
    const before = ports.read();
    const next = retire(before);
    const wasWorking = working;
    working = true;
    try { publish(before, next, write); }
    finally { if (!wasWorking) signal(); working = wasWorking; }
  };

  function bindFocus(focus: FocusState): OfficerPracticeFocus {
    return {
      read() {
        if (!owns(focus)) return null;
        const context = current(ports.read(), ports.now());
        if (!context.me) return null;
        return { stamp: focus.stamp, scenario: focus.run?.scenario ?? null,
          progress: focus.run && readOfficerPractice(focus.run, context), error: focus.error };
      },
      apply(expected, command) {
        if (working || expected !== focus.stamp || !owns(focus)) return false;
        const before = ports.read();
        const context = current(before, ports.now());
        if (!context.me) return false;
        if (command === 'leave') { detach(focus); return true; }
        const previous = focus.run;
        if (command === 'step' && !previous) return false;
        if (command === 'reset' && !previous) return false;
        if (typeof command === 'object' && command.choose === previous?.scenario) return false;

        working = true;
        focus.error = null;
        focus.stamp = stamp();
        try {
          if (command === 'step' && previous) {
            const result = performOfficerPracticeStep(previous, context);
            if (!result) return false;
            if (!owns(focus) || ports.read() !== before) return false;
            focus.run = result.run;
            publish(before, result.data, ports.commit);
          } else if (command !== 'step') {
            const scenario = command === 'reset' ? previous!.scenario : command.choose;
            focus.run = { id: generation, scenario };
            publish(before, removeOfficerPractice(before, previous), ports.commit);
          }
        } catch (error) {
          if (ports.read() === before) focus.run = previous;
          focus.error = error instanceof Error ? error.message : 'Couldn’t complete this practice step.';
        } finally {
          signal();
          working = false;
        }
        return true;
      },
      detach() { detach(focus); },
    };
  }

  const prepareFocus = () => {
    if (!available()) return null;
    const at = generation;
    const persona = ports.capturePersona(RUSTY);
    return (visible: () => boolean) => {
      if (working || active || generation !== at || !available() || !persona() || !visible()) return null;
      active = { visible, persona, stamp: stamp(), run: null, error: null };
      return bindFocus(active);
    };
  };
  return {
    context: {
      available, prepareFocus, version: () => version,
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
    sourceChanged() {
      if (active && (!active.persona() || !available())) detach(active);
      if (!working) signal();
    },
    prepare(data: ClubData) {
      // Fold authority loss into the same accepted ordinary mutation.
      return active && !isOfficerPracticeActor(data, ports.selected(), ports.now()) ? retire(data) : data;
    },
    retire,
    close() { if (active) detach(active); else generation++; },
    dispose() { if (active) detach(active, ports.discard); else generation++; },
  };
}

export const OfficerPracticeContext = createContext<ReturnType<typeof createOfficerPractice>['context'] | null>(null);
