import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import React, { createElement as el, useId, useLayoutEffect } from 'react';
import { ClubContext, EMPTY_DATA, useClub, type ClubContextValue } from '../data/clubContext';
import { ChatContext, type ChatContextValue } from '../data/chat/chatContext';
import { DemoBlockContext } from '../data/chat/demoBlockContext';
import {
  createDemoHomeSafeLifetime,
  DemoHomeSafeLifetime,
  createLiveHomeSafeLifetime,
  LiveHomeSafeLifetime,
} from '../data/homeSafeLifetime';
import { createLiveSessionIdentity } from '../data/liveSessionIdentity';
import type { ClubData, Member, Position } from '../domain/types';
import type { KmInput } from '../domain/busLog';
import { formatAuDate } from '../domain/dates';

test('Rides and Bus route people through the club equipment register and existing Bus desks', () => {
  const source = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
  assert.ok(source('./rides.tsx').includes("navigate('ClubAssets')"), 'Club equipment entry on Rides');
  for (const route of ['ClubAssets', 'ClubAsset', 'ClubAssetCustody', 'ClubAssetService'])
    assert.ok(source('../navigation/RootNavigator.tsx').includes('name="' + route + '"'));
  for (const route of ['BookBus', 'BusKeys', 'BusCosts', 'ClubAssetService'])
    assert.ok(source('./bus.tsx').includes("navigate('" + route + "'"));
});

const req = createRequire(import.meta.url);
const core = req('@react-navigation/core'),
  { createRoot } = req('react-dom/client'),
  { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} },
  doc = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, defaultView: win });
const container = () =>
  Object.assign(new EventTarget(), {
    ownerDocument: doc,
    nodeType: 1,
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
  });
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win });
type HostProps = {
  children?: React.ReactNode;
  accessibilityLabel?: string;
  disabled?: boolean;
  value?: string;
  onPress?: () => void;
  onChangeText?: (value: string) => void;
};
const hosts = new Map<string, HostProps>();
function Host(props: HostProps) {
  const id = useId();
  useLayoutEffect(() => {
    hosts.set(id, props);
    return () => {
      hosts.delete(id);
    };
  });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}
function words(n: React.ReactNode): string {
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(words).join('');
  return React.isValidElement<{ children?: React.ReactNode }>(n) ? words(n.props.children) : '';
}
const noop = () => {};
function stub(name: string, exports: unknown) {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}
stub('react-native', {
  View: Host,
  Text: Host,
  Pressable: Host,
  TextInput: Host,
  ScrollView: Host,
  Image: Host,
  ActivityIndicator: Host,
  RefreshControl: Host,
  Keyboard: { addListener: () => ({ remove: noop }) },
  StyleSheet: { create: (x: unknown) => x, hairlineWidth: 1 },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: noop }) },
  Platform: { OS: 'web', select: (o: { web?: unknown; default?: unknown }) => o.web ?? o.default },
});
stub('@react-navigation/native', core);
stub('expo-crypto', { randomUUID });
stub('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) });
stub('@expo/vector-icons', { Ionicons: () => null });
for (const f of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc', 'skull', 'logo'])
  stub('../../assets/' + f + '.png', 1);
stub('../data/ClubStore', { useClub });
stub('../data/chat/media', {});
stub('../data/clearChatNotifications', {});
stub('../data/reviewMode', { appMode: { reviewing: () => false, onSwitch: () => noop } });
stub('../data/savedFilters', { useSavedFilters: () => ({ filters: {}, save: noop }) });
for (const p of [
  './liveRide',
  './shareRide',
  './ridePlanning',
  './charity',
  './chat',
  './checkin',
  './attendance',
  './rideWeather',
  '../ui/RouteBits',
  '../ui/RideMap',
  '../ui/Toast',
  './invites',
  './rideIncidents',
  './participationDesk',
])
  stub(p, new Proxy({}, { get: () => () => null }));
stub('../data/config', { SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_PUBLISHABLE_KEY: 'test' });
const identity = createLiveSessionIdentity();
let authActor = '';
const token = (id: string) =>
  'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ sub: id, session_id: id })).toString('base64url') + '.fixture';
stub('../data/supabase', {
  supabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: authActor }, access_token: token(authActor) } },
        error: null,
      }),
    },
  }),
  accountAuthStorage: () => ({ sessionIdentity: identity }),
});
const { ClubAssetSource, ClubAssetsHubProvider, createClubAssetsHub } = req(
  '../data/clubAssets/ClubAssetsHub',
) as typeof import('../data/clubAssets/ClubAssetsHub');
const { ClubAssetsProvider } = req(
  '../data/clubAssets/ClubAssetsProvider',
) as typeof import('../data/clubAssets/ClubAssetsProvider');
const routes = {
  Rides: req('./rides').RidesScreen,
  Bus: req('./bus').BusScreen,
  BookBus: req('./bus').BookBusScreen,
  BusKeys: req('./busLog').BusKeysScreen,
  BusCosts: req('./busLog').BusCostsScreen,
  ClubAssets: req('./clubAssets').ClubAssetsScreen,
  ClubAsset: req('./clubAssets').ClubAssetScreen,
  ClubAssetCustody: req('./clubAssetCustody').ClubAssetCustodyScreen,
  ClubAssetService: req('./clubAssetService').ClubAssetServiceScreen,
};
function NodeStack(props: object) {
  const { state, descriptors, NavigationContent } = core.useNavigationBuilder(core.StackRouter, props);
  return el(NavigationContent, null, descriptors[state.routes[state.index].key].render());
}
const Stack = core.createNavigatorFactory(NodeStack)();
const day = '2026-12-04',
  people = ['Fixture Operator', 'Fixture Custodian', 'Fixture Rider'].map(
    (fullName, i) =>
      ({
        id: '42000000-0000-4000-8000-00000000000' + i,
        fullName,
        roadName: fullName,
        chapterId: 'west',
        status: 'full',
        approval: 'approved',
        onHiatus: false,
      }) as Member,
  );
