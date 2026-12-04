import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createElement as el, useContext } from 'react';
import { useClub, type ClubContextValue } from './clubContext';
import { DemoGuestPassSource } from './demoGuestPassSource';
import { DEFAULT_PREFS } from '../domain/notifications';
import { placesLeft } from '../domain/charity';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { buildDemoData } from './demoData';
import { createAppMode } from './appMode';
import { GuestPassRefusal } from './guestEventPassApi';

const req = createRequire(import.meta.url), { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class { } };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const now = new Date();
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async (_: string, s: string) => createHash('sha256').update(s).digest('hex') });
substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default }, AppState: { currentState: 'active', addEventListener: () => ({ remove() { } }) } });
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => { }, removeItem: async () => { } });
const mode = createAppMode({ getItem: async () => null, setItem: async () => { }, removeItem: async () => { } }, true);
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now } });
substitute('./ClubStore', { useClub });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local' });
substitute('./guestCharityApi', {});
substitute('./liveRideSource', { bindDemoLive() { } });
substitute('./guestPassPlatform', {
  canRememberGuestPass: false, guestPassStorage: null, guestPassCrypto: {
    randomBytes: async (n: number) => new Uint8Array(randomBytes(n)), sha256: async (s: string) => createHash('sha256').update(s).digest('hex')
  }
});
const liveId = randomUUID(), liveRide = randomUUID(), liveRequest = randomUUID();
let liveSid = randomUUID(), liveOwner = liveId;
const bearer = () => [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: liveOwner, session_id: liveSid })).toString('base64url'), 'eA'].join('.');
let authGate: Promise<void> | undefined, expiresAt = Math.floor(Date.now() / 1000) + 3600;
const storage = createGuardedAuthStorage({ getItem: () => null, setItem() { }, removeItem() { } }, 'auth');
const session = () => ({ user: { id: liveOwner }, access_token: bearer(), expires_at: expiresAt });
const base = buildDemoData(now);
const offer = { id: randomUUID(), hostId: 'm-spanner', place: 'Station', departsAt: new Date(Date.parse(base.rides.find(r => r.id === 'r-6')!.startsAt) - 3_600_000).toISOString(), cancelledAt: null, guests: [] };
substitute('./rideInTogether', { listRideIns: async () => [offer] });
const liveSeed = {
  ...base, members: base.members.map(m => m.id === 'm-torque' ? { ...m, id: liveId } : m),
  positions: base.positions.map(p => p.memberId === 'm-torque' ? { ...p, memberId: liveId } : p),
  rides: base.rides.map(r => r.id === 'r-6' ? { ...r, id: liveRide } : r)
};
let loaded = liveSeed, readOffline = false;
let signupRpc: ((name: string) => { error: Error | null }) | undefined;
let sessionError: { name: string; status: number } | null = null;
substitute('./supabase', {
  accountAuthStorage: () => storage, friendlyError: (e: unknown) => e, supabase: () => ({
    rpc: (name: string) => signupRpc?.(name),
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { } } } }),
      getSession: async () => {
        const s = session();
        await authGate;
        return { data: { session: sessionError ? null : s }, error: sessionError };
      },
    }
  })
});
substitute('./liveData', { loadClub: async () => { if (readOffline) throw Error('offline'); return { ...loaded }; } });
substitute('./notificationsApi', { loadNotificationPrefs: async () => null });
for (const path of ['./pushDevice', './reportPdfFile', './boardFilePick', './chat/media']) substitute(path, {});
const { LiveClubProvider } = req('./LiveClubProvider');
const { DemoClubProvider } = req('./DemoClubProvider'), { LendingHubProvider } = req('./lending/LendingHub'), { LostPropertyHubProvider } = req('./lostPropertyHub');
const pass: typeof import('./GuestEventPassProvider') = req('./GuestEventPassProvider');
const { useCharityPlaceWait, CharityPlaceWaitRuntime }: typeof import('./charityPlaceWaitContext') = req('./charityPlaceWaitContext');
const ride = 'r-6', yes = () => true;
const party = { riding: true, pillion: false, guests: 0, guestNames: '', notes: '', job: null };
function mount(isLive = false) {
  let club!: ClubContextValue, hook!: ReturnType<typeof useCharityPlaceWait>, guest!: ReturnType<typeof pass.useGuestEventPass>;
  let source!: NonNullable<React.ContextType<typeof DemoGuestPassSource>>, runtime!: NonNullable<React.ContextType<typeof CharityPlaceWaitRuntime>>;
  function Probe() {
    club = useClub();
    hook = useCharityPlaceWait();
    guest = pass.useGuestEventPass();
    source = useContext(DemoGuestPassSource)!;
    runtime = useContext(CharityPlaceWaitRuntime)!;
    return null;
  }
  const root = createRoot(container());
  function render(show = true) { flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(isLive ? LiveClubProvider : DemoClubProvider, null, el(pass.GuestEventPassProvider, null, show ? el(Probe) : null)))))); }
  render();
  return {
    club: () => club, hook: () => hook, guest: () => guest, source: () => source, runtime: () => runtime,
    persona: (id: string) => flushSync(() => club.signInAs(id)), render, end: () => flushSync(() => root.unmount())
  };
}
for (const ownerPref of [false, true]) test('actual manager promotion uses saved target rideChanges ' + ownerPref + ' after switching personas', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveNotificationPrefs!({ ...DEFAULT_PREFS, rideChanges: !ownerPref });
    const cap = c.places! - placesLeft(ride, h.source().read())! + 1;
    await h.club().saveCharity(ride, { ...c, places: cap });
    const form = { ...party, name: 'Booked visitor', email: 'book@example.invalid', phone: '' };
    const website = await h.club().bookGuestPlace(ride, form);
    assert.equal(placesLeft(ride, h.source().read()), 0);
    h.persona('m-spanner');
    assert.equal((h.club().data.notificationPrefs ?? DEFAULT_PREFS).rideChanges, true);
    await h.club().saveNotificationPrefs!({ ...DEFAULT_PREFS, rideChanges: ownerPref });
    const prep = await h.hook().beginWait(ride, 'new', yes);
    assert.ok(prep.status === 'ready');
    const result = await h.hook().submitWait(ride, prep.view.handle, party, true, yes);
    assert.equal(result.status, 'checked');
    assert.equal((await h.hook().queue(ride, null, null, yes)).status, 'unavailable');
    h.persona('m-torque');
    assert.equal(h.club().data.notificationPrefs!.rideChanges, !ownerPref);
    await h.club().removeWebsiteSignup(website!);
    const q = await h.hook().queue(ride, null, null, yes);
    assert.ok(q.status === 'ready');
    assert.equal(q.view.items.length, 1);
    assert.equal(q.view.items[0].canPromote, true);
    const serverRow = (await h.runtime().demo!.memberWait.queue('m-torque', ride)).items[0].request.id;
    const promoted = await h.hook().promoteWait(ride, q.view.items[0].request.selection, yes);
    assert.ok(promoted.status === 'checked');
    assert.equal(promoted.current.check.state, 'present');
    assert.equal(h.runtime().demo!.notificationEligible(serverRow), ownerPref);
    h.persona('m-spanner');
    assert.equal(h.club().data.notificationPrefs!.rideChanges, ownerPref);
    const mine = await h.hook().mine(ride, yes);
    assert.ok(mine.status === 'ready');
    assert.equal(mine.view.wait?.state, 'promoted');
    await h.club().withdrawCharity(ride);
    const gone = await h.hook().mine(ride, yes);
    assert.ok(gone.status === 'ready');
    assert.equal(gone.view.booking, null);
  } finally { h.end(); }
});

