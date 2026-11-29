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

/** The chapter's Full Members voting on one of its FNGs (the only chapter_patched vote about a member). */
export const isPatchVote = (v: Pick<Vote, 'electorate' | 'subjectMemberId'>): boolean =>
  v.electorate === 'chapter_patched' && v.subjectMemberId !== null;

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

/** Whether the pop-up is up: a vote waits, it hasn't been put away since the app was opened, and the
 *  vote itself isn't the screen that's open. */
export function popupShows(s: { waiting: number; dismissed: boolean; screen: string | null }): boolean {
  return s.waiting > 0 && !s.dismissed && s.screen !== 'Vote';
}