async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    flushSync(noop);
  }
}
function mount() {
  const root = createRoot(container()),
    nav = core.createNavigationContainerRef();
  let me = people[0],
    trust = true,
    mode: 'live' | 'demo' = 'demo',
    today = day;
  let blocks: ChatContextValue['blocks'] = [];
  let data: ClubData = {
    ...EMPTY_DATA,
    busKm: [],
    members: people,
    positions: [
      { id: 'seat', memberId: me.id, chapterId: 'west', role: 'treasurer', startedOn: day, endedOn: null } as Position,
    ],
  };
  const demo = createDemoHomeSafeLifetime(me, people),
    live = createLiveHomeSafeLifetime(identity),
    disconnect = live.connectSessionIdentity();
  let time = 0;
  const timers = new Map<symbol, { at: number; run: () => void }>();
  const hub = createClubAssetsHub(
    {
      now: () => time,
      at: () => today + 'T02:00:00Z',
      schedule(run, delay) {
        const key = Symbol();
        timers.set(key, { at: time + delay, run });
        return () => {
          timers.delete(key);
        };
      },
    },
    randomUUID,
  );
  function login(member: Member) {
    me = member;
    demo.select(me.id);
    authActor = me.id;
    identity.observe(me.id, me.id);
    live.session(me.id);
    live.publishDirectory(data.members, me.id);
  }
  login(me);
  function render() {
    const club = {
      me,
      data,
      today,
      isDemo: mode === 'demo',
      loading: false,
      mode,
      refreshError: trust ? null : 'offline',
      refresh: async () => {},
      logBusKm: async (input: KmInput) => {
        data = {
          ...data,
          busKm: [
            ...(data.busKm ?? []),
            { ...input, id: randomUUID(), loggedBy: me.id, loggedAt: today + 'T02:00:00Z', struckAt: null, struckBy: null },
          ],
        };
        render();
      },
      strikeBusKm: async (id: string) => {
        data = {
          ...data,
          busKm: (data.busKm ?? []).map((k) =>
            k.id === id ? { ...k, struckAt: today + 'T02:00:00Z', struckBy: me.id } : k,
          ),
        };
        render();
      },
    } as ClubContextValue;
    const navTree = el(
      core.BaseNavigationContainer,
      { ref: nav },
      el(
        Stack.Navigator,
        null,
        ...Object.entries(routes).map(([name, component]) => el(Stack.Screen, { key: name, name, component })),
      ),
    );
    flushSync(() =>
      root.render(
        el(
          ClubAssetsHubProvider,
          { hub },
          el(
            DemoHomeSafeLifetime.Provider,
            { value: demo },
            el(
              LiveHomeSafeLifetime.Provider,
              { value: live },
              el(
                ClubContext.Provider,
                { value: club },
                el(
                  ChatContext.Provider,
                  { value: { ready: true, blocks, captureAssetBlockEvidence: () => () => true } as ChatContextValue },
                  el(
                    DemoBlockContext.Provider,
                    { value: blocks },
                    el(
                      ClubAssetSource.Provider,
                      { value: { read: () => data, trusted: () => trust } },
                      el(ClubAssetsProvider, { key: mode }, navTree),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
  render();
  const visible = () =>
    [...hosts.values()]
      .map((h) => h.accessibilityLabel ?? words(h.children))
      .filter(Boolean)
      .join('\n');
  const button = (label: string) => {
    const candidates = [...hosts.values()].filter((h) => h.onPress && !h.disabled);
    const labelOf = (h: HostProps) => h.accessibilityLabel ?? words(h.children);
    const match = candidates.find((h) => labelOf(h) === label) ?? candidates.find((h) => labelOf(h).startsWith(label));
    assert.ok(match, 'Missing enabled control ' + label + ' in ' + candidates.map(labelOf).join(' | '));
    return match.onPress!;
  };
  return {
    visible,
    button,
    nav,
    hub,
    async advance(ms: number) {
      flushSync(() => {
        time += ms;
        for (const [key, timer] of [...timers])
          if (timers.has(key) && timer.at <= time) {
            timers.delete(key);
            timer.run();
          }
      });
      await settle();
    },
    async press(label: string) {
      flushSync(button(label));
      await settle();
    },
    async field(label: string, value: string) {
      const h = [...hosts.values()].find((h) => h.accessibilityLabel === label && h.onChangeText);
      assert.ok(h, 'Missing field ' + label);
      flushSync(() => h.onChangeText!(value));
      await settle();
    },
    async back() {
      flushSync(() => nav.goBack());
      await settle();
    },
    async login(i: number) {
      login(people[i]);
      render();
      await settle();
    },
    async trust(next: boolean) {
      trust = next;
      render();
      await settle();
    },
    async block() {
      blocks = [{ blockerId: people[0].id, blockedId: people[2].id }];
      render();
      await settle();
    },
    async mode(next: 'demo' | 'live') {
      mode = next;
      render();
      await settle();
    },
    async day(next: string) {
      today = next;
      render();
      await settle();
    },
    async update(next: Member[]) {
      data = { ...data, members: next };
      demo.updateMembers(next);
      live.publishDirectory(next, me.id);
      render();
      await settle();
    },
    end() {
      flushSync(() => root.unmount());
      disconnect();
    },
  };
}
type Journey = ReturnType<typeof mount>;
async function register(h: Journey, label: string, vehicle = false) {
  await h.press('Club equipment');
  await h.press('Register equipment');
  await h.field('Equipment name', label);
  if (vehicle) await h.press('Vehicle');
  await h.press('Register equipment');
  await h.press('Add to register');
  assert.equal(h.nav.getCurrentRoute().name, 'ClubAsset');
}
test('mounted register, appointment, handover receipt, storage and retirement use separate physical evidence', async () => {
  const h = mount();
  try {
    await register(h, 'Training lift');
    assert.match(h.visible(), /Physical holder: Not recorded/);
    await h.press('Change custodian');
    await h.press('Fixture Custodian');
    await h.press('Change custodian');
    await h.press('I’ve checked this person will look after it');
    await h.press('Confirm club storage');
    await h.press('Confirm club storage');
    await h.press('Yes, it is in storage');
    await h.press('Offer handover');
    await h.press('Fixture Rider');
    await h.field('Return by (optional, DD/MM/YYYY)', formatAuDate(day));
    await h.press('Offer handover');
    await h.press('Send handover offer');
    assert.match(h.visible(), /Physical holder: Club storage/);
    await h.login(2);
    await h.press('Confirm physical receipt');
    await h.press('Yes, I have it');
    assert.match(h.visible(), /Physical holder: Fixture Rider/);
    assert.match(h.visible(), /Custodian: Fixture Custodian/);
    assert.match(h.visible(), /Return due 04\/12\/2026/);
    await h.login(1);
    await h.press('Confirm club storage');
    await h.press('Confirm club storage');
    await h.press('Yes, it is in storage');
    assert.match(h.visible(), /Physical holder: Club storage/);
    await h.login(0);
    await h.press('Retire equipment');
    await h.press('Retire equipment');
    await h.press('Yes, retire equipment');
    assert.match(h.visible(), /Retired equipment/);
    await h.press('Custody history');
    assert.match(h.visible(), /Fixture Rider/);
  } finally {
    h.end();
  }
});
test('mounted Bus keeps legacy reading, booking and cost routes; members see no operator cost', async () => {
  const h = mount();
  try {
    await h.press('Rusty Bus');
    await h.press('Book the Rusty Bus');
    assert.equal(h.nav.getCurrentRoute().name, 'BookBus');
    await h.back();
    await h.press('Running costs');
    assert.equal(h.nav.getCurrentRoute().name, 'BusCosts');
    await h.back();
    await h.press('Service and attention');
    await h.press('Flag a problem');
    await h.press('Flag a problem');
    await h.press('Confirm flag a problem');
    await h.press('Schedule service');
    await h.field('Due at km (optional)', '24000');
    await h.press('Schedule service');
    await h.press('Confirm schedule service');
    assert.match(h.visible(), /Odometer reading needed/);
    await h.back();
    await h.press('Keys and odometer');
    await h.field('Odometer (km)', '24010');
    await h.press('Log km');
    await h.back();
    await h.press('Service and attention');
    assert.match(h.visible(), /Due now/);
    await h.back();
    await h.press('Keys and odometer');
    await h.press('Strike out');
    await h.press('Yes, strike it out');
    await h.back();
    await h.back();
    await h.press('Club equipment');
    await h.press('Rusty Bus');
    await h.press('Service and attention');
    assert.match(h.visible(), /Odometer reading needed/);
    await h.press('Finish service');
    assert.doesNotMatch(h.visible(), /Recorded cost \(AUD\)/);
  } finally {
    h.end();
  }
});

test('managed vehicle records zero and unknown separately, masks costs after actor switch and reopens only the linked task after void', async () => {
  const h = mount(),
    note = 'Fixture repair detail. '.repeat(10);
  try {
    await register(h, 'Demonstration training vehicle', true);
    await h.press('Service and attention');
    await h.press('Schedule service');
    await h.field('Due at km (optional)', '6200');
    await h.press('Schedule service');
    await h.press('Confirm schedule service');
    await h.press('Finish service');
    await h.field('Work note', note);
    await h.field('Recorded cost (AUD)', '0');
    await h.press('Finish service');
    await h.press('Confirm finish service');
    await h.press('Service history');
    assert.match(h.visible(), /AUD \$0\.00/);
    assert.ok(h.visible().includes(note));
    await h.press('Change recorded cost');
    await h.field('Recorded cost (AUD)', '');
    await h.press('Change recorded cost');
    await h.press('Confirm change recorded cost');
    assert.match(h.visible(), /Cost not recorded/);
    await h.press('Void service record');
    await h.press('Void service record');
    await h.press('Confirm void service record');
    assert.match(h.visible(), /Voided/);
    await h.press('Service and attention');
    assert.match(h.visible(), /Due at 6,200 km/);
    await h.press('Service history');
    await h.login(2);
    assert.doesNotMatch(h.visible(), /Cost not recorded|Fixture repair detail|AUD/);
    assert.match(h.visible(), /unavailable/);
  } finally {
    h.end();
  }
});
test('blocked offers, declines, holds and revoked membership on a mounted route retire old callbacks', async () => {
  const h = mount();
  try {
    await register(h, 'Practice compressor');
    await h.press('Offer handover');
    await h.press('Fixture Rider');
    await h.press('Offer handover');
    await h.press('Send handover offer');
    await h.login(2);
    await h.press('Decline handover');
    await h.press('Yes, decline');
    assert.doesNotMatch(h.visible(), /Awaiting physical handover/);
    await h.login(0);
    await h.press('Offer handover');
    await h.press('Fixture Rider');
    await h.press('Offer handover');
    await h.press('Send handover offer');
    await h.press('Cancel handover offer');
    await h.press('Yes, cancel offer');
    await h.block();
    await h.press('Offer handover');
    assert.doesNotMatch(h.visible(), /Fixture Rider/);
    await h.back();
    await h.press('Change hold');
    await h.press('Change hold');
    await h.press('Place on hold');
    assert.match(h.visible(), /On hold/);
    assert.throws(() => h.button('Offer handover'));
    await h.press('Change hold');
    await h.press('Change hold');
    await h.press('Release hold');
    await h.press('Change custodian');
    await h.press('Fixture Custodian');
    await h.press('Change custodian');
    await h.press('I’ve checked this person will look after it');
    await h.login(1);
    const old = h.button('Confirm club storage');
    await h.update(people.map((p, i) => (i === 1 ? { ...p, approval: 'pending' } : p)));
    assert.doesNotMatch(h.visible(), /Practice compressor|Physical holder|Confirm club storage/);
    old();
    assert.equal(h.nav.getCurrentRoute().name, 'ClubAsset');
  } finally {
    h.end();
  }
});
test('failed live page retries retain the original uncertain command; actor and mode switches discard late private rows', async () => {
  const original = globalThis.fetch,
    h = mount(),
    { pageOf } = req('../data/clubAssets/clubAssetContract') as typeof import('../data/clubAssets/clubAssetContract');
  let fail = false,
    delay = false,
    release: undefined | (() => void),
    saved: Record<string, unknown> | null = null,
    pageDay = day;
  const requests: Record<string, unknown>[] = [];
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').at(-1),
      a = JSON.parse(String(init?.body));
    if (name === 'club_asset_apply_v1') {
      requests.push(a);
      if (!saved) {
        saved = a;
        return new Response(null, { status: 503 });
      }
      return Response.json({ v: 1, requestId: a.p_request, op: a.p_op, ok: true, assetId: a.p_asset, revision: 1 });
    }
    if (name === 'club_asset_detail_v1')
      return Response.json({ v: 1, assetId: a.p_asset, read: a.p_read, day: pageDay, asset: null });
    assert.equal(name, 'club_assets_page_v1');
    const owner = authActor;
    if (delay) {
      delay = false;
      await new Promise<void>((done) => {
        release = done;
      });
    }
    if (fail) {
      fail = false;
      return new Response(null, { status: 503 });
    }
    return Response.json(
      pageOf(
        {
          kind: 'assets',
          mode: 'live',
          actorId: owner,
          read: a.p_read,
          cursor: a.p_cursor,
          limit: a.p_limit,
          day: pageDay,
          filter: a.p_filter,
          canAdd: owner === people[0].id,
          canReadRetired: owner === people[0].id,
        },
        saved
          ? [
              {
                id: saved.p_asset as string,
                source: 'managed',
                kind: 'equipment',
                label: 'Private training name',
                revision: 1,
                status: 'active',
                custodianLabel: 'Synthetic private name',
                holderLabel: 'Club storage',
                mine: false,
                canReadHeldReturn: owner === people[0].id,
                attention: false,
                leadCue: null,
              },
            ]
          : [],
      ),
    );
  };
  try {
    await h.mode('live');
    await h.press('Club equipment');
    assert.match(h.visible(), /No equipment in this view/);
    await h.press('Register equipment');
    await h.field('Equipment name', 'Private training name');
    await h.press('Register equipment');
    await h.press('Add to register');
    assert.match(h.visible(), /finish the original action/);
    fail = true;
    await h.press('Refresh equipment');
    assert.equal(requests.length, 1);
    await h.press('Check original action');
    assert.deepEqual(requests[1], requests[0]);
    assert.equal(h.nav.getCurrentRoute().name, 'ClubAsset');
    await h.back();
    await h.press('Refresh equipment');
    assert.match(h.visible(), /Synthetic private name|Private training name/);
    pageDay = '2026-12-05';
    await h.day(pageDay);
    await h.press('Refresh equipment');
    delay = true;
    await h.press('Refresh equipment');
    assert.ok(release);
    await h.login(2);
    await h.mode('demo');
    release!();
    await settle();
    assert.doesNotMatch(h.visible(), /Synthetic private name|Private training name/);
    await h.press('Club equipment');
    await h.trust(false);
    assert.match(h.visible(), /Reconnect and refresh/);
    assert.doesNotMatch(h.visible(), /Rusty Bus/);
  } finally {
    globalThis.fetch = original;
    h.end();
  }
});

test('visible page sets restart at the first page when the club day changes and retry a failed continuation', async () => {
  const h = mount(),
    original = globalThis.fetch,
    { pageOf } = req('../data/clubAssets/clubAssetContract') as typeof import('../data/clubAssets/clubAssetContract');
  let today = day,
    failNext = true;
  const readLog: { read: string; after: string | null; day: string }[] = [];
  const cards = Array.from({ length: 23 }, (_, i) => ({
    id: '52000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    source: 'managed' as const,
    kind: 'equipment' as const,
    label: 'Practice equipment ' + i,
    revision: 1,
    status: 'active' as const,
    custodianLabel: 'Training keeper',
    holderLabel: 'Club storage',
    mine: false,
    canReadHeldReturn: true,
    attention: true,
    leadCue: 'service_due' as const,
  }));
  globalThis.fetch = async (_, init) => {
    const a = JSON.parse(String(init?.body));
    readLog.push({ read: a.p_read, after: a.p_cursor, day: today });
    if (a.p_cursor && failNext) {
      failNext = false;
      return new Response(null, { status: 503 });
    }
    return Response.json(
      pageOf(
        {
          kind: 'assets',
          mode: 'live',
          actorId: people[0].id,
          read: a.p_read,
          cursor: a.p_cursor,
          limit: a.p_limit,
          day: today,
          filter: a.p_filter,
          canAdd: true,
          canReadRetired: true,
        },
        cards,
      ),
    );
  };
  try {
    await h.mode('live');
    await h.press('Club equipment');
    await h.press('Needs attention');
    await h.press('Show more equipment');
    assert.match(h.visible(), /Could not read|Refresh failed/);
    assert.doesNotMatch(h.visible(), /Practice equipment 22/);
    await h.press('Refresh equipment');
    assert.match(h.visible(), /Practice equipment 22/);
    today = '2026-12-05';
    await h.day(today);
    const refreshed = readLog.filter((r) => r.day === today);
    assert.equal(refreshed[0].after, null);
    assert.ok(refreshed.every((r) => !readLog.some((old) => old.day !== today && old.read === r.read)));
    assert.match(h.visible(), /Service due/);
    await h.back();
    await h.press('Club equipment');
    assert.doesNotMatch(h.visible(), /Practice equipment 22/);
  } finally {
    globalThis.fetch = original;
    h.end();
  }
});
test('operator can correct a meter, edit service, resolve and reopen flags; a custodian sees work without amounts', async () => {
  const h = mount();
  try {
    await register(h, 'Demonstration support van', true);
    await h.press('Change custodian');
    await h.press('Fixture Custodian');
    await h.press('Change custodian');
    await h.press('I’ve checked this person will look after it');
    await h.press('Service and attention');
    await h.press('Record odometer');
    await h.field('Odometer km', '900');
    await h.press('Record odometer');
    await h.press('Confirm record odometer');
    await h.press('Correct odometer');
    await h.press('Clear reading');
    await h.press('Correct odometer');
    await h.press('Confirm correct odometer');
    assert.match(h.visible(), /No current odometer reading/);
    await h.press('Schedule service');
    await h.field('Due at km (optional)', '1100');
    await h.press('Schedule service');
    await h.press('Confirm schedule service');
    await h.press('Edit schedule');
    await h.field('Due at km (optional)', '1000');
    await h.press('Edit schedule');
    await h.press('Confirm edit schedule');
    await h.press('Dismiss item');
    await h.press('Entered in error');
    await h.press('Dismiss item');
    await h.press('Confirm dismiss item');
    await h.press('Closed tasks and flags');
    assert.match(h.visible(), /Entered in error/);
    await h.press('Reopen item');
    await h.press('Reopen item');
    await h.press('Confirm reopen item');
    await h.press('Service and attention');
    assert.match(h.visible(), /Due at 1,000 km/);
    await h.press('Flag a problem');
    await h.press('Missing part');
    await h.press('Flag a problem');
    await h.press('Confirm flag a problem');
    await h.press('Resolve flag');
    await h.press('Repaired');
    await h.press('Resolve flag');
    await h.press('Confirm resolve flag');
    await h.press('Closed tasks and flags');
    await h.press('Reopen item');
    await h.press('Reopen item');
    await h.press('Confirm reopen item');
    await h.press('Service history');
    await h.press('Record service');
    await h.field('Work note', 'Training adjustment');
    await h.field('Recorded cost (AUD)', '32.05');
    await h.press('Record service');
    await h.press('Confirm record service');
    assert.match(h.visible(), /AUD \$32\.05/);
    await h.login(1);
    assert.match(h.visible(), /Training adjustment/);
    assert.doesNotMatch(h.visible(), /32\.05|Change recorded cost|Cost not recorded/);
  } finally {
    h.end();
  }
});

function input(label: string) {
  return [...hosts.values()].find((h) => h.accessibilityLabel === label && h.onChangeText);
}
test('correction recovery callbacks belong to their published binding and one uncertain occurrence', async () => {
  const h = mount(),
    original = globalThis.fetch,
    requests: Record<string, unknown>[] = [];
  const { pageOf } = req('../data/clubAssets/clubAssetContract');
  globalThis.fetch = async (url, init) => {
    const p = JSON.parse(String(init?.body));
    if (String(url).endsWith('apply_v1')) {
      requests.push(p);
      return new Response(null, { status: 503 });
    }
    return Response.json(
      pageOf(
        {
          kind: 'assets',
          mode: 'live',
          actorId: people[0].id,
          read: p.p_read,
          cursor: p.p_cursor,
          limit: p.p_limit,
          day,
          filter: p.p_filter,
          canAdd: true,
          canReadRetired: true,
        },
        [],
      ),
    );
  };
  try {
    await h.mode('live');
    await h.press('Club equipment');
    await h.press('Register equipment');
    await h.field('Equipment name', 'Practice jack');
    await h.press('Register equipment');
    await h.press('Add to register');
    await h.back();
    const stale = h.button('Check original action');
    await h.press('Needs attention');
    flushSync(stale);
    await settle();
    assert.equal(requests.length, 1, 'obsolete filter delivered a write');
    const check = h.button('Check original action');
    flushSync(check);
    await settle();
    assert.deepEqual(requests, [requests[0], requests[0]]);
    flushSync(check);
    await settle();
    assert.equal(requests.length, 2, 'retired recovery occurrence was reused');
    await h.press('Check original action');
    assert.equal(requests.length, 3);
    assert.deepEqual(requests[0], requests[2]);
  } finally {
    globalThis.fetch = original;
    h.end();
  }
});
test('correction handover date survives recipient search and a change of visible pages', async () => {
  const h = mount();
  try {
    const more = Array.from({ length: 24 }, (_, i) => ({
      ...people[2],
      id: '49000000-0000-4000-8000-' + String(i).padStart(12, '0'),
      roadName: 'Practice recipient ' + i,
    }));
    await h.update([...people, ...more]);
    await register(h, 'Practice field kit');
    await h.press('Offer handover');
    await h.field('Return by (optional, DD/MM/YYYY)', formatAuDate(day));
    await h.press('Show more members');
    assert.equal(input('Return by (optional, DD/MM/YYYY)')?.value, formatAuDate(day), 'date lost on paging');
    await h.field('Find a member', 'Fixture Rider');
    await h.press('Fixture Rider');
    await h.press('Offer handover');
    await h.press('Send handover offer');
    assert.match(h.visible(), /Proposed return 04\/12\/2026/);
  } finally {
    h.end();
  }
});
async function handoverLiveCase(
  scenario:
    | 'denial'
    | 'expiry'
    | 'refusal'
    | 'uncertain-denial'
    | 'uncertain-expiry'
    | 'uncertain-first-people'
    | 'uncertain-last-people',
) {
  const paginated = scenario === 'uncertain-first-people' || scenario === 'uncertain-last-people';
  const uncertain = scenario === 'uncertain-denial' || scenario === 'uncertain-expiry' || paginated;
  const firstPerson = { id: people[2].id, label: 'Fixture Rider' };
  const matches = paginated
    ? [
        firstPerson,
        ...Array.from({ length: 22 }, (_, index) => ({
          id: '49000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
          label: 'Fixture Rider ' + String(index + 1).padStart(2, '0'),
        })),
      ]
    : [firstPerson];
  const pages: { query: string; cursor: string | null; read: string }[] = [];
  let holdPage: 'first' | 'last' | null = null;
  let releasePage: (() => void) | undefined,
    holdFresh = false;
  const freshReads: (() => void)[] = [];
  const writes: string[] = [],
    lookups: string[] = [];
  let denied = false,
    waitForRead = false,
    holdReads = false,
    release: (() => void) | undefined;
  const heldReads: (() => void)[] = [];
  const h = mount(),
    original = globalThis.fetch;
  const { pageOf } = req('../data/clubAssets/clubAssetContract') as typeof import('../data/clubAssets/clubAssetContract');
  const assetId = '63000000-0000-4000-8000-000000000123',
    messages: string[] = [];
  const card = {
    id: assetId,
    source: 'managed' as const,
    kind: 'equipment' as const,
    label: 'Training carrier',
    revision: 3,
    status: 'active' as const,
    custodianLabel: 'Test keeper',
    holderLabel: 'Club storage',
    mine: false,
    canReadHeldReturn: true,
    attention: false,
    leadCue: null,
  };
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').at(-1)!,
      p = JSON.parse(String(init?.body));
    messages.push(name);
    const q = { mode: 'live' as const, actorId: people[0].id, read: p.p_read, cursor: p.p_cursor, limit: p.p_limit, day };
    switch (name) {
      case 'club_assets_page_v1':
        return Response.json(
          pageOf({ ...q, kind: 'assets', filter: p.p_filter, canAdd: true, canReadRetired: true }, [card]),
        );
      case 'club_asset_detail_v1':
        if (holdReads) await new Promise<void>((done) => heldReads.push(done));
        if (waitForRead) {
          waitForRead = false;
          await new Promise<void>((done) => {
            release = done;
          });
        }
        return Response.json({
          v: 1,
          assetId,
          read: q.read,
          day,
          asset: denied
            ? null
            : {
                ...card,
                place: 'store',
                held: false,
                returnOn: null,
                meter: null,
                pending: null,
                actions: ['offer'],
                streams: ['open', 'closed', 'work', 'custody'],
                openFlags: 0,
                dueServices: 0,
                needsReading: 0,
                viewer: { operator: true, staff: true, holder: false, pendingRole: 'none' },
              },
        });
      case 'club_asset_people_v1':
        lookups.push(p.p_query);
        pages.push({ query: p.p_query, cursor: p.p_cursor, read: q.read });
        if (
          holdPage &&
          p.p_query === 'Fixture Rider' &&
          (p.p_cursor === null ? holdPage === 'first' : holdPage === 'last')
        ) {
          holdPage = null;
          await new Promise<void>((done) => {
            releasePage = done;
          });
        }
        if (holdFresh && p.p_query === '') await new Promise<void>((done) => freshReads.push(done));
        return Response.json(
          pageOf({ ...q, kind: 'people', assetId, assetRevision: 3, purpose: 'handover', query: p.p_query }, matches),
        );
      case 'club_asset_apply_v1':
        assert.equal(p.p_op, 'offer');
        assert.equal(p.p_input.recipientId, people[2].id);
        writes.push(String(init?.body));
        if (uncertain && writes.length === 1) return new Response(null, { status: 503 });
        return Response.json({ v: 1, requestId: p.p_request, op: 'offer', ok: false, code: 'STALE' });
      default:
        throw Error(name);
    }
  };
  try {
    await h.mode('live');
    await h.press('Club equipment');
    await h.press('Training carrier');
    await h.press('Offer handover');
    if (uncertain) {
      await h.field('Return by (optional, DD/MM/YYYY)', formatAuDate(day));
      await h.field('Find a member', 'Fixture Rider');
      if (paginated) {
        await h.press('Show more members');
        assert.match(h.visible(), /Fixture Rider 22/);
      }
      await h.press('Fixture Rider');
      await h.press('Offer handover');
      await h.press('Send handover offer');
      assert.match(h.visible(), /Check original action/);
      assert.equal(writes.length, 1);
      const submitted = JSON.parse(writes[0]);
      assert.deepEqual(submitted.p_input, { recipientId: people[2].id, dueOn: day });
      assert.equal(submitted.p_expected, 3);
      assert.equal(submitted.p_asset, assetId);
      assert.equal(lookups.at(-1), 'Fixture Rider');
      if (paginated) {
        const start = pages.length;
        holdPage = scenario === 'uncertain-first-people' ? 'first' : 'last';
        await h.advance(20000);
        assert.ok(releasePage, 'expected to hold a people response after detail completed');
        const inFlight = pages.slice(start);
        assert.equal(inFlight.length, scenario === 'uncertain-first-people' ? 1 : 2);
        assert.equal(inFlight[0].cursor, null);
        assert.ok(inFlight.every((page) => page.read === inFlight[0].read && page.query === 'Fixture Rider'));
        if (inFlight.length === 2) assert.ok(inFlight[1].cursor);
        await h.advance(10000);
      } else if (scenario === 'uncertain-denial') {
        denied = true;
        await h.press('Refresh equipment');
        assert.match(h.visible(), /action is unavailable/);
      } else {
        holdReads = true;
        await h.advance(20000);
        await h.advance(10000);
        assert.ok(heldReads.length);
      }
      assert.equal(input('Find a member'), undefined);
      assert.equal(input('Return by (optional, DD/MM/YYYY)'), undefined);
      assert.match(h.visible(), /Check original action/);
      const beforeRestoration = lookups.length;
      if (paginated) {
        const cutoff = pages.length;
        holdFresh = true;
        releasePage!();
        await settle();
        const afterward = pages.slice(cutoff);
        assert.equal(
          afterward.filter((page) => page.query === 'Fixture Rider').length,
          0,
          'continued a withdrawn people search',
        );
        assert.doesNotMatch(h.visible(), /Fixture Rider 22/, 'published withdrawn people rows while fresh reads were held');
        assert.ok(freshReads.length, 'expected a fresh first page after discarding the withdrawn read');
        assert.ok(afterward.every((page) => page.query === '' && page.cursor === null));
        holdFresh = false;
        freshReads.splice(0).forEach((done) => done());
      }
      denied = false;
      holdReads = false;
      heldReads.splice(0).forEach((done) => done());
      await settle();
      await h.press('Refresh equipment');
      assert.equal(input('Find a member')?.value, '', 'withdrawn search resurfaced');
      assert.equal(input('Return by (optional, DD/MM/YYYY)')?.value, '');
      const restoredLookups = lookups.slice(beforeRestoration);
      assert.ok(restoredLookups.length > 0);
      assert.ok(
        restoredLookups.every((query) => query === ''),
        'restored read reused the withdrawn search: ' + JSON.stringify(restoredLookups),
      );
      assert.equal(writes.length, 1, 'read or restoration replayed an uncertain offer');
      await h.press('Check original action');
      assert.deepEqual(writes, [writes[0], writes[0]], 'explicit recovery must reuse the identical request and inputs');
      assert.match(h.visible(), /equipment record has changed/i);
      assert.doesNotMatch(h.visible(), /Check original action/);
      return;
    }
    if (scenario === 'expiry') {
      await h.field('Return by (optional, DD/MM/YYYY)', formatAuDate(day));
      holdReads = true;
      await h.field('Find a member', 'Fixture Rider');
      assert.ok(heldReads.length);
      assert.equal(input('Find a member')?.value, 'Fixture Rider');
      await h.advance(20000);
      assert.equal(
        input('Find a member')?.value,
        'Fixture Rider',
        'a normal poll must not revoke unexpired typing evidence',
      );
      await h.advance(10000);
      assert.equal(input('Find a member'), undefined, 'expired search stayed editable');
      assert.equal(input('Return by (optional, DD/MM/YYYY)'), undefined);
      holdReads = false;
      heldReads.splice(0).forEach((done) => done());
      await settle();
      await h.press('Refresh equipment');
      assert.equal(input('Find a member')?.value, '');
      assert.equal(input('Return by (optional, DD/MM/YYYY)')?.value, '');
      return;
    }
    if (scenario === 'denial') {
      await h.field('Return by (optional, DD/MM/YYYY)', formatAuDate(day));
      waitForRead = true;
      await h.field('Find a member', 'Fixture');
      assert.ok(release);
      assert.ok(input('Find a member'), 'typing lost focus during an authorized query change');
      await h.field('Find a member', 'Fixture Rider');
      release!();
      await settle();
      denied = true;
      await h.press('Refresh equipment');
      assert.match(h.visible(), /action is unavailable/);
      assert.equal(input('Find a member'), undefined, 'search visible after denial');
      denied = false;
      await h.press('Refresh equipment');
      assert.equal(input('Find a member')?.value, '');
      assert.equal(input('Return by (optional, DD/MM/YYYY)')?.value, '');
      return;
    }
    await h.press('Fixture Rider');
    await h.press('Offer handover');
    await h.press('Send handover offer');
    assert.match(h.visible(), /equipment record has changed/i);
    assert.doesNotMatch(h.visible(), /Action saved|Check original action/);
    await h.back();
    assert.match(h.visible(), /Physical holder: Club storage/);
    assert.doesNotMatch(h.visible(), /Awaiting physical handover/);
    const before = messages.length;
    flushSync(() => h.nav.navigate('ClubAssetService', { id: 'broken', stream: 'open' }));
    await settle();
    assert.match(h.visible(), /route unavailable/);
    assert.equal(messages.length, before);
    flushSync(() => h.nav.navigate('ClubAssetCustody', { id: assetId, action: 'register' }));
    await settle();
    assert.match(h.visible(), /route unavailable/);
    assert.equal(messages.length, before);
  } finally {
    globalThis.fetch = original;
    h.end();
  }
}
test('mounted live handover refused by the authority stays unaccepted; malformed shortcut never reads a subject', () =>
  handoverLiveCase('refusal'));
test('correction member search and return date clear after authoritative denial and stay empty on restored access', () =>
  handoverLiveCase('denial'));
test('correction pending recipient search loses its draft when the last authorized read reaches its hard deadline', () =>
  handoverLiveCase('expiry'));
test('uncertain handover clears its member search on denial and rechecks only the original request', () =>
  handoverLiveCase('uncertain-denial'));
test('uncertain handover clears its member search on hard expiry and rechecks only the original request', () =>
  handoverLiveCase('uncertain-expiry'));
test('paginated uncertain handover drops a delayed first people page before requesting any old continuation', () =>
  handoverLiveCase('uncertain-first-people'));
test('paginated uncertain handover drops a delayed final people page before publishing its old rows', () =>
  handoverLiveCase('uncertain-last-people'));

async function registerRecovery(scenario: 'retired' | 'confirmed' | 'failed-refresh' | 'account-switch' | 'refused' | 'unavailable') {
  const h = mount(), original = globalThis.fetch, writes: string[] = [];
  const { pageOf } = req('../data/clubAssets/clubAssetContract') as typeof import('../data/clubAssets/clubAssetContract');
  const ids = [randomUUID(), randomUUID()];
  const cards: import('../data/clubAssets/clubAssetContract').AssetCard[] = ids.map((id, i) => ({ id, source: 'managed' as const, kind: 'equipment' as const,
    label: i ? 'Spare training kit' : 'Retiring training kit', revision: 1, status: 'active' as const,
    custodianLabel: 'Custodian', holderLabel: 'Club storage', mine: false, canReadHeldReturn: false, attention: false, leadCue: null }));
  let retired = false, confirmed = false, catalogueReads = 0;
  let respond: ((reply: Response) => void) | undefined;
  globalThis.fetch = async (url, init) => {
    const p = JSON.parse(String(init?.body));
    const q = { mode: 'live' as const, actorId: authActor, read: p.p_read, cursor: p.p_cursor, limit: p.p_limit, day };
    switch (String(url).split('/').at(-1)) {
      case 'club_assets_page_v1': {
        if (confirmed && authActor === people[2].id && ++catalogueReads === 1 && scenario !== 'confirmed') {
          return new Promise<Response>(resolve => { respond = resolve; });
        }
        return Response.json(pageOf({ ...q, kind: 'assets', canAdd: false, canReadRetired: false, filter: p.p_filter }, retired ? cards.slice(1) : cards));
      }
      case 'club_asset_detail_v1': return Response.json({ v: 1, assetId: p.p_asset, read: q.read, day, asset:
        retired && p.p_asset === ids[0] ? null : { ...cards.find(c => c.id === p.p_asset), place: 'store', held: false, returnOn: null, meter: null, pending: null,
          actions: ['flag'], streams: ['open'], openFlags: confirmed && p.p_asset === ids[0] ? 1 : 0, dueServices: 0, needsReading: 0, viewer: { operator: false, staff: false, holder: false, pendingRole: 'none' } } });
      case 'club_asset_records_v1': return Response.json(pageOf({ ...q, kind: 'records', assetId: p.p_asset, assetRevision: 1, stream: p.p_stream }, []));
      case 'club_asset_apply_v1':
        writes.push(String(init?.body));
        if (writes.length === 1) return new Response(null, { status: 503 });
        if (p.p_asset === ids[0]) {
          if (retired) return Response.json({ v: 1, settled: true });
          if (scenario === 'refused' || scenario === 'unavailable') return Response.json({
            v: 1, requestId: p.p_request, op: p.p_op, ok: false, code: scenario === 'refused' ? 'STALE' : 'UNAVAILABLE',
          });
          confirmed = true;
          cards[0] = { ...cards[0], revision: 2, leadCue: 'flag', attention: true };
        }
        return Response.json({ v: 1, requestId: p.p_request, op: p.p_op, ok: true, assetId: p.p_asset, revision: 2 });
      default: throw Error(String(url));
    }
  };
  async function flag(label: string) {
    await h.press(label);
    await h.press('Service and attention');
    await h.press('Flag a problem');
    await h.press('Flag a problem');
    await h.press('Confirm flag a problem');
  }
  try {
    await h.mode('live');
    await h.login(2);
    await h.press('Club equipment');
    await flag(cards[0].label);
    assert.match(h.visible(), /outcome is still unknown/);
    retired = scenario === 'retired';
    await h.back();
    await h.back();
    if (!retired) {
      assert.doesNotMatch(h.visible(), /Flagged for attention/);
      await h.press('Check original action');
      assert.deepEqual(writes, [writes[0], writes[0]]);
      if (scenario === 'refused' || scenario === 'unavailable') {
        assert.match(h.visible(), scenario === 'refused' ? /equipment record has changed/i : /action is unavailable/i);
        assert.doesNotMatch(h.visible(), /action was saved|Action saved\.|Flagged for attention|Check original action/i);
        return;
      }
      assert.equal(catalogueReads, 1, 'a confirmed replay must refresh the visible catalogue');
      if (scenario !== 'confirmed') {
        assert.ok(respond);
        assert.match(h.visible(), /Checking the saved record/);
        assert.doesNotMatch(h.visible(), /Action saved\.|Check original action/);
        if (scenario === 'account-switch') await h.login(1);
        respond(new Response(null, { status: 503 }));
        await settle();
        if (scenario === 'account-switch') {
          assert.doesNotMatch(h.visible(), /action was saved|Action saved\.|Refresh failed|Check original action/i);
          assert.equal(writes.length, 2);
          return;
        }
        assert.match(h.visible(), /action was saved.*Refresh the register/i);
        assert.doesNotMatch(h.visible(), /Flagged for attention|Action saved\.|Check original action|outcome is still unknown/);
        await h.press('Refresh equipment');
        assert.equal(catalogueReads, 2);
      }
      assert.deepEqual(writes, [writes[0], writes[0]], 'catalogue refresh must never resend the write');
      assert.equal(h.nav.getCurrentRoute().name, 'ClubAssets');
      assert.match(h.visible(), /Action saved\./);
      assert.match(h.visible(), /Flagged for attention/);
      return;
    }
    assert.doesNotMatch(h.visible(), /Retiring training kit/);
    const stale = h.button('Check original action');
    await h.login(1);
    assert.throws(() => h.button('Check original action'));
    await h.login(2);
    flushSync(stale);
    await settle();
    assert.equal(writes.length, 1);
    await h.press('Check original action');
    assert.deepEqual(writes, [writes[0], writes[0]]);
    assert.doesNotMatch(h.visible(), /Retiring training kit|Check original action|Action saved/);
    assert.equal(h.nav.getCurrentRoute().name, 'ClubAssets');
    await flag(cards[1].label);
    assert.equal(writes.length, 3);
    assert.equal(JSON.parse(writes[2]).p_asset, ids[1]);
    assert.notEqual(JSON.parse(writes[2]).p_request, JSON.parse(writes[0]).p_request);
  } finally { globalThis.fetch = original; h.end(); }
}
test('final register recovers an unavailable subject only for its originating rider and releases other equipment', () =>
  registerRecovery('retired'));
test('register recovery confirms a successful replay against its changed visible card', () =>
  registerRecovery('confirmed'));
test('register recovery retains a confirmed save when catalogue refresh fails and retries only the read', () =>
  registerRecovery('failed-refresh'));
test('register recovery cannot publish delayed refresh guidance to a replacement account', () =>
  registerRecovery('account-switch'));
test('register recovery keeps a final stale refusal distinct from a successful acknowledgement', () =>
  registerRecovery('refused'));
test('register recovery keeps unavailable authority distinct from a successful acknowledgement', () =>
  registerRecovery('unavailable'));

async function independentFlag(h: Journey, assetId: string, expected: number, type: 'damaged' | 'missing_part' = 'damaged') {
  const outcome = await h.hub.store.apply({ requestId: randomUUID(), assetId, expected, op: 'flag', input: { type } }, noop);
  assert.ok('ok' in outcome && outcome.ok);
  await settle();
  await h.press('Refresh equipment');
}
test('final service draft survives an independent revision and must be confirmed again', async () => {
  const h = mount();
  try {
    await register(h, 'Review service stand');
    const id = h.nav.getCurrentRoute().params.id;
    await h.press('Service and attention');
    await h.press('Record service');
    await h.field('Work note', 'Check tension after fitting');
    await h.field('Recorded cost (AUD)', '12.30');
    await h.press('Record service');
    const stale = h.button('Confirm record service');
    await independentFlag(h, id, 1);
    assert.equal(input('Work note')?.value, 'Check tension after fitting');
    assert.equal(input('Recorded cost (AUD)')?.value, '12.30');
    assert.throws(() => h.button('Confirm record service'));
    flushSync(stale);
    await settle();
    await h.press('Record service');
    await h.press('Confirm record service');
    await h.press('Service history');
    assert.match(h.visible(), /Check tension after fitting/);
    assert.match(h.visible(), /AUD \$12\.30/);
  } finally { h.end(); }
});
test('final custody rename and appointment preserve authorized edits, with a fresh confirmation for the current revision', async () => {
  const h = mount();
  try {
    await register(h, 'Review lifting stand');
    const id = h.nav.getCurrentRoute().params.id;
    await h.press('Rename equipment');
    await h.field('Equipment name', 'Review wheel stand');
    await h.press('Rename equipment');
    await independentFlag(h, id, 1);
    assert.equal(input('Equipment name')?.value, 'Review wheel stand');
    assert.throws(() => h.button('Save equipment name'));
    await h.press('Rename equipment');
    await h.press('Save equipment name');
    await h.press('Change custodian');
    await h.field('Find a member', 'Fixture Custodian');
    await h.press('Fixture Custodian');
    await h.press('Change custodian');
    await independentFlag(h, id, 3, 'missing_part');
    assert.equal(input('Find a member')?.value, 'Fixture Custodian');
    assert.throws(() => h.button('I’ve checked this person will look after it'));
    await h.press('Change custodian');
    await h.press('I’ve checked this person will look after it');
    assert.match(h.visible(), /Custodian: Fixture Custodian/);
    await h.press('Change custodian');
    await h.press('Choose no custodian');
    await h.press('Change custodian');
    await h.press('Remove custodian');
    assert.match(h.visible(), /Custodian: Not recorded/);
  } finally { h.end(); }
});
test('final service authority loss clears private cost and note before returning to the operator', async () => {
  const h = mount();
  try {
    await register(h, 'Cost authority fixture');
    await h.press('Service and attention');
    await h.press('Record service');
    await h.field('Work note', 'Private edit');
    await h.field('Recorded cost (AUD)', '97.16');
    await h.trust(false);
    assert.equal(input('Work note'), undefined);
    assert.equal(input('Recorded cost (AUD)'), undefined);
    await h.trust(true);
    await h.press('Record service');
    assert.equal(input('Work note')?.value, '');
    assert.equal(input('Recorded cost (AUD)')?.value, '');
  } finally { h.end(); }
});
test('final register labels status, custodian and physical holder and retains the Bus desk', async () => {
  const h = mount();
  try {
    await register(h, 'Label training stand');
    await h.back();
    assert.match(h.visible(), /Status: Active/);
    assert.match(h.visible(), /Custodian: Not recorded/);
    assert.match(h.visible(), /Physical holder: Not recorded/);
    assert.match(h.visible(), /Bookings, keys and service/);
  } finally { h.end(); }
});
test('final cost entry explains separate club accounts', async () => {
  const h = mount();
  try {
    await register(h, 'Accounting fixture');
    await h.press('Service and attention');
    await h.press('Record service');
    assert.match(h.visible(), /club accounts are handled separately/i);
  } finally { h.end(); }
});
test('final recorded date rejects year zero and records an early four-digit year', async () => {
  const h = mount();
  try {
    await register(h, 'Historical service fixture');
    await h.press('Service and attention');
    await h.press('Record service');
    await h.field('Recorded date (DD/MM/YYYY)', '01/01/0000');
    assert.match(h.visible(), /Enter a valid date/);
    await h.field('Recorded date (DD/MM/YYYY)', '01/01/0999');
    await h.press('Record service');
    await h.press('Confirm record service');
    await h.press('Service history');
    assert.match(h.visible(), /01\/01\/0999/);
  } finally { h.end(); }
});
for (const entry of ['Club equipment', 'Service and attention']) {
  test('final entry guards recheck actor and focus for ' + entry, async () => {
    const h = mount();
    try {
      if (entry === 'Service and attention') await h.press('Rusty Bus');
      const route = h.nav.getCurrentRoute().name;
      const stale = h.button(entry);
      await h.login(2);
      flushSync(stale); await settle();
      assert.equal(h.nav.getCurrentRoute().name, route, 'old account callback navigated');
      const current = h.button(entry);
      await h.press(entry === 'Club equipment' ? 'Rusty Bus' : 'Book the Rusty Bus');
      const elsewhere = h.nav.getCurrentRoute().name;
      flushSync(current); await settle();
      assert.equal(h.nav.getCurrentRoute().name, elsewhere, 'blurred callback navigated');
    } finally { h.end(); }
  });
}

test('final qualification awaits synthetic child startup failure and completes cleanup without an exit event', async () => {
  const { EventEmitter } = await import('node:events');
  const { observeQualificationBrowser } = await import('../../scripts/qualification/clubAssetBrowserProcess.mts');
  const child = Object.assign(new EventEmitter(), { pid: undefined, exitCode: null, signalCode: null,
    kill() { assert.fail('cannot signal a child that never spawned'); } });
  let used = false, cleaned = false;
  const failure = Error('synthetic spawn failure');
  const run = async () => {
    const browser = observeQualificationBrowser(child);
    try { await browser.started; used = true; }
    finally { await browser.stop(); cleaned = true; }
  };
  const pending = run();
  child.emit('error', failure);
  await assert.rejects(pending, error => error === failure);
  assert.equal(used, false);
  assert.equal(cleaned, true);
});
