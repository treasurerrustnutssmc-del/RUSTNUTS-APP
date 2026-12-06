import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test, { type TestContext } from 'node:test';
import React, { createContext, createElement as el, useContext, useId, useLayoutEffect } from 'react';
import { ClubContext, useClub, type ClubContextValue } from '../data/clubContext';
import { useChat, type ChatContextValue } from '../data/chat/chatContext';
import { createAppMode } from '../data/appMode';
import { createHomeSafeDemoReceipts } from '../data/chat/homeSafeDemo';
import type { ChatListJson } from '../data/chat/liveChat';
import { createGuardedAuthStorage } from '../data/guardedAuthStorage';
import { buildDemoData } from '../data/demoData';
import type { ClubData, Member } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import type { HomeSafeIntent } from '../domain/homeSafe';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
const windowStub = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: windowStub, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml',
});
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: windowStub });

function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}

// Inspect the actual screen's rendered controls without loading RN native views in Node.
type Control = {
  kind: string;
  action?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityLiveRegion?: string;
  accessibilityRole?: string;
  accessibilityState?: { checked?: boolean; disabled?: boolean };
  'aria-live'?: string;
  busy?: boolean;
  children?: React.ReactNode;
  disabled?: boolean;
  label?: string;
  onChangeText?: (value: string) => void;
  onPress?: () => void;
  right?: React.ReactNode;
  subtitle?: React.ReactNode;
  title?: React.ReactNode;
  value?: string;
};
const rendered = new Map<string, Control>();
function edge(kind: string, pass = false) {
  return function RenderedControl(props: Omit<Control, 'kind'>) {
    const id = useId();
    useLayoutEffect(() => {
      rendered.set(id, { ...props, kind });
      return () => { rendered.delete(id); };
    });
    return pass ? props.children ?? props.action ?? props.right : null;
  };
}

const Pass = ({ children }: { children?: React.ReactNode }) => children;
const Focus = createContext(false);
const appState = new Set<(state: string) => void>();
let platform: 'ios' | 'android' | 'web' = 'web';
const announced: string[] = [];
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, false);
let live = false;
let generatedIds: string[] = [];
let homeSafeRequestIds: string[] = [];
let source!: ReturnType<typeof createHomeSafeDemoReceipts>;
let intercept: (send: () => Promise<Awaited<ReturnType<typeof source.send>>>) => ReturnType<typeof source.send> = send => send();
let suppressCheck = false;
let afterDemoReceiptRead: (() => void) | undefined;
let sends: HomeSafeIntent[] = [];
let checks: string[] = [];

