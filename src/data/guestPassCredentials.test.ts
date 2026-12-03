import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createGuestPassVault, newGuestPassCredential, retryGuestPassProblem } from './guestPassCredentials';
import type { WebsiteSignupInput } from '../domain/websiteSignups';

const rideId = '00000000-0000-0000-0000-000000001001';
const input: WebsiteSignupInput = { name: 'Guest One', email: 'guest@example.invalid', phone: '0400000000', riding: true,
  pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
const sha256 = async (text: string) => createHash('sha256').update(text).digest('hex');
const crypto = { randomBytes: async (count: number) => Uint8Array.from({ length: count }, (_, index) => index + 1), sha256 };

test('pass uses 32 independent random bytes plus a separate UUID request, never weak fallback', async () => {
  const asked: number[] = [];
  const credential = await newGuestPassCredential(rideId, input, { ...crypto, randomBytes: async count => { asked.push(count); return crypto.randomBytes(count); } });
  assert.deepEqual(asked, [48]);
  assert.equal(credential.token.length, 64);
  assert.equal(credential.token, Array.from({ length: 32 }, (_, index) => (index + 1).toString(16).padStart(2, '0')).join(''));
  assert.match(credential.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(JSON.stringify(credential).includes(input.email), false);
  await assert.rejects(newGuestPassCredential(rideId, input, { ...crypto, randomBytes: async () => new Uint8Array(16) }), /secure pass/i);
  await assert.rejects(newGuestPassCredential(rideId, input, { ...crypto, randomBytes: async () => { throw new Error('native missing'); } }), /secure pass/i);
});
test('retries accept canonical whitespace/email casing but reject changed booking fields', async () => {
  const credential = await newGuestPassCredential(rideId, input, crypto);
  assert.equal(await retryGuestPassProblem(credential, { ...input, name: ' Guest One ', email: 'GUEST@example.invalid ' }, sha256), null);
  assert.match((await retryGuestPassProblem(credential, { ...input, pillion: true }, sha256))!, /original booking/i);
  assert.match((await retryGuestPassProblem(credential, { ...input, phone: '0411111111' }, sha256))!, /original booking/i);
});
test('remember is opt-in, credential-only, and unavailable secure storage fails without browser fallback', async () => {
  const credential = await newGuestPassCredential(rideId, input, crypto);
  const writes: { key: string; value: string }[] = [];
  const persisted = new Map<string, string>();
  const storage = { read: async (key: string) => persisted.get(key) ?? null,
    write: async (key: string, value: string) => { writes.push({ key, value }); persisted.set(key, value); },
    remove: async (key: string) => { persisted.delete(key); } };
  const vault = createGuestPassVault(storage);
  await vault.save(credential, false);
  assert.equal(writes.length, 0);
  await vault.save(credential, true);
  assert.equal(writes.length, 1);
  assert.match(writes[0].key, /^[A-Za-z0-9._-]+$/, 'native SecureStore-compatible key');
  assert.equal(writes[0].key.includes(credential.token), false);
  assert.deepEqual(Object.keys(JSON.parse(writes[0].value)).sort(), ['payloadFingerprint', 'requestId', 'rideId', 'token', 'version']);
  assert.deepEqual(await createGuestPassVault(storage).load(rideId), credential, 'restart restores capability metadata only');
  await vault.forget(rideId);
  assert.equal(await vault.load(rideId), null);
  assert.equal(await createGuestPassVault(storage).load(rideId), null);
  await assert.rejects(createGuestPassVault().save(credential, true), /remember/i);
});
test('expiry, malformed storage and failed forget never restore a stale capability in this session', async () => {
  const credential = await newGuestPassCredential(rideId, input, crypto);
  let stored: string | null = '{bad json';
  let failRemove = false;
  const storage = { read: async () => stored, write: async (_key: string, value: string) => { stored = value; },
    remove: async () => { if (failRemove) throw new Error('Device locked'); stored = null; } };
  const vault = createGuestPassVault(storage);
  assert.equal(await vault.load(rideId), null);
  assert.equal(stored, null);
  await vault.save({ ...credential, expiresAt: '2000-01-01T00:00:00Z' }, true);
  assert.equal(await vault.load(rideId), null);
  await vault.save(credential, true); failRemove = true;
  await assert.rejects(vault.forget(rideId), /Device locked/);
  assert.equal(await vault.load(rideId), null);
});

test('a late storage read cannot resurrect a forgotten pass', async () => {
  const credential = await newGuestPassCredential(rideId, input, crypto);
  let release!: (value: string) => void;
  const waiting = new Promise<string>(resolve => { release = resolve; });
  const vault = createGuestPassVault({ read: async () => waiting, write: async () => {}, remove: async () => {} });
  const loading = vault.load(rideId);
  await vault.forget(rideId);
  release(JSON.stringify(credential));
  assert.equal(await loading, null);
  assert.equal(await vault.load(rideId), null);
});

test('forget follows an in-flight secure write and cannot be undone by its completion', async () => {
  const credential = await newGuestPassCredential(rideId, input, crypto);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let stored: string | null = null;
  const storage = { read: async () => stored, write: async (_key: string, value: string) => { await waiting; stored = value; },
    remove: async () => { stored = null; } };
  const vault = createGuestPassVault(storage);
  const saving = vault.save(credential, true);
  const forgetting = vault.forget(rideId);
  release(); await Promise.all([saving, forgetting]);
  assert.equal(stored, null);
  assert.equal(await vault.load(rideId), null);
});

test('only a completed waiting receipt can be remembered and previous booking keys remain separate', async () => {
  const data = new Map<string, string>();
  const storage = { read: async (k: string) => data.get(k) ?? null,
    write: async (k: string, v: string) => { data.set(k, v); }, remove: async (k: string) => { data.delete(k); } };
  const v1 = await newGuestPassCredential(rideId, input, crypto);
  const wait = { version: 2 as const, rideId, token: 'c'.repeat(64), expiresAt: '2030-01-01T00:00:00Z', reference: v1.requestId };
  const vault = createGuestPassVault(storage);
  await assert.rejects(vault.saveWait({ ...wait, expiresAt: '' }, true));
  await vault.saveWait(Object.assign({}, wait, { party: input, operation: v1.requestId }), true);
  assert.deepEqual(JSON.parse(data.get('guest-event-pass-v2.' + rideId)!), wait);
  assert.equal(await createGuestPassVault(storage).load(rideId), null);
  assert.deepEqual(await createGuestPassVault(storage).loadWait(rideId), wait);
  await vault.save(v1, true);
  await vault.forgetWait(rideId);
  assert.deepEqual(await createGuestPassVault(storage).load(rideId), v1);
  const session = createGuestPassVault();
  await session.saveWait(wait, false);
  assert.deepEqual(await session.loadWait(rideId), wait);
  await assert.rejects(session.saveWait(wait, true), /remember/i);
  assert.equal(await createGuestPassVault().loadWait(rideId), null);
  data.set('guest-event-pass-v2.' + rideId, JSON.stringify({ ...wait, expiresAt: '2000-01-01T00:00:00Z' }));
  assert.equal(await createGuestPassVault(storage).loadWait(rideId), null);
  assert.equal(data.has('guest-event-pass-v2.' + rideId), false);
});
