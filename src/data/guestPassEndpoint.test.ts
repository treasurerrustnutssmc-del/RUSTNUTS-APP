import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestPassEndpoint, readGuestPassBody } from '../../supabase/functions/_shared/guestPassEndpoint';
import { handleSiteApi, type SiteApiDeps } from '../../supabase/functions/_shared/siteApi';
const id = '00000000-0000-4000-8000-000000000001';
const body = { ride: id, request: id, token: 'a'.repeat(64), signup: {} };
test('versioned pass boundary enforces POST, allowed origins and no-store with generic failures', async () => {
  const deps = { guestPass: { hash: async () => 'b'.repeat(64), rpc: async () => ({ data: null, error: null }) } } as unknown as SiteApiDeps;
  assert.equal((await handleSiteApi({ path: '/guest-pass/state', method: 'GET', origin: null, body }, deps)).status, 405);
  assert.equal((await handleSiteApi({ path: '/guest-pass/state', method: 'POST', origin: 'https://unrelated.invalid', body }, deps)).status, 403);
  const response = await handleSiteApi({ path: '/guest-pass/state', method: 'POST', origin: 'https://treasurerrustnutssmc-del.github.io', body }, deps);
  assert.equal(response.status, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-origin'], 'https://treasurerrustnutssmc-del.github.io');
});
test('edge hashes bearer before RPC and projects only the three receipt fields', async () => {
  let received: unknown;
  const out = await guestPassEndpoint('book', body, { hash: async token => { assert.equal(token, body.token); return 'b'.repeat(64); },
    rpc: async (_name, args) => { received = args; return { data: { reference: id, rideId: id, expiresAt: '2027-01-01T00:00:00Z', name: 'PRIVATE', token: body.token }, error: null }; } });
  assert.equal(out.status, 200);
  assert.equal(JSON.stringify(received).includes(body.token), false);
  assert.equal(JSON.stringify(out).includes('PRIVATE'), false);
  assert.equal(JSON.stringify(out).includes(body.token), false);
  const error = await guestPassEndpoint('state', body, { hash: async () => '', rpc: async () => { throw new Error(body.token); } });
  assert.equal(JSON.stringify(error).includes(body.token), false);
});
test('edge caps raw pass body bytes before JSON parsing, including missing content-length', async () => {
  const request = (text: string) => new Request('https://example.invalid', { method: 'POST', body: text });
  assert.deepEqual(await readGuestPassBody(request(JSON.stringify(body))), body);
  assert.equal(await readGuestPassBody(request(JSON.stringify({ notes: 'x'.repeat(9000) }))), null);
  assert.equal(await readGuestPassBody(request('{bad')), null);
});

test('waitlist v2 booked branch accepts the existing helper pass and a removed booking', async () => {
  const receipt = { reference: id, rideId: id, expiresAt: '2027-01-09T00:00:00Z' };
  const legacy = { ...receipt, booking: { status: 'reserved', riding: false, pillion: false, guests: 0,
    partySize: 1, job: 'Marshal' }, eventStatus: 'unavailable', event: null, meetups: [], meetup: null };
  const removed = { ...legacy, booking: { ...legacy.booking, status: 'removed', partySize: 0, job: null } };
  for (const pass of [legacy, removed]) {
    const deps = { hash: async () => 'b'.repeat(64), rpc: async (name: string) => ({
      data: name === 'guest_event_pass_state' ? pass : { kind: 'booking', pass, wait: null }, error: null,
    }) };
    const scope = { ride: id, token: body.token };
    const original = await guestPassEndpoint('state', scope, deps);
    assert.deepEqual(original, { status: 200, body: { ok: true, state: pass } });
    const v2 = await guestPassEndpoint('state-v2', scope, deps);
    assert.equal(v2.status, 200);
    assert.deepEqual(v2.body, { ok: true, state: { kind: 'booking', pass, wait: null } });
  }
});

test('v2 booked passes preserve current meetup, recognition and Buddy projection', async () => {
  const publication = '00000000-0000-4000-8000-000000000002';
  const recognition = '00000000-0000-4000-8000-000000000003';
  const selection = '00000000-0000-4000-8000-000000000004';
  const photo = (suffix: number) => ({
    id: '00000000-0000-4000-8000-00000000000' + suffix, width: 128, height: 128,
  });
  const pass = {
    reference: id, rideId: id, expiresAt: '2027-01-09T00:00:00Z',
    booking: { status: 'reserved', riding: true, pillion: true, guests: 2, job: null, partySize: 4 },
    eventStatus: 'on',
    event: { rideId: id, title: 'Charity ride', startsAt: '2027-01-01T02:00:00Z', endsAt: null, allDay: false,
      location: 'Event start', cause: 'Hospital', about: null, closesOn: null, jobs: [], places: 6, placesLeft: 2,
      status: 'on', bookingOpen: true, declarationAvailable: false },
    meetups: [{ id: publication, hostName: 'Test Host', place: 'Meet-up', departsAt: '2027-01-01T00:00:00Z', contactText: '',
      recognition: { id: recognition, description: 'Red jacket', portrait: photo(5), bike: photo(6) } }],
    meetup: { id: publication, status: 'joined', displayName: 'Test Guest', people: 4 },
    buddy: { status: 'confirmed', request: id, publication, selection, recognition },
  };
  const scope = { ride: id, token: body.token };
  const extras = { ...pass, signupId: 'private', meetups: [{ ...pass.meetups[0], hostId: 'private' }] };
  const guestPass = { hash: async () => 'b'.repeat(64), now: () => Date.parse('2026-12-31T00:00:00Z'),
    rpc: async (name: string) => ({ error: null, data: name === 'guest_event_pass_state' ? extras : { kind: 'booking', pass: extras, wait: null } }) };
  const original = await guestPassEndpoint('state', scope, guestPass);
  assert.deepEqual(original, { status: 200, body: { ok: true, state: pass } });
  const deps = { guestPass } as unknown as SiteApiDeps;
  const req = { path: '/guest-pass/state-v2', method: 'POST', origin: 'https://www.rustnutssmc.com.au', body: scope };
  const v2 = await handleSiteApi(req, deps);
  assert.equal(v2.status, 200);
  assert.equal(v2.headers['cache-control'], 'no-store');
  assert.deepEqual(v2.body, { ok: true, state: { kind: 'booking', pass, wait: null } });
  assert.equal((await handleSiteApi({ ...req, method: 'GET' }, deps)).status, 405);
  assert.equal((await handleSiteApi({ ...req, origin: 'https://unrelated.invalid' }, deps)).status, 403);
});
