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
