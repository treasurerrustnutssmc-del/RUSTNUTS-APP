import { isApprovedMember, isFamily } from '../domain/access';
import { runsCharity } from '../domain/charity';
import {
  DESK_CHANGED, DESK_PAGE, DESK_RESTRICTED, PARTICIPATION_CHANGED, REUSED_REQUEST,
  type DeskHistory, type DeskRide, type DeskRecord, type ParticipationContext, type ParticipationDeclaration, type ParticipationDesk, type ParticipationEvent, type ParticipationEvidence,
} from '../domain/participationContract';
import { acknowledgementLabels, participationProblem, participationSections, TERMS_VERSION } from '../domain/rideParticipation';
import { endOfFirstDay } from '../domain/rides';
import { newClientRef } from '../domain/shopCart';
import type { Ride } from '../domain/types';
import { buildDemoData } from './demoData';

const publicRide = (r: Ride, ctx: ParticipationContext) => (r.source === 'feed' || r.website)
  && (isFamily(ctx.me) ? !!ctx.data.publicCharityRideIds?.includes(r.id) : !!ctx.data.charityRides?.find(c => c.rideId === r.id)?.website);
function available(ride: Ride, ctx: ParticipationContext, now: Date) {
  const call = ctx.data.rideCalls?.find(c => c.rideId === ride.id);
  return !ride.cancelledAt && (!call || call.state === 'on') && now.getTime() < endOfFirstDay(ride);
}

