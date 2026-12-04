import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useContext, useLayoutEffect } from 'react';
import type { HubBedWaitlistCommand, HubBedWaitlistJoin, HubBedWaitlistOwn } from '../domain/hubBedWaitlist';
import { ClubContext, useClub, type ClubContextValue } from './clubContext';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { createAppMode } from './appMode';
import { buildDemoData } from './demoData';
import { DemoGuestPassSource } from './demoGuestPassSource';

const req = createRequire(import.meta.url), { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) {
  const path = req.resolve(name); req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const actor = id(12), sessionId = id(15), liveRide = id(17), requestId = id(18), operationId = id(19);
const now = new Date(), seed = buildDemoData(now);
let uuidCalls = 0;
substitute('expo-crypto', { randomUUID: () => id(++uuidCalls + 400), CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_alg: string, s: string) => createHash('sha256').update(s).digest('hex') });
substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, true);
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local-only' });
substitute('./liveRideSource', { bindDemoLive() {} }); substitute('./guestCharityApi', {});
let storage = makeStorage(), getSessionWait: Promise<void> | undefined;
function makeStorage() { return createGuardedAuthStorage({ getItem: () => null, setItem() {}, removeItem() {} }, 'test-auth'); }
const token = (sid: string, seq = 1, sub = actor) => [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub, session_id: sid, iat: seq })).toString('base64url'), 'eA'].join('.');
let credential = token(sessionId);
const ordinaryRpcCalls: { name: string; args: unknown }[] = [];
substitute('./supabase', { accountAuthStorage: () => storage, friendlyError: (error: unknown) => error, supabase: () => ({
  rpc: async (name: string, args: unknown) => { ordinaryRpcCalls.push({ name, args }); return { data: null, error: null }; },
  auth: {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    getSession: async () => { const access_token = credential; await getSessionWait; return { data: { session: { user: { id: actor }, access_token } }, error: null }; },
} }) });
const feature: typeof import('./HubBedWaitlistProvider') = req('./HubBedWaitlistProvider');
const { HubBedWaitlistDemoContext }: typeof import('./hubBedWaitlistDemoContext') = req('./hubBedWaitlistDemoContext');
const { DemoClubProvider } = req('./DemoClubProvider');
const { LendingHubProvider } = req('./lending/LendingHub'), { LostPropertyHubProvider } = req('./lostPropertyHub');
const ordinaryClubData = { ...seed, members: seed.members.map(member => member.id === 'm-crank' ? { ...member, id: actor } : member),
  rides: seed.rides.map(ride => ride.id === 'r-4' ? { ...ride, id: liveRide } : ride),
  hubRegistrations: [], rideHubs: seed.rideHubs!.map(hub => ({ ...hub, rideId: liveRide, beds: 1, closesOn: null })),
  signupCounts: [{ rideId: liveRide, hubRiders: 1, hubPillions: 0, hubGroup: 1, hubGroupBeds: 1, hubOwn: 0, hubCamping: 0, hubDay: 0,
    charityRiding: 0, charityPillions: 0, charityGuests: 0, charityHelping: 0, charityPeople: 0,
    websiteRiding: 0, websitePillions: 0, websiteGuests: 0, websiteHelping: 0, websitePeople: 0, websiteSignups: 0 }] };
substitute('./liveData', { loadClub: async () => ({ ...ordinaryClubData }) });
substitute('./notificationsApi', { loadNotificationPrefs: async () => null });
for (const path of ['./pushDevice', './reportPdfFile', './boardFilePick', './chat/media']) substitute(path, {});
const { LiveClubProvider }: typeof import('./LiveClubProvider') = req('./LiveClubProvider');