const liveOwnerId = 'aaaaaaaa-5000-4000-8000-000000000001';
const livePeerId = 'aaaaaaaa-5000-4000-8000-000000000002';
const liveChatId = 'aaaaaaaa-5000-4000-8000-000000000003';
const liveMessageId = 'aaaaaaaa-5000-4000-8000-000000000004';
const liveDirectory = buildDemoData(new Date('2026-12-03T10:07:08Z'));
const liveOwner = { ...liveDirectory.members.find(member => member.id === 'm-torque')!, id: liveOwnerId };
const livePeer = { ...liveDirectory.members.find(member => member.id === 'm-diesel')!, id: livePeerId };
let liveMembers: Member[] = [liveOwner, livePeer];
let observeAcceptedDirectory: ((data: ClubData) => void) | undefined;
const liveRow: ChatListJson = {
  id: liveChatId, kind: 'direct', chapter_id: null, ride_id: null, committee: null,
  member_ids: [liveOwnerId, livePeerId], ride: null, unread: 0, last: null,
};
let liveList: ChatListJson[] = [];
let liveRowReadable = false;
type LiveBlockRow = { blocker_id: string; blocked_id: string };
let liveBlocks: LiveBlockRow[] = [];
let readLiveBlocks = async () => liveBlocks;
let authSession = { user: { id: liveOwnerId }, access_token: 'synthetic-home-safe' };
const authEvents = new Set<(event: string, session: typeof authSession) => void>();
const authStorage = createGuardedAuthStorage({ getItem: () => null, setItem() {}, removeItem() {} }, 'auth');
const liveClient = {
  auth: {
    getSession: async () => ({ data: { session: authSession }, error: null }),
    onAuthStateChange(listener: (event: string, session: typeof authSession) => void) {
      authEvents.add(listener);
      return { data: { subscription: { unsubscribe: () => { authEvents.delete(listener); } } } };
    },
  },
  rpc: async (name: string, args?: { p_member?: string; p_blocked?: boolean }) => {
    if (name === 'set_block' && args?.p_member === livePeerId && args.p_blocked) {
      liveBlocks = [{ blocker_id: liveOwnerId, blocked_id: livePeerId }];
    }
    return { data: name === 'chat_list' ? liveList : [], error: null };
  },
  from: (name: string) => ({ select: () => name === 'member_blocks' ? readLiveBlocks().then(data => ({ data, error: null })) : ({
    eq: (_field: string, id: string) => ({
      maybeSingle: async () => ({ data: name === 'conversations' && id === liveChatId && liveRowReadable ?
        { ...liveRow, conversation_members: [liveOwnerId, livePeerId].map(member_id => ({ member_id })) } : null, error: null }),
      order: () => ({ limit: async () => ({ data: [], error: null }) }),
    }),
  }) }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  removeChannel() {},
};

substitute('expo-crypto', {
  randomUUID() {
    const id = randomUUID();
    generatedIds.push(id);
    return id;
  },
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: (_algorithm: string, value: string) => Promise.resolve(createHash('sha256').update(value).digest('hex')),
});
substitute('react-native', {
  AccessibilityInfo: { announceForAccessibility: (message: string) => { announced.push(message); } },
  ActivityIndicator: () => null,
  AppState: { currentState: 'active', addEventListener(_event: string, fn: (state: string) => void) {
    appState.add(fn);
    return { remove: () => { appState.delete(fn); } };
  } },
  Keyboard: { dismiss() {} },
  Platform: { get OS() { return platform; }, select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default },
  Pressable: edge('Pressable', true),
  ScrollView: Pass,
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Text: edge('Text'),
  View: edge('View', true),
});
substitute('@react-navigation/native', { useIsFocused: () => useContext(Focus) });
substitute('@expo/vector-icons', { Ionicons: () => null });
substitute('../data/ClubStore', { useClub });
substitute('../data/reviewMode', { appMode: mode, demoSession: { now: () => new Date() }, liveDataOn: () => live });
substitute('../data/config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic' });
substitute('../data/supabase', { supabase: () => liveClient, accountAuthStorage: () => authStorage, friendlyError: (error: unknown) => error });
substitute('../data/chat/demoMedia', { DEMO_MEDIA: {} });
substitute('../data/chat/media', {});
substitute('../data/clearChatNotifications', { clearChatNotifications() {} });
substitute('../data/liveRideSource', { bindDemoLive() {} });
substitute('../data/guestCharityApi', {});
substitute('../data/notificationsApi', { loadNotificationPrefs: async () => null });
substitute('../data/liveData', { loadClub: async () => ({ ...liveDirectory, members: liveMembers }) });
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
const cacheModule: typeof import('../data/offlineCache') = req('../data/offlineCache');
substitute('../data/offlineCache', { ...cacheModule, createClubCache(...args: Parameters<typeof cacheModule.createClubCache>) {
  const cache = cacheModule.createClubCache(...args);
  return { ...cache, save(...accepted: Parameters<typeof cache.save>) {
    observeAcceptedDirectory?.(accepted[1]);
    return cache.save(...accepted);
  } };
} });
for (const path of ['pushDevice', 'reportPdfFile', 'boardFilePick']) substitute('../data/' + path, {});
substitute('../ui/MemberAvatar', { MemberAvatar: () => null });
substitute('../ui/primitives', {
  Body: edge('Body'),
  Button: edge('Button'),
  Card: Pass,
  Field: edge('Field'),
  IconBadge: () => null,
  ListRow: edge('ListRow', true),
  Notice: edge('Notice'),
  Screen: Pass,
  SectionTitle: edge('SectionTitle', true),
  Small: edge('Small'),
});
substitute('../data/chat/homeSafeDemo', {
  createHomeSafeDemoReceipts(...args: Parameters<typeof createHomeSafeDemoReceipts>) {
    source = createHomeSafeDemoReceipts(...args);
    return {
      ...source,
      send(...request: Parameters<typeof source.send>) {
        const [intent] = request;
        sends.push({ ...intent, recipientIds: [...intent.recipientIds] });
        return intercept(() => source.send(...request));
      },
      check(...request: Parameters<typeof source.check>) {
        checks.push(request[0]);
        const reply = suppressCheck ? null : source.check(...request);
        afterDemoReceiptRead?.();
        return reply;
      },
    };
  },
});
const { DemoClubProvider }: typeof import('../data/DemoClubProvider') = req('../data/DemoClubProvider');
const { LiveClubProvider }: typeof import('../data/LiveClubProvider') = req('../data/LiveClubProvider');
const { ChatProvider }: typeof import('../data/chat/ChatProvider') = req('../data/chat/ChatProvider');
const { LendingHubProvider }: typeof import('../data/lending/LendingHub') = req('../data/lending/LendingHub');
const { LostPropertyHubProvider }: typeof import('../data/lostPropertyHub') = req('../data/lostPropertyHub');
// Record the IDs requested by the real Home Safe controller. Other providers use Expo UUIDs to seed their own data.
const state: typeof import('../data/homeSafeState') = req('../data/homeSafeState');
substitute('../data/homeSafeState', { ...state, createHomeSafeController(ports: Parameters<typeof state.createHomeSafeController>[0]) {
  return state.createHomeSafeController({ ...ports, requestId() {
    const id = ports.requestId();
    homeSafeRequestIds.push(id);
    return id;
  } });
} });
const { HomeSafeProvider }: typeof import('../data/HomeSafeProvider') = req('../data/HomeSafeProvider');

const firstClock = '2026-12-03T10:07:08.000Z';
const laterClock = '2026-12-03T10:08:09.000Z';
const firstBody = "I'm home safe.\nChecked in at 21:07 on 03/12/2026 (Melbourne time).";
const laterBody = "I'm home safe.\nChecked in at 21:08 on 03/12/2026 (Melbourne time).";
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function mockLiveReceipt(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  authSession = { user: { id: liveOwnerId }, access_token: 'synthetic-home-safe' };
  liveMembers = [liveOwner, livePeer];
  liveBlocks = [];
  readLiveBlocks = async () => liveBlocks;
  const requests: { method: 'send' | 'read'; key: string }[] = [];
  let sent: { request_id: string; declared_at: string; recorded_at: string; total: number; items: {
    recipient_id: string | null; conversation_id: string | null; message_id: string | null; outcome: string;
  }[] } | undefined;
  let projection = async () => sent;
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body));
    if ('p_recipients' in request) {
      requests.push({ method: 'send', key: request.p_request });
      sent = { request_id: request.p_request, declared_at: request.p_declared_at, recorded_at: request.p_declared_at, total: 1,
        items: [{ recipient_id: livePeerId, conversation_id: liveChatId, message_id: liveMessageId, outcome: 'saved' }] };
      return new Response(JSON.stringify(sent), { headers: { 'content-type': 'application/json' } });
    }
    requests.push({ method: 'read', key: request.p_request });
    assert.equal(request.p_request, sent?.request_id);
    return new Response(JSON.stringify(await projection() ?? null), { headers: { 'content-type': 'application/json' } });
  });
  return {
    requests,
    readWith: (read: typeof projection) => { projection = read; },
    saved: () => sent,
    unavailable: () => sent && { ...sent, items: [{ recipient_id: null, conversation_id: null, message_id: null, outcome: 'unavailable' }] },
  };
}

