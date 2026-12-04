import type { PublicGuestEvent } from '../../supabase/functions/_shared/guestCharity';
import { placesLeft, RIDE_FULL, SIGNUPS_CLOSED, signupsClosed } from './charity';
import { lastDay, melbourneDate, melbourneDateShown, melbourneTime } from './rides';
import type { ClubData } from './types';
import { websiteFormProblem, websiteOnBikes, type WebsiteSignupInput } from './websiteSignups';
export type { PublicGuestEvent } from '../../supabase/functions/_shared/guestCharity';
export { PUBLIC_CLUB_EMAIL } from '../../supabase/functions/_shared/guestCharity';

/** Mirrors guest_charity_events. Guest welcome and membership never substitute for publication. */
export function publicGuestEvents(data: ClubData, now: string, declarations: ReadonlySet<string>, rideId?: string): PublicGuestEvent[] {
  const today = melbourneDate(now);
  const yearAhead = new Date(now);
  yearAhead.setUTCFullYear(yearAhead.getUTCFullYear() + 1);
  return data.rides.flatMap((ride): PublicGuestEvent[] => {
    const charity = data.charityRides?.find(c => c.rideId === ride.id);
    if (!charity?.website || !(ride.source === 'feed' || ride.website === true) || (rideId && ride.id !== rideId)) return [];
    if (!rideId && (Date.parse(ride.startsAt) >= yearAhead.getTime() ||
      (Date.parse(ride.startsAt) < Date.parse(now) - 86_400_000 && Date.parse(ride.endsAt ?? ride.startsAt) < Date.parse(now)))) return [];
    const call = data.rideCalls?.find(c => c.rideId === ride.id);
    const status = ride.cancelledAt || call?.state === 'off' ? 'cancelled' : call?.state === 'postponed' ? 'postponed'
      : lastDay(ride) < today ? 'finished' : 'on';
    return [{
      rideId: ride.id, title: ride.title, startsAt: ride.startsAt, endsAt: ride.endsAt, allDay: ride.allDay,
      location: ride.location, cause: charity.cause, about: charity.about, closesOn: charity.closesOn,
      jobs: [...charity.jobs], places: charity.places, placesLeft: placesLeft(ride.id, data), status,
      bookingOpen: status === 'on' && !signupsClosed(ride, charity, now, today),
      declarationAvailable: status === 'on' && declarations.has(ride.id),
    }];
  }).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.rideId.localeCompare(b.rideId));
}

export function guestBookingProblem(event: PublicGuestEvent, input: WebsiteSignupInput): string | null {
  if (!event.bookingOpen || event.status !== 'on') return SIGNUPS_CLOSED;
  const problem = websiteFormProblem(input, event.jobs);
  if (problem) return problem;
  return event.placesLeft !== null && websiteOnBikes(input) > event.placesLeft ? RIDE_FULL : null;
}

export function guestEventWhen(event: Pick<PublicGuestEvent, 'startsAt' | 'allDay'> & Partial<Pick<PublicGuestEvent, 'endsAt'>>): string {
  const start = melbourneDateShown(event.startsAt);
  const end = event.endsAt ? new Date(Date.parse(event.endsAt) - (event.allDay ? 1 : 0)).toISOString() : null;
  const endDate = end ? melbourneDateShown(end) : null;
  if (event.allDay) return `${start}${endDate && endDate !== start ? ' – ' + endDate : ''} · All day`;
  return `${start} · ${melbourneTime(event.startsAt)}${end ? ' – ' + (endDate !== start ? endDate + ' · ' : '') + melbourneTime(end) : ''} (Melbourne time)`;
}
