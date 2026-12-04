import {
  CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, readAdmissionContextResult,
  readCharityWaitIntent, readCharityWaitReceipt, readDecision, readGuestWaitState, type GuestCharityWaitRpcs,
} from './charityPlaceWait.ts';
import { guestPassFields, guestReceiptFields, type GuestPassReceipt, type GuestPassState } from './guestEventPass.ts';
import { recognitionSignedLink } from './guestRecognitionEndpoint.ts';
const legacyGuestPassErrors: string[] = [
  'This introduction is unavailable.',
  'These guest photos are unavailable. Refresh and try again.',
  'Check the booking details and try again.', 'That booking request cannot be reused.', 'This event pass is unavailable.',
  'That guest meet-up is unavailable.', 'Choose a party size within this booking.', 'Enter a name of 1 to 80 characters for the host.',
  'This ride isn’t taking sign-ups from the website.', 'Sign-ups have closed.', 'The ride’s full.',
  'That email is already on the list for this ride. To change it, email the club.',
  'Too many sign-ups just now. Try again later, or email the club.',
  'Tell us your name.', 'Keep your name to 80 characters.', 'That email address does not look right.',
  'Keep the phone number to 30 characters.', 'Say you’re riding, or pick a job to help with.',
  'A pillion needs a rider: say you’re riding too.', 'Guests: 0 to 10.', 'That job isn’t on the list.',
  'Keep it short: 200 characters for guests’ names, 200 for notes.',
];
export const GUEST_PASS_ERRORS = [...legacyGuestPassErrors, CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE];
export interface GuestPassEndpointDeps {
  signPhoto?(path: string): Promise<string>;
  now?(): number;
  hash(token: string): Promise<string>;
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
}
const GUEST_PASS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = { status: 400, body: { error: 'Check the booking details and try again.' } };
export async function readGuestPassBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0; let text = ''; const decoder = new TextDecoder();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 8192) { await reader.cancel(); return null; }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch { return null; }
  finally { reader.releaseLock(); }
}
/** Invoked only after the common POST/CORS gate. Does not log or retain request bodies. */
export async function guestPassEndpoint(path: string, raw: unknown, deps: GuestPassEndpointDeps) {
  if (guestWaitRoute(path)) return guestWaitEndpoint(path, raw, deps);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || JSON.stringify(raw).length > 8192) return invalid;
  const b = { ...raw as Record<string, unknown> };
  if (typeof b.ride !== 'string' || !GUEST_PASS_UUID.test(b.ride) || typeof b.token !== 'string' || !/^[0-9a-f]{64}$/.test(b.token)) return invalid;
  if (!['book', 'state', 'meetup', 'photo', 'buddy-request', 'buddy-cancel', 'buddy-photo'].includes(path)) return { status: 404, body: { error: 'No such page.' } };
  if (path.startsWith('buddy-')) {
    const ids = path === 'buddy-request' ? ['publication', 'selection', 'request']
      : path === 'buddy-photo' ? ['request', 'publication', 'recognition', 'media'] : ['request'];
    const allowed = ['ride', 'token', ...ids, ...(path === 'buddy-request' ? ['consent'] : [])];
    if (Object.keys(b).some(key => !allowed.includes(key)) ||
      ids.some(key => typeof b[key] !== 'string' || !GUEST_PASS_UUID.test(b[key] as string)) ||
      (path === 'buddy-request' && b.consent !== true)) return invalid;
  }
  if (path === 'photo' && ['publication','recognition','media'].some(key => typeof b[key] !== 'string' || !GUEST_PASS_UUID.test(b[key] as string))) return invalid;
  if (path === 'book' && (typeof b.request !== 'string' || !GUEST_PASS_UUID.test(b.request) || !b.signup || typeof b.signup !== 'object')) return invalid;
  if (path === 'meetup' && (typeof b.publication !== 'string' || !GUEST_PASS_UUID.test(b.publication) || typeof b.joined !== 'boolean' ||
    (b.joined && (typeof b.displayName !== 'string' || b.displayName.length > 160 || typeof b.people !== 'number' || !Number.isInteger(b.people))))) return invalid;
  try {
    const hash = await deps.hash(b.token);
    const args: Record<string, unknown> = { p_ride: b.ride, p_token_hash: hash };
    const name = path === 'book' ? 'book_guest_event_pass' : path === 'state' ? 'guest_event_pass_state'
      : path === 'photo' ? 'guest_meetup_recognition_media' : path === 'buddy-photo' ? 'guest_ride_buddy_media'
      : path === 'buddy-request' ? 'request_guest_ride_buddy' : path === 'buddy-cancel' ? 'cancel_guest_ride_buddy' : 'set_guest_meetup_joined';
    if (path === 'photo') Object.assign(args, { p_publication: b.publication, p_recognition: b.recognition, p_media: b.media });
    if (path === 'buddy-photo') Object.assign(args, { p_request: b.request, p_publication: b.publication, p_recognition: b.recognition, p_media: b.media });
    if (path === 'buddy-request') Object.assign(args, { p_publication: b.publication, p_selection: b.selection, p_request: b.request, p_consent: true });
    if (path === 'buddy-cancel') Object.assign(args, { p_request: b.request });
    if (path === 'book') Object.assign(args, { p_request: b.request, p_signup: b.signup });
    if (path === 'meetup') Object.assign(args, { p_publication: b.publication, p_joined: b.joined,
      p_display_name: b.joined ? b.displayName : null, p_people: b.joined ? b.people : null });
    const result = await deps.rpc(name, args);
    if (result.error) {
      if (!legacyGuestPassErrors.includes(result.error.message)) throw new Error();
      return { status: result.error.message.startsWith('Too many') ? 429 : 400, body: { error: result.error.message } };
    }
    if (path === 'photo' || path === 'buddy-photo') {
      if (!deps.signPhoto) throw new Error();
      const photo = await recognitionSignedLink(result.data, deps.signPhoto, deps.now);
      const checked = await deps.rpc(name, args);
      if (checked.error || checked.data !== result.data || Date.parse(photo.expiresAt) <= (deps.now?.() ?? Date.now()))
        return { status: 400, body: { error: 'These guest photos are unavailable. Refresh and try again.' } };
      return { status: 200, body: { ok: true, photo } };
    }
    return { status: 200, body: { ok: true, ...(path === 'book' ? { receipt: guestReceiptFields(result.data as GuestPassReceipt) }
      : path === 'state' ? { state: result.data ? guestPassFields(result.data as GuestPassState, deps.now?.() ?? Date.now()) : null } : {}) } };
  } catch { return { status: 503, body: { error: 'Couldn’t check your event pass. Keep this session open and try again.' } }; }
}