for (const action of ['register', 'withdraw'] as const) test('ordinary live provider dispatches canonical ' + action + ' with an incomplete bulk roster', async () => {
  const root = createRoot(container()), originalFetch = globalThis.fetch;
  const booking = { staying: 'group' as const, pillion: false, shareWith: '', notes: 'Original' };
  let club!: ClubContextValue;
  let waitlist!: ReturnType<typeof feature.useHubBedWaitlist>;
  function Probe() { club = useClub(); waitlist = feature.useHubBedWaitlist(); return null; }
  const render = () => flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null,
    el(LiveClubProvider, { children: el(feature.HubBedWaitlistProvider, null, el(Probe)) })))));
  try {
    storage = makeStorage(); credential = token(sessionId); getSessionWait = undefined;
    ordinaryRpcCalls.length = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url).split('/').at(-1), 'hub_bed_waitlist_state');
      assert.deepEqual(JSON.parse(String(init?.body)), { p_ride: liveRide, p_request: null });
      return json({ rideId: liveRide, eventGeneration: id(21), capacity: { beds: 1, taken: 1 },
        registration: { generation: id(22), booking }, request: { state: 'absent', id: null } });
    };
    render(); await new Promise<void>(resolve => setImmediate(resolve)); render();
    assert.equal(club.me?.id, actor);
    assert.deepEqual(club.data.hubRegistrations, []);
    assert.deepEqual((await waitlist.api.state(liveRide)).registration?.booking, booking);
    if (action === 'register') {
      await club.registerHub(liveRide, { ...booking, notes: 'Updated notes' });
      assert.deepEqual(ordinaryRpcCalls, [{ name: 'register_hub', args: {
        p_ride: liveRide, p_staying: 'group', p_pillion: false, p_share_with: null, p_notes: 'Updated notes' } }]);
    } else {
      await club.withdrawHub(liveRide);
      assert.deepEqual(ordinaryRpcCalls, [{ name: 'withdraw_hub', args: { p_ride: liveRide } }]);
    }
  } finally { root.unmount(); globalThis.fetch = originalFetch; }
});
function mount(isLive = false) {
  let club!: ClubContextValue, view!: ReturnType<typeof feature.useHubBedWaitlist>;
  let store: React.ContextType<typeof HubBedWaitlistDemoContext>, source: React.ContextType<typeof DemoGuestPassSource>;
  let demoLifetime: React.ContextType<typeof DemoHomeSafeLifetime>;
  storage = makeStorage(); credential = token(sessionId); getSessionWait = undefined;
  const lifetime = createLiveHomeSafeLifetime(storage.sessionIdentity);
  const disconnect = lifetime.connectSessionIdentity(); storage.sessionIdentity.observe(actor, sessionId); lifetime.session(actor);
  let data = { ...seed, rides: seed.rides.map(r => r.id === 'r-4' ? { ...r, id: liveRide } : r),
    rideHubs: seed.rideHubs!.map(h => ({ ...h, rideId: liveRide })),
    members: seed.members.map(m => m.id === 'm-torque' ? { ...m, id: actor } : m),
    positions: seed.positions.map(p => p.memberId === 'm-torque' ? { ...p, memberId: actor } : p) };
  lifetime.publishDirectory(data.members, actor);
  function Probe() {
    club = useClub(); store = useContext(HubBedWaitlistDemoContext); source = useContext(DemoGuestPassSource);
    demoLifetime = useContext(DemoHomeSafeLifetime);
    const value = feature.useHubBedWaitlist(); useLayoutEffect(() => { view = value; }); return null;
  }
  const root = createRoot(container());
  function render(show = true) {
    const children = el(feature.HubBedWaitlistProvider, null, show ? el(Probe) : null);
    flushSync(() => root.render(isLive ? el(ClubContext.Provider, { value: { isDemo: false, me: data.members.find(m => m.id === actor),
      data, today: now.toISOString().slice(0, 10) } as ClubContextValue }, el(LiveHomeSafeLifetime.Provider, { value: lifetime }, children))
      : el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(DemoClubProvider, null, children)))));
  }
  render();
  const persona = (id: string) => flushSync(() => club.signInAs(id));
  return { view: () => view, club: () => club, source: () => source!, store: () => store!, demoLifetime: () => demoLifetime!, lifetime, render, persona,
    removeDirectoryRow() { data = { ...data, members: data.members.filter(m => m.id !== actor) }; lifetime.publishDirectory(data.members, actor); render(); },
    loseRole() { data = { ...data, positions: [] }; render(); },
    suspend() { data = { ...data, members: data.members.map(m => m.id === actor ? { ...m, approval: 'suspended' } : m) }; lifetime.publishDirectory(data.members, actor); render(); },
    end() { root.unmount(); disconnect(); } };
}
const group = { staying: 'group' as const, pillion: false, shareWith: 'Jo', notes: '' };
function input(s: HubBedWaitlistOwn): HubBedWaitlistJoin { return { requestId, expectedEvent: s.eventGeneration!,
  expectedRegistration: s.registration!.generation, pillion: true, shareWith: '', notes: 'original', consent: true }; }

