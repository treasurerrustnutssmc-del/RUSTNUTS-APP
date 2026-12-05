import { isApprovedMember } from './access';
import { briefingOf, editBriefingProblem, readCount, readState, unreadGoing, writesBriefing } from './briefings';
import { crewChangeProblem, managesRide } from './crew';
import { displayName, memberName } from './profile';
import { activeCall, callTitle } from './rideCalls';
import { briefingStops, editPlanProblem } from './ridePlan';
import { lastDay, melbourneDate } from './rides';
import { rideRouteProblem, routeOf } from './routes';
import type { ClubData, Member, Ride } from './types';

/** Existing briefing writers, with the members-only boundary made explicit. */
export function canPrepareRide(me: Member | null, ride: Ride | undefined, data: ClubData): boolean {
  return isApprovedMember(me) && !!ride && writesBriefing(me, ride, data);
}

export type RidePreparation = {
  ride: Pick<Ride, 'id' | 'title' | 'startsAt'>;
  status: { kind: 'scheduled' | 'cancelled' | 'off' | 'postponed' | 'past'; label: string; reference: boolean };
  crew: { role: 'road_captain' | 'tail_gunner'; name: string | null; canAssign: boolean }[];
  route: { state: 'none' | 'missing' | 'linked' | 'archived'; id: string | null; name: string | null; canChoose: boolean };
  stops: { source: 'plan' | 'route' | 'none'; items: ReturnType<typeof briefingStops>; canEdit: boolean };
  briefing: {
    updatedAt: string | null;
    counts: ReturnType<typeof readCount> | null;
    canEdit: boolean;
    unread: { id: string; name: string; earlierVersion: boolean }[];
  };
};

/** A small read-only projection, never a safety verdict or a copy of private member records. */
export function ridePreparationFor(me: Member | null, rideId: string, data: ClubData, now: string): RidePreparation | null {
  const ride = data.rides.find(r => r.id === rideId);
  if (!ride || !canPrepareRide(me, ride, data)) return null;
  const route = routeOf(rideId, data);
  const briefing = briefingOf(rideId, data);
  const call = activeCall(rideId, data);
  const past = lastDay(ride) < melbourneDate(now);
  const status: RidePreparation['status'] = ride.cancelledAt
    ? { kind: 'cancelled', label: 'Cancelled', reference: true }
    : call && call.state !== 'on'
      ? { kind: call.state, label: callTitle(call), reference: true }
      : past ? { kind: 'past', label: 'Past ride', reference: true }
        : { kind: 'scheduled', label: 'Scheduled ride', reference: false };
  const canAssign = managesRide(me, ride, data) && crewChangeProblem(me, ride, now) === null;
  const stops = briefingStops(rideId, data);
  const planned = (data.ridePlans ?? []).some(p => p.rideId === rideId && p.stops.length > 0);
  return {
    ride: { id: ride.id, title: ride.title, startsAt: ride.startsAt },
    status,
    crew: (['road_captain', 'tail_gunner'] as const).map(role => {
      const holder = (data.crew ?? []).find(c => c.rideId === rideId && c.role === role);
      return { role, name: holder ? memberName(holder.memberId, data.members) : null, canAssign };
    }),
    route: {
      state: route ? route.archivedAt ? 'archived' : 'linked' : (data.rideRoutes ?? []).some(r => r.rideId === rideId) ? 'missing' : 'none',
      id: route?.id ?? null,
      name: route?.name ?? null,
      canChoose: rideRouteProblem(me, ride, null, data, now) === null,
    },
    stops: { source: planned ? 'plan' : stops.length ? 'route' : 'none', items: stops, canEdit: editPlanProblem(me, ride, data, now) === null },
    briefing: {
      updatedAt: briefing?.updatedAt ?? null,
      counts: briefing ? readCount(ride, data) : null,
      canEdit: editBriefingProblem(me, ride, data, now) === null,
      unread: unreadGoing(ride, data).map(member => ({
        id: member.id, name: displayName(member), earlierVersion: readState(member, ride.id, data) === 'stale',
      })),
    },
  };
}