test('actual guest pass and member roster see a shared cap, helper role, selected promotion and later removal', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveCharity(ride, { ...c, places: c.places! - placesLeft(ride, h.source().read())! });
    const form = { ...party, name: 'Private visitor', email: 'guest@example.invalid', phone: '', job: c.jobs[0], riding: false };
    const original = await h.guest().reserve(ride, form, false);
    const helper = await h.guest().beginWait(ride, 'helper', yes);
    assert.ok(helper.status === 'ready');
    assert.equal(helper.view.helperJob, c.jobs[0]);
    const joined = await h.guest().submitWait(ride, helper.view.handle, { riding: true, pillion: false, guests: 0 }, true, false, yes);
    assert.ok(joined.status === 'checked' && joined.current.kind === 'booking');
    assert.equal(joined.current.pass.booking.riding, false);
    assert.equal(joined.current.wait?.state, 'waiting');
    const taken = h.source().read().websiteSignups!.find(s => s.rideId === ride && s.riding)!;
    await h.club().removeWebsiteSignup(taken.id);
    const q = await h.hook().queue(ride, null, null, yes);
    assert.ok(q.status === 'ready');
    const row = q.view.items.find(i => i.source === 'guest')!;
    assert.ok(row.canPromote);
    const outcome = await h.hook().promoteWait(ride, row.request.selection, yes);
    assert.ok(outcome.status === 'checked');
    const state = await h.guest().stateV2(ride, yes);
    assert.ok(state.status === 'ready' && state.view.kind === 'booking');
    assert.equal(state.view.pass.reference, original.receipt.reference);
    assert.equal(state.view.pass.booking.riding, true);
    h.persona('m-spanner');
    assert.equal((await h.guest().state(ride))?.reference, original.receipt.reference);
    h.persona('m-torque');
    const promoted = h.source().read().websiteSignups!.find(s => s.email === form.email)!;
    await h.club().removeWebsiteSignup(promoted.id);
    const removed = await h.guest().stateV2(ride, yes);
    assert.ok(removed.status === 'ready' && removed.view.kind === 'booking');
    assert.equal(removed.view.pass.booking.status, 'removed');
  } finally { h.end(); }
});