function accessibilityPlatform(t: TestContext, os: typeof platform) {
  platform = os;
  announced.length = 0;
  t.after(() => { platform = 'web'; });
}

function fixture(isLive = false, duplicateRoadName?: string) {
  const { HomeSafeScreen }: typeof import('./homeSafe') = req('./homeSafe');
  live = isLive;
  generatedIds = [];
  homeSafeRequestIds = [];
  sends = [];
  checks = [];
  suppressCheck = false;
  afterDemoReceiptRead = undefined;
  intercept = send => send();
  let club!: ClubContextValue;
  let chat!: ChatContextValue;
  let visibleClub!: ClubContextValue;
  let sourceRideId: string | undefined;
  let sourceRoom: 'club' | 'family' | undefined;
  let deletedRideId: string | undefined;
  let focused = true;
  let screenOpen = true;
  const navigations: unknown[][] = [];
  const focusListeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const navigation = {
    isFocused: () => focused,
    addListener: (event: keyof typeof focusListeners, listener: () => void) => {
      focusListeners[event].add(listener);
      return () => { focusListeners[event].delete(listener); };
    },
    navigate: (...args: unknown[]) => navigations.push(args),
  } as unknown as RootScreen<'HomeSafe'>['navigation'];

  function ScreenProbe() {
    const c = useClub(), value = useChat();
    useLayoutEffect(() => { visibleClub = c; chat = value; });
    return screenOpen ? el(HomeSafeScreen, {
      navigation, route: { key: 'home-safe', name: 'HomeSafe', params: sourceRoom ? { sourceRoom } : sourceRideId ? { sourceRideId } : undefined },
    }) : null;
  }
  function SourceProjection() {
    const c = useClub();
    useLayoutEffect(() => { club = c; });
    // Model a fresh directory projection after the source ride has been deleted.
    let value = c;
    if (deletedRideId) value = { ...c, data: { ...c.data, rides: c.data.rides.filter(ride => ride.id !== deletedRideId) } };
    else if (duplicateRoadName) value = { ...c, data: { ...c.data, members: c.data.members.map(member =>
      member.id === 'm-diesel' || member.id === 'm-sparks' ? { ...member, roadName: duplicateRoadName } : member) } };
    return el(ClubContext.Provider, { value },
      el(ChatProvider, null, el(HomeSafeProvider, null, el(Focus.Provider, { value: focused }, el(ScreenProbe)))));
  }

  const root = createRoot(container());
  const render = () => flushSync(() => {
    root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(isLive ? LiveClubProvider : DemoClubProvider, null, el(SourceProjection)))));
  });
  render();
  if (!isLive) flushSync(() => club.signInAs('m-torque'));
  sourceRideId = visibleClub.data.rides[0]?.id;
  render();

  return {
    render,
    club: () => club,
    chat: () => chat,
    visibleClub: () => visibleClub,
    routeRide: () => sourceRideId,
    deleteRide: () => { deletedRideId = sourceRideId; render(); },
    enterFromRoom: (room: 'club' | 'family') => { sourceRoom = room; screenOpen = true; render(); },
    enterFromMe: () => { sourceRoom = undefined; sourceRideId = undefined; screenOpen = true; render(); },
    back: () => { screenOpen = false; render(); },
    focus: (value: boolean) => {
      if (focused !== value) {
        focused = value;
        for (const listener of focusListeners[value ? 'focus' : 'blur']) listener();
      }
      render();
    },
    signIn: (id: string) => flushSync(() => club.signInAs(id)),
    navigations,
    end: () => root.unmount(),
  };
}

function controls(kind: string) {
  return [...rendered.values()].filter(control => control.kind === kind);
}
function button(label: string) {
  const control = controls('Button').find(item => item.label === label || item.accessibilityLabel === label);
  assert.ok(control, 'Missing button: ' + label);
  return control;
}
function receiptLinks(name: string) {
  const label = 'Open chat with ' + name;
  return controls('ListRow').filter(item => item.accessibilityLabel === label || item.accessibilityLabel?.startsWith(label + ', '));
}
function checkbox(name: string) {
  const control = controls('Pressable').find(item => item.accessibilityRole === 'checkbox' &&
    (item.accessibilityLabel === name || item.accessibilityLabel?.startsWith(name + ', ')));
  assert.ok(control, 'Missing recipient option: ' + name);
  return control;
}
function search(text: string) {
  const field = controls('Field').find(item => item.label === 'Search members');
  assert.ok(field?.onChangeText, 'Expected a searchable recipient chooser');
  flushSync(() => field.onChangeText?.(text));
}
function tap(control: Control) {
  assert.ok(control.onPress);
  flushSync(control.onPress);
}
function spoken(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(spoken).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return spoken(node.props.children);
  return '';
}
function visible() {
  return [...rendered.values()].flatMap(item => [spoken(item.title), spoken(item.subtitle), spoken(item.children), item.label ?? '']).join('\n');
}
function savedMessages() {
  return source.getChat().messages.filter(message => message.body?.startsWith("I'm home safe.\n"));
}

