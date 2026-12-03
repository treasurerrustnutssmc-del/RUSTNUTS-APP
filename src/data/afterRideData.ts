import type { RideJobsContext } from '../domain/rideJobs';
import { readAfterRideContext } from './afterRideApi';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { myRideJobsTransport } from './myRideJobsLive';
import { createMyRideJobsSelectedSource } from './myRideJobsSelectedData';
import { AFTER_RIDE_UNAVAILABLE } from './afterRideRead';
import type { AfterRideSource } from './afterRideSource';
import { supabase } from './supabase';

/** Existing owner-pinned reads only. No caller can perform a job mutation through this surface. */
export function createAfterRideSource(isDemo: boolean, ownerId: string, rideId: string, capture: () => () => boolean): AfterRideSource {
  const selected = createMyRideJobsSelectedSource(isDemo, ownerId, rideId, capture);
  return {
    async context(ctx: RideJobsContext) {
      const current = capture();
      if (!current() || ctx.me?.id !== ownerId) throw new Error(AFTER_RIDE_UNAVAILABLE);
      if (isDemo) return selected.context(ctx);
      return readAfterRideContext({ auth: supabase().auth, transport: (token, valid) => myRideJobsTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, token, valid) }, ownerId, rideId, ctx, current);
    },
    list: selected.list,
  };
}
