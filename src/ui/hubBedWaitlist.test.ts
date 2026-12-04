import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useId, useLayoutEffect } from 'react';
import { ClubContext, useClub, type ClubContextValue } from '../data/clubContext';
import { createGuardedAuthStorage } from '../data/guardedAuthStorage';
import { LiveHomeSafeLifetime, createLiveHomeSafeLifetime } from '../data/homeSafeLifetime';
import { buildDemoData } from '../data/demoData';
import { withdrawHub as withdrawOrdinary, writeHubRegistration } from '../data/planningActions';
import type { RegisterInput } from '../domain/hubs';
import type { HubBedWaitlistAction, HubBedWaitlistJoin, HubBedWaitlistOwn, HubBedWaitlistPage } from '../domain/hubBedWaitlist';
import type { ClubData } from '../domain/types';
import type { RootScreen } from '../navigation/types';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });

type Host = {
  kind: string; id: string; children?: React.ReactNode; accessibilityLabel?: string; disabled?: boolean;
  accessibilityElementsHidden?: boolean; importantForAccessibility?: string; 'aria-hidden'?: boolean; hidden?: boolean;
  onPress?: () => void; onChangeText?: (v: string) => void; onFocus?: () => void;
  onValueChange?: (v: boolean) => void; value?: boolean | string; style?: unknown[];
};
const hosts = new Map<string, Host>();
const Hidden = React.createContext(false);
function edge(kind: string) {
  return function HostView(props: Omit<Host, 'kind' | 'id'>) {
    const id = useId();
    const parentHidden = React.useContext(Hidden);
    const style = Object.assign({}, ...[props.style].flat(Infinity).filter(Boolean));
    const hidden = parentHidden || (style.display === 'none' && props['aria-hidden'] === true &&
      props.importantForAccessibility === 'no-hide-descendants' && props.accessibilityElementsHidden === true);
    useLayoutEffect(() => { hosts.set(id, { id, kind, ...props, hidden }); return () => { hosts.delete(id); }; });
    return kind === 'Text' ? null : el(Hidden.Provider,{value:hidden},props.children);
  };
}
function spoken(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(spoken).join('');
  return React.isValidElement<{ children?: React.ReactNode }>(node) ? spoken(node.props.children) : '';
}
const text = () => [...hosts.values()].filter(x => !x.hidden && x.kind === 'Text').map(x => spoken(x.children)).join('\n');
const find = (kind: string, label: string) => [...hosts.values()].find(x => !x.hidden && x.kind === kind &&
  (x.accessibilityLabel === label || spoken(x.children) === label));
function control(kind: string, label: string) {
  const c = find(kind, label); assert.ok(c, 'Missing ' + kind + ' ' + label + '\n' + text()); return c;
}
const press = (label: string) => flushSync(() => control('Pressable', label).onPress?.());
const check = (label: string, on: boolean) => flushSync(() => control('Switch', label).onValueChange!(on));
const edit = (label: string, value: string) => flushSync(() => control('TextInput', label).onChangeText!(value));
async function settled() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  try { await React.act(async () => { await new Promise<void>(resolve => setImmediate(resolve)); }); }
  finally { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false }); }
}
function substitute(name: string, exports: unknown) {
  const key = req.resolve(name); req.cache[key] = { id: key, filename: key, loaded: true, exports } as NodeJS.Module;
}
const focus = React.createContext(true), events = new Set<(s: string) => void>();
const state = { currentState: 'active', addEventListener(_type: string, cb: (s: string) => void) {
  events.add(cb); return { remove: () => events.delete(cb) };
} };
const shares: string[] = [];
substitute('react-native', {
  ...Object.fromEntries(['View','Text','ScrollView','TextInput','Pressable','Image','Switch','ActivityIndicator'].map(k => [k, edge(k)])),
  StyleSheet: { create: (v: unknown) => v, hairlineWidth: 1 }, Platform: { OS: 'web', select: (v: { web: unknown }) => v.web },
  AppState: state, Share: { share: async ({message}: {message: string}) => { shares.push(message); } },
});
for (const file of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc'])
  substitute('../../assets/' + file + '.png', 1);
substitute('expo-crypto', { randomUUID });
substitute('@react-navigation/native', { useIsFocused: () => React.useContext(focus) });
substitute('@expo/vector-icons', { Ionicons: () => null });
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({top: 0, bottom: 0}) });
substitute('../data/ClubStore', { useClub });
substitute('../data/config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local-only' });
const id = (n: number) => 'aaaaaaaa-5000-4000-8000-' + String(n).padStart(12,'0');
const actor = id(11), ride = id(12), event = id(13), generation = id(14), request = id(15);
const makeStorage = () => createGuardedAuthStorage({ getItem: () => null, setItem() {}, removeItem() {} }, 'auth');
let storage = makeStorage(), session = id(30);
let waitForToken: Promise<void> | undefined;
const token = () => [Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: actor, session_id: session })).toString('base64url'), 'eA'].join('.');
substitute('../data/supabase', { accountAuthStorage: () => storage, supabase: () => ({ auth: {
  getSession: async () => {
    const access_token = token();
    await waitForToken;
    return { data: { session: { user: { id: actor }, access_token } }, error: null };
  },
} }) });
const { HubBedWaitlistProvider }: typeof import('../data/HubBedWaitlistProvider') = req('../data/HubBedWaitlistProvider');
const { HubScreen }: typeof import('../screens/ridePlanning') = req('../screens/ridePlanning');

