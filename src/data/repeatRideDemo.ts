import { repeatedStops, repeatRideFingerprint, repeatRideProblem, repeatSourceProblem, REPEAT_REQUEST_INVALID, REPEAT_REQUEST_USED, type PastRide, type PastRideCursor, type RepeatRideAttempt, type RepeatRideSource } from '../domain/repeatRide';
import { managerProblem, managesAnyCategory, NOT_RIDE_MANAGER } from '../domain/newRide';
import { lastDay, melbourneDate } from '../domain/rides';
import { signedInProblem } from '../domain/routes';
import { setRideRoute, type DemoCtx } from './demoActions';
import type { ClubData } from '../domain/types';
import { saveRide } from './rideActions';
import { saveRidePlan } from './planningActions';
import { NotAllowedError } from './clubContext';

const deny = (problem: string | null) => { if (problem) throw new NotAllowedError(problem); };

export function demoRepeatSource(ctx: DemoCtx, id: string): RepeatRideSource {
  const ride = ctx.data.rides.find(r => r.id === id);
  deny(repeatSourceProblem(ctx.me, ride, ctx.data));
  const routeId = ctx.data.rideRoutes?.find(r => r.rideId === id)?.routeId ?? null;
  const plan = ctx.data.ridePlans?.find(p => p.rideId === id);
  return { ride: { ...ride! }, routeId, route: ctx.data.routes?.find(r => r.id === routeId) ?? null, stops: (plan?.stops ?? []).map(s => ({ ...s })), planUpdatedAt: plan?.updatedAt ?? null };
}

export function listDemoPastRides(ctx: DemoCtx, cursor: PastRideCursor | null): PastRide[] {
  deny(signedInProblem(ctx.me));
  if (!managesAnyCategory(ctx.me, ctx.data)) throw new NotAllowedError(NOT_RIDE_MANAGER);
  const today = melbourneDate(ctx.now ?? new Date().toISOString());
  return ctx.data.rides
    .filter(r => lastDay(r) < today && repeatSourceProblem(ctx.me, r, ctx.data) === null)
    .filter(r => !cursor || Date.parse(r.startsAt) < Date.parse(cursor.startsAt) || (Date.parse(r.startsAt) === Date.parse(cursor.startsAt) && r.id < cursor.id))
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt) || b.id.localeCompare(a.id))
    .slice(0, 30)
    .map(({ id, title, startsAt, category, cancelledAt }) => ({ id, title, startsAt, category, cancelledAt }));
}

/** Owned by one mounted demo provider; no receipt is shared with another demo session. */
export function createRepeatRideDemo() {
  const receipts = new Map<string, { fingerprint: string; id: string }>();
  return (ctx: DemoCtx, attempt: RepeatRideAttempt): { data: ClubData; id: string } => {
    const source = demoRepeatSource(ctx, attempt.sourceId);
    deny(managerProblem(ctx.me!, [attempt.input.category], ctx.data));
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(attempt.requestId)) throw new NotAllowedError(REPEAT_REQUEST_INVALID);
    const key = `${ctx.me!.id}:${attempt.requestId.toLowerCase()}`;
    const fingerprint = repeatRideFingerprint(attempt);
    const receipt = receipts.get(key);
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) throw new NotAllowedError(REPEAT_REQUEST_USED);
      const saved = ctx.data.rides.find(r => r.id === receipt.id);
      deny(repeatSourceProblem(ctx.me, saved, ctx.data));
      return { data: ctx.data, id: receipt.id };
    }
    deny(repeatRideProblem(ctx.me, source, attempt.input, attempt.choices, ctx.data, ctx.now ?? new Date().toISOString()));
    const result = saveRide(ctx, attempt.input);
    let data = result.data;
    if (attempt.choices.routeId) data = setRideRoute({ ...ctx, data }, result.id, attempt.choices.routeId);
    if (attempt.choices.copyStops) data = saveRidePlan({ ...ctx, data }, result.id, repeatedStops(source.stops), null);
    receipts.set(key, { fingerprint, id: result.id });
    return { data, id: result.id };
  };
}
