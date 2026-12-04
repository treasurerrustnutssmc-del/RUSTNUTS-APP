import { isApprovedMember } from './access';
import { rateProblem } from './ratings';
import { activeCall } from './rideCalls';
import type { RideJob } from './rideJobs';
import { lastDay } from './rides';
import { routeOf } from './routes';
import type { ClubData, Member, Ride } from './types';

/** A date boundary, never evidence that the person attended or the ride completed safely. */
export function canOpenAfterRide(me: Member | null, ride: Ride | undefined, data: ClubData, today: string): boolean {
  const current = data.members.find(member => member.id === me?.id);
  return isApprovedMember(me) && isApprovedMember(current ?? null) && !!ride
    && !ride.cancelledAt && !activeCall(ride.id, data) && lastDay(ride) < today;
}

export function afterRideFor(me: Member | null, rideId: string, data: ClubData, today: string) {
  const ride = data.rides.find(candidate => candidate.id === rideId);
  if (!ride || !canOpenAfterRide(me, ride, data, today)) return null;
  const route = routeOf(rideId, data);
  const linked = (data.rideRoutes ?? []).some(link => link.rideId === rideId);
  return {
    ride: { id: ride.id, title: ride.title, startsAt: ride.startsAt },
    route: {
      state: route ? route.archivedAt ? 'archived' as const : 'linked' as const : linked ? 'missing' as const : 'none' as const,
      id: route?.id ?? null, name: route?.name ?? null,
      canReview: !!route && rateProblem(me, route, 1, '') === null,
    },
  };
}

export function ownAfterRideJobs(me: Member | null, rideId: string, data: ClubData, today: string, jobs: readonly RideJob[]): RideJob[] {
  if (!afterRideFor(me, rideId, data, today)) return [];
  return jobs.filter(job => job.rideId === rideId && job.assigneeId === me!.id && job.state === 'open')
    .sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.id.localeCompare(b.id));
}
