import { addDays } from '../domain/dates';
import { lastDay } from '../domain/rides';
import { cleanIncident, incidentDuty, incidentProblem, INCIDENT_DENIED, INCIDENT_RETRY_CHANGED,
  type EarlierIncidentPage, type IncidentClub, type IncidentContext, type IncidentInput, type IncidentRecord } from '../domain/rideIncidents';

type DemoEntry = { rideId: string; principal: string | null; requestId: string; input: IncidentInput; record: IncidentRecord };

export function makeDemoIncidents() {
  const entries: DemoEntry[] = [];
  function duty({ me, ride, data, today }: IncidentContext) {
    const result = incidentDuty(me, ride, data, today);
    if (!result.authority) throw new Error(INCIDENT_DENIED);
    return { authority: result.authority, principal: result.principal };
  }
  return {
    earlier(club: IncidentClub, until: string | null, picked?: string): EarlierIncidentPage {
      const end = until && until < club.today ? until : addDays(club.today, -1);
      const start = addDays(end, -29);
      const result: EarlierIncidentPage = { rides: [], earlier: null };
      for (const ride of club.data.rides) {
        const day = lastDay(ride);
        if (day > end || (picked && ride.id !== picked)) continue;
        const { authority } = incidentDuty(club.me, ride, club.data, club.today);
        if (!authority) continue;
        if (picked || day >= start) {
          result.rides.push({ id: ride.id, title: ride.title, startsAt: ride.startsAt, authority });
        } else if (!result.earlier || result.earlier < day) result.earlier = day;
      }
      result.rides.sort((a,b) => b.startsAt.localeCompare(a.startsAt) || a.id.localeCompare(b.id));
      return result;
    },
    list(ctx: IncidentContext): IncidentRecord[] {
      const { authority, principal } = duty(ctx);
      return entries.filter(e => e.rideId === ctx.ride.id && (e.record.recordedBy === ctx.me.id
        || (authority === 'captain' && principal !== null && e.principal === principal))).map(e => ({ ...e.record })).reverse();
    },
    save(ctx: IncidentContext, requestId: string, raw: IncidentInput): string {
      const { authority, principal } = duty(ctx);
      const input = cleanIncident(raw);
      const error = incidentProblem(input, authority, ctx.today);
      if (error) throw new Error(error);
      const previous = entries.find(e => e.requestId === requestId && e.record.recordedBy === ctx.me.id);
      if (previous) {
        if (previous.rideId !== ctx.ride.id || JSON.stringify(previous.input) !== JSON.stringify(input)) throw new Error(INCIDENT_RETRY_CHANGED);
        return previous.record.id;
      }
      const record = { ...input, id: requestId, recordedBy: ctx.me.id, recordedAt: new Date().toISOString() };
      entries.push({ requestId, rideId: ctx.ride.id, principal: authority === 'captain' ? principal : null, input, record });
      return record.id;
    },
  };
}