test('actual batched canonical actions rotate each accepted write exactly once; subscribers read matching booking and generation', async () => {
  const h = mount(); h.persona('m-torque');
  try {
    const api = h.view().api, before = await api.state('r-4'); assert.equal(before.registration!.generation, null);
    const seen: Promise<HubBedWaitlistOwn>[] = [];
    const observer = h.store().forActor('m-torque', h.view().capture());
    const unsubscribe = h.store().subscribe(() => { seen.push(observer.state('r-4')); });
    const calls = uuidCalls;
    let writes!: Promise<unknown>[];
    flushSync(() => { writes = [h.club().registerHub('r-4', group), h.club().registerHub('r-4', group), h.club().withdrawHub('r-4')]; });
    await Promise.all(writes); unsubscribe();
    assert.equal(uuidCalls - calls, 3);
    assert.deepEqual((await Promise.all(seen)).map(s => s.registration), [
      { generation: id(calls + 401), booking: group }, { generation: id(calls + 402), booking: group }, { generation: id(calls + 403), booking: null }]);
    const latest = await api.state('r-4'); await assert.rejects(h.club().withdrawHub('r-4'));
    assert.deepEqual((await api.state('r-4')).registration, latest.registration);
    assert.equal(uuidCalls - calls, 3);
  } finally { h.end(); }
});

test('self promotion uses the same canonical bridge and a Family persona cannot remove the request; a replaced persona loses its journal', async () => {
  const h = mount(); h.persona('m-torque');
  try {
    const hub = h.club().data.rideHubs![0]; await h.club().saveHub('r-4', { ...hub, beds: 2 });
    await h.club().registerHub('r-4', { ...group, staying: 'own' });
    const old = h.view(); const i = input(await old.api.state('r-4'));
    const cmd: HubBedWaitlistCommand = { kind: 'join', rideId: 'r-4', intent: i };
    old.pending.remember(cmd); await old.api.join('r-4', i);
    h.render(false); h.render(true);
    assert.deepEqual(h.view().pending.get('r-4', 'join'), cmd);
    assert.throws(() => h.view().pending.remember({ ...cmd, intent: { ...i, notes: 'edited' } }), { code: 'conflict' });
    assert.equal((await h.view().api.join('r-4', i)).state, 'waiting'); h.view().pending.settle(cmd);
    h.persona('m-kerry'); assert.equal(h.club().level, 'family');
    assert.ok(h.club().data.members.length < h.source().read().members.length);
    await assert.rejects(h.view().api.review('r-4'), { code: 'unavailable' });
    h.persona('m-torque');
    assert.equal(old.capture()(), false); assert.equal((await h.view().api.state('r-4')).request.state, 'waiting');
    await h.club().saveHub('r-4', { ...hub, beds: null });
    const api = h.view().api, cmd2 = { operationId, requestId, expectedVersion: 1 }, calls = uuidCalls;
    const observed: Promise<HubBedWaitlistOwn>[] = [];
    const off = h.store().subscribe(() => { observed.push(api.state('r-4')); });
    const receipt = await api.promote('r-4', cmd2); off();
    assert.equal(receipt.outcome, 'promoted'); assert.equal(uuidCalls - calls, 1);
    assert.equal(observed.length, 1); assert.equal((await observed[0]).request.state, 'promoted');
    assert.deepEqual((await observed[0]).registration, { generation: receipt.registrationGeneration,
      booking: { staying: 'group', pillion: true, shareWith: '', notes: 'original' } });
    assert.deepEqual(await api.promote('r-4', cmd2), receipt);
    assert.equal(uuidCalls - calls, 1);
  } finally { h.end(); }
});

test('a retained demo mutation cannot adopt a receipt after batched persona ABA', async () => {
  const h = mount(); h.persona('m-torque');
  try {
    const hub = h.club().data.rideHubs![0]; await h.club().saveHub('r-4', { ...hub, beds: 2 });
    const original = h.view(), i = input(await original.api.state('r-4'));
    await original.api.join('r-4', i);
    const cmd = { operationId, requestId, expectedVersion: 1 };
    original.pending.remember({ kind: 'promote', rideId: 'r-4', action: cmd });
    const reply = original.api.promote('r-4', cmd);
    flushSync(() => { h.club().signInAs('m-kerry'); h.club().signInAs('m-torque'); });
    await assert.rejects(reply, { code: 'account_changed' });
    assert.equal(original.pending.get('r-4', 'promote', requestId), null);
    assert.ok(h.view().capture()());
  } finally { h.end(); }
});

