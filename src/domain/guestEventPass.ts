import { isApprovedMember } from './access';
import { runsCharity } from './charity';
import { publicGuestEvents } from './guestCharity';
import { answersClose, endOfFirstDay } from './rides';
import type { RideInOffer } from './rideInTogether';
import type { ClubData, Member, Ride } from './types';
export type { GuestPassReceipt, GuestPassState, GuestMeetup, GuestMeetupReview } from '../../supabase/functions/_shared/guestEventPass';
export interface GuestMeetupPublication { id: string; rideId: string; offerId: string; hostId: string; hostName: string; place: string;
  departsAt: string; contactText: string; approved: boolean; withdrawn: boolean }
export function guestPassExpiresAt(ride: Ride, now: string): string | null {
  const expiry = (ride.endsAt ? Date.parse(ride.endsAt) : endOfFirstDay(ride)) + 7 * 86_400_000;
  return Number.isFinite(expiry) && expiry > Date.parse(now) ? new Date(expiry).toISOString() : null;
}
export function guestMeetupCurrent(p: GuestMeetupPublication, offer: RideInOffer | undefined, data: ClubData, now: string): boolean {
  const ride = data.rides.find(r => r.id === p.rideId);
  return !!ride && !p.withdrawn && !!offer && offer.id === p.offerId && offer.hostId === p.hostId &&
    isApprovedMember(data.members.find(m => m.id === p.hostId) ?? null) && !offer.cancelledAt &&
    offer.place === p.place && Date.parse(offer.departsAt) === Date.parse(p.departsAt) &&
    Date.parse(offer.departsAt) > Date.parse(now) && Date.parse(offer.departsAt) < answersClose(ride) &&
    publicGuestEvents(data, now, new Set(), p.rideId)[0]?.status === 'on';
}
export function guestMeetupJoinProblem(open: boolean, party: number, name: string, people: number): string | null {
  if (!open) return 'That guest meet-up is unavailable.';
  if (!Number.isInteger(people) || people < 1 || people > party) return 'Choose a party size within this booking.';
  if ([...name.trim()].length < 1 || [...name.trim()].length > 80) return 'Enter a name of 1 to 80 characters for the host.';
  return null;
}

export function guestMeetupManagerProblem(action: 'propose' | 'approve' | 'withdraw' | 'attendees' | 'revoke', me: Member | null,
  ride: Ride, data: ClubData, p: GuestMeetupPublication, offer: RideInOffer | undefined, now: string): string | null {
  const manager = runsCharity(me, ride, data);
  if (action === 'attendees') return isApprovedMember(me) && (manager || (p.hostId === me.id && offer?.hostId === me.id))
    ? null : 'Only the host or charity organisers can see these guests.';
  if (!isApprovedMember(me)) return 'Only approved members can do that.';
  if (action === 'revoke') return manager ? null : 'Only the charity organisers can revoke event passes.';
  if (action === 'withdraw') return manager || p.hostId === me.id ? null : 'Only the host or charity organisers can withdraw this meet-up.';
  if (action === 'propose' && offer?.hostId !== me.id) return 'Only the current host can offer this meet-up to guests.';
  if (action === 'approve' && !manager) return 'Only the charity organisers can approve guest meet-ups.';
  return guestMeetupCurrent(p, offer, data, now) ? null : 'That guest meet-up is unavailable.';
}
