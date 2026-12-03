import type { GuestMeetup, GuestPassState } from './guestEventPass.ts';
import { recognitionFields, type GuestRecognition, type RecognitionPhoto } from './guestRecognition.ts';

type CurrentSelection = { selection: string; publication: string };
type ActiveRequest = CurrentSelection & { request: string };
export type GuestRideBuddyActiveStatus = 'requested' | 'offered' | 'confirmed';

export type GuestRideBuddy =
  | (CurrentSelection & { status?: never })
  | (ActiveRequest & { status: 'requested' | 'offered' })
  | (ActiveRequest & { status: 'confirmed'; recognition?: string })
  | ({ status: 'ended' } & (CurrentSelection | { selection?: never; publication?: never }));

export interface GuestRideBuddyReview {
  request: string;
  publication: string;
  status: GuestRideBuddyActiveStatus;
  displayName: string;
  people: number;
  recognition?: string;
}

type BuddyPass = Pick<GuestPassState, 'rideId' | 'expiresAt' | 'booking' | 'event' | 'eventStatus' | 'meetup' | 'meetups'>;
type BuddyDetails = Pick<GuestMeetup, 'hostName' | 'place' | 'departsAt' | 'recognition'>;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGuestRideBuddyId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
/** Use the same canonical spelling as PostgreSQL UUIDs for buddy references. */
export const guestRideBuddyId = (value: unknown): string | undefined => isGuestRideBuddyId(value) ? value.toLowerCase() : undefined;

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function selectedCard(pass: BuddyPass, publication: string, now: number): GuestMeetup | undefined {
  if (pass.meetup?.status !== 'joined' || guestRideBuddyId(pass.meetup.id) !== publication ||
    !Array.isArray(pass.meetups)) return undefined;
  const cards = pass.meetups.filter(card => guestRideBuddyId(card?.id) === publication);
  const card = cards[0];
  return cards.length === 1 && typeof card.hostName === 'string' && typeof card.place === 'string' &&
    typeof card.departsAt === 'string' && Date.parse(card.departsAt) > now ? card : undefined;
}

function validPhoto(photo: RecognitionPhoto | undefined): photo is RecognitionPhoto {
  return isGuestRideBuddyId(photo?.id) && [photo.width, photo.height].every(value => Number.isInteger(value) && value >= 1 && value <= 2048);
}

function exactRecognition(card: GuestMeetup, id: string | undefined): GuestRecognition | undefined {
  const recognition = card.recognition;
  if (!id || !recognition || guestRideBuddyId(recognition.id) !== id || typeof recognition.description !== 'string') return undefined;
  const length = [...recognition.description.trim()].length;
  return length >= 1 && length <= 120 && validPhoto(recognition.portrait) && validPhoto(recognition.bike) &&
    guestRideBuddyId(recognition.portrait.id) !== guestRideBuddyId(recognition.bike.id) ? recognition : undefined;
}

/** Optional input is untrusted. The base pass is already authorized and its other fields remain independent. */
export function readGuestRideBuddy(value: unknown, pass: BuddyPass, now = Date.now()): GuestRideBuddy | undefined {
  if (pass.booking?.status !== 'reserved' || pass.eventStatus !== 'on' || pass.event?.status !== 'on' ||
    pass.event.rideId !== pass.rideId || !(Date.parse(pass.expiresAt) > now) ||
    !value || typeof value !== 'object') return undefined;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return undefined;
  const input = value as Record<string, unknown>;
  const { status } = input;
  if (status === 'ended' && hasExactKeys(input, ['status'])) return { status };
  const selection = guestRideBuddyId(input.selection);
  const publication = guestRideBuddyId(input.publication);
  if (!selection || !publication) return undefined;
  const card = selectedCard(pass, publication, now);
  if (!card) return undefined;
  const scope = { selection, publication };
  const keys = ['selection', 'publication'];
  if (status === undefined && hasExactKeys(input, keys)) return scope;
  if (status === 'ended' && hasExactKeys(input, [...keys, 'status'])) return { ...scope, status };
  const request = guestRideBuddyId(input.request);
  if (!request) return undefined;
  const activeKeys = [...keys, 'request', 'status'];
  if ((status === 'requested' || status === 'offered') && hasExactKeys(input, activeKeys)) return { ...scope, request, status };
  if (status !== 'confirmed') return undefined;
  if (hasExactKeys(input, activeKeys)) return { ...scope, request, status };
  const recognition = guestRideBuddyId(input.recognition);
  if (hasExactKeys(input, [...activeKeys, 'recognition']) && recognition && exactRecognition(card, recognition)) {
    return { ...scope, request, status, recognition };
  }
  return undefined;
}

/** A confirmed introduction borrows only the approved fields from its exact authorized parent card. */
export function guestRideBuddyDetails(value: unknown, pass: BuddyPass, now = Date.now()): BuddyDetails | undefined {
  const buddy = readGuestRideBuddy(value, pass, now);
  if (buddy?.status !== 'confirmed') return undefined;
  const card = selectedCard(pass, buddy.publication, now);
  if (!card) return undefined;
  const { hostName, place, departsAt } = card;
  const recognition = exactRecognition(card, buddy.recognition);
  if (!recognition) return { hostName, place, departsAt };
  return { hostName, place, departsAt, recognition: recognitionFields({
    ...recognition, id: recognition.id.toLowerCase(),
    portrait: { ...recognition.portrait, id: recognition.portrait.id.toLowerCase() },
    bike: { ...recognition.bike, id: recognition.bike.id.toLowerCase() },
  }) };
}