test('an ordinary write in the same batch preserves the promoted canonical booking and generation', async () => {
  const h = mount(); h.persona('m-torque');
  try {
    const hub = h.club().data.rideHubs![0]; await h.club().saveHub('r-4', { ...hub, beds: 2 });
    await h.club().registerHub('r-4', { ...group, staying: 'own' });
    const api = h.view().api, i = input(await api.state('r-4')); await api.join('r-4', i);
    await h.club().saveHub('r-4', { ...hub, beds: null }); h.render();
    let work!: ReturnType<typeof api.promote>, rules!: Promise<void>;
    flushSync(() => { work = api.promote('r-4', { operationId, requestId, expectedVersion: 1 }); rules = h.club().acceptPostingRules(); });
    const [receipt] = await Promise.all([work, rules]);
    assert.equal(receipt.outcome, 'promoted');
    assert.deepEqual((await api.state('r-4')).registration, { generation: receipt.registrationGeneration,
      booking: { staying: 'group', pillion: true, shareWith: '', notes: 'original' } });
  } finally { h.end(); }
});

test('a selected demo persona recovers its acknowledgement through roster removal and restoration until erasure', async () => {
  const h = mount(); h.persona('m-torque');
  try {
    const hub = h.club().data.rideHubs![0]; await h.club().saveHub('r-4', { ...hub, beds: 2 });
    const full = h.source().read(), original = h.view(), i = input(await original.api.state('r-4'));
    const cmd: HubBedWaitlistCommand = { kind: 'join', rideId: 'r-4', intent: i };
    original.pending.remember(cmd); await original.api.join('r-4', i);
    const removed = { ...full, members: full.members.filter(m => m.id !== 'm-torque') };
    const old = h.demoLifetime().capturePersona('m-torque');
    flushSync(() => { h.source().publish(removed); h.club().demoClearBio!('m-gravel'); });
    assert.equal(h.club().me, null);
    assert.equal(old(), false); assert.ok(original.capture()()); assert.deepEqual(h.view().pending.get('r-4', 'join'), cmd);
    const own = await h.view().api.state('r-4', requestId);
    assert.ok(own.request.state === 'closed'); assert.equal(own.request.reason, 'ineligible');
    assert.ok(!('notes' in own.request)); assert.equal(own.registration, null);
    await assert.rejects(h.view().api.review('r-4'), { code: 'unavailable' });
    flushSync(() => { h.source().publish(full); h.club().demoClearBio!('m-gravel'); });
    assert.equal(h.club().me?.id, 'm-torque');
    assert.deepEqual(h.view().pending.get('r-4', 'join'), cmd); assert.deepEqual(await h.view().api.join('r-4', i), own.request);
    h.demoLifetime().erase('m-torque');
    assert.equal(h.view().pending.get('r-4', 'join'), null); assert.equal(original.capture()(), false);
  } finally { h.end(); }
});

const absent = { state: 'absent', operationId };
const receipt = { operationId, rideId: liveRide, requestId, kind: 'promote', outcome: 'capacity_unavailable', requestVersion: 1, registrationGeneration: null };
const command: HubBedWaitlistCommand = { kind: 'promote', rideId: liveRide, action: { operationId, requestId, expectedVersion: 1 } };
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });

for (const loseReply of [false, true]) test('post-dispatch role loss preserves ' + (loseReply ? 'uncertainty after transport loss' : 'a committed minimal receipt'), async () => {
  const h = mount(true), before = globalThis.fetch;
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(r => { release = r; }), started = new Promise<void>(r => { entered = r; });
  const promoted = { ...receipt, outcome: 'promoted', requestVersion: 2, registrationGeneration: id(36) };
  globalThis.fetch = async () => { entered(); await gate; if (loseReply) throw new TypeError('Lost receipt'); return json(promoted); };
  try {
    h.view().pending.remember(command);
    const result = h.view().api.promote(liveRide, command.action);
    await started; h.loseRole(); release();
    if (loseReply) await assert.rejects(result, { code: 'uncertain' }); else assert.deepEqual(await result, promoted);
    assert.deepEqual(h.view().pending.get(liveRide, 'promote'), command);
  } finally { release(); globalThis.fetch = before; h.end(); }
});

const priorJoin: HubBedWaitlistJoin = { requestId, expectedEvent: id(31), expectedRegistration: null,
  consent: true, pillion: false, notes: 'original', shareWith: '' };