test('chooser starts empty, searches by either name, and never submits from search, focus, foreground or Back', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    const send = button('Send home-safe message');
    assert.ok(send.disabled);
    assert.equal(send.accessibilityLabel, 'Send home-safe message');
    const candidates = controls('Pressable').filter(item => item.accessibilityRole === 'checkbox');
    assert.ok(candidates.length > 5);
    assert.ok(candidates.every(item => item.accessibilityState?.checked === false));
    assert.ok(candidates.every(item => !/Kerry Mercer|Ben Whitfield|Dylan Pryce|Torque/.test(item.accessibilityLabel ?? '')));
    assert.ok(visible().includes(firstBody));

    search('dean mercer');
    tap(checkbox('Diesel'));
    search('sparks');
    tap(checkbox('Sparks'));
    search('');
    for (const name of ['Ace', 'Crank', 'Gravel']) tap(checkbox(name));
    assert.equal(controls('Pressable').filter(item => item.accessibilityState?.checked).length, 5);
    assert.equal(checkbox('Jet').accessibilityState?.disabled, true);
    tap(checkbox('Gravel'));
    assert.equal(checkbox('Jet').accessibilityState?.disabled, false);
    assert.equal(button('Send home-safe message').disabled, false);

    h.focus(false);
    t.mock.timers.setTime(new Date(laterClock).getTime());
    h.focus(true);
    flushSync(() => { for (const notify of appState) notify('active'); });
    assert.ok(visible().includes(laterBody));
    h.back();
    await settle();
    assert.deepEqual(sends, []);
    assert.deepEqual(checks, []);
    assert.equal(savedMessages().length, 0);
    assert.deepEqual(homeSafeRequestIds, []);
  } finally { h.end(); }
});

test('entering from a shared chat selects only that room and Back posts nothing', () => {
  const h = fixture();
  try {
    for (const room of ['club', 'family'] as const) {
      h.back();
      h.enterFromRoom(room);
      assert.equal(checkbox('Whole club').accessibilityState?.checked, room === 'club');
      assert.equal(checkbox('Family chat').accessibilityState?.checked, room === 'family');
      assert.equal(button('Send home-safe message').disabled, false);
      h.back();
      assert.equal(sends.length, 0);
      assert.equal(savedMessages().length, 0);
      h.enterFromRoom(room);
      tap(checkbox(room === 'club' ? 'Whole club' : 'Family chat'));
      assert.equal(button('Send home-safe message').disabled, true);
    }
    h.back();
    h.enterFromMe();
    assert.equal(checkbox('Whole club').accessibilityState?.checked, false);
    assert.equal(checkbox('Family chat').accessibilityState?.checked, false);
    assert.equal(sends.length, 0);
    assert.equal(savedMessages().length, 0);
  } finally { h.end(); }
});

test('a rider chooses shared rooms explicitly and can combine them with one private message', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    assert.equal(checkbox('Whole club').accessibilityState?.checked, false);
    assert.equal(checkbox('Family chat').accessibilityState?.checked, false);
    tap(checkbox('Family chat'));
    assert.equal(button('Send home-safe message').disabled, false);
    tap(checkbox('Whole club'));
    tap(checkbox('Diesel'));
    assert.equal(savedMessages().length, 0);
    tap(button('Send home-safe message'));
    await settle(); h.render();
    assert.deepEqual(sends[0].roomKinds, ['club', 'family']);
    assert.deepEqual(sends[0].recipientIds, ['m-diesel']);
    assert.equal(new Set(savedMessages().map(message => message.conversationId)).size, 3);
    assert.match(visible(), /Message saved in 3 chats/);
  } finally { h.end(); }
});

test('a lost response survives Back and source deletion, a null Check preserves it, and Retry keeps the original tuple', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    intercept = async send => { await send(); throw new Error('Synthetic lost response'); };
    tap(checkbox('Diesel'));
    tap(checkbox('Sparks'));
    const send = button('Send home-safe message').onPress!;
    t.mock.timers.setTime(new Date(laterClock).getTime());
    const beforeSend = generatedIds.length;
    flushSync(() => { send(); send(); });
    assert.ok(visible().includes(laterBody), 'the tap replaces the proposed time with the frozen actual time');
    assert.equal(homeSafeRequestIds.length, 1);
    await settle(); h.render();
    assert.equal(savedMessages().length, 2);
    assert.match(visible(), /Not confirmed yet/);
    assert.ok(visible().includes(laterBody));
    const retainedRetry = button('Retry same request');
    h.back();
    tap(retainedRetry);
    const rideId = h.routeRide();
    h.deleteRide();
    assert.ok(h.visibleClub().data.rides.every(ride => ride.id !== rideId));
    t.mock.timers.setTime(new Date('2026-12-03T11:38:09Z').getTime());
    h.enterFromMe();
    assert.ok(visible().includes(laterBody));
    assert.equal(sends.length, 1);
    assert.deepEqual(sends[0].recipientIds, ['m-diesel', 'm-sparks']);
    assert.equal(sends[0].declaredAt, laterClock);

    suppressCheck = true;
    tap(button('Check request'));
    await settle(); h.render();
    assert.deepEqual(checks, [sends[0].requestId]);
    assert.equal(sends.length, 1);
    assert.match(visible(), /Not confirmed yet/);
    suppressCheck = false;
    intercept = sendRequest => sendRequest();
    tap(button('Retry same request'));
    await settle(); h.render();
    assert.deepEqual(sends, [sends[0], sends[0]]);
    const dispatched = sends[0].requestId;
    assert.deepEqual(homeSafeRequestIds, [dispatched]);
    assert.ok(!generatedIds.slice(0, beforeSend).includes(dispatched), 'the request ID was not preallocated');
    assert.deepEqual(generatedIds.slice(beforeSend).filter(id => id === dispatched), [dispatched], 'Send generated the exact dispatched ID once');
    assert.equal(savedMessages().length, 2);
    assert.match(visible(), /Message saved in 2 private chats\. It may not have been read\./);
    assert.ok(visible().includes(laterBody));
    assert.deepEqual(h.navigations, []);
    tap(receiptLinks('Diesel')[0]);
    await settle(); h.render();
    const thread = source.getChat().conversations.find(c => c.kind === 'direct' && c.memberIds.includes('m-diesel') && c.memberIds.includes('m-torque'));
    assert.deepEqual(h.navigations, [['Chat', { chatId: thread?.id }]]);
    tap(button('Start another message'));
    assert.ok(button('Send home-safe message').disabled);
    assert.ok(controls('Pressable').every(item => !item.accessibilityState?.checked));
  } finally { h.end(); }
});

