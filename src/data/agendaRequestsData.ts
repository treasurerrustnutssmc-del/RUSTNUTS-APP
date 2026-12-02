// Agenda requests as rows from the database, and the demo build's made-up ones and actions.
import { addedAgendaItem, type AgendaAsk, type AgendaRequest, type AgendaRequestStatus } from '../domain/agendaRequests';

export interface AgendaRequestRow {
  id: string;
  meeting_id: string;
  chapter_id: string | null;
  member_id: string;
  member_name: string;
  title: string;
  details: string | null;
  status: string;
  note: string | null;
  answered_at: string | null;
  created_at: string;
}

export function toAgendaRequests(rows: AgendaRequestRow[]): AgendaRequest[] {
  return rows.map((r) => ({
    id: r.id,
    meetingId: r.meeting_id,
    chapterId: r.chapter_id,
    memberId: r.member_id,
    memberName: r.member_name,
    title: r.title,
    details: r.details,
    status: r.status as AgendaRequestStatus,
    note: r.note,
    answeredAt: r.answered_at,
    createdAt: r.created_at,
  }));
}

const HOUR_MS = 3_600_000;

/**
 * The demo's requests, on West's next general meeting (mt-5): Diesel's already on its agenda, and
 * Spanner's waiting for the board.
 */
export function demoAgendaRequests(now: Date): AgendaRequest[] {
  const ago = (hours: number) => new Date(now.getTime() - hours * HOUR_MS).toISOString();
  return [
    {
      id: 'demo-agenda-1',
      meetingId: 'mt-5',
      chapterId: 'ch-west',
      memberId: 'm-diesel',
      memberName: 'Diesel',
      title: 'Clubhouse working bee',
      details: null,
      status: 'added',
      note: null,
      answeredAt: ago(2 * 24),
      createdAt: ago(3 * 24),
    },
    {
      id: 'demo-agenda-2',
      meetingId: 'mt-5',
      chapterId: 'ch-west',
      memberId: 'm-spanner',
      memberName: 'Spanner',
      title: 'Restock fund for the first aid kits',
      details: 'Both kits are low after the Toy Run. About $80 to fill them.',
      status: 'waiting',
      note: null,
      answeredAt: null,
      createdAt: ago(6),
    },
  ];
}

/** Adds a request to the demo list, stamped with the moment the caller says it was asked. */
export function demoAsk(
  list: AgendaRequest[],
  me: { id: string; name: string },
  meeting: { id: string; chapterId: string | null },
  input: AgendaAsk,
  now: string,
): AgendaRequest[] {
  const details = input.details.trim();
  return [
    ...list,
    {
      id: `demo-agenda-${Date.parse(now)}-${list.length}`,
      meetingId: meeting.id,
      chapterId: meeting.chapterId,
      memberId: me.id,
      memberName: me.name,
      title: input.title.trim(),
      details: details ? details : null,
      status: 'waiting',
      note: null,
      answeredAt: null,
      createdAt: now,
    },
  ];
}

export function demoWithdraw(list: AgendaRequest[], id: string): AgendaRequest[] {
  return list.filter((r) => r.id !== id);
}

/** Marks a demo request added or declined. The caller puts an added one on the meeting's agenda (addedAgendaItem). */
export function demoAnswer(list: AgendaRequest[], id: string, add: boolean, note: string, now: string): AgendaRequest[] {
  const reason = note.trim();
  return list.map((r) =>
    r.id === id ? { ...r, status: add ? 'added' : 'declined', note: add || !reason ? null : reason, answeredAt: now } : r,
  );
}

export { addedAgendaItem };
