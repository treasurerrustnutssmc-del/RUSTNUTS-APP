import type { RideJobsContext } from '../domain/rideJobs';
import { readMyRideJobsSelectedRide, myRideJobsSelectedContext } from './myRideJobsSelected';
import { AFTER_RIDE_UNAVAILABLE } from './afterRideRead';

export type AfterRideDb = Parameters<typeof readMyRideJobsSelectedRide>[0];
const unavailable = () => new Error(AFTER_RIDE_UNAVAILABLE);

/** Historical references are read explicitly; the calendar contains only current/future rides. */
export async function readAfterRideContext(db: AfterRideDb, ownerId: string, rideId: string, ctx: RideJobsContext, current: () => boolean): Promise<RideJobsContext> {
  try {
    if (!current() || ctx.me?.id !== ownerId) throw unavailable();
    const ride = await readMyRideJobsSelectedRide(db, ownerId, rideId, current);
    const selected = myRideJobsSelectedContext(ctx, rideId, ride);
    const session = await db.auth.getSession();
    if (!current() || session.error || session.data.session?.user.id !== ownerId || !session.data.session.access_token) throw unavailable();
    const client = db.transport(session.data.session.access_token, current);
    const [linkResult, callResult] = await Promise.all([
      client.from('ride_routes').select('ride_id,route_id').eq('ride_id', rideId).limit(1).maybeSingle(),
      client.from('ride_calls').select('ride_id,state').eq('ride_id', rideId).limit(1).maybeSingle(),
    ]);
    if (!current() || linkResult.error || callResult.error) throw unavailable();
    const link = linkResult.data;
    const call = callResult.data;
    if (link && (link.ride_id !== rideId || typeof link.route_id !== 'string' || !link.route_id)) throw unavailable();
    if (call && (call.ride_id !== rideId || !['on', 'off', 'postponed'].includes(call.state))) throw unavailable();
    return { ...selected, data: { ...selected.data,
      rideRoutes: link ? [{ rideId, routeId: link.route_id }] : [],
      // Only the current call state matters here; no reason or member identity is exposed.
      rideCalls: call ? [{ rideId, state: call.state, reason: '', newDay: null, calledBy: null, calledAt: '' }] : [],
    } };
  } catch { throw unavailable(); }
}