const consent = 'An organiser may book these exact group-bed details for me when they fit. Joining does not reserve beds or guarantee queue priority.';
const join = 'Join bed waiting list';
const saved = { staying: 'group' as const, pillion: false, shareWith: 'Jo', notes: 'Booked notes' };
const when = new Date().toISOString();
function waiting(key = request) {
  return { state: 'waiting' as const, id: key, rideId: ride, version: 1, joinedAt: when,
    expectedEvent: event, expectedRegistration: generation, pillion: true, shareWith: 'Sam', notes: 'Ground floor' };
}
type Args = { p_request?: string | null; p_operation?: string; p_intent?: HubBedWaitlistJoin; p_action?: HubBedWaitlistAction; p_after?: unknown };
function fixture() {
  const root = createRoot(container()), before = globalThis.fetch;
  storage = makeStorage(); session = id(30); waitForToken = undefined; state.currentState = 'active'; shares.length = 0;
  const lifetime = createLiveHomeSafeLifetime(storage.sessionIdentity), disconnect = lifetime.connectSessionIdentity();
  storage.sessionIdentity.observe(actor, session); lifetime.session(actor);
  const seed = buildDemoData(new Date());
  let data: ClubData = { ...seed, rides: seed.rides.map(r => r.id === 'r-4' ? { ...r, id: ride } : r),
    rideHubs: seed.rideHubs!.map(h => ({...h, rideId: ride, beds: 40, closesOn: null})),
    hubRegistrations: [{ ...saved, rideId: ride, memberId: actor, registeredAt: when, withdrawnAt: null }],
    members: seed.members.map(m => m.id === 'm-torque' ? {...m, id: actor} : m),
    positions: seed.positions.map(p => p.memberId === 'm-torque' ? {...p, memberId: actor} : p) };
  lifetime.publishDirectory(data.members, actor);
  const server = {
    own: { rideId: ride, eventGeneration: event, capacity: { beds: 1, taken: 1 }, registration: { generation, booking: saved },
      request: { state: 'absent', id: null } } as HubBedWaitlistOwn,
    page: { rideId: ride, capacity: { beds: 1, taken: 1 }, items: [], next: null } as HubBedWaitlistPage,
    reply: undefined as undefined | ((rpc: string, args: Args) => Response | Promise<Response> | undefined),
    onRefresh: (() => {}) as () => void | Promise<void>, refreshError: null as string | null,
    refreshes: 0, calls: [] as { rpc: string; args: Args }[],
    delayOrdinaryPublication: false, ordinarySnapshot: undefined as ClubData | undefined,
  };
  globalThis.fetch = async (url, init) => {
    const rpc = String(url).split('/').at(-1)!, args: Args = JSON.parse(String(init?.body));
    server.calls.push({ rpc, args });
    const custom = server.reply?.(rpc, args); if (custom) return custom;
    if (rpc === 'hub_bed_waitlist_state') return json(args.p_request && server.own.request.id !== args.p_request
      ? {...server.own, request: {state: 'absent', id: args.p_request}} : server.own);
    if (rpc === 'hub_bed_waitlist_review') return json(server.page);
    if (rpc === 'hub_bed_waitlist_operation') return json({state: 'absent', operationId: args.p_operation});
    throw Error('Unexpected RPC ' + rpc);
  };
  let focused = true, show = true;
  const refresh = async () => { server.refreshes++; await server.onRefresh(); render(); };
  function render() {
    const value = { data, me: data.members.find(m => m.id === actor), today: when.slice(0,10), isDemo: false, refresh, refreshError:server.refreshError,
      registerHub: async (rideId: string, desired: RegisterInput) => {
        server.ordinarySnapshot = writeHubRegistration(data,rideId,actor,desired,when);
        if (!server.delayOrdinaryPublication) publish(server.ordinarySnapshot);
      },
      withdrawHub: async (rideId: string) => {
        server.ordinarySnapshot = withdrawOrdinary({data:server.ordinarySnapshot ?? data,
          me:data.members.find(m => m.id === actor)!,today:when.slice(0,10),now:when},rideId);
        if (!server.delayOrdinaryPublication) publish(server.ordinarySnapshot);
      },
    } as ClubContextValue;
    flushSync(() => root.render(el(ClubContext.Provider, { value }, el(LiveHomeSafeLifetime.Provider, { value: lifetime },
      el(HubBedWaitlistProvider, null, el(focus.Provider, { value: focused }, show
        ? el(HubScreen, {route: {params:{rideId:ride}}, navigation:{}} as RootScreen<'Hub'>) : null))))));
  }
  function publish(patch: Partial<ClubData> = {}) { data = {...data, ...patch}; lifetime.publishDirectory(data.members, actor); render(); }
  render();
  return { server, publish, data: () => data, show(v: boolean) { show = v; render(); }, focus(v: boolean) { focused = v; render(); },
    background(s: string) { flushSync(() => { state.currentState = s; events.forEach(cb => cb(s)); }); },
    replaceSession() { session = id(31); storage.sessionIdentity.observe(actor, session); render(); },
    end() { root.unmount(); disconnect(); globalThis.fetch = before; } };
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), {status, headers:{'Content-Type':'application/json'}});
const row = (key = request, name = 'Rider Sam') => ({request: waiting(key), member:{id:id(45),name}, registration:{generation, booking:saved}});
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return {promise, resolve}; }

