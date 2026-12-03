import { isApprovedMember } from './access';
import { charityFor, mySignup, placesLeft, RIDE_FULL, SIGNUPS_CLOSED, signupProblem, type SignupInput } from './charity';
import type { ClubData, Member, Ride, WebsiteSignup } from './types';
import { NOT_ON_WEBSITE, websiteOnBikes, websiteSignupProblem, type WebsiteSignupInput } from './websiteSignups';
import {
  CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, type BookedParty, type CharityWaitAudience,
  type CharityWaitDecision, type CharityWaitMode, type CharityWaitUpgrade,
} from '../../supabase/functions/_shared/charityPlaceWait';

export * from '../../supabase/functions/_shared/charityPlaceWait';

type BikeParty = Pick<BookedParty, 'riding' | 'pillion' | 'guests'>;
export const bikePlaces = (party: BikeParty): number => websiteOnBikes(party);

export function helperOnly(signup: BookedParty | null | undefined): boolean {
  return !!signup && !!signup.job?.trim() && signup.riding === false && signup.pillion === false && signup.guests === 0;
}

/** Apply the admitted upgrade to its already verified canonical helper row. */
export function applyHelperUpgrade<T extends BookedParty>(signup: T, party: CharityWaitUpgrade): Omit<T, keyof CharityWaitUpgrade> & CharityWaitUpgrade {
  return { ...signup, riding: party.riding, pillion: party.pillion, guests: party.guests };
}

type WaitProposal<Signup> = { mode: 'new'; party: Signup } | { mode: 'helper'; party: CharityWaitUpgrade };
export type CharityWaitAdmission = { ride: Ride | undefined; data: ClubData; now: string; today: string } & (
  ({ audience: 'member'; member: Member | null } & WaitProposal<SignupInput>) |
  ({ audience: 'guest'; booking: WebsiteSignup | null } & WaitProposal<WebsiteSignupInput>)
);

/** Advisory parity for an already proven actor or guest booking. The source checks grants, context and replay. */
export function waitAdmissionProblem(options: CharityWaitAdmission): string | null {
  const { ride, data, now, today, party } = options;
  if (options.audience === 'member' && !isApprovedMember(options.member)) return CHARITY_WAIT_UNAVAILABLE;
  if (!ride) return options.audience === 'guest' ? NOT_ON_WEBSITE : 'No such ride.';
  if (data.rideCalls?.some(call => call.rideId === ride.id && call.state !== 'on')) {
    return options.audience === 'guest' ? NOT_ON_WEBSITE : SIGNUPS_CLOSED;
  }
  let problem: string | null;
  if (options.audience === 'member') {
    const signup = mySignup(ride.id, options.member!.id, data);
    if (options.mode === 'helper') {
      if (!signup || !helperOnly(signup) || options.party.riding !== true) return CHARITY_WAIT_UNAVAILABLE;
      problem = signupProblem(options.member, ride, applyHelperUpgrade(signup, options.party), data, now, today);
    } else {
      if (signup) return CHARITY_WAIT_UNAVAILABLE;
      problem = signupProblem(options.member, ride, options.party, data, now, today);
    }
  } else {
    if (!(ride.source === 'feed' || ride.website === true)) return NOT_ON_WEBSITE;
    const charity = charityFor(ride.id, data);
    if (options.mode === 'helper') {
      const signup = options.booking;
      if (signup?.rideId !== ride.id || !helperOnly(signup) || options.party.riding !== true) return CHARITY_WAIT_UNAVAILABLE;
      problem = websiteSignupProblem(ride, charity, applyHelperUpgrade(signup, options.party), data, now, today);
    } else {
      if (options.booking) return CHARITY_WAIT_UNAVAILABLE;
      problem = websiteSignupProblem(ride, charity, options.party, data, now, today);
    }
  }
  if (problem && problem !== RIDE_FULL) return problem;
  const left = placesLeft(ride.id, data);
  if (left === null || bikePlaces(party) <= left) return CHARITY_WAIT_FITS;
  // Helper mode has a verified zero-place baseline and new mode has no active booking.
  return null;
}

export type CharityPlaceContextEvidence = {
  audience: CharityWaitAudience; mode: CharityWaitMode; ride: string; principal: string;
  event: string; publication: string | null; eligibility: string | null;
  signupSlot: string | null; helperPass: string | null; demo?: boolean;
};

/** The caller hashes the UTF-8 encoding in its runtime. Demo source keys keep their exact spelling. */
export function encodeCharityPlaceContext(evidence: CharityPlaceContextEvidence): string {
  const { audience, mode, ride, principal, event, publication, eligibility, signupSlot, helperPass, demo } = evidence;
  const atoms = [ride, principal, event, publication, eligibility, signupSlot, helperPass];
  return ['charity-place-context-v1', audience, mode, ...atoms.map(atom => atom === null ? '-' : demo ? atom : atom.toLowerCase())].join('\n');
}

export type CharityWaitRead<View> = { status: 'ready'; view: View } | { status: 'unavailable' | 'failed' | 'superseded' };
export type CharityWaitPendingView = { handle: string; kind: 'join' | 'withdraw' | 'promote'; phase: 'sending' | 'unknown' | 'check-current' };
export type CharityWaitOutcome = 'joined' | CharityWaitDecision['outcome'];
export type CharityWaitActionResult<View> =
  | { status: 'checked'; outcome: CharityWaitOutcome; current: View; storageWarning?: string }
  | { status: 'receiptOnly'; outcome: CharityWaitOutcome; reason: 'unavailable' | 'failed' }
  | { status: 'unknown' }
  | { status: 'refused'; message: string }
  | { status: 'superseded' };

export function readCharityWaitPendingView(value: unknown, audience: CharityWaitAudience = 'member'): CharityWaitPendingView | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3) return undefined;
  if (!Object.prototype.hasOwnProperty.call(value, 'handle') || !Object.prototype.hasOwnProperty.call(value, 'kind') ||
    !Object.prototype.hasOwnProperty.call(value, 'phase')) return undefined;
  const { handle, kind, phase } = value as Record<string, unknown>;
  if (typeof handle !== 'string' || !handle.trim() ||
    (kind !== 'join' && kind !== 'withdraw' && (kind !== 'promote' || audience === 'guest')) ||
    (phase !== 'sending' && phase !== 'unknown' && phase !== 'check-current')) return undefined;
  return { handle, kind, phase };
}
