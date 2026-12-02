// Ride-safety authority (7.6–7.9). A seat can be covered for a fixed period.
// A calendar entry for the whole club has no host chapter to infer from the viewer.
import { isApprovedMember } from './access';
import { dutyRows, heldRows, necVoterRow, settleActing } from './acting';
import { rideChapterId } from './attendance';
import { isRealIsoDate } from './dates';
import type { ClubData, Member, Ride } from './types';

export type IncidentAuthority = 'captain' | 'escalation';
export type IncidentInput = {
  occurredOn: string;
  time: string;
  place: string;
  facts: string;
  actions: string;
  followUp: string;
  escalation: string;
};
export type IncidentRecord = IncidentInput & { id: string; recordedBy: string | null; recordedAt: string };
export type IncidentContext = { me: Member; ride: Ride; data: ClubData; today: string };
export type IncidentClub = Omit<IncidentContext, 'ride'>;
export type IncidentScreenContext = IncidentClub & { ride: Pick<Ride, 'id' | 'title' | 'startsAt'> };
export type EarlierIncidentRide = { id: string; title: string; startsAt: string; authority: IncidentAuthority };
export type EarlierIncidentPage = { rides: EarlierIncidentRide[]; earlier: string | null };
export const INCIDENT_DENIED = 'This ride’s incident records are restricted.';
export const INCIDENT_RETRY_CHANGED = 'This report has already been saved. Reopen it to check what was recorded.';
export const INCIDENT_LIMITS = { time: 80, place: 240, facts: 3000, actions: 2000, followUp: 1600, escalation: 600 };

export function incidentDuty(me: Member | null, ride: Ride, data: ClubData, today: string):
  { authority: IncidentAuthority | null; principal: string | null } {
  if (!isApprovedMember(me)) return { authority: null, principal: null };
  const active = heldRows(settleActing(data, today).positions).filter(p => p.startedOn <= today);
  const duties = dutyRows(active);
  const chapter = rideChapterId(ride, data.chapters);
  const assigned = data.crew?.find(s => s.rideId === ride.id && s.role === 'road_captain')?.memberId;
  const ownChapter = assigned ? data.members.find(m => m.id === assigned)?.chapterId : null;
  const seatChapter = chapter ?? ownChapter;
  const seat = active.filter(p => p.role === 'road_captain' && p.chapterId === seatChapter &&
    (assigned ? p.memberId === assigned : duties.includes(p)))
    .sort((a, b) => b.startedOn.localeCompare(a.startedOn) || a.id.localeCompare(b.id))[0];
  const cover = seat && duties.find(p => p.covers === seat.id && p.role === seat.role && p.chapterId === seat.chapterId);
  const principal = assigned ?? active.find(p => p.id === seat?.covers)?.memberId ?? seat?.memberId ?? null;
  const captain = cover?.memberId ?? assigned ?? seat?.memberId;
  if (me.id === captain) return { authority: 'captain', principal };

  const fallback = duties.some(p => p.memberId === me.id && (
    (p.chapterId === chapter && chapter !== null && ['road_captain', 'sergeant_at_arms', 'vice_president', 'president'].includes(p.role))
    || (p.chapterId === null && p.role === 'nec_chair')
    || (p.role === 'president' && p.chapterId !== null && necVoterRow(p.chapterId, active)?.memberId === me.id)
  ));
  return { authority: fallback ? 'escalation' : null, principal };
}

export function incidentAuthority(me: Member | null, ride: Ride, data: ClubData, today: string): IncidentAuthority | null {
  return incidentDuty(me, ride, data, today).authority;
}

export function canRecordRideIncident(me: Member | null, ride: Ride, data: ClubData, today: string): boolean {
  return incidentAuthority(me, ride, data, today) !== null;
}

export function cleanIncident(i: IncidentInput): IncidentInput {
  return { occurredOn: i.occurredOn.trim(), time: i.time.trim(), place: i.place.trim(), facts: i.facts.trim(),
    actions: i.actions.trim(), followUp: i.followUp.trim(), escalation: i.escalation.trim() };
}

export function incidentProblem(raw: IncidentInput, authority: IncidentAuthority, today: string): string | null {
  const i = cleanIncident(raw);
  if (!isRealIsoDate(i.occurredOn) || i.occurredOn > today) return 'Enter the date the incident happened, up to today.';
  if (!i.time) return 'Give the time, even an estimate, or write “unknown”.';
  if (!i.place) return 'Describe where it happened.';
  if (!i.facts) return 'Describe what you saw or were told.';
  if (!i.actions) return 'Record what was done at the time.';
  if (authority === 'escalation' && !i.escalation) return 'Record why you stepped in.';
  for (const key of Object.keys(INCIDENT_LIMITS) as (keyof typeof INCIDENT_LIMITS)[]) {
    if ([...i[key]].length > INCIDENT_LIMITS[key]) return 'One entry is too long. Shorten it and try again.';
  }
  return null;
}