for (const action of ['edit', 'withdraw'] as const) test('confirmed own booking supports ordinary ' + action + ' when the bulk row is missing', async () => {
  const h = fixture();
  try {
    h.server.ordinarySnapshot = h.data();
    h.server.delayOrdinaryPublication = true;
    h.publish({ hubRegistrations: [], rideHubs: h.data().rideHubs!.map(hub => ({ ...hub, beds: 1 })),
      signupCounts: [{ rideId: ride, hubRiders: 1, hubPillions: 0, hubGroup: 1, hubGroupBeds: 1, hubOwn: 0, hubCamping: 0, hubDay: 0,
        charityRiding: 0, charityPillions: 0, charityGuests: 0, charityHelping: 0, charityPeople: 0,
        websiteRiding: 0, websitePillions: 0, websiteGuests: 0, websiteHelping: 0, websitePeople: 0, websiteSignups: 0 }] });
    await settled();
    assert.match(text(), /Saved registration/);
    assert.equal(control('Pressable', 'Share the list').disabled, true);
    if (action === 'edit') {
      check('Bringing a pillion', true); press('Save changes'); await settled();
      assert.match(text(), /The group booking is full/);
      check('Bringing a pillion', false); edit('Notes', 'Ground floor please'); press('Save changes'); await settled();
      assert.equal(h.server.ordinarySnapshot!.hubRegistrations![0].notes, 'Ground floor please');
    } else {
      press('Withdraw'); press('Yes, withdraw'); await settled();
      assert.ok(h.server.ordinarySnapshot!.hubRegistrations![0].withdrawnAt);
    }
  } finally { h.end(); }
});

test('ordinary validation defers a previous capacity limit when a later own read fails', async () => {
  const h = fixture();
  try {
    await settled();
    h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? json({ message: 'Unavailable' }, 503) : undefined;
    h.publish({ rideHubs: h.data().rideHubs!.map(hub => ({ ...hub, beds: 2 })) }); await settled();
    check('Bringing a pillion', true); press('Save changes'); await settled();
    assert.ok(h.server.ordinarySnapshot?.hubRegistrations?.[0].pillion);
  } finally { h.end(); }
});

test('the real editor uses fresh own capacity and baseline, exact consent and current draft; identical refresh keeps field focus', async () => {
  const h = fixture();
  try {
    await settled(); assert.equal(find('Pressable', join), undefined);
    check('Bringing a pillion', true); assert.equal(control('Pressable', join).disabled, true);
    const field = control('TextInput','Notes'); flushSync(() => field.onFocus?.());
    const focusedStyle = control('TextInput','Notes').style; assert.notDeepEqual(focusedStyle,field.style);
    edit('Notes','Ground floor');
    edit('Sharing with',' Sam '); check(consent,true); h.publish(); await settled();
    assert.equal(control('Switch',consent).value, true); assert.equal(control('TextInput','Notes').id,field.id);
    assert.deepEqual(control('TextInput','Notes').style,focusedStyle);
    assert.equal(control('TextInput','Sharing with').value,' Sam '); edit('Sharing with','Sam'); assert.equal(control('Switch',consent).value,true);
    edit('Notes','Another floor'); assert.equal(control('Switch',consent).value,false); check(consent,true);
    h.server.own.registration = {generation:id(17),booking:saved}; h.publish(); await settled(); assert.equal(control('Switch',consent).value,false);
    check(consent,true); h.server.own.eventGeneration = id(18); h.publish(); await settled(); assert.equal(control('Switch',consent).value,false);
    h.server.own.capacity = {beds:2,taken:1}; h.publish(); await settled(); assert.equal(find('Pressable',join),undefined);
    h.server.own.capacity = {beds:null,taken:50}; h.publish(); await settled(); assert.equal(find('Pressable',join),undefined);
    h.server.own.capacity = {beds:1,taken:5}; h.server.own.registration = {generation:id(17),booking:{...saved,pillion:true}}; h.publish(); await settled();
    check('Bringing a pillion',false); assert.equal(find('Pressable',join),undefined); assert.ok(control('Pressable','Save changes').onPress);
  } finally { h.end(); }
});

