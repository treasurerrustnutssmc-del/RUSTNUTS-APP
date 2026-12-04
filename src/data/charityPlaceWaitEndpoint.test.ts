import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestPassEndpoint, readGuestPassBody, type GuestPassEndpointDeps } from '../../supabase/functions/_shared/guestPassEndpoint';

const ride = '00000000-0000-4000-8000-000000000011';
const request = '00000000-0000-4000-8000-000000000012';
const operation = '00000000-0000-4000-8000-000000000013';
const token = 'a'.repeat(64);
const digest = 'b'.repeat(64);
const contextToken = 'c'.repeat(64);
const startsAt = '2027-01-01T01:00:00.123456+00:00';
const occurrence = { startsAt, endsAt: null, allDay: false, location: 'Test oval', cause: 'Hospital' };
const context = { mode: 'helper', occurrence, contextToken, helperJob: 'Marshal' };
const scope = { ride, token };
const receipt = { reference: operation, rideId: ride, expiresAt: '2027-01-09T00:00:00Z' };
const intent = { mode: 'helper', occurrence, contextToken, party: { riding: true, pillion: false, guests: 2 }, consent: true };
const newIntent = { ...intent, mode: 'new', party: { riding: false, pillion: false, guests: 2,
  job: 'Marshal', name: 'Guest Rider', email: 'guest@example.invalid', phone: '', guestNames: '', notes: '' } };
const decision = { requestId: request, operationId: operation, outcome: 'withdrawn' };
const waiting = { id: request, mode: 'new', state: 'waiting', version: 1, places: 2, job: 'Marshal', reason: null, joinedAt: startsAt };
const projected = { kind: 'waitingPass', receipt, eventStatus: 'on', wait: waiting };

function edge(data: unknown, error: { message: string } | null = null) {
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  let hashes = 0;
  const deps: GuestPassEndpointDeps = {
    hash: async raw => { assert.equal(raw === token, true); hashes += 1; return digest; },
    rpc: async (name, args) => { rpcCalls.push({ name, args }); return { data, error }; },
    now: () => Date.parse('2026-12-31T00:00:00Z'),
  };
  return { dispatch: (path: string, body: unknown) => guestPassEndpoint(path, body, deps),
    calls: rpcCalls, hashes: () => hashes };
}

test('wait-context hashes the bearer and forwards only the mode and service proof', async () => {
  const api = edge({ context });
  const result = await api.dispatch('wait-context', { ...scope, mode: 'helper' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, context });
  assert.deepEqual(api.calls, [{ name: 'guest_charity_place_wait_context', args: {
    p_ride: ride, p_token_hash: digest, p_mode: 'helper',
  } }]);
  assert.equal(api.hashes(), 1);
});

test('wait returns the original public receipt for either a new party or a helper upgrade', async () => {
  for (const partyIntent of [intent, newIntent]) {
    const api = edge(receipt);
    const result = await api.dispatch('wait', { ...scope, request, intent: partyIntent });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, receipt });
    assert.deepEqual(api.calls, [{ name: 'join_guest_charity_place_wait', args: {
      p_ride: ride, p_token_hash: digest, p_request: request, p_intent: partyIntent,
    } }]);
  }
});

test('wait-withdraw checks both command identifiers and preserves its decision receipt', async () => {
  const api = edge(decision);
  const result = await api.dispatch('wait-withdraw', { ...scope, request, version: 1, operation });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, decision });
  assert.deepEqual(api.calls, [{ name: 'withdraw_guest_charity_place_wait', args: {
    p_ride: ride, p_token_hash: digest, p_request: request, p_version: 1, p_operation: operation,
  } }]);
});

test('state-v2 uses only the ride and hashed bearer and projects waiting-only status', async () => {
  const api = edge(projected);
  const result = await api.dispatch('state-v2', scope);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, state: projected });
  assert.deepEqual(api.calls, [{ name: 'guest_charity_pass_state_v2', args: {
    p_ride: ride, p_token_hash: digest,
  } }]);
  const closed = { ...waiting, state: 'closed', version: 2, places: null, job: null, reason: 'unpublished' };
  const terminal = { ...projected, eventStatus: 'unavailable', wait: closed };
  assert.deepEqual((await edge(terminal).dispatch('state-v2', scope)).body, { ok: true, state: terminal });
});

