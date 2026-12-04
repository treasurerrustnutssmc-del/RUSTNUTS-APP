import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createElement as el, useLayoutEffect } from 'react';
import { ClubContext, useClub, type ClubContextValue } from './clubContext';
import { createDemoHomeSafeLifetime, createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { club, member, ride } from '../domain/stage4.testkit';
import { bookGuestPlace } from './charityActions';
import { forFamily } from './familyData';
import { createDemoGuestPassSource, DemoGuestPassSource } from './demoGuestPassSource';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { recognitionBase64 } from './guestHostRecognitionApi';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) { const id = req.resolve(name); req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module; }
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const publication = id(1), selection = id(2), request = id(3), recognition = id(4), media = id(5);
const input = { name: 'Synthetic guest', email: 'synthetic@example.test', phone: '', riding: true, pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
const segment = (marker: number, body: number[]) => [255, marker, 0, body.length + 2, ...body];
const jpeg = new Uint8Array([255, 216, ...segment(0xc0, [8, 0, 60, 0, 80, 1, 1, 17, 0]),
  ...segment(0xdb, [0, ...Array(64).fill(1)]), ...segment(0xc4, [0, 1, ...Array(15).fill(0), 0]),
  ...segment(0xda, [1, 1, 0, 0, 63, 0]), 1, 255, 217]);
const events: { name: string; args: unknown[] }[] = [];
let rpcResult: unknown = [], rpcWait: Promise<void> | undefined, photoWait: Promise<void> | undefined;
let authOwner = 'rider', authWait: Promise<void> | undefined, authCalls = 0;
let authStorage = createGuardedAuthStorage({ getItem: () => null, setItem: () => {}, removeItem: () => {} }, 'auth');
const transport = {
  book: async (credential: { rideId: string }) => ({ rideId: credential.rideId, reference: id(6), expiresAt: '2099-11-15T00:00:00Z' }),
  state: async () => null, join: async () => {}, photo: async () => ({ url: 'synthetic', expiresAt: '2099-11-15T00:00:00Z' }),
  buddyRequest: async (...args: unknown[]) => { events.push({ name: 'request', args }); },
  buddyCancel: async (...args: unknown[]) => { events.push({ name: 'cancel', args }); },
  buddyPhoto: async (...args: unknown[]) => { events.push({ name: 'photo', args }); await photoWait; return { url: 'synthetic-personal-photo', expiresAt: '2099-11-15T00:00:00Z' }; },
};
substitute('./ClubStore', { useClub });
substitute('./guestEventPassApi', { createGuestEventPassApi: () => transport });
substitute('./guestHostRecognitionApi', { createGuestHostRecognitionApi: () => ({}), recognitionBase64 });
substitute('./guestPassPlatform', { canRememberGuestPass: false, guestPassStorage: null,
  guestPassCrypto: { randomBytes: async (n: number) => new Uint8Array(randomBytes(n)), sha256: async (s: string) => createHash('sha256').update(s).digest('hex') } });
const session = new Date('2026-12-03T00:00:00Z');
substitute('./reviewMode', { demoSession: { now: () => session } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic-publishable-key' });
substitute('./supabase', { accountAuthStorage: () => authStorage, friendlyError: (error: unknown) => error, supabase: () => ({
  auth: { getSession: async () => { authCalls++; const owner = authOwner; await authWait;
    return { data: { session: { user: { id: owner }, access_token: `synthetic-${owner}` } }, error: null }; } },
  rpc: async (name: string, args: unknown) => { events.push({ name, args: [args] }); await rpcWait; return { data: rpcResult, error: null }; },
}) });
globalThis.fetch = async (input, init) => {
  const name = String(input).split('/').at(-1)!;
  events.push({ name, args: [JSON.parse(String(init?.body))] });
  assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer synthetic-${authOwner}`);
  await rpcWait;
  return new Response(JSON.stringify(rpcResult), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const demoOffer = { id: id(20), hostId: 'rider', place: 'Public station', departsAt: '2099-11-07T20:00:00Z', cancelledAt: null, guests: [] };
substitute('./rideInTogether', { listRideIns: async () => [demoOffer] });
const feature: typeof import('./GuestEventPassProvider') = req('./GuestEventPassProvider');

function fixture() {
  authOwner = 'rider'; authWait = undefined; authCalls = 0;
  authStorage = createGuardedAuthStorage({ getItem: () => null, setItem: () => {}, removeItem: () => {} }, 'auth');
  let data = club({ rides: [ride('event')] });
  let me = member('rider');
  const lifetime = createLiveHomeSafeLifetime(); lifetime.publishDirectory(data.members, me.id);
  let api!: ReturnType<typeof feature.useGuestEventPass>;
  function Probe() { const next = feature.useGuestEventPass(); useLayoutEffect(() => { api = next; }); return null; }
  const root = createRoot(container());
  function render() {
    const source = { isDemo: false, data, me } as ClubContextValue;
    flushSync(() => root.render(el(LiveHomeSafeLifetime.Provider, { value: lifetime },
      el(ClubContext.Provider, { value: source }, el(feature.GuestEventPassProvider, null, el(Probe))))));
  }
  render();
  return { api: () => api, lifetime,
    source(next: typeof data) { data = next; lifetime.publishDirectory(data.members, me.id); render(); },
    switch(id: string) { me = member(id); lifetime.publishDirectory(data.members, me.id); lifetime.session(id); render(); },
    data: () => data, end() { flushSync(() => root.unmount()); } };
}

test('provider dispatches exact guest and member Buddy contracts and parses current review rows', async () => {
  events.length = 0; rpcResult = []; rpcWait = undefined; photoWait = undefined;
  const h = fixture();
  try {
    await h.api().reserve('event', input, false);
    const credential = await h.api().credential('event');
    const intent = { publication, selection, request, consent: true as const };
    await h.api().buddy.request('event', intent);
    await h.api().buddy.cancel('event', request);
    await h.api().buddy.photo('event', request, publication, recognition, media);
    await h.api().buddy.offer('event', request, recognition, true);
    await h.api().buddy.confirm('event', request, recognition);
    await h.api().buddy.end('event', request);
    assert.deepEqual(events.slice(0, 3), [
      { name: 'request', args: [credential, intent] }, { name: 'cancel', args: [credential, request] },
      { name: 'photo', args: [credential, request, publication, recognition, media] },
    ]);
    assert.deepEqual(events.slice(3), [
      { name: 'offer_guest_ride_buddy', args: [{ p_ride: 'event', p_request: request, p_recognition: recognition, p_consent: true }] },
      { name: 'confirm_guest_ride_buddy', args: [{ p_ride: 'event', p_request: request, p_expected_recognition: recognition }] },
      { name: 'end_guest_ride_buddy', args: [{ p_ride: 'event', p_request: request }] },
    ]);
    rpcResult = [{ request, publication, status: 'requested', displayName: 'Chosen name', people: 1 }];
    assert.deepEqual(await h.api().buddy.review('event'), rpcResult);
    rpcResult = [{ ...(rpcResult as object[])[0], email: 'private@example.test' }];
    await assert.rejects(h.api().buddy.review('event'));
  } finally { h.end(); }
});

test('a personal photo result cannot survive forget or an account A-to-B-to-A lifetime change', async () => {
  for (const change of ['forget', 'account'] as const) {
    events.length = 0; rpcWait = undefined;
    const h = fixture(); let release!: () => void;
    try {
      await h.api().reserve('event', input, false);
      photoWait = new Promise<void>(resolve => { release = resolve; });
      const pending = h.api().buddy.photo('event', request, publication, recognition, media);
      const rejected = assert.rejects(pending, /changed|unavailable|refresh/i);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(events.at(-1)?.name, 'photo');
      if (change === 'forget') await h.api().forget('event');
      else { h.lifetime.session('sec'); h.lifetime.session('rider'); }
      release(); await rejected;
    } finally { release?.(); photoWait = undefined; h.end(); }
  }
});

test('a member review response cannot survive a current role change or provider disposal', async () => {
  for (const change of ['role', 'dispose'] as const) {
    const h = fixture(); let release!: () => void;
    rpcResult = [{ request, publication, status: 'requested', displayName: 'Chosen name', people: 1 }];
    rpcWait = new Promise<void>(resolve => { release = resolve; });
    const pending = h.api().buddy.review('event');
    const rejected = assert.rejects(pending, /changed|unavailable|refresh/i);
    await new Promise(resolve => setImmediate(resolve));
    if (change === 'role') h.source({ ...h.data(), positions: [] });
    else h.end();
    release(); await rejected; rpcWait = undefined;
    if (change === 'role') h.end();
  }
});

for (const transition of ['erasure', 'photo-approver-erasure', 'family', 'batched-source'] as const)
test(`the real pass provider preserves authoritative demo lifecycle through ${transition}`, async () => {
  let data = club({ rides: [ride('event', { startsAt: '2099-11-08T01:00:00Z' })],
    charityRides: [{ rideId: 'event', cause: 'Public cause', about: '', closesOn: null, jobs: [], places: null, website: true }] });
  data = { ...data, members: [...data.members, member('family', { status: 'family' })] };
  const rawSource = createDemoGuestPassSource(data);
  let me = member('rider');
  const lifetime = createDemoHomeSafeLifetime(me, data.members);
  let api!: ReturnType<typeof feature.useGuestEventPass>;
  function Probe() { const next = feature.useGuestEventPass(); useLayoutEffect(() => { api = next; }); return null; }
  const root = createRoot(container());
  function render() {
    const source = { isDemo: true, data: me.status === 'family' ? forFamily(data, me) : data, me,
      bookGuestPlace: async (rideId: string, form: typeof input) => {
        data = bookGuestPlace({ data, me: null, today: '2026-12-03', now: new Date().toISOString() }, rideId, form);
        rawSource.publish(data); render(); return data.websiteSignups!.at(-1)!.id;
      },
    } as ClubContextValue;
    flushSync(() => root.render(el(DemoHomeSafeLifetime.Provider, { value: lifetime },
      el(DemoGuestPassSource.Provider, { value: rawSource },
        el(ClubContext.Provider, { value: source }, el(feature.GuestEventPassProvider, null, el(Probe)))))));
  }
  const signIn = (id: string) => { me = data.members.find(m => m.id === id)!; lifetime.select(id); render(); };
  render();
  try {
    await api.reserve('event', input, false);
    await api.propose('event', demoOffer, publication, 'Chosen host name', 'At the sign');
    signIn('sec'); await api.approve('event', publication);
    await api.join('event', publication, true, 'Chosen guest name', 1);
    const scope = (await api.state('event'))!.buddy!;
    await api.buddy.request('event', { publication, selection: scope.selection!, request, consent: true });
    const photoVersion = transition === 'photo-approver-erasure' ? recognition : null;
    if (photoVersion) {
      signIn('rider');
      await api.recognition.prepare(publication, media, 'portrait', jpeg);
      await api.recognition.prepare(publication, id(7), 'bike', jpeg);
      await api.recognition.propose(publication, photoVersion, media, id(7), 'Synthetic blue bike', true);
      signIn('tre'); await api.recognition.approve(publication, photoVersion);
    }
    signIn('rider'); await api.buddy.offer('event', request, photoVersion, true);
    signIn('sec'); await api.buddy.confirm('event', request, photoVersion);
    assert.equal((await api.state('event'))!.buddy!.status, 'confirmed');
    if (transition === 'photo-approver-erasure') {
      const before = (await api.state('event'))!, roster = rawSource.read().members;
      assert.equal(before.buddy!.recognition, recognition);
      assert.match((await api.buddy.photo('event', request, publication, recognition, media)).url, /^data:image\/jpeg;base64,/);
      lifetime.erase('tre'); // Publication and Buddy approvals belong to sec, not this erased photo approver.
      assert.equal(rawSource.read().members, roster, 'the trusted erase precedes any authoritative roster change');
      assert.ok(roster.some(person => person.id === 'tre'));
      await assert.rejects(api.buddy.photo('event', request, publication, recognition, media), /unavailable/i);
      const after = (await api.state('event'))!;
      assert.deepEqual(after.buddy, { publication, selection: scope.selection, request, status: 'confirmed' });
      assert.equal(after.meetups[0].recognition, undefined);
      assert.deepEqual(after.booking, before.booking); assert.deepEqual(after.meetup, before.meetup); assert.equal(after.reference, before.reference);
      assert.equal(after.meetups[0].hostName, 'Chosen host name');
      rawSource.publish({ ...data, members: data.members.filter(person => person.id !== 'tre') });
      rawSource.publish(data); // A roster restoration cannot revive the erased identity's photo approval.
      signIn('rider');
      assert.deepEqual((await api.state('event'))!.buddy, after.buddy);
      assert.equal((await api.state('event'))!.meetups[0].recognition, undefined);
      await assert.rejects(api.buddy.photo('event', request, publication, recognition, media), /unavailable/i);
      await assert.rejects(api.photo('event', publication, recognition, media), /unavailable/i);
      assert.equal((await api.buddy.review('event'))[0].status, 'confirmed');
    } else if (transition === 'erasure') {
      lifetime.erase('sec'); // The trusted event emitted only after deleteMyAccount succeeds.
      signIn('rider');
      assert.deepEqual((await api.state('event'))!.buddy, { status: 'ended' });
      assert.deepEqual(await api.buddy.review('event'), []);
    } else if (transition === 'family') {
      signIn('family');
      assert.equal((await api.state('event'))!.booking.status, 'reserved');
      assert.equal((await api.state('event'))!.buddy!.status, 'confirmed');
      signIn('rider'); assert.equal((await api.state('event'))!.buddy!.status, 'confirmed');
    } else {
      rawSource.publish({ ...data, rideCalls: [{ rideId: 'event', state: 'off', reason: '', newDay: null, calledBy: null, calledAt: new Date().toISOString() }] });
      rawSource.publish(data); // Both source commits precede any React render or guest read.
      assert.equal((await api.state('event'))!.buddy!.status, 'ended');
    }
  } finally { flushSync(() => root.unmount()); }
});

test('a live member operation is not dispatched when its account changes during token acquisition', async () => {
  const h = fixture(); let release!: () => void;
  events.length = 0; rpcWait = undefined; rpcResult = null;
  authWait = new Promise<void>(resolve => { release = resolve; });
  const pending = h.api().buddy.offer('event', request, null, true).then(() => 'fulfilled', () => 'rejected');
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(authCalls, 1, 'the operation must obtain and bind its original actor session before dispatch');
    authOwner = 'sec'; h.lifetime.session('sec');
    await authStorage.storage.setItem('auth', JSON.stringify({ user: { id: 'sec' }, access_token: 'synthetic-sec' }));
    release(); assert.equal(await pending, 'rejected'); assert.deepEqual(events, []);
  } finally { release(); authWait = undefined; await pending; h.end(); }
});
