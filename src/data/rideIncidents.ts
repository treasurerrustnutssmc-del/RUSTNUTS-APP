import { INCIDENT_DENIED, type IncidentClub, type IncidentScreenContext, type IncidentInput } from '../domain/rideIncidents';
import { demoSession } from './reviewMode';
import { makeDemoIncidents } from './rideIncidentsDemo';
import { earlierLiveIncidents, listLiveRideIncidents, saveLiveRideIncident } from './rideIncidentsLive';

const demos = new WeakMap<Date, ReturnType<typeof makeDemoIncidents>>();
function demoStore() {
  const session = demoSession.now();
  let store = demos.get(session);
  if (!store) { store = makeDemoIncidents(); demos.set(session, store); }
  return store;
}

function demoContext(ctx: IncidentScreenContext) {
  const ride = ctx.data.rides.find(r => r.id === ctx.ride.id);
  if (!ride) throw new Error(INCIDENT_DENIED);
  return { ...ctx, ride };
}
export async function earlierIncidentRides(isDemo: boolean, ctx: IncidentClub, until: string | null, picked?: string) {
  return isDemo ? demoStore().earlier(ctx, until, picked) : earlierLiveIncidents(until, picked);
}
export async function listRideIncidents(isDemo: boolean, ctx: IncidentScreenContext) {
  return isDemo ? demoStore().list(demoContext(ctx)) : listLiveRideIncidents(ctx.ride.id);
}
export async function saveRideIncident(isDemo: boolean, ctx: IncidentScreenContext, requestId: string, input: IncidentInput) {
  return isDemo ? demoStore().save(demoContext(ctx), requestId, input) : saveLiveRideIncident(ctx.ride.id, requestId, input);
}
