import { cleanRideInput, managerProblem, RIDE_GONE, saveRideProblem, type RideInput } from './newRide';
import { rideLabels } from './rideLabels';
import { cleanStops, savePlanProblem } from './ridePlan';
import { rideRouteProblem, signedInProblem } from './routes';
import type { ClubData, Member, PlanStop, Ride, Route } from './types';

export interface RepeatRideSource {
  ride: Ride;
  routeId: string | null;
  route: Route | null;
  stops: PlanStop[];
  planUpdatedAt: string | null;
}
export interface RepeatRideChoices { routeId: string | null; copyStops: boolean; planUpdatedAt: string | null }
export interface RepeatRideAttempt { requestId: string; sourceId: string; input: RideInput; choices: RepeatRideChoices }
export type PastRide = Pick<Ride, 'id' | 'title' | 'startsAt' | 'category' | 'cancelledAt'>;
export type PastRideCursor = Pick<PastRide, 'id' | 'startsAt'>;
export const REPEAT_ROUTE_CHANGED = 'The source route has changed. Open the ride again, or leave the route out.';
export const REPEAT_PLAN_CHANGED = 'The source stops have changed. Open the ride again, or leave the stops out.';
export const REPEAT_REQUEST_USED = 'That creation request has already been used. Check the saved ride before starting again.';
export const REPEAT_REQUEST_INVALID = 'Couldn’t identify this request. Open the ride again.';

/** A draft is an allowlist, never a clone of historical event state. Scheduling starts blank. */
export function repeatRideDraft({ ride }: RepeatRideSource): RideInput {
  return {
    title: ride.title, category: ride.category, labels: [...rideLabels(ride)], guestsWelcome: ride.guestsWelcome ?? false,
    location: ride.location, notes: ride.notes ?? '', startsAt: '', endsAt: null, allDay: false, website: false,
  };
}

export function repeatedStops(stops: PlanStop[]): PlanStop[] {
  return cleanStops(stops.map(s => ({ name: s.name, kind: s.kind, km: s.km, time: null })));
}

export function repeatSourceProblem(me: Member | null, ride: Ride | undefined, data: ClubData): string | null {
  const signedIn = signedInProblem(me);
  if (signedIn || !me) return signedIn;
  const manager = managerProblem(me, [], data);
  if (manager) return manager;
  if (!ride) return RIDE_GONE;
  return managerProblem(me, [ride.category], data);
}

export function repeatRideProblem(me: Member | null, source: RepeatRideSource | undefined, input: RideInput, choices: RepeatRideChoices, data: ClubData, now: string): string | null {
  const opening = repeatSourceProblem(me, source?.ride, data);
  if (opening || !source) return opening;
  const saving = saveRideProblem(me, undefined, input, data, now);
  if (saving) return saving;
  const ride: Ride = { id: 'new-repeat', ...cleanRideInput(input), cancelledAt: null, source: 'app' };
  if (choices.routeId !== null) {
    if (choices.routeId !== source.routeId) return REPEAT_ROUTE_CHANGED;
    const routing = rideRouteProblem(me, ride, source.route ?? undefined, data, now);
    if (routing) return routing;
  }
  if (choices.copyStops) {
    if (!source.planUpdatedAt || source.planUpdatedAt !== choices.planUpdatedAt) return REPEAT_PLAN_CHANGED;
    return savePlanProblem(me, ride, repeatedStops(source.stops), null, data, now);
  }
  return null;
}

/** Stable semantic request identity; unknown fields and historical records cannot enter it. */
export function repeatRideFingerprint(attempt: RepeatRideAttempt): string {
  const input = cleanRideInput(attempt.input);
  return JSON.stringify({
    source: attempt.sourceId, title: input.title, startsAt: input.startsAt ? new Date(input.startsAt).toISOString() : '',
    endsAt: input.endsAt ? new Date(input.endsAt).toISOString() : null, allDay: input.allDay,
    category: input.category, labels: input.labels ? [...input.labels].sort() : null, guestsWelcome: input.guestsWelcome ?? false,
    location: input.location, notes: input.notes, website: input.website,
    route: attempt.choices.routeId, copyStops: attempt.choices.copyStops,
    planUpdatedAt: attempt.choices.copyStops ? attempt.choices.planUpdatedAt : null,
  });
}
