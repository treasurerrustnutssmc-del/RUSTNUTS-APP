import type { GuestPassReceipt, GuestPassState } from '../domain/guestEventPass';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { GUEST_PASS_ERRORS } from '../../supabase/functions/_shared/guestPassEndpoint';
import type { GuestPassCredential, GuestPassProof } from './guestPassCredentials';
import { readAdmissionContextResult, readCharityWaitReceipt, readDecision, readGuestWaitState,
  type CharityWaitIntent, type CharityWaitMode, type CharityWaitVersion } from '../domain/charityPlaceWait';
import type { RecognitionLink } from '../domain/guestHostRecognition';
const CHECK_FAILED = 'Couldn’t check your event pass. Keep this session open and try again.';
/** Only a recognized rejection from the private endpoint establishes a definite no-write. */
export class GuestPassRefusal extends Error {}
export function createGuestEventPassApi(base: string, request: typeof fetch = fetch) {
  async function post(path: string, credential: GuestPassProof, extra: object = {}) {
    let response: Response;
    let result: { ok?: boolean; error?: string; receipt?: GuestPassReceipt; state?: GuestPassState | null;
      context?: unknown; decision?: unknown; photo?: RecognitionLink };
    try {
      response = await request(base + '/functions/v1/site-api/guest-pass/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ ride: credential.rideId, token: credential.token, ...extra }),
      });
      result = await response.json();
    } catch { throw new Error(CHECK_FAILED); }
    if (!response.ok || result?.ok !== true) {
      if ((response.status === 400 || response.status === 429) && result?.error && GUEST_PASS_ERRORS.includes(result.error))
        throw new GuestPassRefusal(result.error);
      throw new Error(CHECK_FAILED);
    }
    return result;
  }
  async function field(path: string, key: 'context' | 'receipt' | 'decision' | 'state', proof: GuestPassProof, extra?: object): Promise<unknown> {
    const result = await post(path, proof, extra);
    if (Object.keys(result).length !== 2 || !Object.prototype.hasOwnProperty.call(result, key)) throw new Error(CHECK_FAILED);
    return result[key];
  }
  function checked<T>(value: T | undefined): T {
    if (value === undefined) throw new Error(CHECK_FAILED);
    return value;
  }
  return {
    context: async (c: GuestPassProof, mode: CharityWaitMode) => checked(readAdmissionContextResult({
      context: await field('wait-context', 'context', c, { mode }),
    }, mode)),
    wait: async (c: GuestPassProof, request: string, intent: CharityWaitIntent<'guest'>) =>
      checked(readCharityWaitReceipt(await field('wait', 'receipt', c, { request, intent }), c.rideId)),
    withdrawWait: async (c: GuestPassProof, request: string, version: CharityWaitVersion, operation: string) =>
      checked(readDecision(await field('wait-withdraw', 'decision', c, { request, version, operation }),
        { requestId: request, operationId: operation, kind: 'withdraw' })),
    stateV2: async (c: GuestPassProof) => checked(readGuestWaitState(await field('state-v2', 'state', c), c.rideId)),
    buddyRequest: async (credential: GuestPassProof, intent: { publication: string; selection: string; request: string; consent: true }): Promise<void> => {
      await post('buddy-request', credential, { publication: intent.publication, selection: intent.selection, request: intent.request, consent: intent.consent });
    },
    buddyCancel: async (credential: GuestPassProof, request: string): Promise<void> => {
      await post('buddy-cancel', credential, { request });
    },
    buddyPhoto: async (credential: GuestPassProof, request: string, publication: string, recognition: string, media: string): Promise<RecognitionLink> => {
      const result = await post('buddy-photo', credential, { request, publication, recognition, media });
      if (!result.photo) throw new Error('These guest photos are unavailable. Refresh and try again.');
      return result.photo;
    },
    photo: async (credential: GuestPassProof, publication: string, recognition: string, media: string): Promise<RecognitionLink> => {
      const result = await post('photo', credential, { publication, recognition, media });
      if (!result.photo) throw new Error('These guest photos are unavailable. Refresh and try again.');
      return result.photo;
    },
    book: async (credential: GuestPassCredential, signup: WebsiteSignupInput): Promise<GuestPassReceipt> => {
      const result = await post('book', credential, { request: credential.requestId, signup });
      if (!result.receipt || result.receipt.rideId !== credential.rideId) throw new Error('Couldn’t confirm your booking. Check your event pass before retrying.');
      return result.receipt;
    },
    state: async (credential: GuestPassProof): Promise<GuestPassState | null> => (await post('state', credential)).state ?? null,
    join: async (credential: GuestPassProof, publication: string, joined: boolean, displayName: string, people: number): Promise<void> => {
      await post('meetup', credential, { publication, joined, displayName, people });
    },
  };
}
