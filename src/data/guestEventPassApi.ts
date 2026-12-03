import type { GuestPassReceipt, GuestPassState } from '../domain/guestEventPass';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { GUEST_PASS_ERRORS } from '../../supabase/functions/_shared/guestPassEndpoint';
import type { GuestPassCredential } from './guestPassCredentials';
import type { RecognitionLink } from '../domain/guestHostRecognition';
export function createGuestEventPassApi(base: string, request: typeof fetch = fetch) {
  async function post(path: string, credential: GuestPassCredential, extra: object = {}) {
    let response: Response;
    let result: { ok?: boolean; error?: string; receipt?: GuestPassReceipt; state?: GuestPassState | null; photo?: RecognitionLink };
    try {
      response = await request(base + '/functions/v1/site-api/guest-pass/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ ride: credential.rideId, token: credential.token, ...extra }),
      });
      result = await response.json();
    } catch { throw new Error('Couldn’t check your event pass. Keep this session open and try again.'); }
    if (!response.ok || result?.ok !== true) throw new Error(result?.error && GUEST_PASS_ERRORS.includes(result.error)
      ? result.error : 'Couldn’t check your event pass. Keep this session open and try again.');
    return result;
  }
  return {
    buddyRequest: async (credential: GuestPassCredential, intent: { publication: string; selection: string; request: string; consent: true }): Promise<void> => {
      await post('buddy-request', credential, { publication: intent.publication, selection: intent.selection, request: intent.request, consent: intent.consent });
    },
    buddyCancel: async (credential: GuestPassCredential, request: string): Promise<void> => {
      await post('buddy-cancel', credential, { request });
    },
    buddyPhoto: async (credential: GuestPassCredential, request: string, publication: string, recognition: string, media: string): Promise<RecognitionLink> => {
      const result = await post('buddy-photo', credential, { request, publication, recognition, media });
      if (!result.photo) throw new Error('These guest photos are unavailable. Refresh and try again.');
      return result.photo;
    },
    photo: async (credential: GuestPassCredential, publication: string, recognition: string, media: string): Promise<RecognitionLink> => {
      const result = await post('photo', credential, { publication, recognition, media });
      if (!result.photo) throw new Error('These guest photos are unavailable. Refresh and try again.');
      return result.photo;
    },
    book: async (credential: GuestPassCredential, signup: WebsiteSignupInput): Promise<GuestPassReceipt> => {
      const result = await post('book', credential, { request: credential.requestId, signup });
      if (!result.receipt || result.receipt.rideId !== credential.rideId) throw new Error('Couldn’t confirm your booking. Check your event pass before retrying.');
      return result.receipt;
    },
    state: async (credential: GuestPassCredential): Promise<GuestPassState | null> => (await post('state', credential)).state ?? null,
    join: async (credential: GuestPassCredential, publication: string, joined: boolean, displayName: string, people: number): Promise<void> => {
      await post('meetup', credential, { publication, joined, displayName, people });
    },
  };
}