test('an uncertain join survives blur and remount; an absent check and a different editor never change the retry tuple', async () => {
  const h = fixture(); let fail = true;
  try {
    h.server.reply = (rpc,args) => {
      if (rpc !== 'join_hub_bed_waitlist') return;
      if (fail) throw Error('Reply lost');
      const w = waiting(args.p_intent!.requestId); h.server.own.request = w; return json(w);
    };
    await settled(); check('Bringing a pillion',true); edit('Sharing with','Sam'); edit('Notes','Ground floor'); check(consent,true);
    press(join); await settled(); h.focus(false); assert.equal(find('Pressable','Check'),undefined);
    h.focus(true); h.show(false); h.show(true); await settled(); edit('Notes','New draft'); press('Check'); await settled();
    assert.ok(control('Pressable','Retry same request').onPress); fail = false;
    press('Retry same request'); await settled();
    const sent = h.server.calls.filter(v => v.rpc === 'join_hub_bed_waitlist').map(v => v.args.p_intent!);
    assert.equal(sent.length,2); assert.deepEqual(sent[0],sent[1]);
    assert.deepEqual({...sent[1],requestId:'same'},{requestId:'same', expectedEvent:event, expectedRegistration:generation,pillion:true,shareWith:'Sam',notes:'Ground floor',consent:true});
    assert.match(text(),/Waiting — no beds reserved/); assert.equal(control('TextInput','Notes').value,'New draft');
    assert.equal(h.data().hubRegistrations![0].pillion,false);
    press('Withdraw waiting request'); assert.equal(h.server.calls.some(v => v.rpc === 'withdraw_hub_bed_waitlist'),false);
    const rid = sent[0].requestId;
    h.server.reply = (rpc,args) => {
      if(rpc === 'withdraw_hub_bed_waitlist') {
        assert.equal(args.p_action!.expectedVersion,1); assert.equal(args.p_action!.requestId,rid);
        h.server.own.request = {state:'withdrawn',id:rid,rideId:ride,version:2,decidedAt:when};
        return json({kind:'withdraw',outcome:'withdrawn',rideId:ride,requestId:rid,operationId:args.p_action!.operationId,requestVersion:2,registrationGeneration:null});
      }
    };
    press('Yes, withdraw request'); await settled(); assert.match(text(),/Waiting request withdrawn/i);
    assert.equal(h.data().hubRegistrations![0].pillion,false);
  } finally { h.end(); }
});

test('manager confirms the entire displayed party; promotion refreshes the saved registration and booked export independently of a dirty draft', async () => {
  const h = fixture();
  try {
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled(); edit('Notes','Unsaved draft');
    press('Book 2 beds'); assert.equal(h.server.calls.some(v => v.rpc === 'promote_hub_bed_waitlist'),false);
    h.server.reply = (rpc,args) => {
      if(rpc !== 'promote_hub_bed_waitlist') return;
      const a = args.p_action!; assert.equal(a.requestId,request); assert.equal(a.expectedVersion,1);
      h.server.own = {...h.server.own,request:{state:'promoted',id:request,rideId:ride,version:2,decidedAt:when,registrationGeneration:id(90)},
        capacity:{beds:2,taken:2},
        registration:{generation:id(90),booking:{...saved,pillion:true,notes:'Ground floor'}}};
      h.server.page.items = [];
      return json({kind:'promote',outcome:'promoted',rideId:ride,operationId:a.operationId,requestId:request,requestVersion:2,registrationGeneration:id(90)});
    };
    h.server.onRefresh = () => h.publish({hubRegistrations:[{...h.data().hubRegistrations![0],pillion:true,notes:'Ground floor'}]});
    press('Yes, book 2 beds'); await settled(); assert.ok(h.server.refreshes > 0); assert.match(text(),/Saved registration/);
    assert.match(text(),/Ground floor/); assert.match(text(),/1 pillion ·/); assert.equal(control('TextInput','Notes').value,'Unsaved draft');
    press('Share the list'); await settled(); assert.match(shares.at(-1)!,/Ground floor/); assert.doesNotMatch(shares.at(-1)!,/Unsaved draft/);
    h.server.own.registration = {generation:id(91),booking:null}; h.server.own.capacity = {beds:2,taken:0};
    h.publish({hubRegistrations:[]}); h.show(false); h.show(true); await settled();
    assert.equal(control('TextInput','Notes').value,''); assert.doesNotMatch(text(),/Ground floor|Saved registration/);
    assert.ok(control('Pressable','Register')); assert.match(text(),/0 pillions ·/);
  } finally { h.end(); }
});

test('paged failure and unavailable support preserve returning to the previous page and ordinary booked controls', async () => {
  const h = fixture();
  try {
    h.server.page.items = [row()]; h.server.page.next = {joinedAt:when,requestId:request}; h.publish(); await settled();
    assert.match(text(),/Rider Sam/); press('Share the list'); await settled(); assert.doesNotMatch(shares.at(-1)!,/Ground floor|Rider Sam/);
    h.server.reply = (rpc,args) => rpc === 'hub_bed_waitlist_review' && args.p_after ? json({message:'network unavailable'},503) : undefined;
    press('Next page'); await settled(); assert.doesNotMatch(text(),/Rider Sam/); assert.ok(control('Pressable','Previous page'));
    press('Previous page'); await settled(); assert.match(text(),/Rider Sam/);
    h.server.reply = () => json({code:'PGRST202',message:'missing RPC'},404); h.publish(); await settled();
    assert.ok(control('Pressable','Save changes')); assert.ok(control('Pressable','Share the list')); assert.doesNotMatch(text(),/Rider Sam/);
    edit('Notes','Ordinary booking edit'); press('Save changes'); await settled(); press('Share the list'); await settled();
    assert.equal(h.data().hubRegistrations![0].notes,'Ordinary booking edit'); assert.match(shares.at(-1)!,/Ordinary booking edit/);
  } finally { h.end(); }
});

