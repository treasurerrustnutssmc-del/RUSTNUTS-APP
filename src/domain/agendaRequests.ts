/**
 * Ask for an agenda item: a member asks for something to go on a meeting's agenda, and whoever runs
 * the meeting (its chapter's board, or the NEC for whole-club meetings) adds it or declines it. The
 * database mirrors these rules and words (supabase/migrations/20271080000000_agenda_requests.sql);
 * change both together. Spec: docs/superpowers/specs/2026-12-02-agenda-requests-design.md
 */
import { canSeeMeeting, runsScope, scopeRefusal } from './meetings';
import type { AgendaItem, Meeting, Member, Position } from './types';

export const AGENDA_TITLE_MAX = 80;
export const AGENDA_DETAILS_MAX = 500;
export const AGENDA_NOTE_MAX = 300;
/** Waiting requests one member may have on one meeting. */
export const AGENDA_WAITING_MAX = 3;

export const AGENDA_FAMILY = 'Family members can’t add to the agenda.';
export const NO_SUCH_MEETING = 'No such meeting.';
export const MEETING_CANCELLED = 'That meeting was cancelled.';
export const AGENDA_STARTED = 'That meeting has started. Ask for it at the next one.';
export const NO_AGENDA_TITLE = 'Say what you’d like discussed.';
export const LONG_AGENDA_TITLE = 'Keep the item to 80 characters.';
export const LONG_AGENDA_DETAILS = 'Keep the details to 500 characters.';
export const AGENDA_TOO_MANY = 'You’ve three waiting for this meeting. Give the board a chance to answer them.';
export const AGENDA_REQUEST_GONE = 'No such request.';
export const AGENDA_ANSWERED = 'The board has already answered that one.';
export const AGENDA_STARTED_ADD = 'The meeting has started, so it can’t go on the agenda now. Decline it instead.';
export const LONG_AGENDA_NOTE = 'Keep the reason to 300 characters.';

export type AgendaRequestStatus = 'waiting' | 'added' | 'declined';

export interface AgendaRequest {
  id: string;
  meetingId: string;
  /** The meeting's chapter (null for a whole-club meeting), which decides who answers. */
  chapterId: string | null;
  memberId: string;
  /** Road name, or first name. */
  memberName: string;
  title: string;
  details: string | null;
  status: AgendaRequestStatus;
  /** The board's reason, on a decline. */
  note: string | null;
  answeredAt: string | null;
  createdAt: string;
}

export interface AgendaAsk {
  title: string;
  details: string;
}

function signedIn(me: Member | null): string | null {
  if (!me) return 'Sign in first.';
  if (me.approval !== 'approved') return 'Only approved members can do that.';
  return null;
}

/** As private.is_approved_member, which leaves Family out. */
function approvedMember(me: Member | null): string | null {
  return signedIn(me) ?? (me!.status === 'family' ? 'Only approved members can do that.' : null);
}

/** Characters as Postgres length() counts them (code points), so an emoji counts once. */
const chars = (text: string) => [...text].length;

const hasStarted = (meeting: Meeting, now: string) => new Date(now).getTime() >= new Date(meeting.startsAt).getTime();

/** Why `me` can't ask for this item, or null when they can. Mirrors public.ask_agenda_item, in its order. */
export function askAgendaProblem(
  me: Member | null,
  meeting: Meeting | null | undefined,
  input: AgendaAsk,
  positions: Position[],
  now: string,
  waitingAlready: number,
): string | null {
  const out = signedIn(me);
  if (out) return out;
  if (me!.status === 'family') return AGENDA_FAMILY;
  if (!meeting || !canSeeMeeting(me, meeting, positions)) return NO_SUCH_MEETING;
  if (meeting.cancelledAt) return MEETING_CANCELLED;
  if (hasStarted(meeting, now)) return AGENDA_STARTED;
  const title = input.title.trim();
  if (!title) return NO_AGENDA_TITLE;
  if (chars(title) > AGENDA_TITLE_MAX) return LONG_AGENDA_TITLE;
  if (chars(input.details.trim()) > AGENDA_DETAILS_MAX) return LONG_AGENDA_DETAILS;
  if (waitingAlready >= AGENDA_WAITING_MAX) return AGENDA_TOO_MANY;
  return null;
}

/**
 * Whether the meeting screen offers "Ask for an agenda item". Not to whoever runs the meeting: they
 * edit the agenda themselves.
 */
export function canAskForAgendaItem(me: Member | null, meeting: Meeting, positions: Position[], now: string): boolean {
  if (runsScope(me, meeting.chapterId, positions)) return false;
  return askAgendaProblem(me, meeting, { title: 'x', details: '' }, positions, now, 0) === null;
}

/** Why `me` can't take this request back, or null when they can. Mirrors public.withdraw_agenda_item. */
export function withdrawAgendaProblem(me: Member | null, request: AgendaRequest | null | undefined): string | null {
  const out = approvedMember(me);
  if (out) return out;
  if (!request || request.memberId !== me!.id) return AGENDA_REQUEST_GONE;
  if (request.status !== 'waiting') return AGENDA_ANSWERED;
  return null;
}

/** Why `me` can't add (add true) or decline this request, or null when they can. Mirrors public.answer_agenda_item. */
export function answerAgendaProblem(
  me: Member | null,
  request: AgendaRequest | null | undefined,
  meeting: Meeting | null | undefined,
  add: boolean,
  note: string,
  positions: Position[],
  now: string,
): string | null {
  const out = approvedMember(me);
  if (out) return out;
  if (!request || !meeting) return AGENDA_REQUEST_GONE;
  if (!runsScope(me, meeting.chapterId, positions)) return scopeRefusal(meeting.chapterId);
  if (request.status !== 'waiting') return AGENDA_ANSWERED;
  // A cancelled meeting's requests can still be declined, so none is left waiting for ever.
  if (add && meeting.cancelledAt) return MEETING_CANCELLED;
  if (add && hasStarted(meeting, now)) return AGENDA_STARTED_ADD;
  if (chars(note.trim()) > AGENDA_NOTE_MAX) return LONG_AGENDA_NOTE;
  return null;
}

/**
 * The requests `me` may see: their own, and every one on a meeting they run. Waiting first, then
 * oldest first, so the board answers in the order they came in. Mirrors the row-level security.
 */
export function agendaRequestsSeenBy(me: Member | null, positions: Position[], list: AgendaRequest[]): AgendaRequest[] {
  if (!me || me.approval !== 'approved') return [];
  return list
    .filter((r) => r.memberId === me.id || runsScope(me, r.chapterId, positions))
    .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting') || a.createdAt.localeCompare(b.createdAt));
}

/** How many of this member's requests on this meeting are still waiting. */
export function waitingFor(meetingId: string, memberId: string, list: AgendaRequest[]): number {
  return list.filter((r) => r.meetingId === meetingId && r.memberId === memberId && r.status === 'waiting').length;
}

/** The agenda item an added request becomes, as public.answer_agenda_item writes it. */
export function addedAgendaItem(request: AgendaRequest): AgendaItem {
  const details = request.details?.trim();
  return { title: request.title.trim(), notes: details ? `Raised by ${request.memberName}. ${details}` : `Raised by ${request.memberName}.` };
}

export const AGENDA_STATUS_LABEL: Record<AgendaRequestStatus, string> = {
  waiting: 'Waiting',
  added: 'On the agenda',
  declined: 'Not this time',
};