const liveRow = { id: liveRequest, version: 1, state: 'waiting', mode: 'new', joinedAt: now.toISOString(), reason: null, places: 1, job: null };
const projected = { items: [{ request: liveRow, label: 'Rider', canPromote: true, source: 'member' }], confirmed: [], nextCursor: null, nextConfirmedCursor: null, check: { state: 'notRequested' } };
const context = { mode: 'new', helperJob: null, contextToken: 'b'.repeat(64), occurrence: { startsAt: now.toISOString(), endsAt: null, location: null, allDay: false, cause: 'Kids' } };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const flush = () => new Promise<void>(r => setImmediate(r));

for (const kind of ['join', 'withdraw', 'promote'] as const) test('actual live provider recovers a lost ' + kind + ' through child remount using the pinned session and original body', async () => {
  loaded = liveSeed;
  liveOwner = liveId;
  liveSid = randomUUID();
  const original = globalThis.fetch, mutations: unknown[] = [], reads: string[] = [];
  let failCurrent = false;
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + bearer());
    const name = String(url).split('/').at(-1)!, body = JSON.parse(String(init?.body));
    if (name === 'charity_place_wait_context') return json({ context });
    if (name === 'my_charity_place_wait') {
      reads.push(name);
      if (failCurrent) throw Error('read failure');
      return json({ wait: liveRow, booking: null });
    }
    if (name === 'charity_place_wait_queue') {
      reads.push(name);
      return json(projected);
    }
    assert.equal(name, kind === 'join' ? 'join_charity_place_wait' : kind === 'withdraw' ? 'withdraw_charity_place_wait' : 'promote_charity_place_wait');
    mutations.push(body);
    if (mutations.length === 1) throw Error('accepted but reply lost');
    return json(kind === 'join' ? { requestId: body.p_request } : { requestId: body.p_request, operationId: body.p_operation, outcome: kind === 'promote' ? 'promoted' : 'withdrawn' });
  };
  const h = mount(true);
  try {
    await flush();
    h.render();
    assert.equal(h.club().me?.id, liveId);
    if (kind === 'join') {
      const prep = await h.hook().beginWait(liveRide, 'new', yes);
      assert.ok(prep.status === 'ready');
      assert.equal((await h.hook().submitWait(liveRide, prep.view.handle, party, true, yes)).status, 'unknown');
    } else if (kind === 'withdraw') {
      const own = await h.hook().mine(liveRide, yes);
      assert.ok(own.status === 'ready' && own.view.wait?.state === 'waiting');
      assert.equal((await h.hook().withdrawWait(liveRide, own.view.wait.selection, yes)).status, 'unknown');
    } else {
      const q = await h.hook().queue(liveRide, null, null, yes);
      assert.ok(q.status === 'ready');
      assert.equal((await h.hook().promoteWait(liveRide, q.view.items[0].request.selection, yes)).status, 'unknown');
      loaded = { ...liveSeed, positions: [] };
      await h.club().refresh();
      h.render();
      assert.equal((await h.hook().queue(liveRide, null, null, yes)).status, 'unavailable');
    }
    h.render(false);
    h.render(true);
    const entry = h.hook().pendingActions(liveRide)[0];
    assert.equal(entry.phase, 'unknown');
    const priorReads = reads.length;
    failCurrent = true;
    const ack = await h.hook().retryPending(liveRide, entry.handle, yes);
    assert.deepEqual(ack, { status: 'receiptOnly', outcome: kind === 'join' ? 'joined' : kind === 'withdraw' ? 'withdrawn' : 'promoted', reason: kind === 'promote' ? 'unavailable' : 'failed' });
    assert.deepEqual(mutations[1], mutations[0]);
    if (kind === 'promote') {
      assert.equal(reads.length, priorReads);
      assert.deepEqual(h.hook().pendingActions(liveRide), []);
    } else {
      failCurrent = false;
      const checked = await h.hook().retryPending(liveRide, entry.handle, yes);
      assert.ok(checked.status === 'checked' && 'booking' in checked.current);
      assert.equal(checked.current.booking, null);
      assert.equal(mutations.length, 2);
    }
  } finally {
    h.end();
    globalThis.fetch = original;
    loaded = liveSeed;
  }
});

