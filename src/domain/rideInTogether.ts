import { isApprovedMember } from './access';
import { activeCall } from './rideCalls';
import { answersClose } from './rides';
import type { ClubData, Member, Ride } from './types';

export interface RideInContext {
  me: Member | null;
  ride: Ride;
  data: ClubData;
}

export interface RideInOffer {
  id: string;
  hostId: string;
  place: string;
  departsAt: string;
  cancelledAt: string | null;
  /** The host sees the guest list. Other viewers receive only their own attendance. */
  guests: string[];
}

export const MAX_RIDE_IN_PLACE = 160;

function rideCutoff(ctx: RideInContext): number | string {
  if (!ctx.me) return 'Sign in first.';
  if (!isApprovedMember(ctx.me)) return 'Only approved members can do that.';
  // A screen can still hold the old Ride while the calendar updates or removes it.
  const ride = ctx.data.rides.find(r => r.id === ctx.ride.id);
  if (!ride) return 'No such ride.';
  if (ride.cancelledAt || activeCall(ride.id, ctx.data)) return 'This ride is called off or postponed.';
  return answersClose(ride);
}

export function rideInOpen(ctx: RideInContext, now: Date): boolean {
  const close = rideCutoff(ctx);
  return typeof close === 'number' && now.getTime() < close;
}

function departureProblem(ctx: RideInContext, departsAt: string, now: Date): string | null {
  const close = rideCutoff(ctx);
  if (typeof close === 'string') return close;
  const departure = Date.parse(departsAt);
  if (!Number.isFinite(departure)) return 'Enter a departure date and time.';
  if (departure <= now.getTime()) return 'This ride-in has already departed.';
  if (departure >= close) return 'Leave before the ride starts or its first day ends.';
  return null;
}

export function rideInOfferProblem(ctx: RideInContext, offer: RideInOffer, now: Date): string | null {
  if (offer.cancelledAt) return 'This ride-in has been called off.';
  return departureProblem(ctx, offer.departsAt, now);
}

export function rideInOfferOpen(ctx: RideInContext, offer: RideInOffer, now: Date): boolean {
  return rideInOfferProblem(ctx, offer, now) === null;
}

export function rideInDetailsProblem(ctx: RideInContext, place: string, departsAt: string, now: Date): string | null {
  const length = [...place.trim()].length;
  if (!length || length > MAX_RIDE_IN_PLACE) return 'Enter a public meeting place of 1 to 160 characters.';
  return departureProblem(ctx, departsAt, now);
}
