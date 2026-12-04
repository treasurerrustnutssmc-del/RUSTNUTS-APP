import { afterRideFor, ownAfterRideJobs } from '../domain/afterRide';
import type { RideJob, RideJobsContext } from '../domain/rideJobs';
import { AFTER_RIDE_UNAVAILABLE } from './afterRideRead';

export interface AfterRideSource {
  context(ctx: RideJobsContext): Promise<RideJobsContext>;
  list(ctx: RideJobsContext): Promise<RideJob[]>;
}
export async function loadAfterRideSnapshot(source: AfterRideSource, ctx: RideJobsContext, rideId: string, today: string, current: () => boolean) {
  const check = () => { if (!current()) throw new Error(AFTER_RIDE_UNAVAILABLE); };
  check();
  const selected = await source.context(ctx);
  check();
  const model = afterRideFor(selected.me, rideId, selected.data, today);
  if (!model) throw new Error(AFTER_RIDE_UNAVAILABLE);
  let jobs: RideJob[];
  try { jobs = ownAfterRideJobs(selected.me, rideId, selected.data, today, await source.list(selected)); }
  // A failure may be a permission change after the ride read. Discard the entire snapshot.
  catch { throw new Error(AFTER_RIDE_UNAVAILABLE); }
  check();
  return { model, jobs };
}
export type AfterRideSnapshot = Awaited<ReturnType<typeof loadAfterRideSnapshot>>;