test('iOS announces a lost result, each unchanged Check result, and the later confirmation exactly once per action', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  accessibilityPlatform(t, 'ios');
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    t.mock.timers.setTime(new Date(laterClock).getTime());
    flushSync(() => { for (const notify of appState) notify('active'); });
    assert.ok(visible().includes(laterBody));
    assert.equal(announced.length, 0);

    intercept = async send => { await send(); throw new Error('Synthetic lost response'); };
    tap(button('Send home-safe message'));
    await settle(); h.render();
    assert.deepEqual(announced, ['Not confirmed yet.']);

    suppressCheck = true;
    for (let checkNumber = 0; checkNumber < 2; checkNumber++) {
      tap(button('Check request'));
      await settle(); h.render();
    }
    suppressCheck = false;
    tap(button('Check request'));
    await settle(); h.render();
    const expected = ['Not confirmed yet.', 'Not confirmed yet.', 'Not confirmed yet.',
      'Message saved in 1 private chat. It may not have been read.'];
    assert.deepEqual(announced, expected);
    assert.equal(savedMessages().length, 1);
    h.back(); h.enterFromMe();
    await settle(); h.render();
    assert.deepEqual(announced, expected, 'reopening an existing result does not announce it again');
  } finally { h.end(); }
});

for (const departure of ['blur', 'blur and refocus', 'Back', 'account switch'] as const) {
  test('iOS stays silent for the delayed result after ' + departure, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
    accessibilityPlatform(t, 'ios');
    const h = fixture();
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    try {
      intercept = async send => { await delayed; return send(); };
      tap(checkbox('Diesel'));
      tap(button('Send home-safe message'));
      await settle();
      if (departure === 'blur') h.focus(false);
      else if (departure === 'blur and refocus') { h.focus(false); h.focus(true); }
      else if (departure === 'Back') h.back();
      else { h.signIn('m-rusty'); h.signIn('m-torque'); }
      release();
      await settle(); h.render();
      assert.equal(announced.length, 0);
      if (departure === 'blur') h.focus(true);
      if (departure === 'Back') h.enterFromMe();
      await settle(); h.render();
      assert.equal(announced.length, 0);
      assert.equal(savedMessages().length, departure === 'account switch' ? 0 : 1);
    } finally { release(); h.end(); }
  });
}

for (const os of ['android', 'web'] as const) {
  test(os + ' keeps its polite live-region result and does not use the iOS announcement', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
    accessibilityPlatform(t, os);
    const h = fixture();
    try {
      tap(checkbox('Diesel'));
      tap(button('Send home-safe message'));
      await settle(); h.render();
      assert.match(visible(), /Message saved in 1 private chat\. It may not have been read\./);
      assert.equal(announced.length, 0);
      assert.ok(controls('View').some(view => view.accessibilityLiveRegion === 'polite' && view['aria-live'] === 'polite'));
    } finally { h.end(); }
  });
}

test('removed and redacted receipts stay visible without disclosing an unavailable member', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    intercept = async send => { await send(); throw new Error('Synthetic lost response'); };
    tap(checkbox('Diesel'));
    tap(checkbox('Sparks'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const [removed] = savedMessages();
    await h.chat().remove(removed.id);
    await h.chat().setBlock('m-sparks', true);
    h.render();
    tap(button('Check request'));
    await settle(); h.render();
    assert.match(visible(), /Message saved in 2 private chats\. It may not have been read\./);
    assert.match(visible(), /1 message was removed/);
    assert.match(visible(), /1 message is no longer available/);
    assert.doesNotMatch(visible(), /Sparks|Lisa Romano/);
    assert.equal(receiptLinks('Sparks').length, 0);
    assert.equal(controls('Button').some(item => item.label === 'Retry same request'), false);
    assert.equal(savedMessages().filter(message => !message.removedAt).length, 1);
    assert.equal(sends.length, 1);

    await h.chat().setBlock('m-diesel', true);
    h.render();
    assert.match(visible(), /2 messages are no longer available/);
    assert.doesNotMatch(visible(), /1 message was removed|Diesel/);
  } finally { h.end(); }
});