test('an expired acting role or background masks private manager rows and disarms retained confirmations; late pages stay hidden', async () => {
  const h = fixture(), hold = deferred<Response>();
  try {
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled(); press('Book 2 beds');
    const old = control('Pressable','Yes, book 2 beds').onPress!;
    h.server.reply = rpc => rpc === 'hub_bed_waitlist_review' ? hold.promise : undefined;
    h.publish(); h.background('background'); assert.doesNotMatch(text(),/Rider Sam|Ground floor/);
    h.publish({positions:h.data().positions.map(p => p.memberId === actor ? {...p,actingUntil:'2000-01-01'} : p)});
    h.background('active'); flushSync(old); hold.resolve(json(h.server.page)); await settled();
    assert.equal(h.server.calls.filter(v => v.rpc === 'promote_hub_bed_waitlist').length,0);
    assert.doesNotMatch(text(),/Rider Sam|Book 2 beds|Ground floor/);
  } finally { hold.resolve(json(h.server.page)); h.end(); }
});

test('a lost promotion is checkable after role loss and remount; replacement login clears the previous session controls', async () => {
  const h = fixture(); let known = false;
  try {
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled();
    h.server.reply = (rpc,args) => {
      if(rpc === 'promote_hub_bed_waitlist') throw Error('reply lost');
      if(rpc === 'hub_bed_waitlist_operation' && known)
        return json({kind:'promote',outcome:'capacity_unavailable',rideId:ride,operationId:args.p_operation,requestId:request,requestVersion:1,registrationGeneration:null});
    };
    press('Book 2 beds'); press('Yes, book 2 beds'); await settled(); h.show(false); h.publish({positions:[]}); h.show(true); await settled();
    assert.doesNotMatch(text(),/Rider Sam|Ground floor/); press('Check'); await settled(); assert.ok(control('Pressable','Check'));
    known = true; press('Check'); await settled(); assert.match(text(),/whole party/i); assert.equal(find('Pressable','Retry same request'),undefined);
    check('Bringing a pillion',true); check(consent,true);
    h.server.reply = rpc => { if(rpc === 'join_hub_bed_waitlist') throw Error('lost'); };
    press(join); await settled(); assert.ok(control('Pressable','Check')); h.replaceSession(); await settled();
    assert.equal(find('Pressable','Check'),undefined);
  } finally { h.end(); }
});

test('late join reply after a registration or event change cannot revive private waiting details or retarget consent', async () => {
  for (const kind of ['registration','event']) {
    const h = fixture(), hold = deferred<Response>();
    try {
      h.server.reply = rpc => rpc === 'join_hub_bed_waitlist' ? hold.promise : undefined;
      await settled(); check('Bringing a pillion',true); edit('Sharing with','Sam'); edit('Notes','Ground floor'); check(consent,true);
      press(join); await settled(); const intent = h.server.calls.find(v => v.rpc === 'join_hub_bed_waitlist')!.args.p_intent!;
      if(kind === 'registration') h.server.own.registration = {generation:id(60),booking:saved};
      else h.server.own.eventGeneration = id(61);
      h.publish(); await settled(); hold.resolve(json(waiting(intent.requestId))); await settled();
      assert.doesNotMatch(text(),/Waiting — no beds reserved/); assert.ok(control('Pressable','Check waiting-list join request'));
      h.server.own.request = {state:'closed',reason:kind === 'registration' ? 'registration_changed' : 'event_changed',
        id:intent.requestId,rideId:ride,version:2,decidedAt:when};
      press('Check waiting-list join request'); await settled();
      assert.equal(h.server.calls.filter(v => v.rpc === 'hub_bed_waitlist_state' && v.args.p_request).at(-1)!.args.p_request,intent.requestId);
      assert.match(text(),/Waiting request closed/); assert.equal(control('Switch',consent).value,false);
      assert.equal(h.server.calls.filter(v => v.rpc === 'join_hub_bed_waitlist').length,1);
    } finally { h.end(); }
  }
});

test('opening a historical promotion refreshes stale bulk registrations, counts and pristine fields after the booking was withdrawn', async () => {
  const h = fixture();
  try {
    h.show(false);
    h.server.own.request = {state:'promoted',id:request,rideId:ride,version:2,decidedAt:when,registrationGeneration:id(78)};
    h.server.own.registration = {generation:id(79),booking:null};
    h.server.own.capacity = {beds:1,taken:0};
    h.server.onRefresh = () => h.publish({hubRegistrations:[]});
    h.show(true); await settled();
    assert.equal(h.server.refreshes,1); assert.equal(control('TextInput','Notes').value,'');
    assert.doesNotMatch(text(),/Saved registration|Booked notes/); assert.match(text(),/0 pillions · 0 with the group/);
    assert.ok(control('Pressable','Register'));
  } finally { h.end(); }
});

test('an uncertain tuple outlasts event changes without revealing its old private notes, and identity ABA rejects the late result', async () => {
  const h = fixture(), hold = deferred<Response>();
  try {
    h.server.reply = rpc => rpc === 'join_hub_bed_waitlist' ? hold.promise : undefined;
    await settled(); check('Bringing a pillion',true); edit('Sharing with','Sam'); edit('Notes','Ground floor'); check(consent,true);
    press(join); await settled(); const intent = h.server.calls.find(v => v.rpc === 'join_hub_bed_waitlist')!.args.p_intent!;
    edit('Notes','New draft'); h.server.own.eventGeneration = id(82); h.publish(); await settled();
    assert.doesNotMatch(text(),/Ground floor/);
    storage.sessionIdentity.observe(id(90),id(91)); storage.sessionIdentity.observe(actor,session); h.publish();
    hold.resolve(json(waiting(intent.requestId))); await settled();
    assert.equal(find('Pressable','Check'),undefined); assert.equal(control('TextInput','Notes').value,'Booked notes');
    assert.doesNotMatch(text(),/Waiting — no beds reserved|Ground floor|New draft/);
  } finally { h.end(); }
});

