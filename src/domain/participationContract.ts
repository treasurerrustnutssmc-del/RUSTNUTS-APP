import type { ClubData, Member } from './types';

export type ParticipationRole = 'adult_rider' | 'adult_pillion' | 'guardian';
export type AgeBand = 'under_8' | '8_to_17' | 'adult';
export interface ParticipationDeclaration {
  role: ParticipationRole;
  ageBand: AgeBand;
  seat: 'pillion' | 'sidecar' | null;
  participantName: string;
  signerName: string;
  guardianRelationship: string;
  contact: string;
  bikeRegistration?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  acknowledgements: string[];
}
export interface ParticipationEvent {
  rideId: string;
  title: string;
  startsAt: string;
  location: string | null;
  version: string;
  termsVersion: string;
  warnings: string;
  guestsAllowed: boolean;
}
export interface ParticipationEvidence {
  sections: { heading: string; text: string }[];
  acknowledgements: { key: string; label: string }[];
}
export interface ParticipationReceipt {
  reference: string;
  acceptedAt: string;
}
export interface DeskRecord extends ParticipationDeclaration, ParticipationReceipt {
  sequence: number;
  requestId: string;
  version: string;
  termsVersion: string;
  warnings: string;
  eventTitle: string;
  eventStart: string;
  eventLocation: string | null;
}
export type DeskRide = Pick<ParticipationEvent, 'rideId' | 'title' | 'startsAt'>;
export interface DeskHistory { rides: DeskRide[]; more: boolean }
export interface ParticipationDesk {
  ride: DeskRide & { mayOpen: boolean };
  revision: string | null;
  warnings: string;
  event: ParticipationEvent | null;
  records: DeskRecord[];
  more: boolean;
}
export interface ParticipationContext {
  data: ClubData;
  me: Member | null;
}
export const PARTICIPATION_CHANGED = 'This sign-in form has changed or closed. Open the current form and review it again.';
export const DESK_RESTRICTED = 'Only the people running sign-ups for this ride can open its registration desk.';
export const DESK_CHANGED = 'The desk changed on another device. Refresh before changing the form.';
export const REUSED_REQUEST = 'That sign-in reference was already used with different details. Start a new form.';
export const DESK_PAGE = 25;
