import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuestEventPassApi } from './guestEventPassApi';
const credential = { version: 1 as const, rideId: '00000000-0000-4000-8000-000000000001', requestId: '00000000-0000-4000-8000-000000000002', token: 'a'.repeat(64), payloadFingerprint: 'b'.repeat(64) };
test('capability is POST body only, never a URL or retry-generated token', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const api = createGuestEventPassApi('https://example.invalid', async (url, init) => {
    requests.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ ok: true, state: null }));
  });
  assert.equal(await api.state(credential), null);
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