for (const kind of ['join', 'promote'] as const) test('after access loss a preliminary absent ' + kind + ' lookup cannot settle the original command', async () => {
  const h = mount(true), before = globalThis.fetch;
  const cmd: HubBedWaitlistCommand = kind === 'join' ? { kind, intent: priorJoin, rideId: liveRide } : command;
  globalThis.fetch = async url => {
    const name = String(url).split('/').at(-1);
    if (kind === 'promote') { assert.equal(name, 'hub_bed_waitlist_operation'); return json(absent); }
    assert.equal(name, 'hub_bed_waitlist_state'); return json({ rideId: liveRide, eventGeneration: id(31), registration: { generation: null, booking: null },
      capacity: { beds: 2, taken: 2 }, request: { id: requestId, state: 'absent' } });
  };
  try {
    h.view().pending.remember(cmd); h.suspend();
    await assert.rejects(kind === 'join' ? h.view().api.join(liveRide, priorJoin) : h.view().api.promote(liveRide, command.action), { code: 'uncertain' });
    assert.deepEqual(h.view().pending.get(liveRide, kind), cmd);
  } finally { globalThis.fetch = before; h.end(); }
});

test('a dispatched join cannot disclose its waiting result or settle as refused after eligibility loss', async () => {
  const h = mount(true), before = globalThis.fetch;
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(r => { release = r; }), started = new Promise<void>(r => { entered = r; });
  const waiting = { id: requestId, state: 'waiting', version: 1, rideId: liveRide, joinedAt: now.toISOString(),
    expectedEvent: priorJoin.expectedEvent, expectedRegistration: null, pillion: false, notes: priorJoin.notes, shareWith: '' };
  globalThis.fetch = async () => { entered(); await gate; return json(waiting); };
  try {
    h.view().pending.remember({ kind: 'join', rideId: liveRide, intent: priorJoin });
    const result = h.view().api.join(liveRide, priorJoin);
    await started; h.suspend(); release(); await assert.rejects(result, { code: 'uncertain' });
    assert.ok(h.view().pending.get(liveRide, 'join'));
  } finally { release(); globalThis.fetch = before; h.end(); }
});

test('pinned live dispatch rejects delayed identity ABA, same-owner session replacement and an older stored token', async () => {
  for (const scenario of ['aba', 'replacement', 'stored'] as const) {
    const h = mount(true), old = h.view(), before = globalThis.fetch;
    let release!: () => void, calls = 0;
    globalThis.fetch = async () => { calls++; return json(absent); };
    try {
      getSessionWait = new Promise<void>(r => { release = r; });
      if (scenario === 'stored') { storage.sessionIdentity.observe(actor, id(99)); h.render(); }
      h.view().pending.remember(command);
      const check = h.view().api.operation(liveRide, operationId);
      if (scenario === 'aba') { storage.sessionIdentity.observe(id(88), id(89)); storage.sessionIdentity.observe(actor, sessionId); }
      if (scenario === 'replacement') storage.sessionIdentity.observe(actor, id(99));
      release(); await assert.rejects(check, { code: 'account_changed' }); assert.equal(calls, 0);
      if (scenario !== 'stored') { assert.equal(old.pending.get(liveRide, 'promote', requestId), null); assert.equal(old.capture()(), false); }
    } finally { release(); globalThis.fetch = before; h.end(); }
  }
});