test('a retained receipt link checks for the exact ordinary chat at the tap', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const open = receiptLinks('Diesel')[0].onPress!;
    const thread = savedMessages()[0].conversationId;
    flushSync(() => {
      source.setChat(chat => ({ ...chat, conversations: chat.conversations.filter(item => item.id !== thread) }));
      open();
    });
    assert.deepEqual(h.navigations, []);
    assert.equal(source.getChat().conversations.some(item => item.id === thread), false);
    assert.match(visible(), /It may not have been read/);
  } finally { h.end(); }
});

test('final fix reads a confirmed live receipt before each link, on re-entry and on foreground', async t => {
  const transport = mockLiveReceipt(t);
  liveList = [liveRow];
  const h = fixture(true);
  try {
    await settle(); h.render();
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render(); await settle(); h.render();
    const link = receiptLinks('Diesel')[0];
    assert.ok(link);
    transport.readWith(async () => transport.unavailable());

    tap(link);
    await settle(); h.render();
    assert.deepEqual(h.navigations, [], 'the recipient blocked the sender privately before this tap');
    assert.equal(h.chat().blocks.length, 0, 'the sender cannot read the reverse block');
    assert.equal(h.chat().conversation(liveChatId)?.id, liveChatId, 'ordinary history still has the exact DM');
    assert.equal(receiptLinks('Diesel').length, 0);
    assert.match(visible(), /1 message is no longer available to view\./);

    const deferredRead = deferred<void>();
    transport.readWith(async () => { await deferredRead.promise; return transport.unavailable(); });
    h.back(); h.enterFromMe();
    assert.equal(receiptLinks('Diesel').length, 0);
    assert.match(visible(), /Message saved in 1 private chat\. It may not have been read\./);
    deferredRead.resolve();
    await settle(); h.render();
    assert.equal(receiptLinks('Diesel').length, 0);

    transport.readWith(async () => { throw new Error('Synthetic receipt network failure'); });
    flushSync(() => { for (const notify of appState) notify('active'); });
    await settle(); h.render();
    assert.equal(receiptLinks('Diesel').length, 0);
    assert.ok(button('Open chats'));
    assert.match(visible(), /Message saved in 1 private chat\. It may not have been read\./);

    transport.readWith(async () => transport.saved());
    flushSync(() => { for (const notify of appState) notify('active'); });
    await settle(); h.render();
    assert.ok(receiptLinks('Diesel')[0], 'a fresh unblocked receipt restores the link without a send');
    tap(receiptLinks('Diesel')[0]);
    await settle(); h.render();
    assert.deepEqual(h.navigations, [['Chat', { chatId: liveChatId }]]);
    assert.deepEqual(transport.requests.map(request => request.method), ['send', 'read', 'read', 'read', 'read', 'read', 'read']);
    assert.ok(transport.requests.every(request => request.key === transport.saved()?.request_id));
    assert.ok(visible().includes(firstBody));
  } finally { h.end(); }
});

for (const departure of ['blur', 'account replacement'] as const) {
  test('final fix ignores a confirmed read that finishes after ' + departure, async t => {
    const transport = mockLiveReceipt(t);
    liveList = [liveRow];
    const h = fixture(true);
    const release = deferred<void>();
    try {
      await settle(); h.render();
      tap(checkbox('Diesel'));
      tap(button('Send home-safe message'));
      await settle(); h.render(); await settle(); h.render();
      const reachedRead = deferred<void>();
      transport.readWith(async () => { reachedRead.resolve(); await release.promise; return transport.saved(); });
      tap(receiptLinks('Diesel')[0]);
      await settle();
      assert.equal(transport.requests.at(-1)?.method, 'read');
      await reachedRead.promise;
      if (departure === 'blur') h.focus(false);
      else {
        const replacement = { ...liveOwner, id: 'aaaaaaaa-5000-4000-8000-000000000005' };
        liveMembers = [replacement, livePeer];
        authSession = { user: { id: replacement.id }, access_token: 'synthetic-replacement' };
        for (const listener of authEvents) listener('SIGNED_IN', authSession);
      }
      release.resolve();
      await settle(); h.render();
      assert.deepEqual(h.navigations, []);
      assert.equal(receiptLinks('Diesel').length, 0);
      if (departure === 'blur') {
        transport.readWith(async () => undefined);
        h.focus(true);
        await settle(); h.render();
        assert.equal(receiptLinks('Diesel').length, 0);
        assert.match(visible(), /Message saved in 1 private chat\. It may not have been read\./);
      }
      assert.equal(transport.requests.filter(request => request.method === 'send').length, 1);
    } finally { release.resolve(); h.end(); }
  });
}

test('final fix an old demo receipt does not open a replacement conversation with the same ID', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render(); await settle(); h.render();
    const link = receiptLinks('Diesel')[0]?.onPress;
    assert.ok(link);
    const thread = savedMessages()[0].conversationId;
    let replacement!: Promise<string>;
    flushSync(() => {
      source.setChat(chat => ({ ...chat, conversations: chat.conversations.filter(item => item.id !== thread),
        messages: chat.messages.filter(item => item.conversationId !== thread) }));
      replacement = h.chat().openDirect('m-diesel');
      link();
    });
    assert.equal(await replacement, thread);
    await settle(); h.render();
    assert.deepEqual(h.navigations, []);
    assert.match(visible(), /1 message was removed\./);
    assert.equal(receiptLinks('Diesel').length, 0);
    assert.equal(sends.length, 1);
  } finally { h.end(); }
});