test('wait paths reject wrong shapes and extra fields before hashing or accessing the service', async () => {
  const api = edge(receipt);
  const submit = { ...scope, request };
  const invalid = [
    ['wait-context', ['helper']], ['wait-context', new Date()],
    ['wait-context', { ...scope, mode: 'helper', email: 'private@example.invalid' }],
    ['wait-context', { ...scope, mode: 'new', signupId: request }],
    ['wait-context', { ...scope, mode: 'book' }], ['wait-context', { ...scope, token: 'A'.repeat(64), mode: 'new' }],
    ['wait', { ...scope, request: 'demo', intent }], ['wait', { ...submit, intent: [] }],
    ['wait', { ...submit, intent: { ...intent, consent: 'true' } }],
    ['wait', { ...submit, intent: { ...intent, consent: false } }],
    ['wait', { ...submit, intent: { ...intent, contextToken: 'C'.repeat(64) } }],
    ['wait', { ...submit, intent: { ...intent, contextToken: 'c'.repeat(63) } }],
    ['wait', { ...submit, intent: { ...intent, party: { ...intent.party, riding: false } } }],
    ['wait', { ...submit, intent: { ...intent, party: { ...intent.party, pillion: 0 } } }],
    ['wait', { ...submit, intent: { ...intent, party: { ...intent.party, guests: 11 } } }],
    ['wait', { ...submit, intent: { ...intent, party: { ...intent.party, email: 'private@example.invalid' } } }],
    ['wait', { ...submit, intent: { ...intent, occurrence: { ...occurrence, allDay: 'false' } } }],
    ['wait', { ...submit, intent: { ...intent, occurrence: { ...occurrence, startsAt: '2027-02-29T00:00:00Z' } } }],
    ['wait', { ...submit, intent: { ...newIntent, party: { ...newIntent.party, notes: 'x'.repeat(201) } } }],
    ['wait-withdraw', { ...submit, version: '1', operation }], ['wait-withdraw', { ...submit, version: 3, operation }],
    ['wait-withdraw', { ...submit, version: 1, operation: request.slice(1) }],
    ['state-v2', { ...scope, request }],
  ] as const;
  for (const [path, payload] of invalid) {
    assert.equal((await api.dispatch(path, payload)).status, 400, path);
  }
  assert.equal(api.hashes(), 0);
  assert.equal(api.calls.length, 0);
});

test('wait requests keep the 8192-byte streaming cap with UTF-8 input', async () => {
  const payload = { ...scope, request, intent: { ...intent, occurrence: { ...occurrence, location: 'é'.repeat(4096) } } };
  const raw = JSON.stringify(payload);
  assert.ok(raw.length < 8192);
  assert.equal(await readGuestPassBody(new Request('https://example.invalid', { method: 'POST', body: raw })), null);
  assert.equal((await edge(receipt).dispatch('wait', payload)).status, 400);
});

test('no context and no current state are successful nulls distinct from refusals and transport failures', async () => {
  const body = { ...scope, mode: 'new' };
  assert.deepEqual(await edge({ context: null }).dispatch('wait-context', body), { status: 200, body: { ok: true, context: null } });
  assert.deepEqual(await edge(null).dispatch('state-v2', scope), { status: 200, body: { ok: true, state: null } });
  const unavailable = 'This waiting-list request is unavailable.';
  assert.deepEqual(await edge(null, { message: unavailable }).dispatch('wait-context', body),
    { status: 400, body: { error: unavailable } });
  const rate = 'Too many sign-ups just now. Try again later, or email the club.';
  assert.equal((await edge(null, { message: rate }).dispatch('wait', { ...scope, request, intent })).status, 429);
  const network = await guestPassEndpoint('wait-context', body, {
    hash: async () => digest, rpc: async () => { throw new Error('Avoid echoing this detail'); },
  });
  assert.equal(network.status, 503);
  assert.equal(JSON.stringify(network).includes('Avoid echoing this detail'), false);
});