test('a manager can book only the complete party and can refresh capacity or recover when the last bed goes during confirmation', async () => {
  const h = fixture();
  try {
    h.server.page.items = [row()]; h.publish(); await settled();
    assert.equal(control('Pressable','Book 2 beds').disabled,true); assert.equal(find('Pressable','Book 1 bed'),undefined);
    h.server.page.capacity = {beds:2,taken:1}; press('Refresh bed waiting list'); await settled();
    press('Book 2 beds');
    h.server.reply = (rpc,args) => {
      if (rpc !== 'promote_hub_bed_waitlist') return;
      h.server.page.capacity = {beds:2,taken:2};
      return json({kind:'promote',outcome:'capacity_unavailable',rideId:ride,operationId:args.p_action!.operationId,
        requestId:request,requestVersion:1,registrationGeneration:null});
    };
    press('Yes, book 2 beds'); await settled(); assert.match(text(),/whole party did not fit/);
    assert.equal(control('Pressable','Book 2 beds').disabled,true); assert.match(text(),/2 of 2 group beds booked/);
    assert.equal(h.data().hubRegistrations![0].pillion,false); assert.equal(h.server.refreshes,0);
  } finally { h.end(); }
});

test('a delayed or failed bulk refresh cannot present a withdrawn booking as current or export the stale roster', async () => {
  for (const dirty of [false,true]) {
    const h = fixture(), gate = deferred<void>();
    try {
      await settled();
      if (dirty) edit('Notes','My unsaved notes');
      h.server.onRefresh = async () => { await gate.promise; h.server.refreshError = 'Couldn’t load club data.'; };
      h.server.own.request = {state:'promoted',id:request,rideId:ride,version:2,decidedAt:when,registrationGeneration:id(78)};
      h.server.own.registration = {generation:id(79),booking:null}; h.server.own.capacity = {beds:1,taken:0}; h.publish(); await settled();
      assert.equal(h.server.refreshes,1);
      assert.doesNotMatch(text(),/Saved registration|Save changes|Booked notes|1 with the group/);
      assert.ok(control('Pressable','Register')); assert.equal(find('Pressable','Withdraw'),undefined);
      assert.equal(control('TextInput','Notes').value,dirty ? 'My unsaved notes' : '');
      assert.match(text(),/Refreshing booked counts/i);
      assert.equal(control('Pressable','Share the list').disabled,true);
      gate.resolve(); await settled();
      assert.match(text(),/Booked counts and the list may be out of date/i);
      assert.doesNotMatch(text(),/Saved registration|Booked notes|1 with the group/);
      h.server.refreshError = null;
      h.publish({hubRegistrations:[{...h.data().hubRegistrations![0],memberId:id(99)}]}); await settled();
      assert.doesNotMatch(text(),/1 with the group/); assert.equal(control('Pressable','Share the list').disabled,true);
      h.server.onRefresh = () => { h.server.refreshError = null; h.publish({hubRegistrations:[]}); };
      press('Refresh booked registrations'); await settled();
      assert.match(text(),/0 with the group/); assert.equal(control('Pressable','Share the list').disabled,false);
      assert.equal(control('TextInput','Notes').value,dirty ? 'My unsaved notes' : '');
    } finally { gate.resolve(); h.end(); }
  }
});

test('a manager can withdraw their separate personal request while another rider’s promotion has an uncertain result', async () => {
  const h = fixture();
  try {
    const ownId = id(40);
    h.server.own.request = waiting(ownId);
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled();
    h.server.reply = rpc => { if (rpc === 'promote_hub_bed_waitlist' || rpc === 'withdraw_hub_bed_waitlist') throw Error('lost reply'); };
    press('Book 2 beds'); press('Yes, book 2 beds'); await settled();
    assert.equal(control('Pressable','Withdraw waiting request').disabled,false);
    press('Withdraw waiting request'); press('Yes, withdraw request'); await settled();
    const w = h.server.calls.find(c => c.rpc === 'withdraw_hub_bed_waitlist')!.args.p_action!;
    const p = h.server.calls.find(c => c.rpc === 'promote_hub_bed_waitlist')!.args.p_action!;
    assert.equal(w.requestId,ownId); assert.equal(p.requestId,request); assert.notEqual(w.operationId,p.operationId);
    h.show(false); h.show(true); await settled();
    press('Check waiting-list withdrawal'); await settled(); press('Check waiting-list booking'); await settled();
    assert.deepEqual(h.server.calls.filter(c => c.rpc === 'hub_bed_waitlist_operation').map(c => c.args.p_operation),[w.operationId,p.operationId]);
    h.server.reply = (rpc,args) => {
      if(rpc !== 'withdraw_hub_bed_waitlist') return;
      assert.deepEqual(args.p_action,w);
      h.server.own.request = {state:'withdrawn',id:ownId,rideId:ride,version:2,decidedAt:when};
      return json({rideId:ride,operationId:w.operationId,kind:'withdraw',requestId:ownId,outcome:'withdrawn',requestVersion:2,registrationGeneration:null});
    };
    press('Retry same waiting-list withdrawal'); await settled();
    assert.ok(control('Pressable','Check waiting-list booking')); assert.equal(find('Pressable','Check waiting-list withdrawal'),undefined);
  } finally { h.end(); }
});

