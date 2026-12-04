import type { RideJobsContext } from '../domain/rideJobs';
import { demoPastRides } from './chat/demoChatData';

/** Use the same historical fixtures as DemoChatProvider, without changing the global calendar. */
export function myRideJobsDemoContext(ctx: RideJobsContext, now: Date): RideJobsContext {
  const known = new Set(ctx.data.rides.map(ride => ride.id));
  const historical = demoPastRides(now).filter(ride => !known.has(ride.id));
  if (!historical.length) return ctx;
  return { ...ctx, data: { ...ctx.data, rides: [...ctx.data.rides, ...historical] } };
}
