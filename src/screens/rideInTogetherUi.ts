import { melbourneInstant } from '../domain/business';
import { parseAuDate } from '../domain/dates';
import { readRideTime } from '../domain/newRide';
import type { RideInOffer } from '../domain/rideInTogether';
import { newClientRef } from '../domain/shopCart';

export interface RideInPost {
  requestId: string;
  place: string;
  departsAt: string;
}

export type RideInChange = { kind: 'join' | 'leave' | 'cancel'; offerId: string };
export type RideInFailure = { change: RideInChange; error: Error };

/** A missed reply can coincide with a confirmed change, or a host calling off the meet-up. */
export function rideInChangeMessage(failure: RideInFailure | null, offers: RideInOffer[], memberId: string): string | null {
  if (!failure) return null;
  const offer = offers.find(o => o.id === failure.change.offerId);
  if (!offer) return 'This meet-up is no longer available.';
  const kind = failure.change.kind;
  const confirmed = kind === 'cancel' ? !!offer.cancelledAt : offer.guests.includes(memberId) === (kind === 'join');
  return confirmed ? null : failure.error.message;
}

/** The same details reuse the previous request if the phone missed its reply. */
export function prepareRideInPost(placeText: string, dateText: string, timeText: string, previous: RideInPost | null): RideInPost | string {
  const date = parseAuDate(dateText.trim());
  if (!date) return 'Enter the departure date as DD/MM/YYYY.';
  const time = readRideTime(timeText);
  if (!time) return 'Enter a 24-hour departure time, like 07:45.';
  const departsAt = melbourneInstant(date, time);
  if (!departsAt) return 'Melbourne skips that time when the clocks change. Pick another departure time.';
  const place = placeText.trim();
  if (previous?.place === place && previous.departsAt === departsAt) return previous;
  return { requestId: newClientRef(), place, departsAt };
}