test('actual live capacity refresh reports failure on demand, then ordinary save checks the server again', async () => {
  const settings = base.charityRides!.find(c => c.rideId === ride)!;
  const forCapacity = (places: number) => ({ ...liveSeed, charityRides: [{ ...settings, rideId: liveRide, places }],
    charitySignups: [], websiteSignups: [] });
  loaded = forCapacity(1); liveOwner = liveId; liveSid = randomUUID();
  const h = mount(true), sent: string[] = [];
  const full = 'The ride’s full.';
  try {
    await flush(); h.render();
    const withPassenger = { ...party, pillion: true };
    await assert.rejects(h.club().signUpCharity(liveRide, withPassenger), { message: full });
    readOffline = true;
    await h.club().refresh();
    await assert.rejects(h.club().refresh({ throwOnError: true }));
    readOffline = false; loaded = forCapacity(2);
    await h.club().refresh({ throwOnError: true }); await flush(); h.render();
    assert.equal(placesLeft(liveRide, h.club().data), 2);
    signupRpc = name => { sent.push(name); return { error: Error(full) }; };
    await assert.rejects(h.club().signUpCharity(liveRide, withPassenger), { message: full });
    assert.deepEqual(sent, ['sign_up_charity']);
  } finally { signupRpc = undefined; readOffline = false; loaded = liveSeed; h.end(); }
});
test('same-UID session replacement invalidates a pending live command and a delayed bearer acquisition', async () => {
  liveOwner = liveId;
  liveSid = randomUUID();
  loaded = liveSeed;
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    if (String(url).endsWith('charity_place_wait_context')) return json({ context });
    throw Error('reply lost');
  };
  const h = mount(true);
  let release: () => void = () => { };
  try {
    await flush();
    h.render();
    const prep = await h.hook().beginWait(liveRide, 'new', yes);
    assert.ok(prep.status === 'ready');
    assert.equal((await h.hook().submitWait(liveRide, prep.view.handle, party, true, yes)).status, 'unknown');
    const [entry] = h.hook().pendingActions(liveRide);
    const before = calls;
    authGate = new Promise<void>(r => { release = r; });
    const retry = h.hook().retryPending(liveRide, entry.handle, yes);
    await flush();
    liveSid = randomUUID();
    storage.observeAuthSession(session());
    release();
    assert.equal((await retry).status, 'superseded');
    assert.equal(calls, before);
    assert.deepEqual(h.hook().pendingActions(liveRide), []);
    assert.equal((await h.hook().retryPending(liveRide, entry.handle, yes)).status, 'refused');
  } finally {
    release();
    authGate = undefined;
    h.end();
    globalThis.fetch = original;
  }
});