test('blur and background retain ordinary host instances under a visual and accessibility mask, but retire waiting-list confirmations', async () => {
  const h = fixture();
  try {
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled();
    edit('Notes','Dirty on return'); const notesId = control('TextInput','Notes').id, shareId = control('Pressable','Share the list').id;
    for (const background of [false,true]) {
      press('Book 2 beds'); const old = control('Pressable','Yes, book 2 beds').onPress!;
      if(background) h.background('background'); else h.focus(false);
      assert.ok(hosts.get(notesId)?.hidden); assert.ok(hosts.get(shareId)?.hidden); assert.equal(text(),'');
      flushSync(old);
      if(background) h.background('active'); else h.focus(true);
      await settled(); assert.equal(control('TextInput','Notes').id,notesId); assert.equal(control('TextInput','Notes').value,'Dirty on return');
      assert.equal(control('Pressable','Share the list').id,shareId); assert.equal(find('Pressable','Yes, book 2 beds'),undefined);
      flushSync(old); assert.equal(h.server.calls.some(c => c.rpc === 'promote_hub_bed_waitlist'),false);
    }
  } finally { h.end(); }
});

test('a replacement login during token lookup prevents the mounted join from dispatching', async () => {
  const h = fixture(), gate = deferred<void>();
  try {
    await settled(); check('Bringing a pillion',true); check(consent,true);
    waitForToken = gate.promise; press(join); await settled(); h.replaceSession(); gate.resolve(); await settled();
    assert.equal(h.server.calls.some(c => c.rpc === 'join_hub_bed_waitlist'),false);
    assert.equal(find('Pressable','Check'),undefined); assert.equal(control('Switch','Bringing a pillion').value,false);
  } finally { gate.resolve(); h.end(); }
});

test('an authenticated manager with a missing directory row can still check the same minimal receipt after remount', async () => {
  const h = fixture();
  try {
    h.server.page = {...h.server.page,capacity:{beds:2,taken:1},items:[row()]}; h.publish(); await settled();
    h.server.reply = rpc => { if(rpc === 'promote_hub_bed_waitlist') throw Error('lost reply'); };
    press('Book 2 beds'); press('Yes, book 2 beds'); await settled();
    const original = h.server.calls.find(c => c.rpc === 'promote_hub_bed_waitlist')!.args.p_action!;
    h.show(false); h.publish({members:h.data().members.filter(m => m.id !== actor)}); h.show(true); await settled();
    assert.doesNotMatch(text(),/Ground floor|Rider Sam|Booked notes/);
    h.server.reply = (rpc,args) => rpc === 'hub_bed_waitlist_operation' ? json({kind:'promote',outcome:'capacity_unavailable',
      operationId:args.p_operation,requestId:request,rideId:ride,requestVersion:1,registrationGeneration:null}) : undefined;
    press('Check'); await settled();
    assert.equal(h.server.calls.filter(c => c.rpc === 'hub_bed_waitlist_operation').at(-1)!.args.p_operation,original.operationId);
    assert.match(text(),/whole party did not fit/); assert.doesNotMatch(text(),/Ground floor|Rider Sam/);
  } finally { h.end(); }
});

test('a different older bulk row cannot resurrect a checked withdrawal while the next own read is pending or failed', async () => {
  const h = fixture(), hold = deferred<Response>();
  try {
    h.server.own = {...h.server.own, registration:{generation:id(79),booking:null},capacity:{beds:2,taken:0},
      request:{state:'promoted',id:request,rideId:ride,version:2,decidedAt:when,registrationGeneration:id(78)}};
    h.publish(); await settled(); assert.equal(control('TextInput','Notes').value,'');
    h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? hold.promise : undefined;
    h.publish({hubRegistrations:[{...h.data().hubRegistrations![0],notes:'Different old booking'}]}); await settled();
    const assertAbsent = () => {
      assert.doesNotMatch(text(),/Saved registration|Different old booking|Save changes/);
      assert.equal(control('TextInput','Notes').value,''); assert.ok(control('Pressable','Register'));
      assert.equal(control('Pressable','Share the list').disabled,true);
    };
    assertAbsent(); hold.resolve(json({message:'read failed'},503)); await settled(); assertAbsent();
    h.server.reply = undefined; h.server.own.registration = {generation:id(80),booking:{...saved,notes:'Current booking'}};
    h.publish(); await settled(); assert.equal(control('TextInput','Notes').value,'Current booking');
  } finally { hold.resolve(json(h.server.own)); h.end(); }
});