export function createParticipationDemo(instant: Date) {
  const fixture = { data: buildDemoData(instant), me: null };
  const publishedRides = new Map<string, Ride>();
  const versions = new Map<string, { event: ParticipationEvent; enabled: boolean }>();
  const rows: { request: string; input: ParticipationDeclaration; rideId: string; record: DeskRecord; evidence: ParticipationEvidence }[] = [];
  function publish(ride: Ride, warnings: string, enabled: boolean, ctx: ParticipationContext) {
    publishedRides.set(ride.id, ride);
    versions.set(ride.id, { enabled, event: { rideId: ride.id, title: ride.title, startsAt: ride.startsAt, location: ride.location,
      warnings, version: newClientRef(), termsVersion: TERMS_VERSION, guestsAllowed: publicRide(ride, ctx) } });
  }
  // This named synthetic event alone starts open. Live migrations insert no event configuration.
  const sample = fixture.data.rides.find(r => r.id === 'r-6');
  if (sample) publish(sample, '', true, fixture);
  function list(rideId?: string, ctx: ParticipationContext = fixture, now = instant): ParticipationEvent[] {
    return ctx.data.rides.flatMap(ride => {
      const entry = versions.get(ride.id);
      if ((rideId && ride.id !== rideId) || !entry?.enabled || !available(ride, ctx, now)
          || (!isFamily(ctx.me) && !ctx.data.charityRides?.some(c => c.rideId === ride.id))) return [];
      const event = entry.event;
      if (event.title !== ride.title || event.startsAt !== ride.startsAt || event.location !== ride.location) return [];
      const guestsAllowed = publicRide(ride, ctx);
      return guestsAllowed || (rideId && isApprovedMember(ctx.me)) ? [{ ...event, guestsAllowed }] : [];
    }).sort((a,b) => a.startsAt.localeCompare(b.startsAt));
  }
  function manager(rideId: string, ctx: ParticipationContext) {
    const ride = ctx.data.rides.find(r => r.id === rideId) ?? publishedRides.get(rideId);
    if (!ride || (!publishedRides.has(rideId) && !ctx.data.charityRides?.some(c => c.rideId === rideId)) || !runsCharity(ctx.me, ride, ctx.data)) throw new Error(DESK_RESTRICTED);
    return ride;
  }
  function desk(rideId: string, ctx: ParticipationContext, before?: number, now = instant): ParticipationDesk {
    const ride = manager(rideId, ctx);
    const current = versions.get(rideId);
    const matches = rows.filter(r => r.rideId === rideId && (!before || r.record.sequence < before)).map(r => r.record).reverse();
    return { ride: { rideId, title:ride.title, startsAt:ride.startsAt, mayOpen:available(ride,ctx,now) }, revision: current?.event.version ?? null, warnings: current?.event.warnings ?? '',
      event: list(rideId, ctx, now)[0] ?? null, records: matches.slice(0, DESK_PAGE), more: matches.length > DESK_PAGE };
  }
  function setForm(rideId: string, expected: string | null, enabled: boolean, warnings: string, ctx: ParticipationContext, now = instant, reviewedTerms: string = TERMS_VERSION) {
    const ride = manager(rideId, ctx);
    if ((versions.get(rideId)?.event.version ?? null) !== expected) throw new Error(DESK_CHANGED);
    if (enabled && reviewedTerms !== TERMS_VERSION) throw new Error('The wording has changed. Update the app and review the new form.');
    if (enabled && !available(ride, ctx, now)) throw new Error(PARTICIPATION_CHANGED);
    if (warnings.trim().length > 1200) throw new Error('Keep the ride instructions to 1,200 characters.');
    publish(ride, warnings.trim(), enabled, ctx);
  }
  function submit(rideId: string, version: string, request: string, d: ParticipationDeclaration, ctx = fixture as ParticipationContext, now = instant) {
    const previous = rows.find(r => r.request === request && r.rideId === rideId);
    const input = { ...d, acknowledgements: [...d.acknowledgements] };
    if (previous) {
      if (previous.record.version !== version || Object.keys(previous.input).length !== Object.keys(input).length || (Object.keys(input) as (keyof typeof input)[]).some(k =>
        JSON.stringify(input[k]) !== JSON.stringify(previous.input[k]))) throw new Error(REUSED_REQUEST);
      return { reference: previous.record.reference, acceptedAt: previous.record.acceptedAt };
    }
    const event = list(rideId, ctx, now)[0];
    if (!event || version !== event.version) throw new Error(PARTICIPATION_CHANGED);
    const problem = participationProblem(d);
    if (problem) throw new Error(problem);
    const receipt = { reference: newClientRef(), acceptedAt: now.toISOString() };
    const recent = rows.filter(row => row.rideId === rideId && Date.parse(row.record.acceptedAt) > now.getTime() - 86400000);
    if (recent.length >= 5000 || recent.filter(row => Date.parse(row.record.acceptedAt) > now.getTime() - 60000).length >= 120)
      throw new Error('Too many sign-ins just now. Try again later or speak to the ride desk.');
    rows.push({ request, rideId, input, evidence: { sections: participationSections(d.role, d.seat), acknowledgements: acknowledgementLabels(d.role) }, record: { ...input, ...receipt, requestId: request, sequence: rows.length+1, version, termsVersion: event.termsVersion,
      warnings: event.warnings, eventTitle: event.title, eventStart: event.startsAt, eventLocation: event.location } });
    return receipt;
  }
  function evidence(rideId: string, reference: string, ctx: ParticipationContext) {
    manager(rideId, ctx);
    const entry = rows.find(row => row.rideId === rideId && row.record.reference === reference);
    if (!entry) throw new Error('No declaration here with that reference.');
    return entry.evidence;
  }
  function receipt(rideId: string, version: string, request: string) {
    const entry = rows.find(row => row.rideId === rideId && row.record.version === version && row.request === request);
    return entry ? { reference: entry.record.reference, acceptedAt: entry.record.acceptedAt } : null;
  }
  function history(ctx: ParticipationContext, before?: DeskRide, now = instant): DeskHistory {
    if (!isApprovedMember(ctx.me)) return { rides: [], more: false };
    const history = [...publishedRides.values()].map(published => ctx.data.rides.find(r => r.id === published.id) ?? published)
      .filter(r => endOfFirstDay(r) <= now.getTime() && runsCharity(ctx.me, r, ctx.data)
        && (!before || r.startsAt < before.startsAt || (r.startsAt === before.startsAt && r.id < before.rideId)))
      .sort((a,b) => b.startsAt.localeCompare(a.startsAt) || b.id.localeCompare(a.id));
    return { rides: history.slice(0,15).map(r => ({rideId:r.id,title:r.title,startsAt:r.startsAt})), more:history.length > 15 };
  }
  return { list, desk, setForm, submit, evidence, receipt, history };
}
