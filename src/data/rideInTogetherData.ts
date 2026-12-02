import type { SupabaseClient } from '@supabase/supabase-js';
import { isApprovedMember } from '../domain/access';
import { rideInDetailsProblem, rideInOfferProblem, type RideInContext, type RideInOffer } from '../domain/rideInTogether';
import type { Database } from './database.types';
import { friendlyError } from './friendlyError';

interface Dependencies {
  client(): SupabaseClient<Database>;
  session(): Date;
  clock(): Date;
}

interface DemoOffer {
  rideId: string;
  offer: RideInOffer;
}

function visibleTo(offer: RideInOffer, me: string): boolean {
  return !offer.cancelledAt || offer.hostId === me || offer.guests.includes(me);
}

function memberId(ctx: RideInContext): string {
  if (!ctx.me) throw new Error('Sign in first.');
  if (!isApprovedMember(ctx.me)) throw new Error('Only approved members can do that.');
  if (!ctx.data.rides.some(r => r.id === ctx.ride.id)) throw new Error('No such ride.');
  return ctx.me.id;
}

function checkRpc(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === 'PGRST202') throw new Error('Ride in together isn’t available yet.');
  throw friendlyError(error);
}

export function createRideInData({ client, session, clock }: Dependencies) {
  // The session Date is stable across screens and demo personas. A new review login gets a new Date.
  const sessions = new WeakMap<Date, Map<string, DemoOffer>>();
  function demoRows(): Map<string, DemoOffer> {
    const key = session();
    let rows = sessions.get(key);
    if (!rows) {
      rows = new Map();
      sessions.set(key, rows);
    }
    return rows;
  }

  function demoOffer(rideId: string, id: string, me: string): RideInOffer {
    const row = demoRows().get(id.toLowerCase());
    if (!row || row.rideId !== rideId || !visibleTo(row.offer, me)) throw new Error('No such ride or ride-in.');
    return row.offer;
  }

  async function listRideIns(isDemo: boolean, ctx: RideInContext): Promise<RideInOffer[]> {
    const me = memberId(ctx);
    if (!isDemo) {
      const { data, error } = await client().rpc('list_ride_ins', { p_ride: ctx.ride.id });
      checkRpc(error);
      if (!data) throw new Error('Couldn’t read the meet-ups. Try again.');
      return data;
    }
    return [...demoRows().values()]
      .filter(({ rideId, offer }) => rideId === ctx.ride.id && visibleTo(offer, me))
      .map(({ offer }) => ({ ...offer, guests: offer.guests.filter(id => offer.hostId === me || id === me) }))
      .sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt) || a.id.localeCompare(b.id));
  }

  async function offerRideIn(isDemo: boolean, ctx: RideInContext, requestId: string, place: string, departsAt: string): Promise<string> {
    const me = memberId(ctx);
    if (!isDemo) {
      const { data, error } = await client().rpc('offer_ride_in', {
        p_ride: ctx.ride.id, p_request: requestId, p_place: place.trim(), p_departs_at: departsAt,
      });
      checkRpc(error);
      if (!data) throw new Error('Couldn’t confirm the meet-up. Try again.');
      return data;
    }
    const rows = demoRows();
    const id = requestId.toLowerCase();
    const existing = rows.get(id);
    const cleanPlace = place.trim();
    const now = clock();
    if (existing) {
      const { rideId, offer } = existing;
      const sameDeparture = Date.parse(offer.departsAt) === Date.parse(departsAt);
      if (rideId === ctx.ride.id && offer.hostId === me && offer.place === cleanPlace && sameDeparture) return offer.id;
      throw new Error('That offer request has already been used.');
    }
    const problem = rideInDetailsProblem(ctx, cleanPlace, departsAt, now);
    if (problem) throw new Error(problem);
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(requestId)) throw new Error('Couldn’t identify this request. Try again.');
    for (const { rideId, offer } of rows.values()) {
      if (rideId === ctx.ride.id && offer.hostId === me && !offer.cancelledAt && Date.parse(offer.departsAt) > now.getTime()) {
        throw new Error('You already have a ride-in for this ride.');
      }
    }
    rows.set(id, {
      rideId: ctx.ride.id,
      offer: { id, hostId: me, place: cleanPlace, departsAt: new Date(departsAt).toISOString(), cancelledAt: null, guests: [] },
    });
    return id;
  }

  async function setRideInJoined(isDemo: boolean, ctx: RideInContext, offerId: string, joined: boolean): Promise<void> {
    const me = memberId(ctx);
    if (!isDemo) {
      const { error } = await client().rpc('set_ride_in_joined', { p_ride: ctx.ride.id, p_offer: offerId, p_joined: joined });
      checkRpc(error);
      return;
    }
    const offer = demoOffer(ctx.ride.id, offerId, me);
    if (joined === offer.guests.includes(me)) return;
    if (joined) {
      if (offer.hostId === me) throw new Error('You host this ride-in.');
      const problem = rideInOfferProblem(ctx, offer, clock());
      if (problem) throw new Error(problem);
      offer.guests.push(me);
      offer.guests.sort();
    } else {
      offer.guests = offer.guests.filter(id => id !== me);
    }
  }

  async function cancelRideIn(isDemo: boolean, ctx: RideInContext, offerId: string): Promise<void> {
    const me = memberId(ctx);
    if (!isDemo) {
      const { error } = await client().rpc('cancel_ride_in', { p_ride: ctx.ride.id, p_offer: offerId });
      checkRpc(error);
      return;
    }
    const offer = demoOffer(ctx.ride.id, offerId, me);
    if (offer.hostId !== me) throw new Error('Only the host can call off this ride-in.');
    offer.cancelledAt ??= clock().toISOString();
  }

  return { listRideIns, offerRideIn, setRideInJoined, cancelRideIn };
}