test('obsolete member hook references cannot enumerate the replacement session journal or recover a command after disposal', async () => {
  loaded = liveSeed;
  liveOwner = liveId;
  liveSid = randomUUID();
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith('charity_place_wait_context') ? json({ context }) : Promise.reject(Error('lost'));
  const h = mount(true);
  let ended = false;
  try {
    await flush();
    h.render();
    const old = h.hook();
    liveSid = randomUUID();
    storage.observeAuthSession(session());
    h.render();
    const prep = await h.hook().beginWait(liveRide, 'new', yes);
    assert.ok(prep.status === 'ready');
    assert.equal((await h.hook().submitWait(liveRide, prep.view.handle, party, true, yes)).status, 'unknown');
    assert.deepEqual(old.pendingActions(liveRide), []);
    const newest = h.hook(), entry = newest.pendingActions(liveRide)[0];
    h.end();
    ended = true;
    assert.deepEqual(newest.pendingActions(liveRide), []);
    assert.equal((await newest.retryPending(liveRide, entry.handle, yes)).status, 'superseded');
  } finally {
    if (!ended) h.end();
    globalThis.fetch = original;
  }
});

test('expired live authorization clears current manager proof and withholds the next request', async () => {
  loaded = liveSeed;
  liveOwner = liveId;
  liveSid = randomUUID();
  const h = mount(true);
  const original = globalThis.fetch;
  let sent = 0, release!: () => void, entered!: () => void;
  const started = new Promise<void>(r => { entered = r; });
  try {
    await flush();
    h.render();
    globalThis.fetch = async () => {
      sent++;
      entered();
      await new Promise<void>(r => { release = r; });
      return json(projected);
    };
    // The SDK's pinned session expires while its private roster is in flight.
    expiresAt = Math.floor(Date.now() / 1000) + 5;
    const realNow = Date.now, at = realNow();
    try {
      const result = h.hook().queue(liveRide, null, null, yes);
      await started;
      Date.now = () => at + 10_000;
      release();
      assert.equal((await result).status, 'unavailable');
      assert.equal((await h.hook().queue(liveRide, null, null, yes)).status, 'unavailable');
      assert.equal(sent, 1);
    } finally { Date.now = realNow; }
  } finally {
    expiresAt = Math.floor(Date.now() / 1000) + 3600;
    release?.();
    globalThis.fetch = original;
    h.end();
  }
});
test('demo signout followed by the same persona loses an unknown exact command and wait-origin pass', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveCharity(ride, { ...c, places: c.places! - placesLeft(ride, h.source().read())! });
    h.persona('m-spanner');
    const guest = await h.guest().beginWait(ride, 'new', yes);
    assert.ok(guest.status === 'ready');
    const g = await h.guest().submitWait(ride, guest.view.handle, { ...party, name: 'Visitor', email: 'waiting@example.invalid', phone: '' }, true, false, yes);
    assert.ok(g.status === 'checked' && g.current.kind === 'waitingPass');
    assert.equal(await h.guest().state(ride), null);
    const impl = h.runtime().demo!.memberWait, join = impl.join;
    impl.join = async (...args) => {
      await join(...args);
      throw Error('reply lost after acceptance');
    };
    const prep = await h.hook().beginWait(ride, 'new', yes);
    assert.ok(prep.status === 'ready');
    assert.equal((await h.hook().submitWait(ride, prep.view.handle, party, true, yes)).status, 'unknown');
    const [pending] = h.hook().pendingActions(ride);
    assert.ok(pending);
    impl.join = join;
    await h.club().signOut();
    h.persona('m-spanner');
    assert.deepEqual(h.hook().pendingActions(ride), []);
    assert.equal((await h.hook().retryPending(ride, pending.handle, yes)).status, 'refused');
    assert.equal((await h.guest().stateV2(ride, yes)).status, 'unavailable');
    const latest = await h.hook().mine(ride, yes);
    assert.ok(latest.status === 'ready' && latest.view.wait?.state === 'waiting');
  } finally { h.end(); }
});

