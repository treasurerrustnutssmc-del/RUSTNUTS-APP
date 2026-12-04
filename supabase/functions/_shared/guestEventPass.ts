import { publicGuestFields, type PublicGuestEvent } from './guestCharity.ts';
import { recognitionFields, type GuestRecognition } from './guestRecognition.ts';
import { guestRideBuddyExtension, type GuestRideBuddy } from './guestRideBuddy.ts';
export interface GuestPassReceipt { reference: string; rideId: string; expiresAt: string }
export interface GuestMeetup { id: string; hostName: string; place: string; departsAt: string; contactText: string; recognition?: GuestRecognition }
export interface GuestMeetupReview extends GuestMeetup { offerId: string; hostId: string; status: 'pending' | 'approved' | 'unavailable' }
export interface GuestPassState extends GuestPassReceipt {
  booking: { status: 'reserved' | 'removed'; riding: boolean; pillion: boolean; guests: number; partySize: number; job: string | null };
  eventStatus: PublicGuestEvent['status'] | 'unavailable'; event: PublicGuestEvent | null;
  meetups: GuestMeetup[];
  meetup: { id: string; status: 'joined' | 'unavailable'; displayName: string; people: number } | null;
  buddy?: GuestRideBuddy;
}
export const guestReceiptFields = (r: GuestPassReceipt): GuestPassReceipt => ({ reference: r.reference, rideId: r.rideId, expiresAt: r.expiresAt });
export const guestMeetupFields = (m: GuestMeetup): GuestMeetup => ({ id: m.id, hostName: m.hostName, place: m.place, departsAt: m.departsAt, contactText: m.contactText,
  ...(m.recognition ? { recognition: recognitionFields(m.recognition) } : {}) });
/** Keep the Edge response an explicit allowlist even if a future RPC gains internal columns. */
export function guestPassFields(s: GuestPassState, now = Date.now()): GuestPassState {
  const base: GuestPassState = { ...guestReceiptFields(s), booking: { status: s.booking.status, riding: s.booking.riding, pillion: s.booking.pillion,
    guests: s.booking.guests, partySize: s.booking.partySize, job: s.booking.job }, eventStatus: s.eventStatus,
    event: s.event ? publicGuestFields(s.event) : null, meetups: s.meetups.map(guestMeetupFields),
    meetup: s.meetup ? { id: s.meetup.id, status: s.meetup.status, displayName: s.meetup.displayName, people: s.meetup.people } : null };
  return { ...base, ...guestRideBuddyExtension(s.buddy, base, now) };
}
