import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createGuestPassController } from './guestPassController';
import { createGuestPassVault } from './guestPassCredentials';
const crypto = { randomBytes: async (n: number) => new Uint8Array(randomBytes(n)), sha256: async (text: string) => createHash('sha256').update(text).digest('hex') };
const rideId = '00000000-0000-4000-8000-000000000001';
const input = { name: 'Name', email: 'mail@example.invalid', phone: '', riding: true, pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
test('failed device write sends no booking and retry keeps original credential', async () => {
  const secrets: string[] = []; let fail = true; let calls = 0;
  const vault = createGuestPassVault({ read: async () => null, remove: async () => {}, write: async (_key, value) => { secrets.push(value); if (fail) throw new Error('device full'); } });
  const controller = createGuestPassController(vault, crypto, { book: async c => { calls++; return { rideId, reference: c.requestId, expiresAt: '2030-01-01T00:00:00Z' }; } });
  await assert.rejects(controller.reserve(rideId, input, true), /saved on this device/);
  assert.equal(calls, 0); fail = false;
  await controller.reserve(rideId, input, true);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(secrets[0]).token, JSON.parse(secrets[1]).token);
});
test('lost network reply retries identical token/request and refuses changing form', async () => {
  const tokens: string[] = []; let fail = true;
  const controller = createGuestPassController(createGuestPassVault(), crypto, { book: async c => {
    tokens.push(c.token + c.requestId); if (fail) throw new Error('network'); return { rideId, reference: c.requestId, expiresAt: '2030-01-01T00:00:00Z' };
  } });
  await assert.rejects(controller.reserve(rideId, input, false));
  await assert.rejects(controller.reserve(rideId, { ...input, pillion: true }, false), /original booking/);
  fail = false; await controller.reserve(rideId, input, false);
  assert.equal(tokens[0], tokens[1]);
});