test('a proved group-bed discrepancy keeps the roster unshareable through an unrelated publication and a failed reread', async () => {
  const h = fixture(), hold = deferred<Response>();
  try {
    await settled(); const previousShare = control('Pressable','Share the list').onPress!;
    h.server.own.capacity = {beds:3,taken:2}; h.publish(); await settled();
    assert.equal(control('Pressable','Share the list').disabled,true);
    h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? hold.promise : undefined;
    h.publish(); await settled();
    const assertBlocked = () => {
      assert.ok(control('Pressable','Share the list').disabled); press('Share the list'); flushSync(previousShare); assert.equal(shares.length,0);
      assert.doesNotMatch(text(),/1 with the group/);
    };
    assertBlocked(); hold.resolve(json({message:'read failed'},503)); await settled(); assertBlocked();
    h.server.reply = undefined; h.server.own.capacity = {beds:3,taken:1}; h.publish(); await settled();
    press('Share the list'); await settled(); assert.equal(shares.length,1); assert.match(shares[0],/1 of 40 beds/);
  } finally { hold.resolve(json(h.server.own)); h.end(); }
});

test('an agreeing published club roster remains shareable when the waiting-list read becomes unsupported', async () => {
  for (const firstRefresh of ['published', 'unrelated', 'failed'] as const) {
    const h = fixture();
    try {
      h.server.own.request = {state:'promoted', id:request, rideId:ride, version:2, decidedAt:when, registrationGeneration:generation};
      h.server.onRefresh = () => {
        h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? json({code:'PGRST202',message:'missing RPC'},404) : undefined;
        h.server.refreshError = h.server.refreshes === 1 && firstRefresh === 'failed' ? 'Club refresh failed.' : null;
        if (h.server.refreshes === 1 && firstRefresh === 'unrelated') h.publish();
        else h.publish({hubRegistrations:h.data().hubRegistrations!.map(r => ({...r}))});
      };
      h.publish(); await settled(); assert.equal(h.server.refreshes,1);
      if (firstRefresh !== 'published') {
        assert.ok(control('Pressable','Share the list').disabled); assert.doesNotMatch(text(),/1 with the group/);
        press('Refresh booked registrations'); await settled(); assert.equal(h.server.refreshes,2);
      }
      assert.match(text(),/waiting list is unavailable/i);
      assert.match(text(),/1 with the group/); assert.equal(control('Pressable','Share the list').disabled,false);
      press('Share the list'); await settled(); assert.equal(shares.length,1); assert.match(shares[0],/Booked notes/);
      h.focus(false); h.focus(true); await settled();
      assert.equal(control('Pressable','Share the list').disabled,false);
    } finally { h.end(); }
  }
});

test('confirmed ordinary save and withdrawal supersede the checked baseline even when neither bulk nor own can refresh', async () => {
  const h = fixture();
  try {
    h.server.delayOrdinaryPublication = true;
    h.server.own.registration = {generation:id(86),booking:null}; h.server.own.capacity = {beds:3,taken:0};
    h.publish(); await settled(); assert.equal(control('TextInput','Notes').value,'');
    h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? json({message:'read failed'},503) : undefined;
    edit('Notes','  Confirmed booking  '); press('Register'); await settled();
    assert.equal(h.data().hubRegistrations![0].notes,'Booked notes');
    assert.equal(h.server.ordinarySnapshot!.hubRegistrations![0].notes,'Confirmed booking');
    assert.equal(control('TextInput','Notes').value,'Confirmed booking'); assert.match(text(),/Saved registration/);
    press('Withdraw'); press('Yes, withdraw'); await settled();
    assert.ok(h.server.ordinarySnapshot!.hubRegistrations![0].withdrawnAt);
    assert.doesNotMatch(text(),/Saved registration|Confirmed booking|Booked notes/);
    assert.equal(control('TextInput','Notes').value,''); assert.ok(control('Pressable','Register'));
  } finally { h.end(); }
});

test('after blur, disputed saved details stay unverified through a pending or failed own read while dirty notes and field identity survive', async () => {
  for (const dirty of [false,true]) {
    const h = fixture(), hold = deferred<Response>();
    try {
      h.server.own.registration = {generation:id(84),booking:{...saved,notes:'Private only in own RPC'}};
      h.publish(); await settled(); assert.match(text(),/Private only in own RPC/);
      if (dirty) edit('Notes','My unsaved text');
      const field = control('TextInput','Notes').id, shareButton = control('Pressable','Share the list').id;
      h.focus(false); h.server.own.registration = {generation:id(85),booking:null}; h.server.own.capacity = {beds:2,taken:0};
      h.server.reply = rpc => rpc === 'hub_bed_waitlist_state' ? hold.promise : undefined;
      h.focus(true); await settled();
      const assertUnverified = () => {
        assert.doesNotMatch(text(),/Private only in own RPC|Booked notes|Saved registration\n|Save changes/);
        assert.match(text(),/saved registration/i); assert.equal(control('TextInput','Notes').id,field);
        assert.equal(control('TextInput','Notes').value,dirty ? 'My unsaved text' : '');
        assert.equal(control('Pressable','Share the list').id,shareButton); assert.ok(control('Pressable','Share the list').disabled);
      };
      assertUnverified(); hold.resolve(json({message:'read failed'},503)); await settled(); assertUnverified();
      h.server.reply = undefined; h.publish({hubRegistrations:[]}); await settled(); assert.equal(control('TextInput','Notes').id,field);
      assert.equal(control('TextInput','Notes').value,dirty ? 'My unsaved text' : ''); assert.ok(control('Pressable','Register'));
      assert.equal(control('Pressable','Share the list').disabled,false);
    } finally { hold.resolve(json(h.server.own)); h.end(); }
  }
});
