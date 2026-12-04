import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleSiteApi, type SiteApiDeps } from '../../supabase/functions/_shared/siteApi';
import type { PublicGuestEvent } from '../domain/guestCharity';
import { participationLink } from '../domain/participationLinks';
import { bookGuestPlace } from './guestBooking';

const ID = '00000000-0000-0000-0000-00000000c701';
const event: PublicGuestEvent = { rideId: ID, title: 'Public charity event', startsAt: '2026-12-07T00:00:00Z', endsAt: null,
  allDay: false, location: 'Public oval', cause: 'Food relief', about: null, closesOn: null, jobs: ['BBQ'],
  places: 2, placesLeft: 0, bookingOpen: true, status: 'on', declarationAvailable: false };
const request = { method: 'GET', path: '/guest-charity-events', origin: 'https://www.rustnutssmc.com.au', body: null };

test('new public hub reads only the strict projection, links closed declarations, and drops unexpected private fields', async () => {
  const deps = {
    listGuestCharityEvents: async () => [{ ...event, private_notes: 'PRIVATE', member_phone: 'PRIVATE', attendee_email: 'PRIVATE' }],
    listCharityRides: async () => { throw new Error('Do not use the broader legacy projection'); },
  } as unknown as SiteApiDeps;
  const response = await handleSiteApi(request, deps);
  assert.equal(response.status, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.body, { events: [{ ...event, event_url: participationLink(ID) }] });
  assert.equal(JSON.stringify(response.body).includes('PRIVATE'), false);
});

test('public hub errors are distinct from an empty list and never contain database internals', async () => {
  const deps = { listGuestCharityEvents: async () => { throw new Error('private.sql internals'); } } as unknown as SiteApiDeps;
  const response = await handleSiteApi(request, deps);
  assert.equal(response.status, 503);
  assert.equal(JSON.stringify(response.body).includes('private.sql'), false);
  const empty = await handleSiteApi(request, { listGuestCharityEvents: async () => [] } as unknown as SiteApiDeps);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { events: [] });
});

test('guest helper booking selects the strict wrapper and preserves the existing signup payload', async () => {
  let saved: unknown;
  const deps = {
    guestCharitySignup: async (input: unknown) => { saved = input; return null; },
    websiteSignup: async () => { throw new Error('New hub must use the publication guard'); },
  } as unknown as SiteApiDeps;
  const response = await handleSiteApi({ method: 'POST', path: '/guest-charity-signup', origin: 'https://treasurerrustnutssmc-del.github.io',
    body: { ride: ID, name: ' Helper ', email: 'HELPER@example.com', phone: '', riding: false, pillion: false, guests: 0, guestNames: '', job: 'BBQ', notes: '' } }, deps);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { ok: true });
  assert.deepEqual(saved, { ride: ID, name: 'Helper', email: 'helper@example.com', phone: null, riding: false, pillion: false,
    guests: 0, guest_names: null, job: 'BBQ', notes: null });
  assert.equal(response.headers['access-control-allow-origin'], 'https://treasurerrustnutssmc-del.github.io');
});

test('app booking accepts an offered helper job and uses the strict public endpoint', async () => {
  const original = globalThis.fetch;
  let sentUrl = '';
  let sentBody: unknown;
  globalThis.fetch = (async (url, init) => { sentUrl = String(url); sentBody = JSON.parse(String(init?.body));
    return { ok: true, json: async () => ({ ok: true }) } as Response; }) as typeof fetch;
  try {
    await bookGuestPlace(ID, { name: 'Helper', email: 'helper@example.com', phone: '', riding: false, pillion: false,
      guests: 0, guestNames: '', job: 'BBQ', notes: '' }, ['BBQ']);
    assert.ok(sentUrl.endsWith('/site-api/guest-charity-signup'));
    assert.equal((sentBody as { job: string }).job, 'BBQ');
  } finally { globalThis.fetch = original; }
});