test('malformed successes cannot disclose a foreign receipt, internal fields or booked content on a waiting pass', async () => {
  const withdraw = { ...scope, request, version: 1, operation };
  const cases = [
    ['wait-context', { ...scope, mode: 'new' }, { context }],
    ['wait-context', { ...scope, mode: 'helper' }, { context: { ...context, helperJob: null } }],
    ['wait-context', { ...scope, mode: 'helper' }, { context: { ...context, private: 'secret-field' } }],
    ['wait', { ...scope, request, intent }, { ...receipt, rideId: request }],
    ['wait-withdraw', withdraw, { ...decision, requestId: operation }],
    ['wait-withdraw', withdraw, { ...decision, outcome: 'promoted' }],
    ['state-v2', scope, { ...projected, kind: 'book' }],
    ['state-v2', scope, { ...projected, pass: { signupId: 'secret-field' }, meetups: [] }],
    ['state-v2', scope, { ...projected, wait: { ...waiting, state: 'promoted', version: 2, places: null, job: null } }],
    ['state-v2', scope, { ...projected, receipt: { ...receipt, signupId: 'secret-field' } }],
    ['state-v2', scope, { ...projected, wait: { ...waiting, job: 'x'.repeat(41) } }],
    ['state-v2', scope, { ...projected, eventStatus: 'open' }],
  ] as const;
  for (const [path, payload, data] of cases) {
    const response = await edge(data).dispatch(path, payload);
    assert.equal(response.status, 503, path);
    assert.deepEqual(response.body, { error: 'Couldn’t check your event pass. Keep this session open and try again.' });
  }
});

const bookedHelperPass = {
  ...receipt,
  booking: { status: 'reserved', riding: false, pillion: false, guests: 0, partySize: 1, job: 'Marshal' },
  eventStatus: 'on',
  event: { ...occurrence, rideId: ride, title: 'Test ride', about: null, closesOn: null, jobs: ['Marshal'],
    places: 6, placesLeft: 1, status: 'on', bookingOpen: true, declarationAvailable: false },
  meetups: [{ id: operation, hostName: 'Test host', place: 'Test station', departsAt: '2027-01-01T00:00:00Z', contactText: '' }],
  meetup: null,
};
const terminalWait = { ...waiting, version: 2, places: null, job: null };

test('state-v2 refuses booked content paired with any unpromoted new wait', async () => {
  for (const wait of [waiting, { ...terminalWait, state: 'withdrawn' }, { ...terminalWait, state: 'closed', reason: 'closed' }]) {
    const response = await edge({ kind: 'booking', pass: bookedHelperPass, wait }).dispatch('state-v2', scope);
    assert.equal(response.status, 503, wait.state);
    assert.deepEqual(response.body, { error: 'Couldn’t check your event pass. Keep this session open and try again.' });
  }
});

test('state-v2 preserves booked credentials with a helper wait or completed new promotion', async () => {
  const promoted = { ...terminalWait, state: 'promoted' };
  const reserved = { ...bookedHelperPass, booking: { ...bookedHelperPass.booking, riding: true, guests: 1, partySize: 2, job: null } };
  const removed = { ...bookedHelperPass, booking: { ...bookedHelperPass.booking, status: 'removed', partySize: 0, job: null }, meetups: [] };
  const cases = [
    { pass: bookedHelperPass, wait: null },
    { pass: bookedHelperPass, wait: { ...waiting, mode: 'helper' } },
    { pass: reserved, wait: promoted },
    { pass: removed, wait: promoted },
  ];
  for (const item of cases) {
    const state = { kind: 'booking', ...item };
    const result = await edge(state).dispatch('state-v2', scope);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, state });
  }
});