test('same-session refresh, uncertain mutation and absent check preserve the exact remounted operation; role loss allows only a minimal receipt', async () => {
  const h = mount(true), before = globalThis.fetch;
  const calls: string[] = []; let known = false, loseReply = true, expectedToken = credential;
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + expectedToken);
    const name = String(url).split('/').at(-1)!; calls.push(name);
    if (name === 'hub_bed_waitlist_operation') return json(known ? receipt : absent);
    assert.deepEqual(JSON.parse(String(init?.body)), { p_ride: liveRide, p_action: command.action });
    if (loseReply) throw new TypeError('local lost response');
    return json(receipt);
  };
  try {
    const initial = h.view(); initial.pending.remember(command);
    await assert.rejects(initial.api.promote(liveRide, command.action), { code: 'uncertain' });
    credential = expectedToken = token(sessionId, 2); storage.sessionIdentity.observe(actor, sessionId);
    h.render(false); h.render(true);
    const retry = h.view().pending.get(liveRide, 'promote', requestId); assert.deepEqual(retry, command);
    assert.deepEqual(await h.view().api.operation(liveRide, operationId), absent);
    assert.deepEqual(h.view().pending.get(liveRide, 'promote', requestId), command);
    h.loseRole(); h.suspend(); known = true; loseReply = false;
    await assert.rejects(h.view().api.review(liveRide), { code: 'unavailable' });
    h.render(false); h.render(true);
    const firstUnsettled = h.view().pending.get(liveRide, 'promote');
    assert.deepEqual(firstUnsettled, command, 'role loss hid the manager page and its request ID');
    assert.ok(firstUnsettled?.kind === 'promote');
    assert.ok(initial.capture()()); assert.deepEqual(await h.view().api.operation(liveRide, firstUnsettled.action.operationId), receipt);
    assert.deepEqual(await h.view().api.promote(liveRide, command.action), receipt);
    h.view().pending.settle(command); assert.equal(h.view().pending.get(liveRide, 'promote', requestId), null);
    assert.ok(!calls.includes('hub_bed_waitlist_review'));
  } finally { globalThis.fetch = before; h.end(); }
});

test('removing a live directory member preserves the authenticated session journal and minimal receipt', async () => {
  const h = mount(true), before = globalThis.fetch; globalThis.fetch = async () => json(receipt);
  try {
    const original = h.view(); original.pending.remember(command);
    h.removeDirectoryRow();
    assert.ok(original.capture()());
    assert.deepEqual(h.view().pending.get(liveRide, 'promote', requestId), command);
    assert.deepEqual(await h.view().api.operation(liveRide, operationId), receipt);
    await assert.rejects(h.view().api.review(liveRide), { code: 'unavailable' });
  } finally { globalThis.fetch = before; h.end(); }
});

test('a lost live join response survives child remount and an edited form retries only the original body', async () => {
  const h = mount(true), before = globalThis.fetch;
  const intent = { requestId, expectedEvent: id(30), expectedRegistration: null, pillion: true, shareWith: 'Jo', notes: 'original', consent: true as const };
  const command: HubBedWaitlistCommand = { kind: 'join', rideId: liveRide, intent };
  const bodies: unknown[] = [];
  const waiting = { id: requestId, rideId: liveRide, version: 1, state: 'waiting', joinedAt: now.toISOString(),
    expectedEvent: id(30), expectedRegistration: null, pillion: true, shareWith: 'Jo', notes: 'original' };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url).split('/').at(-1), 'join_hub_bed_waitlist');
    bodies.push(JSON.parse(String(init?.body)));
    if (bodies.length === 1) throw new TypeError('local lost response after submission');
    return json(waiting);
  };
  try {
    h.view().pending.remember(command);
    await assert.rejects(h.view().api.join(liveRide, intent), { code: 'uncertain' });
    h.render(false); h.render(true);
    assert.throws(() => h.view().pending.remember({ ...command, intent: { ...intent, notes: 'edited' } }), { code: 'conflict' });
    const retry = h.view().pending.get(liveRide, 'join'); assert.ok(retry?.kind === 'join');
    assert.deepEqual(await h.view().api.join(liveRide, retry.intent), waiting);
    assert.deepEqual(bodies, [{ p_ride: liveRide, p_intent: intent }, { p_ride: liveRide, p_intent: intent }]);
    h.view().pending.settle(retry); assert.equal(h.view().pending.get(liveRide, 'join'), null);
  } finally { globalThis.fetch = before; h.end(); }
});

test('role loss suppresses an in-flight manager page, and confirmed erase invalidates stale-roster journal and reads', async () => {
  const h = mount(true), before = globalThis.fetch;
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>(r => { entered = r; }); const gate = new Promise<void>(r => { release = r; });
  globalThis.fetch = async () => { entered(); await gate; return json({ rideId: liveRide, capacity: { beds: 1, taken: 1 }, items: [], next: null }); };
  try {
    const initial = h.view(); initial.pending.remember(command); const privatePage = initial.api.review(liveRide);
    await started; h.loseRole(); release(); await assert.rejects(privatePage, { code: 'unavailable' });
    assert.deepEqual(h.view().pending.get(liveRide, 'promote', requestId), command);
    h.lifetime.erase(actor); assert.equal(h.view().pending.get(liveRide, 'promote', requestId), null);
    await assert.rejects(initial.api.operation(liveRide, operationId), { code: 'account_changed' });
  } finally { release(); globalThis.fetch = before; h.end(); }
});