test('a fresh booked v2 read resolves a lost Buddy request, and cancellation permits a distinct deliberate request', async () => {
  const h = mount();
  try {
    h.persona('m-spanner');
    await h.guest().reserve(ride, { ...party, name: 'Visitor', email: 'buddy@example.invalid', phone: '' }, false);
    const publication = randomUUID();
    await h.guest().propose(ride, offer, publication, 'Rider', '');
    h.persona('m-torque');
    await h.guest().approve(ride, publication);
    await h.guest().join(ride, publication, true, 'Visitor', 1);
    const pass = await h.guest().state(ride);
    assert.ok(pass?.buddy?.selection);
    const intent = { publication, selection: pass.buddy.selection, request: randomUUID(), consent: true as const };
    const service = h.runtime().demo!.buddy;
    const request = service.request;
    service.request = async (...args) => {
      await request(...args);
      throw Error('lost Buddy acknowledgement');
    };
    await assert.rejects(h.guest().buddy.request(ride, intent), /lost Buddy/);
    service.request = request;
    const current = await h.guest().stateV2(ride, yes);
    assert.ok(current.status === 'ready' && current.view.kind === 'booking');
    assert.equal(current.view.pass.buddy?.status, 'requested');
    await h.guest().buddy.request(ride, intent);
    assert.deepEqual((await h.guest().buddy.review(ride)).map(r => r.request), [intent.request]);
    await h.guest().buddy.cancel(ride, intent.request);
    const next = { ...intent, request: randomUUID() };
    await h.guest().buddy.request(ride, next);
    const after = await h.guest().stateV2(ride, yes);
    assert.ok(after.status === 'ready' && after.view.kind === 'booking');
    assert.ok(after.view.pass.buddy?.status === 'requested');
    assert.equal(after.view.pass.buddy.request, next.request);
  } finally { h.end(); }
});

test('actual demo ordinary refusal frees its provisional pass for corrected details and new wait preparation', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const form = { ...party, name: 'Guest', email: 'taken@example.invalid', phone: '' };
    const existing = await h.club().bookGuestPlace(ride, form);
    for (const invalid of [{ ...form, name: '' }, form]) {
      await assert.rejects(h.guest().reserve(ride, invalid, false), invalid.name ? /already on the list/ : /Tell us your name/);
      assert.equal(h.guest().ordinaryBookingPending(ride), false);
      assert.deepEqual(await h.guest().known(), []);
    }
    h.render(false); h.render();
    const prep = await h.guest().beginWait(ride, 'new', yes);
    assert.ok(prep.status === 'ready');
    h.guest().discardWaitPreparation(ride, prep.view.handle);
    await h.guest().reserve(ride, { ...form, email: 'corrected@example.invalid' }, false);
    assert.equal((await h.guest().state(ride))?.booking.status, 'reserved');
    assert.ok(h.source().read().websiteSignups!.some(s => s.id === existing));
  } finally { h.end(); }
});
test('actual first observer loses an ordinary booking reply; its v1 helper can recover the same reservation', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    const form = { ...party, riding: false, job: c.jobs[0], name: 'Helper', email: 'helper@example.invalid', phone: '' };
    // An observer can throw even a recognized refusal after the canonical source already committed.
    const stop = h.source().subscribe(() => { throw new GuestPassRefusal('The ride’s full.'); });
    await assert.rejects(h.guest().reserve(ride, form, false), error => error instanceof Error && !(error instanceof GuestPassRefusal));
    assert.equal(h.guest().ordinaryBookingPending(ride), true);
    stop();
    assert.equal((await h.guest().beginWait(ride, 'new', yes)).status, 'unavailable');
    const state = await h.guest().stateV2(ride, yes);
    assert.ok(state.status === 'ready' && state.view.kind === 'booking');
    const helper = await h.guest().beginWait(ride, 'helper', yes);
    assert.ok(helper.status === 'ready');
    assert.equal(helper.view.helperJob, c.jobs[0]);
    h.guest().discardWaitPreparation(ride, helper.view.handle);
    assert.equal((await h.guest().reserve(ride, form, false)).receipt.reference, state.view.pass.reference);
    assert.equal(h.source().read().websiteSignups!.filter(s => s.email === form.email).length, 1);
  } finally { h.end(); }
});
test('an unavailable private own or manager read leaves ordinary helper signup and withdrawal usable', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const impl = h.runtime().demo!.memberWait;
    impl.queue = async () => { throw Error('private read offline'); };
    impl.mine = async () => { throw Error('private read offline'); };
    assert.equal((await h.hook().queue(ride, null, null, yes)).status, 'failed');
    h.persona('m-spanner');
    assert.equal((await h.hook().mine(ride, yes)).status, 'failed');
    const job = h.club().data.charityRides!.find(c => c.rideId === ride)!.jobs[0];
    await h.club().signUpCharity(ride, { ...party, riding: false, job });
    const row = () => h.source().read().charitySignups!.find(s => s.rideId === ride && s.memberId === 'm-spanner')!;
    assert.equal(row().job, job);
    assert.equal(row().riding, false);
    await h.club().withdrawCharity(ride);
    assert.ok(row().withdrawnAt);
  } finally { h.end(); }
});

