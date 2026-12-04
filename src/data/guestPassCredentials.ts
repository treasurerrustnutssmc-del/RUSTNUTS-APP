import { cleanWebsiteSignup, type WebsiteSignupInput } from '../domain/websiteSignups';
export type GuestPassProof = Pick<GuestPassCredential, 'rideId' | 'token'>;
export type GuestWaitCredential = GuestPassProof & { version: 2; reference: string; expiresAt: string };
export interface GuestPassCredential { version: 1; rideId: string; requestId: string; token: string; payloadFingerprint: string; expiresAt?: string; reference?: string }
export interface GuestPassCrypto { randomBytes(count: number): Promise<Uint8Array>; sha256(text: string): Promise<string> }
export interface GuestPassStorage { read(key: string): Promise<string | null>; write(key: string, value: string): Promise<void>; remove(key: string): Promise<void> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Demo events have stable r-N identifiers. The live HTTP boundary separately requires UUIDs.
const EVENT_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
const HASH = /^[0-9a-f]{64}$/;
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export const canonicalGuestBooking = (input: WebsiteSignupInput): string => JSON.stringify(cleanWebsiteSignup(input));

function uuid(bytes: Uint8Array) {
  const request = bytes.slice();
  request[6] = (request[6] & 15) | 64;
  request[8] = (request[8] & 63) | 128;
  const id = hex(request);
  return [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join('-');
}
async function random(count: number, crypto: GuestPassCrypto) {
  try {
    const bytes = await crypto.randomBytes(count);
    if (!(bytes instanceof Uint8Array) || bytes.length !== count) throw new Error();
    return bytes;
  } catch { throw new Error('Couldn’t create a secure pass. Try again on this device.'); }
}
export async function newGuestActionId(crypto: GuestPassCrypto) { return uuid(await random(16, crypto)); }
export async function newGuestAttempt(rideId: string, crypto: GuestPassCrypto) {
  if (!EVENT_KEY.test(rideId)) throw new Error('Choose a charity event.');
  const bytes = await random(48, crypto);
  return { rideId, requestId: uuid(bytes.slice(32)), token: hex(bytes.slice(0, 32)) };
}
export async function newGuestPassCredential(rideId: string, input: WebsiteSignupInput, crypto: GuestPassCrypto): Promise<GuestPassCredential> {
  const attempt = await newGuestAttempt(rideId, crypto);
  try {
    const payloadFingerprint = await crypto.sha256(canonicalGuestBooking(input));
    if (!HASH.test(payloadFingerprint)) throw new Error();
    return { version: 1, ...attempt, payloadFingerprint };
  } catch {
    throw new Error('Couldn’t create a secure pass. Try again on this device.');
  }
}

export async function retryGuestPassProblem(credential: GuestPassCredential, input: WebsiteSignupInput, sha256: GuestPassCrypto['sha256']): Promise<string | null> {
  return await sha256(canonicalGuestBooking(input)) === credential.payloadFingerprint ? null :
    'Use the original booking details to retry. Check your event pass before starting another booking.';
}

function credentialOnly(value: unknown, rideId?: string): GuestPassCredential | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (row.version !== 1 || typeof row.rideId !== 'string' || !EVENT_KEY.test(row.rideId) || (rideId && row.rideId !== rideId) ||
      typeof row.requestId !== 'string' || !UUID.test(row.requestId) || typeof row.token !== 'string' || !HASH.test(row.token) ||
      typeof row.payloadFingerprint !== 'string' || !HASH.test(row.payloadFingerprint) ||
      (row.expiresAt !== undefined && (typeof row.expiresAt !== 'string' || !Number.isFinite(Date.parse(row.expiresAt)))) ||
      (row.reference !== undefined && (typeof row.reference !== 'string' || !UUID.test(row.reference)))) return null;
  return { version: 1, rideId: row.rideId, requestId: row.requestId, token: row.token, payloadFingerprint: row.payloadFingerprint,
    ...(row.expiresAt !== undefined ? { expiresAt: row.expiresAt as string } : {}),
    ...(row.reference !== undefined ? { reference: row.reference as string } : {}) };
}

function waitCredentialOnly(value: unknown, rideId?: string): GuestWaitCredential | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (row.version !== 2 || typeof row.rideId !== 'string' || !EVENT_KEY.test(row.rideId) || (rideId && row.rideId !== rideId) ||
    typeof row.token !== 'string' || !HASH.test(row.token) || typeof row.reference !== 'string' || !UUID.test(row.reference) ||
    typeof row.expiresAt !== 'string' || !Number.isFinite(Date.parse(row.expiresAt))) return null;
  return { version: 2, rideId: row.rideId, token: row.token, reference: row.reference, expiresAt: row.expiresAt };
}

