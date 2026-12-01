// Cruiser: the demo's FNG persona. A West FNG whose 6-month review fell due yesterday, with every
// monthly meeting and the Big 4 attended, so the demo shows what an FNG sees (and doesn't) when the
// chapter is voting on him. Made up, like everyone else in the demo. Dated from the demo's own
// today, so "6 months yesterday" holds on any day it is opened (up to 3 days earlier where the start
// day lands on the end of a short month, as addMonths clamps it).
//
// Knock-on effects, on purpose: the board's Home and Board screens list him under "FNG reviews due"
// beside Throttle, and West's Full Members who haven't voted yet have his vote to cast too.

import { agmOn, clubYearOf } from '../domain/clubYear';
import { addDays } from '../domain/dates';
import { addMonths } from '../domain/profile';
import type { Attendance, CheckinSession, ClubData, Member, MemberPrivate, Vote } from '../domain/types';
import type { DemoClock } from './demoStory';

export const CRUISER_ID = 'm-cruiser';

/** West's Full Members: the people who vote on one of its FNGs. */
const WEST_FULL_MEMBERS = ['m-chook', 'm-diesel', 'm-gravel', 'm-rusty', 'm-spanner', 'm-sparks', 'm-torque'];

/** Who turns up to the older monthly meetings alongside him. Throttle (West's other FNG) is there too, so his record stays met. */
const REGULARS = ['m-rusty', 'm-torque', 'm-spanner', 'm-diesel', 'm-sparks', 'm-throttle'];

interface Makers {
  member: (m: Partial<Member> & Pick<Member, 'id' | 'chapterId' | 'fullName' | 'status'>) => Member;
  priv: (p: Partial<MemberPrivate> & Pick<MemberPrivate, 'memberId'>) => MemberPrivate;
}