test('guest hook keeps authenticated journal and provider lifecycle methods private', () => {
  const h = mount();
  try { for (const key of ['memberWait', 'session', 'activate', 'dispose', 'accountErased', 'proof']) assert.equal(key in h.guest(), false, key); } finally { h.end(); }
});

test('older own read and stale focus cannot remove the selection installed by a newer ready read', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveCharity(ride, { ...c, places: c.places! - placesLeft(ride, h.source().read())! });
    h.persona('m-spanner');
    const first = await h.hook().beginWait(ride, 'new', yes);
    assert.ok(first.status === 'ready');
    assert.equal((await h.hook().submitWait(ride, first.view.handle, party, true, yes)).status, 'checked');
    const impl = h.runtime().demo!.memberWait, mine = impl.mine;
    let release!: () => void;
    impl.mine = async (...args) => {
      const snap = await mine(...args);
      await new Promise<void>(r => { release = r; });
      return snap;
    };
    const old = h.hook().mine(ride, yes);
    await flush();
    const raw = h.source().read();
    h.source().publish({ ...raw });
    h.source().publish(raw);
    impl.mine = mine;
    const latest = await h.hook().mine(ride, yes);
    assert.ok(latest.status === 'ready' && latest.view.wait?.state === 'waiting');
    release();
    assert.equal((await old).status, 'superseded');
    assert.equal((await h.hook().mine(ride, () => false)).status, 'superseded');
    const withdrawn = await h.hook().withdrawWait(ride, latest.view.wait.selection, yes);
    assert.equal(withdrawn.status, 'checked');
  } finally { h.end(); }
});

test('retryable bearer refresh after a live acknowledgement keeps its read-only recovery', async () => {
  liveOwner = liveId; liveSid = randomUUID(); loaded = liveSeed;
  const original = globalThis.fetch, names: string[] = [];
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').at(-1)!;
    names.push(name);
    if (name === 'charity_place_wait_context') return json({ context });
    if (name === 'join_charity_place_wait') {
      sessionError = { name: 'AuthRetryableFetchError', status: 503 };
      return json({ requestId: JSON.parse(String(init?.body)).p_request });
    }
    return json({ wait: liveRow, booking: null });
  };
  const h = mount(true);
  try {
    await flush(); h.render();
    const prep = await h.hook().beginWait(liveRide, 'new', yes); assert.ok(prep.status === 'ready');
    const ack = await h.hook().submitWait(liveRide, prep.view.handle, party, true, yes);
    assert.deepEqual(ack, { status: 'receiptOnly', outcome: 'joined', reason: 'failed' });
    const [entry] = h.hook().pendingActions(liveRide); assert.equal(entry.phase, 'check-current');
    sessionError = null;
    assert.equal((await h.hook().retryPending(liveRide, entry.handle, yes)).status, 'checked');
    assert.deepEqual(names, ['charity_place_wait_context', 'join_charity_place_wait', 'my_charity_place_wait']);
  } finally { sessionError = null; globalThis.fetch = original; h.end(); }
});