type GuestWaitRoute = 'wait-context' | 'wait' | 'wait-withdraw' | 'state-v2';
const guestWaitRoute = (path: string): path is GuestWaitRoute =>
  path === 'wait-context' || path === 'wait' || path === 'wait-withdraw' || path === 'state-v2';
const waitKeys: Record<GuestWaitRoute, readonly string[]> = {
  'wait-context': ['ride', 'token', 'mode'],
  wait: ['ride', 'token', 'request', 'intent'],
  'wait-withdraw': ['ride', 'token', 'request', 'version', 'operation'],
  'state-v2': ['ride', 'token'],
};
const validRequestId = (value: unknown): value is string => typeof value === 'string' && GUEST_PASS_UUID.test(value);
const unavailable = { status: 503, body: { error: 'Couldn’t check your event pass. Keep this session open and try again.' } };

async function guestWaitEndpoint(path: GuestWaitRoute, raw: unknown, deps: GuestPassEndpointDeps) {
  if (!raw || typeof raw !== 'object') return invalid;
  const prototype: unknown = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return invalid;
  const body = raw as Record<string, unknown>;
  const keys = waitKeys[path];
  if (Object.keys(body).length !== keys.length || !keys.every(key => Object.prototype.hasOwnProperty.call(body, key))) return invalid;
  const { ride, token, mode, request, version, operation } = body;
  if (!validRequestId(ride) || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return invalid;
  const rideId = ride.toLowerCase();
  try {
    if (new TextEncoder().encode(JSON.stringify(body)).byteLength > 8192) return invalid;
    const execute = async <Name extends Exclude<keyof GuestCharityWaitRpcs, 'sweep_charity_place_waits'>>(
      name: Name,
      args: Omit<GuestCharityWaitRpcs[Name]['Args'], 'p_ride' | 'p_token_hash'>,
      project: (data: unknown) => object | undefined,
    ) => {
      const result = await deps.rpc(name, { ...args, p_ride: rideId, p_token_hash: await deps.hash(token) });
      if (result.error) {
        if (!GUEST_PASS_ERRORS.includes(result.error.message)) return unavailable;
        return { status: result.error.message.startsWith('Too many') ? 429 : 400, body: { error: result.error.message } };
      }
      const data = project(result.data);
      return data === undefined ? unavailable : { status: 200, body: { ok: true, ...data } };
    };
    if (path === 'wait-context') {
      if (mode !== 'new' && mode !== 'helper') return invalid;
      return await execute('guest_charity_place_wait_context', { p_mode: mode }, data => readAdmissionContextResult(data, mode));
    }
    if (path === 'wait') {
      const intent = readCharityWaitIntent(body.intent, 'guest');
      if (!validRequestId(request) || !intent) return invalid;
      return await execute('join_guest_charity_place_wait', { p_request: request.toLowerCase(), p_intent: intent }, data => {
        const receipt = readCharityWaitReceipt(data, rideId);
        return receipt ? { receipt } : undefined;
      });
    }
    if (path === 'wait-withdraw') {
      if (!validRequestId(request) || !validRequestId(operation) || (version !== 1 && version !== 2)) return invalid;
      const requestId = request.toLowerCase();
      const operationId = operation.toLowerCase();
      return await execute('withdraw_guest_charity_place_wait', { p_request: requestId, p_version: version, p_operation: operationId }, data => {
        const decision = readDecision(data, { requestId, operationId, kind: 'withdraw' });
        return decision ? { decision } : undefined;
      });
    }
    return await execute('guest_charity_pass_state_v2', {}, data => {
      const state = readGuestWaitState(data, rideId, deps.now?.() ?? Date.now());
      return state === undefined ? undefined : { state };
    });
  } catch { return unavailable; }
}
