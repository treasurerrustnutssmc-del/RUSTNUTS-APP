import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuestEventPassApi } from './guestEventPassApi';
import type { CharityWaitIntent } from '../domain/charityPlaceWait';
const credential = { version: 1 as const, rideId: '00000000-0000-4000-8000-000000000001', requestId: '00000000-0000-4000-8000-000000000002', token: 'a'.repeat(64), payloadFingerprint: 'b'.repeat(64) };
test('capability is POST body only, never a URL or retry-generated token', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const api = createGuestEventPassApi('https://example.invalid', async (url, init) => {
    requests.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ ok: true, state: null }));
  });
  assert.equal(await api.state({ rideId: credential.rideId, token: credential.token }), null);
  assert.equal(await api.state(credential), null);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0].url.includes(credential.token), false);
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(JSON.parse(requests[0].init.body as string).token, credential.token);
});
test('transport and untrusted server failures cannot echo bearer content', async () => {
  for (const fetcher of [async () => { throw new Error(credential.token); }, async () => new Response(JSON.stringify({ error: credential.token }), { status: 500 })]) {
    await assert.rejects(createGuestEventPassApi('https://example.invalid', fetcher).state(credential), error => error instanceof Error && !error.message.includes(credential.token));
  }
});

const occurrence = { startsAt: '2030-01-01T00:00:00Z', endsAt: null, allDay: false, location: null, cause: 'Hospital' };
const context = { mode: 'helper' as const, occurrence, contextToken: 'c'.repeat(64), helperJob: 'Marshal' };
const intent: CharityWaitIntent<'guest'> = { mode: 'helper', occurrence, contextToken: context.contextToken,
  party: { riding: true, pillion: false, guests: 1 }, consent: true };
const operation = '00000000-0000-4000-8000-000000000003';
const receipt = { rideId: credential.rideId, reference: operation, expiresAt: '2030-01-09T00:00:00Z' };
const decision = { requestId: credential.requestId, operationId: operation, outcome: 'withdrawn' };
const state = { kind: 'waitingPass', receipt, eventStatus: 'on', wait: { id: credential.requestId, mode: 'new',
  state: 'waiting', version: 1, places: 2, job: null, reason: null, joinedAt: occurrence.startsAt } };

test('four private routes send only scoped proofs and exact commands and validate their responses', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const replies = [{ context }, { receipt }, { decision }, { state }];
  const api = createGuestEventPassApi('https://example.invalid', async (url, init) => {
    calls.push({ url: String(url), init: init! }); return Response.json({ ok: true, ...replies.shift() });
  });
  assert.deepEqual(await api.context(credential, 'helper'), { context });
  assert.deepEqual(await api.wait(credential, credential.requestId, intent), receipt);
  assert.deepEqual(await api.withdrawWait(credential, credential.requestId, 1, operation), decision);
  assert.deepEqual(await api.stateV2(credential), state);
  const proof = { ride: credential.rideId, token: credential.token };
  assert.deepEqual(calls.map(c => c.url.split('/').pop()), ['wait-context','wait','wait-withdraw','state-v2']);
  assert.deepEqual(calls.map(c => JSON.parse(c.init.body as string)), [
    { ...proof, mode: 'helper' }, { ...proof, request: credential.requestId, intent },
    { ...proof, request: credential.requestId, version: 1, operation }, proof,
  ]);
  assert.ok(calls.every(c => c.init.cache === 'no-store' && c.init.method === 'POST' && !c.url.includes(credential.token)));
});

test('null state/context is authoritative, malformed receipts, states and mismatched decisions fail closed', async () => {
  const reply = (fields: object) => createGuestEventPassApi('', async () => Response.json({ ok: true, ...fields }));
  assert.equal(await reply({ state: null }).stateV2(credential), null);
  assert.deepEqual(await reply({ context: null }).context(credential, 'new'), { context: null });
  await assert.rejects(reply({ context }).context(credential, 'new'));
  await assert.rejects(reply({ receipt: { ...receipt, rideId: operation } }).wait(credential, credential.requestId, intent));
  await assert.rejects(reply({ decision: { ...decision, requestId: operation } }).withdrawWait(credential, credential.requestId, 1, operation));
  for (const fields of [{}, { state: {} }, { state: { ...state, private: credential.token } }, { state: null, extra: true }])
    await assert.rejects(reply(fields).stateV2(credential));
});