test('final fix demo navigation rechecks the conversation instance after the read returns', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const thread = savedMessages()[0].conversationId;
    let replacement!: Promise<string>;
    afterDemoReceiptRead = () => {
      afterDemoReceiptRead = undefined;
      source.setChat(chat => ({ ...chat, conversations: chat.conversations.filter(item => item.id !== thread),
        messages: chat.messages.filter(item => item.conversationId !== thread) }));
      replacement = h.chat().openDirect('m-diesel');
    };
    tap(receiptLinks('Diesel')[0]);
    await settle(); h.render();
    assert.equal(await replacement, thread);
    assert.deepEqual(h.navigations, []);
    assert.equal(receiptLinks('Diesel').length, 0);
  } finally { afterDemoReceiptRead = undefined; h.end(); }
});

test('fix1 a retained demo receipt link refuses a block accepted before React commits', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const open = receiptLinks('Diesel')[0].onPress!;
    let blocked!: Promise<void>;
    flushSync(() => {
      blocked = h.chat().setBlock('m-diesel', true);
      assert.ok(source.getChat().blocks.some(row => row.blockerId === 'm-torque' && row.blockedId === 'm-diesel'));
      assert.ok(h.chat().conversation(savedMessages()[0].conversationId), 'the DM still exists');
      assert.equal(h.chat().blocks.some(row => row.blockedId === 'm-diesel'), false, 'React still shows the prior block list');
      open();
    });
    await blocked;
    assert.deepEqual(h.navigations, []);
  } finally { h.end(); }
});

test('fix1 a fresh live list omission beats an auxiliary chat reloaded as missing', async t => {
  mockLiveReceipt(t);
  liveList = [];
  liveRowReadable = true;
  const h = fixture(true);
  try {
    await settle(); h.render();
    const close = h.chat().open(liveChatId);
    await settle(); h.render(); close();
    assert.equal(h.chat().conversation(liveChatId)?.id, liveChatId, 'ordinary open cached a chat missing from the list');

    liveList = [liveRow];
    await h.chat().refresh(); h.render();
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const open = receiptLinks('Diesel')[0];
    assert.ok(open);
    liveList = [];
    liveRowReadable = false;
    await h.chat().refresh();
    assert.equal(h.chat().list.length, 1, 'React still shows the previous list while the refresh has already returned');
    open.onPress?.();
    assert.deepEqual(h.navigations, []);
    h.render();
    h.chat().open(liveChatId)();
    await settle(); h.render();
    assert.equal(h.chat().list.length, 0);
    assert.equal(h.chat().conversation(liveChatId)?.id, liveChatId, 'ordinary chat still reads its auxiliary cache');
    assert.equal(receiptLinks('Diesel').length, 0);
    tap(button('Open chats'));
    assert.deepEqual(h.navigations, [['Tabs', { screen: 'Chats' }]]);
  } finally { h.end(); }
});

test('fix1 an accepted live block invalidates receipt-link evidence before its refresh returns', async t => {
  mockLiveReceipt(t);
  liveList = [liveRow];
  const h = fixture(true);
  let continueRead: (() => void) | undefined;
  try {
    await settle(); h.render();
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const open = receiptLinks('Diesel')[0].onPress!;

    let refreshStarted!: () => void;
    const refreshing = new Promise<void>(resolve => { refreshStarted = resolve; });
    const releaseRead = new Promise<void>(resolve => { continueRead = resolve; });
    readLiveBlocks = async () => { refreshStarted(); await releaseRead; return liveBlocks; };
    const block = h.chat().setBlock(livePeerId, true);
    await refreshing;
    assert.deepEqual(liveBlocks, [{ blocker_id: liveOwnerId, blocked_id: livePeerId }]);
    assert.equal(h.chat().blocks.length, 0, 'the accepted block has not reached the rendered list');
    open();
    continueRead?.();
    await block; h.render();
    assert.deepEqual(h.navigations, []);
  } finally { continueRead?.(); h.end(); }
});

for (const change of ['removal', 'suspension'] as const) {
  test('fix2 the accepted live directory ' + change + ' invalidates a retained receipt link before React commits', async t => {
    const transport = mockLiveReceipt(t);
    liveList = [liveRow];
    const h = fixture(true);
    try {
      await settle(); h.render();
      assert.equal(h.club().me?.id, liveOwnerId);
      tap(checkbox('Diesel'));
      tap(button('Send home-safe message'));
      await settle(); h.render();
      const retained = receiptLinks('Diesel')[0]?.onPress;
      assert.ok(retained);

      let accepted = false;
      let renderedApproval: Member['approval'] | undefined;
      liveMembers = change === 'removal' ? [liveOwner] : [liveOwner, { ...livePeer, approval: 'suspended' }];
      observeAcceptedDirectory = data => {
        const recipient = data.members.find(member => member.id === livePeerId);
        accepted = change === 'removal' ? !recipient : recipient?.approval === 'suspended';
        renderedApproval = h.visibleClub().data.members.find(member => member.id === livePeerId)?.approval;
        retained();
      };
      await h.club().refresh();
      observeAcceptedDirectory = undefined;
      assert.equal(accepted, true, 'the real provider accepted this directory before tapping the link');
      assert.equal(renderedApproval, 'approved', 'React still showed the old member at the tap');
      assert.deepEqual(h.navigations, []);
      await settle(); h.render();
      assert.equal(receiptLinks('Diesel').length, 0);
      assert.match(visible(), /1 message is no longer available to view\./);

      const renamed = { ...livePeer, roadName: 'Gearbox' };
      let projectedName: string | null | undefined;
      liveMembers = [liveOwner, renamed];
      observeAcceptedDirectory = () => {
        const projected = h.chat().resolveReceiptChat({ recipientId: livePeerId, conversationId: liveChatId,
          messageId: liveMessageId, outcome: 'saved' }, transport.saved()!.request_id);
        projectedName = projected ? projected.roadName : null;
      };
      await h.club().refresh();
      observeAcceptedDirectory = undefined;
      assert.equal(projectedName, change === 'removal' ? null : livePeer.roadName,
        'the accepted access fields cannot reveal a previously absent member or their newer name');
      h.render();
      const restored = receiptLinks('Gearbox')[0];
      assert.ok(restored, 'the same owner retains the receipt and may open the restored chat');
      retained();
      assert.deepEqual(h.navigations, []);
      tap(restored);
      await settle(); h.render();
      assert.deepEqual(h.navigations, [['Chat', { chatId: liveChatId }]]);
    } finally { observeAcceptedDirectory = undefined; h.end(); }
  });
}

