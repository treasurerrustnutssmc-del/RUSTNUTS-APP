import { cleanWebsiteSignup, type WebsiteSignupInput } from '../domain/websiteSignups';
export interface GuestPassCredential { version: 1; rideId: string; requestId: string; token: string; payloadFingerprint: string; expiresAt?: string; reference?: string }
export interface GuestPassCrypto { randomBytes(count: number): Promise<Uint8Array>; sha256(text: string): Promise<string> }
export interface GuestPassStorage { read(key: string): Promise<string | null>; write(key: string, value: string): Promise<void>; remove(key: string): Promise<void> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Demo events have stable r-N identifiers. The live HTTP boundary separately requires UUIDs.
const EVENT_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
const HASH = /^[0-9a-f]{64}$/;
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export const canonicalGuestBooking = (input: WebsiteSignupInput): string => JSON.stringify(cleanWebsiteSignup(input));

export async function newGuestPassCredential(rideId: string, input: WebsiteSignupInput, crypto: GuestPassCrypto): Promise<GuestPassCredential> {
  if (!EVENT_KEY.test(rideId)) throw new Error('Choose a charity event.');
  try {
    const bytes = await crypto.randomBytes(48);
    if (!(bytes instanceof Uint8Array) || bytes.length !== 48) throw new Error();
    const token = hex(bytes.slice(0, 32));
    const request = bytes.slice(32);
    request[6] = (request[6] & 15) | 64;
    request[8] = (request[8] & 63) | 128;
    const id = hex(request);
    const requestId = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
    const payloadFingerprint = await crypto.sha256(canonicalGuestBooking(input));
    if (!HASH.test(payloadFingerprint)) throw new Error();
    return { version: 1, rideId, requestId, token, payloadFingerprint };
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

/** No browser persistence is inferred. A persistent port must be explicitly supplied and chosen. */
export function createGuestPassVault(storage?: GuestPassStorage) {
  const session = new Map<string, GuestPassCredential | null>();
  const versions = new Map<string, number>();
  const writes = new Map<string, Promise<void>>();
  const advance = (rideId: string) => { const version = (versions.get(rideId) ?? 0) + 1; versions.set(rideId, version); return version; };
  const serialize = (rideId: string, write: () => Promise<void>) => {
    const run = (writes.get(rideId) ?? Promise.resolve()).catch(() => {}).then(write);
    writes.set(rideId, run);
    return run;
  };
  const key = (rideId: string) => `guest-event-pass-v1.${rideId}`;
  const forget = async (rideId: string) => {
    advance(rideId);
    session.set(rideId, null); // A failed device deletion must not restore the secret in this session.
    if (storage) await serialize(rideId, () => storage.remove(key(rideId)));
  };
  return {
    known: () => [...session].filter(([, credential]) => credential !== null).map(([rideId]) => rideId),
    save: async (credential: GuestPassCredential, remember: boolean) => {
      const safe = credentialOnly(credential);
      if (!safe) throw new Error('That event pass could not be saved.');
      if (remember && !storage) throw new Error('Remember this ride is not available on this device. Keep this session open.');
      const version = advance(safe.rideId);
      session.set(safe.rideId, null);
      if (remember) {
        await serialize(safe.rideId, () => storage!.write(key(safe.rideId), JSON.stringify(safe)));
      } else if (storage) await serialize(safe.rideId, () => storage.remove(key(safe.rideId)));
      if (versions.get(safe.rideId) === version) session.set(safe.rideId, safe);
    },
    load: async (rideId: string): Promise<GuestPassCredential | null> => {
      if (!EVENT_KEY.test(rideId)) return null;
      const version = versions.get(rideId) ?? 0;
      let safe = session.get(rideId) ?? null;
      if (!session.has(rideId) && storage) {
        const raw = await storage.read(key(rideId));
        if ((versions.get(rideId) ?? 0) !== version) return session.get(rideId) ?? null;
        try { safe = credentialOnly(raw ? JSON.parse(raw) : null, rideId); } catch { safe = null; }
        if (raw && !safe) await forget(rideId);
      }
      if (safe?.expiresAt && Date.parse(safe.expiresAt) <= Date.now()) { await forget(rideId); return null; }
      session.set(rideId, safe);
      return safe;
    },
    forget,
  };
}
