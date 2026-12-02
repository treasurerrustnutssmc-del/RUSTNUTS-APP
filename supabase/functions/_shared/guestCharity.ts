/** Shared public contract for the website and browser/native guest journey. No attendee or member data. */
export interface PublicGuestEvent {
  rideId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  cause: string;
  about: string | null;
  closesOn: string | null;
  jobs: string[];
  places: number | null;
  placesLeft: number | null;
  bookingOpen: boolean;
  status: 'on' | 'cancelled' | 'postponed' | 'finished';
  declarationAvailable: boolean;
}

/** Already published by site-api as the club's public fallback; never a member's private contact. */
export const PUBLIC_CLUB_EMAIL = 'rustnutssmc@outlook.com';

/** An explicit allowlist at the public HTTP boundary, even if a future query gains private fields. */
export const publicGuestFields = (e: PublicGuestEvent): PublicGuestEvent => ({
  rideId: e.rideId, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, allDay: e.allDay,
  location: e.location, cause: e.cause, about: e.about, closesOn: e.closesOn, jobs: e.jobs,
  places: e.places, placesLeft: e.placesLeft, bookingOpen: e.bookingOpen, status: e.status,
  declarationAvailable: e.declarationAvailable,
});