test('fix1 members with the same road name stay distinct in selected rows, removal controls and receipt links', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture(false, 'Night Rider');
  try {
    for (const fullName of ['Dean Mercer', 'Lisa Romano']) {
      search(fullName);
      tap(checkbox('Night Rider'));
    }
    const selectedRows = controls('ListRow').filter(row => row.title === 'Night Rider' &&
      React.isValidElement<{ label?: string }>(row.right) && row.right.props.label === 'Remove');
    assert.deepEqual(selectedRows.map(row => spoken(row.subtitle)), ['Dean Mercer · West', 'Lisa Romano · West']);
    assert.deepEqual(controls('Button').filter(item => item.label === 'Remove').map(item => item.accessibilityLabel),
      ['Remove Night Rider, Dean Mercer, West', 'Remove Night Rider, Lisa Romano, West']);
    tap(button('Send home-safe message'));
    await settle(); h.render();
    const threads = controls('ListRow').filter(row => row.accessibilityLabel?.startsWith('Open chat with Night Rider, '));
    assert.deepEqual(threads.map(row => spoken(row.subtitle)), ['Dean Mercer · West', 'Lisa Romano · West']);
    tap(threads[1]);
    await settle(); h.render();
    const intendedChat = savedMessages().find(message => message.conversationId.includes('m-sparks'))?.conversationId;
    assert.deepEqual(h.navigations, [['Chat', { chatId: intendedChat }]]);
  } finally { h.end(); }
});

test('a newly unavailable selected member stays counted and disables Send until explicitly removed', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    tap(checkbox('Diesel'));
    tap(checkbox('Sparks'));
    const retainedSend = button('Send home-safe message');
    await h.chat().setBlock('m-sparks', true);
    h.render();
    assert.match(visible(), /2 of 5 selected/);
    assert.match(visible(), /Your recipients changed\. Review who you’re messaging\./);
    assert.doesNotMatch(visible(), /Lisa Romano/);
    assert.ok(button('Send home-safe message').disabled);
    tap(retainedSend);
    await settle();
    assert.equal(sends.length, 0);
    tap(button('Remove unavailable member'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    assert.deepEqual(sends.map(item => item.recipientIds), [['m-diesel']]);
  } finally { h.end(); }
});

test('an authoritative refusal leaves its explanation visible and creates no partial messages', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  accessibilityPlatform(t, 'ios');
  const h = fixture();
  try {
    source.setChat(chat => ({ ...chat, blocks: [...chat.blocks, { blockerId: 'm-sparks', blockedId: 'm-torque' }] }));
    h.render();
    tap(checkbox('Diesel'));
    tap(checkbox('Sparks'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    assert.match(visible(), /Your recipients changed\. Review who you’re messaging\./);
    assert.deepEqual(announced, ['Your recipients changed. Review who you’re messaging.']);
    assert.equal(savedMessages().length, 0);
    assert.equal(controls('Button').some(item => item.label === 'Retry same request'), false);
    assert.equal(sends.length, 1);
    assert.deepEqual(homeSafeRequestIds, [sends[0].requestId]);
  } finally { h.end(); }
});

test('a first request that expires during transport explains the refusal and leaves no message', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    intercept = send => {
      t.mock.timers.setTime(new Date('2026-12-03T10:37:09Z').getTime());
      return send();
    };
    tap(checkbox('Diesel'));
    tap(button('Send home-safe message'));
    await settle(); h.render();
    assert.match(visible(), /This check-in is too old to send\. Check your chats before starting again\./);
    assert.equal(savedMessages().length, 0);
    assert.equal(controls('Button').some(item => item.label === 'Retry same request'), false);
  } finally { h.end(); }
});

test('retained actions respect blur and lose their private draft and feedback after A to B to A', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(firstClock) });
  const h = fixture();
  try {
    search('Dean Mercer');
    tap(checkbox('Diesel'));
    const retainedSend = button('Send home-safe message');
    h.focus(false);
    tap(retainedSend);
    assert.deepEqual(homeSafeRequestIds, []);
    assert.deepEqual(sends, []);
    h.focus(true);

    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    intercept = async send => { await delayed; return send(); };
    tap(button('Send home-safe message'));
    await settle();
    flushSync(() => { h.club().signInAs('m-rusty'); h.club().signInAs('m-torque'); });
    h.render();
    assert.ok(button('Send home-safe message').disabled);
    assert.equal(controls('Field').find(item => item.label === 'Search members')?.value, '');
    tap(retainedSend);
    release();
    await settle(); h.render();
    assert.equal(sends.length, 1);
    assert.deepEqual(homeSafeRequestIds, [sends[0].requestId]);
    assert.equal(savedMessages().length, 0);
    assert.doesNotMatch(visible(), /Message saved|Not confirmed yet/);
    assert.deepEqual(h.navigations, []);
  } finally { h.end(); }
});