// Restoring a fresh controller on the same native port also waits for prior writes and their cleanup.
const deviceWrites = new WeakMap<GuestPassStorage, Map<string, Promise<void>>>();
function namespace<T extends GuestPassProof & { expiresAt?: string }>(purpose: 1 | 2,
  parse: (value: unknown, rideId?: string) => T | null, storage?: GuestPassStorage) {
  const session = new Map<string, T | null>();
  const elapsed = new Set<string>();
  let lifetime = 0;
  const versions = new Map<string, number>();
  const writes = storage && deviceWrites.get(storage) || new Map<string, Promise<void>>();
  if (storage) deviceWrites.set(storage, writes);
  const advance = (rideId: string) => { const version = (versions.get(rideId) ?? 0) + 1; versions.set(rideId, version); return version; };
  const serialize = (rideId: string, write: () => Promise<void>) => {
    const name = key(rideId);
    const run = (writes.get(name) ?? Promise.resolve()).catch(() => {}).then(write);
    writes.set(name, run);
    const finished = () => { if (writes.get(name) === run) writes.delete(name); };
    void run.then(finished, finished);
    return run;
  };
  const key = (rideId: string) => `guest-event-pass-v${purpose}.${rideId}`;
  const erase = async (rideId: string) => {
    advance(rideId);
    session.set(rideId, null); // A failed device deletion must not restore the secret in this session.
    if (storage) await serialize(rideId, () => storage.remove(key(rideId)));
  };
  const forget = async (rideId: string) => { elapsed.delete(rideId); await erase(rideId); };
  return {
    known: () => [...session].filter(([, credential]) => credential !== null).map(([rideId]) => rideId),
    wasExpired: (rideId: string) => elapsed.has(rideId),
    reset: () => { lifetime++; session.clear(); elapsed.clear(); },
    save: async (credential: T, remember: boolean, current: () => boolean = () => true) => {
      const safe = parse(credential);
      if (!safe) throw new Error('That event pass could not be saved.');
      const captured = lifetime;
      const version = advance(safe.rideId);
      const active = () => current() && captured === lifetime && versions.get(safe.rideId) === version;
      if (!active()) return;
      elapsed.delete(safe.rideId);
      // A waiting receipt already exists on the server. Device failure must leave it usable in this session.
      session.set(safe.rideId, purpose === 2 ? safe : null);
      if (remember && !storage) throw new Error('Remember this ride is not available on this device. Keep this session open.');
      if (remember) {
        await serialize(safe.rideId, async () => {
          if (!active()) return;
          const json = JSON.stringify(safe);
          try { await storage!.write(key(safe.rideId), json); }
          finally {
            // A native call can store the value and then lose its reply.
            if (!active() && await storage!.read(key(safe.rideId)) === json) await storage!.remove(key(safe.rideId));
          }
        });
      } else if (storage) await serialize(safe.rideId, async () => { if (active()) await storage.remove(key(safe.rideId)); });
      if (active()) session.set(safe.rideId, safe);
    },
    load: async (rideId: string): Promise<T | null> => {
      if (!EVENT_KEY.test(rideId)) return null;
      const captured = lifetime;
      const version = versions.get(rideId) ?? 0;
      let safe = session.get(rideId) ?? null;
      if (!session.has(rideId) && storage) {
        const inflight = writes.get(key(rideId));
        if (inflight) await inflight.catch(() => {});
        if (lifetime !== captured || (versions.get(rideId) ?? 0) !== version) return session.get(rideId) ?? null;
        const raw = await storage.read(key(rideId));
        if (lifetime !== captured || (versions.get(rideId) ?? 0) !== version) return session.get(rideId) ?? null;
        try { safe = parse(raw ? JSON.parse(raw) : null, rideId); } catch { safe = null; }
        if (raw && !safe) { await forget(rideId); return null; }
      }
      if (safe?.expiresAt && Date.parse(safe.expiresAt) <= Date.now()) {
        elapsed.add(rideId); await erase(rideId); return null;
      }
      session.set(rideId, safe);
      return safe;
    },
    forgetMatching: async (rideId: string, matches: (saved: T) => boolean) => {
      const local = session.get(rideId);
      if (local && !matches(local)) return;
      const version = advance(rideId), captured = lifetime;
      session.set(rideId, null);
      if (storage) await serialize(rideId, async () => {
        const raw = await storage.read(key(rideId));
        if (!raw) return;
        let saved: T | null;
        try { saved = parse(JSON.parse(raw), rideId); } catch { saved = null; }
        if (saved && matches(saved)) await storage.remove(key(rideId));
        else if (captured === lifetime && version === versions.get(rideId)) session.delete(rideId);
      });
    },
    forget,
  };
}

/** Browser callers omit the device port. Completed waiting receipts have a separate restoration path. */
export function createGuestPassVault(storage?: GuestPassStorage) {
  const booking = namespace(1, credentialOnly, storage);
  const waiting = namespace(2, waitCredentialOnly, storage);
  return { known: () => [...new Set([...booking.known(), ...waiting.known()])],
    save: booking.save, load: booking.load, forget: booking.forget,
    discardProvisional: (c: GuestPassCredential) => booking.forgetMatching(c.rideId,
      saved => !saved.reference && saved.requestId === c.requestId && saved.token === c.token),
    saveWait: waiting.save, loadWait: waiting.load, forgetWait: waiting.forget,
    waitExpired: waiting.wasExpired, bookingExpired: booking.wasExpired,
    resetSession: () => { booking.reset(); waiting.reset(); } };
}
