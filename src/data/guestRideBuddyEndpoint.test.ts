import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestPassEndpoint, type GuestPassEndpointDeps } from '../../supabase/functions/_shared/guestPassEndpoint';
import { handleSiteApi, type SiteApiDeps } from '../../supabase/functions/_shared/siteApi';
import { createGuestEventPassApi } from './guestEventPassApi';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const credential = { version: 1 as const, rideId: id(1), requestId: id(2), token: 'a'.repeat(64), payloadFingerprint: 'b'.repeat(64) };
const scope = { ride: id(1), token: credential.token, publication: id(3), selection: id(4), request: id(5), consent: true };
const photo = { ride: id(1), token: credential.token, request: id(5), publication: id(3), recognition: id(6), media: id(7) };
const ports = (): GuestPassEndpointDeps => ({ hash: async () => 'c'.repeat(64), rpc: async () => ({ data: null, error: null }), now: () => 0 });

test('Buddy request and cancellation map only explicit consent and exact references, returning no private receipt', async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const deps = { ...ports(), rpc: async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args }); return { data: { privateBooking: 'hidden' }, error: null };
  } };
  assert.deepEqual(await guestPassEndpoint('buddy-request', scope, deps), { status: 200, body: { ok: true } });
  assert.deepEqual(calls[0], { name: 'request_guest_ride_buddy', args: { p_ride: id(1), p_token_hash: 'c'.repeat(64),
    p_publication: id(3), p_selection: id(4), p_request: id(5), p_consent: true } });
  assert.deepEqual(await guestPassEndpoint('buddy-cancel', { ride: id(1), token: credential.token, request: id(5) }, deps),
    { status: 200, body: { ok: true } });
  assert.deepEqual(calls[1], { name: 'cancel_guest_ride_buddy', args: { p_ride: id(1), p_token_hash: 'c'.repeat(64), p_request: id(5) } });
});

test('Buddy mutations reject missing consent, invalid IDs and unexpected fields before hashing or dispatch', async () => {
  let calls = 0;
  const deps = { ...ports(), hash: async () => { calls++; return ''; }, rpc: async () => { calls++; return { data: null, error: null }; } };
  for (const value of [ { ...scope, consent: false }, { ...scope, consent: undefined }, { ...scope, selection: 'old' },
    { ...scope, adult: true }, { ...scope, name: 'extra' }, { ...scope, request: null } ]) {
    assert.equal((await guestPassEndpoint('buddy-request', value, deps)).status, 400);
  }
  assert.equal((await guestPassEndpoint('buddy-cancel', { ride: id(1), token: credential.token, request: id(5), selection: id(4) }, deps)).status, 400);
  assert.equal((await guestPassEndpoint('buddy-photo', { ...photo, path: 'caller-path' }, deps)).status, 400);
  assert.equal(calls, 0);
});

test('Buddy photo uses the same assignment-bound lookup before and after signing', async () => {
  const calls: unknown[] = [];
  const result = await guestPassEndpoint('buddy-photo', photo, { ...ports(),
    rpc: async (name, args) => { calls.push({ name, args }); return { data: id(7) + '.jpg', error: null }; },
    signPhoto: async path => { assert.equal(path, id(7) + '.jpg'); return 'https://private.invalid/signed'; },
  });
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2); assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0], { name: 'guest_ride_buddy_media', args: { p_ride: id(1), p_token_hash: 'c'.repeat(64),
    p_request: id(5), p_publication: id(3), p_recognition: id(6), p_media: id(7) } });
  assert.equal(JSON.stringify(calls).includes(credential.token), false);
});

test('Buddy cancellation or version change during signing discards the pending photo URL', async () => {
  for (const changedPath of [false, true]) {
    let signed = false;
    const result = await guestPassEndpoint('buddy-photo', photo, { ...ports(),
      rpc: async () => signed ? { data: changedPath ? id(8) + '.jpg' : null, error: changedPath ? null : { message: 'This introduction is unavailable.' } }
        : { data: id(7) + '.jpg', error: null },
      signPhoto: async () => { signed = true; return 'https://private.invalid/signed'; },
    });
    assert.equal(result.status, 400); assert.equal(JSON.stringify(result).includes('https://private.invalid/signed'), false);
  }
});