test('an old guest facade cannot enumerate, read or forget replacement credentials', async () => {
  const h = mount();
  try {
    h.persona('m-torque'); const old = h.guest(), c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveCharity(ride, { ...c, places: c.places! - placesLeft(ride, h.source().read())! });
    h.persona('m-spanner');
    const prep = await h.guest().beginWait(ride, 'new', yes); assert.ok(prep.status === 'ready');
    const result = await h.guest().submitWait(ride, prep.view.handle, { ...party, name: 'Member guest', email: 'replacement@example.invalid', phone: '' }, true, false, yes);
    assert.ok(result.status === 'checked');
    const staleKnown = await old.known();
    await assert.rejects(old.forget(ride), /changed/);
    const current = await h.guest().stateV2(ride, yes);
    assert.ok(current.status === 'ready' && current.view.kind === 'waitingPass');
    assert.deepEqual(staleKnown, []);
    await assert.rejects(old.reserve(ride, { ...party, name: 'Old', email: 'old@example.invalid', phone: '' }, false));
  } finally { h.end(); }
});

test('cross-persona ordinary credentials require a currently valid canonical pass', async () => {
  const h = mount();
  try {
    h.persona('m-torque');
    const original = await h.guest().reserve(ride, { ...party, name: 'Booked', email: 'revoked@example.invalid', phone: '' }, false);
    const manager = h.guest(); h.persona('m-spanner');
    assert.ok(await h.guest().credential(ride));
    assert.equal(await manager.credential(ride), null);
    assert.equal(await manager.state(ride), null);
    h.persona('m-torque'); await h.guest().revoke(ride, original.receipt.reference);
    h.persona('m-spanner');
    assert.deepEqual(await h.guest().known(), []);
    assert.equal(await h.guest().credential(ride), null);
    assert.equal(await h.guest().state(ride), null);
  } finally { h.end(); }
});

test('leaving review mode retires wait authority before React disposes the old tree', async () => {
  await mode.startReview();
  const h = mount();
  try {
    h.persona('m-torque'); const c = h.club().data.charityRides!.find(c => c.rideId === ride)!;
    await h.club().saveCharity(ride, { ...c, places: c.places! - placesLeft(ride, h.source().read())! });
    h.persona('m-spanner'); const old = h.hook(), guest = h.guest();
    const prep = await old.beginWait(ride, 'new', yes); assert.ok(prep.status === 'ready');
    const changing = mode.endReview();
    const submitted = await old.submitWait(ride, prep.view.handle, party, true, yes);
    assert.equal(submitted.status, 'superseded');
    assert.deepEqual(old.pendingActions(ride), []);
    assert.equal((await guest.beginWait(ride, 'new', yes)).status, 'superseded');
    assert.equal((await h.runtime().demo!.memberWait.mine('m-spanner', ride)).wait, null);
    await changing; h.render(); assert.notEqual((await h.hook().beginWait(ride, 'new', yes)).status, 'ready');
  } finally { h.end(); await mode.endReview(); }
});

test('an expired ordinary demo credential is removed from cross-persona discovery', async t => {
  const h = mount();
  try {
    h.persona('m-torque');
    const { receipt } = await h.guest().reserve(ride, { ...party, name: 'Booked', email: 'expiry@example.invalid', phone: '' }, false);
    h.persona('m-spanner');
    assert.deepEqual(await h.guest().known(), [ride]);
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(receipt.expiresAt) });
    assert.deepEqual(await h.guest().known(), []);
    assert.equal(await h.guest().credential(ride), null);
    t.mock.timers.reset();
    h.persona('m-torque');
    assert.deepEqual(await h.guest().known(), []);
  } finally { h.end(); }
});

test('actual live member submission stops before fetch when the originating screen blurs during bearer acquisition', async () => {
  liveOwner = liveId; liveSid = randomUUID(); loaded = liveSeed;
  const original = globalThis.fetch, calls: string[] = [];
  globalThis.fetch = async url => {
    const name = String(url).split('/').at(-1)!;
    calls.push(name);
    return json({ context });
  };
  const h = mount(true);
  let release = () => { };
  try {
    await flush(); h.render();
    let focused = true;
    const prep = await h.hook().beginWait(liveRide, 'new', () => focused);
    assert.ok(prep.status === 'ready');
    authGate = new Promise<void>(r => { release = r; });
    const pending = h.hook().submitWait(liveRide, prep.view.handle, party, true, yes);
    await flush(); focused = false; release();
    assert.deepEqual(await pending, { status: 'superseded' });
    assert.deepEqual(calls, ['charity_place_wait_context']);
    assert.deepEqual(h.hook().pendingActions(liveRide), []);
  } finally { release(); authGate = undefined; globalThis.fetch = original; h.end(); }
});
