// Patch vote alerts (docs/superpowers/specs/2026-11-29-patch-vote-alerts-design.md): a patch vote needs
// every Full Member of the FNG's chapter (4.9), so while one waits on this member the app says so in a
// pop-up each time it's opened. The pushes come from the database
// (supabase/migrations/20271030000000_patch_vote_alerts.sql).

import { businessFor } from './business';
import { formatAuDate } from './dates';
import { displayName, FORMER_MEMBER } from './profile';
import { melbourneDate, melbourneTime } from './rides';
import type { ClubData, Member, Vote } from './types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A patch vote waiting on this member, as the pop-up shows it. */
export interface WaitingPatchVote {
  vote: Vote;
  /** The FNG's road name, or first name. */
  fngName: string;
  /** "Wed 04/11/2026 at 8:00 pm", Melbourne time. */
  closes: string;
}

/** The chapter's Full Members voting, unanimously, on one of its FNGs. A vote to remove a board member
 *  (9.3) is also theirs and about someone, but names the seat. Mirrors private.is_patch_vote. */
export const isPatchVote = (v: Pick<Vote, 'electorate' | 'subjectMemberId' | 'subjectRole' | 'threshold'>): boolean =>
  v.electorate === 'chapter_patched' && v.subjectMemberId !== null && v.subjectRole === null && v.threshold === 'unanimous';

function closesLine(iso: string): string {
  const date = melbourneDate(iso);
  const day = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${day} ${formatAuDate(date)} at ${melbourneTime(iso)}`;
}

/** Open patch votes this member can still cast, soonest closing first. */
export function patchVotesWaiting(me: Member | null, data: ClubData, now: string): WaitingPatchVote[] {
  return businessFor(me, data, now)
    .needsMe.filter(isPatchVote)
    .map((vote) => {
      const fng = data.members.find((m) => m.id === vote.subjectMemberId);
      return { vote, fngName: fng ? displayName(fng) : FORMER_MEMBER, closes: closesLine(vote.closesAt) };
    });
}

/** Screens it never covers: the vote itself, and the ones a rider uses on the road (the live ride,
 *  check-in) or that fill the screen (the photo viewer). It waits until they've moved on. */
export const POPUP_NEVER_OVER = ['Vote', 'LiveRide', 'RunCheckin', 'MediaViewer'];

/** Whether the pop-up is up: a vote waits, it hasn't been put away since the app was opened, and the
 *  open screen isn't one it never covers. */
export function popupShows(s: { waiting: number; dismissed: boolean; screen: string | null }): boolean {
  return s.waiting > 0 && !s.dismissed && !POPUP_NEVER_OVER.includes(s.screen ?? '');
}

/** The app came back from the background (a new opening), not from a pull-down or a Face ID sheet. */
export const cameBack = (last: string, next: string): boolean => last === 'background' && next === 'active';