/** Adds Cruiser and everything that makes him a proper FNG. Call once, after the rest of the demo is built. */
export function addDemoFng(data: ClubData, clock: DemoClock, { member, priv }: Makers): void {
  const today = clock.today;
  const yesterday = addDays(today, -1);
  // The 6-month review falls on `yesterday`; his introduction phase ran for the 3 months before that.
  const fngStartedOn = addMonths(yesterday, -6);
  const introducedOn = addMonths(fngStartedOn, -3);
  const at = (date: string, time = '09:30:00') => clock.notAfterNow(`${date}T${time}.000Z`);

  data.members.push(
    member({
      id: CRUISER_ID, chapterId: 'ch-west', fullName: 'Tom Fielding', roadName: 'Cruiser', status: 'fng',
      joinedOn: introducedOn, appliedOn: introducedOn, fngStartedOn, sharePhone: true,
      bio: 'Six months in and loving it. Rides a Bonneville, mostly to the bakery.',
    }),
  );
  data.privates.push(
    priv({
      memberId: CRUISER_ID, email: 'cruiser@example.com', phone: '0407 555 318', licenceClass: 'full_open',
      licenceExpiry: addMonths(today, 30), introducedBy: 'Spanner',
      applicationNote: 'Rode with the West crew for a few months before asking. Keen, always on time.',
    }),
  );
  data.bikes.push({ id: 'b-cruiser', memberId: CRUISER_ID, make: 'Triumph', model: 'Bonneville T100', year: 2021, nickname: 'Bonny', isProject: false, rangeKm: 240 });
  data.registrations.push({ bikeId: 'b-cruiser', rego: '1CR 4TF', regoExpiry: addMonths(today, 7) });
  data.emergencyContacts.push({ id: 'e-cruiser', memberId: CRUISER_ID, name: 'Anna Fielding', relationship: 'Wife', phone: '0407 555 319' });

  // Fees for the club year, raised the same way as Throttle's (an FNG's rate), and the rules signed
  // soon after he started (version 1 carries over).
  const throttleFees = (data.charges ?? []).find((c) => c.memberId === 'm-throttle' && c.kind === 'annual')!;
  data.charges = [...(data.charges ?? []), { ...throttleFees, id: 'ch-cruiser', memberId: CRUISER_ID }];
  data.roadRulesSignoffs = [...(data.roadRulesSignoffs ?? []), { memberId: CRUISER_ID, version: 1, signedAt: at(addDays(fngStartedOn, 3)) }];

  // Monthly West meetings through his trial, each one he went to. The newest two (28 and 56 days ago)
  // and today's already exist; the older ones are added here. He's also at the Big 4 six weeks ago.
  // The older ones are held every 4 weeks back from the start of this club year, so they are always
  // before it: a Full Member's targets count from the AGM, so a meeting after it would change
  // everyone else's designed record. (The demo has no AGM recorded, so the year starts on 1 August.)
  // They are always present, with the same attendance rows, so the demo has the same shape on every
  // day; only the ones from after his trial began count towards his record.
  const yearStart = agmOn(clubYearOf(today, data.agms), data.agms);
  const taken = new Set((data.checkinSessions ?? []).filter((s) => s.chapterId === 'ch-west').map((s) => s.heldOn));
  const olderMeetings: CheckinSession[] = [1, 2, 3, 4].map((n, i) => {
    // Never on the same day as another West meeting: a day earlier until it's free.
    let heldOn = addDays(yearStart, -28 * n);
    while (taken.has(heldOn)) heldOn = addDays(heldOn, -1);
    taken.add(heldOn);
    return {
      id: `cs-fng-${n}`, kind: 'meeting', chapterId: 'ch-west', rideId: null, title: 'West monthly meeting',
      heldOn, openedBy: 'm-torque', closedAt: at(heldOn, '11:00:00'),
      code: ['MN4C8D', 'MN5E2F', 'MN6G9H', 'MN7J3K'][i], meetingType: 'ordinary',
    };
  });
  const went = (sessionId: string, memberIds: string[], date: string): Attendance[] =>
    memberIds.map((memberId) => ({ sessionId, memberId, checkedInAt: at(date), markedBy: null }));
  const existing = data.checkinSessions ?? [];
  const ordinary = existing.filter((s) => s.chapterId === 'ch-west' && s.meetingType === 'ordinary');
  data.checkinSessions = [...existing, ...olderMeetings];
  data.attendance = [
    ...(data.attendance ?? []),
    ...ordinary.flatMap((s) => went(s.id, [CRUISER_ID], s.heldOn)),
    ...olderMeetings.flatMap((s) => went(s.id, [...REGULARS, CRUISER_ID], s.heldOn)),
    ...went('cs-big4', [CRUISER_ID], existing.find((s) => s.id === 'cs-big4')!.heldOn),
  ];

  // The chapter is voting on whether he's worthy of Full Membership: opened yesterday evening as a
  // plain vote with his name in the question and no member attached, the way a President opens one
  // from the new-vote form. Secret ballots, West's Full Members only. He isn't one of them.
  const review: Vote = {
    id: 'v-cruiser-review', chapterId: 'ch-west', meetingId: null, subjectMemberId: null, subjectRole: null,
    question: 'Cruiser is up for 6 month review',
    details: 'Please vote on Cruiser whether you feel he is a Rustnut and worthy of full membership or not.',
    electorate: 'chapter_patched', threshold: 'unanimous', secret: true, quorum: 3,
    // closesAt is still to come, so it isn't capped at now like the past stamps are.
    openedAt: at(yesterday, '07:15:00'), closesAt: `${addDays(today, 6)}T08:00:00.000Z`, closedAt: null, result: null,
    castingVote: null, tally: null, electorIds: [...WEST_FULL_MEMBERS],
    // Four have voted, including the people the demo's other stories follow (Spanner, Torque, Rusty,
    // Diesel), so those stay as written. Chook, Gravel and Sparks are still to vote.
    votedIds: ['m-diesel', 'm-rusty', 'm-spanner', 'm-torque'],
    ballots: [1, 2, 3, 4].map(() => ({ memberId: null, choice: 'yes' as const })),
    createdBy: 'm-rusty',
  };
  data.votes = [...(data.votes ?? []), review];
}
