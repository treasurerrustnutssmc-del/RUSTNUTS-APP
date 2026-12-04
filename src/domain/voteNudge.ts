// Patch vote alerts (docs/superpowers/specs/2026-11-29-patch-vote-alerts-design.md): a patch vote needs
// every Full Member of the FNG's chapter (4.9). The popup can remind the member on the next club day.
// Pushes come from the database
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

export interface VoteSnoozeDay {
  readonly day: string;
  readonly voteIds: readonly string[];
}

/** Open patch votes this member can still cast and hasn't snoozed today, soonest closing first. */
export function patchVotesWaiting(
  me: Member | null, data: ClubData, now: string, snooze?: VoteSnoozeDay | null,
): WaitingPatchVote[] {
  const snoozed = snooze?.day === melbourneDate(now) ? new Set(snooze.voteIds) : null;
  return businessFor(me, data, now)
    .needsMe.filter((vote) => isPatchVote(vote) && !snoozed?.has(vote.id))
    .map((vote) => {
      const fng = data.members.find((m) => m.id === vote.subjectMemberId);
      return { vote, fngName: fng ? displayName(fng) : FORMER_MEMBER, closes: closesLine(vote.closesAt) };
    });
}

/** Screens it never covers: the vote itself, and the ones a rider uses on the road (the live ride,
 *  check-in) or that fill the screen (the photo viewer). It waits until they've moved on. */
export const POPUP_NEVER_OVER = ['Vote', 'LiveRide', 'RunCheckin', 'MediaViewer'];

/** The popup waits until there is a vote to show and the current screen can be covered. */
export function popupShows(s: { waiting: number; screen: string | null }): boolean {
  return s.waiting > 0 && !POPUP_NEVER_OVER.includes(s.screen ?? '');
}

/** A foreground return from the background. Pull-down and Face ID only pass through inactive. */
export const cameBack = (last: string, next: string): boolean => last === 'background' && next === 'active';
