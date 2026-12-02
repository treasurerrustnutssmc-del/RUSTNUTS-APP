import { CREW_ROLES } from './labels';
import { canSeeActionItem } from './meetings';
import { lastDay } from './rides';
import type { ActionItem, ClubData, CrewRole, Member, Ride, Rsvp, RsvpAnswer } from './types';

export interface PlannedRide {
  ride: Ride;
  answer: RsvpAnswer | null;
  roles: CrewRole[];
}

/** A current member's own commitments. Sources retain their existing access and mutation rules. */
export function myPlansFor(me: Member | null, data: ClubData, today: string): { rides: PlannedRide[]; jobs: ActionItem[] } {
  if (!me || me.approval !== 'approved' || me.status === 'family') return { rides: [], jobs: [] };
  const answers = new Map<string, Rsvp>();
  for (const answer of data.rsvps) {
    if (answer.memberId !== me.id) continue;
    const prior = answers.get(answer.rideId);
    if (!prior || Date.parse(answer.updatedAt) >= Date.parse(prior.updatedAt)) answers.set(answer.rideId, answer);
  }
  const crew = new Map<string, Set<CrewRole>>();
  for (const spot of data.crew ?? []) {
    if (spot.memberId !== me.id) continue;
    const roles = crew.get(spot.rideId) ?? new Set<CrewRole>();
    roles.add(spot.role);
    crew.set(spot.rideId, roles);
  }
  const rides = data.rides
    .filter(ride => lastDay(ride) >= today)
    .map(ride => ({ ride, answer: answers.get(ride.id)?.answer ?? null,
      roles: CREW_ROLES.filter(role => crew.get(ride.id)?.has(role)) }))
    .filter(row => row.answer === 'going' || row.answer === 'maybe' || row.roles.length > 0)
    .sort((a, b) => Date.parse(a.ride.startsAt) - Date.parse(b.ride.startsAt) || a.ride.id.localeCompare(b.ride.id));
  const jobs = (data.actionItems ?? [])
    .filter(item => item.ownerId === me.id && item.doneOn === null && canSeeActionItem(me, item, data.positions))
    .sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.id.localeCompare(b.id));
  return { rides, jobs };
}