test('Buddy routes inherit the POST, origin and no-store boundary and do not echo unexpected backend errors', async () => {
  const deps = { guestPass: { ...ports(), rpc: async () => ({ data: null, error: { message: 'This introduction is unavailable.' } }) } } as unknown as SiteApiDeps;
  const response = await handleSiteApi({ path: '/guest-pass/buddy-request', method: 'POST', origin: 'https://treasurerrustnutssmc-del.github.io', body: scope }, deps);
  assert.equal(response.status, 400); assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal((await handleSiteApi({ path: '/guest-pass/buddy-request', method: 'GET', origin: null, body: scope }, deps)).status, 405);
  assert.equal((await handleSiteApi({ path: '/guest-pass/buddy-request', method: 'POST', origin: 'https://unrelated.invalid', body: scope }, deps)).status, 403);
  const bad = await guestPassEndpoint('buddy-request', scope, { ...ports(), rpc: async () => ({ data: null, error: { message: credential.token } }) });
  assert.equal(bad.status, 503); assert.equal(JSON.stringify(bad).includes(credential.token), false);
});

test('Buddy API retries preserve intent and send credentials only in POST bodies', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const api = createGuestEventPassApi('https://example.invalid', async (url, init) => {
    requests.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ ok: true, photo: { url: 'https://private.invalid/signed', expiresAt: '2099-01-01T00:00:00Z' } }));
  });
  const intent = { publication: id(3), selection: id(4), request: id(5), consent: true as const };
  await api.buddyRequest(credential, intent); await api.buddyRequest(credential, intent);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0].url, 'https://example.invalid/functions/v1/site-api/guest-pass/buddy-request');
  assert.equal(requests[0].init.cache, 'no-store');
  assert.deepEqual(JSON.parse(String(requests[0].init.body)), { ride: id(1), token: credential.token, ...intent });
  await api.buddyCancel(credential, id(5)); await api.buddyPhoto(credential, id(5), id(3), id(6), id(7));
  assert.ok(requests.every(r => r.init.method === 'POST' && !r.url.includes(credential.token)));
});

test('pass responses include only a valid optional Buddy state and preserve ordinary booking on malformed Buddy data', async () => {
  const buddy = { selection: id(4), publication: id(3), request: id(5), status: 'confirmed' };
  const base = { reference: id(2), rideId: id(1), expiresAt: '2099-01-04T00:00:00Z',
    booking: { status: 'reserved', riding: true, pillion: false, guests: 0, partySize: 1, job: null },
    eventStatus: 'on', event: { rideId: id(1), title: 'Fixture charity ride', startsAt: '2099-01-02T00:00:00Z',
      endsAt: null, allDay: false, location: 'Official start', cause: 'Fixture', about: null, closesOn: null,
      jobs: [], places: null, placesLeft: null, bookingOpen: true, status: 'on', declarationAvailable: true },
    meetups: [{ id: id(3), hostName: 'Fixture host', place: 'Public station', departsAt: '2099-01-01T00:00:00Z', contactText: '' }],
    meetup: { id: id(3), status: 'joined', displayName: 'Fixture guest', people: 1 } };
  for (const candidate of [buddy, { ...buddy, email: 'hidden@example.invalid' }, { ...buddy, selection: 'bad' }, undefined]) {
    const result = await guestPassEndpoint('state', { ride: id(1), token: credential.token }, { ...ports(),
      rpc: async () => ({ data: { ...base, buddy: candidate, privateNote: 'hidden' }, error: null }) });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, state: { ...base, ...(candidate === buddy ? { buddy } : {}) } });
  }
});
