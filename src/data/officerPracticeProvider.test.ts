import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import React, { createContext, createElement as el, useContext, useEffect, useId, useLayoutEffect } from 'react';
import { ClubContext, type ClubContextValue } from './clubContext';
import { createAppMode } from './appMode';
import { createDemoSession } from './demoSession';
import { buildDemoData } from './demoData';
import { DemoGuestPassSource } from './demoGuestPassSource';
import { DemoHomeSafeLifetime } from './homeSafeLifetime';
import type { RootScreen } from '../navigation/types';
import type { ClubData } from '../domain/types';

const req = createRequire(import.meta.url);
const { createRoot }: { createRoot(container: Element): { render(tree: React.ReactNode): void; unmount(): void } } = req('react-dom/client');
const { flushSync }: { flushSync<T>(update: () => T): T } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win });

function substitute(name: string, exports: unknown) {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}

type Control = { children?: React.ReactNode; accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void; disabled?: boolean;
  numberOfLines?: number; style?: unknown };
const rendered = new Map<string, Control>();
function Host(props: Control) {
  const id = useId();
  useLayoutEffect(() => {
    rendered.set(id, props);
    return () => { rendered.delete(id); };
  });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}

type Navigation = RootScreen<'OfficerPractice'>['navigation'];
const NavigationContext = createContext<Navigation | null>(null);
const appEvents = new Map<string, Set<(value: string) => void>>();
const appState = {
  currentState: 'active',
  addEventListener(event: string, callback: (value: string) => void) {
    const listeners = appEvents.get(event) ?? new Set();
    appEvents.set(event, listeners);
    listeners.add(callback);
    return { remove: () => listeners.delete(callback) };
  },
};
substitute('react-native', {
  Platform: { OS: 'android', select: (v: { android?: unknown; default?: unknown }) => v.android ?? v.default },
  View: Host, Text: Host, Pressable: Host, ScrollView: Host, AppState: appState,
  Keyboard: { addListener: () => ({ remove() {} }) },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
});
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }) });
substitute('@expo/vector-icons', { Ionicons: () => null });
for (const name of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc']) substitute(`../../assets/${name}.png`, 1);
substitute('@react-navigation/native', {
  useFocusEffect(effect: () => void | (() => void)) {
    const navigation = useContext(NavigationContext)!;
    useEffect(() => {
      let release: void | (() => void);
      const focus = () => { release?.(); release = effect(); };
      const blur = () => { release?.(); release = undefined; };
      if (navigation.isFocused()) focus();
      const offFocus = navigation.addListener('focus', focus), offBlur = navigation.addListener('blur', blur);
      return () => { blur(); offFocus(); offBlur(); };
    }, [effect, navigation]);
  },
});
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_algorithm: string, text: string) => createHash('sha256').update(text).digest('hex') });

let attempts: string[] = [];
let mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, false);
let demoSession = createDemoSession(mode.subscribe);
let modeWrites: string[] = [];
const attempt = (name: string) => () => { attempts.push(name); throw new Error('Unexpected I/O: ' + name); };
const failurePorts = (type: string) => new Proxy({}, { get: (_object, field: string) => attempt(`${type}.${field}`) });
const tripwires = (category: string, methods: string[]) => Object.fromEntries(methods.map(method => [method, attempt(`${category}.${method}`)]));
substitute('./reviewMode', { get appMode() { return mode; }, get demoSession() { return demoSession; } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'test-public-only' });
substitute('./supabase', { supabase: () => ({ auth: failurePorts('auth'), storage: failurePorts('object storage'), rpc: attempt('RPC'), from: attempt('table') }),
  accountAuthStorage: attempt('bearer storage'), friendlyError: (error: unknown) => error });
substitute('@react-native-async-storage/async-storage', tripwires('storage', ['getItem', 'setItem', 'removeItem', 'multiGet', 'multiSet', 'multiRemove']));
substitute('expo-notifications', tripwires('notification', ['getPermissionsAsync', 'requestPermissionsAsync', 'getExpoPushTokenAsync',
  'scheduleNotificationAsync', 'cancelScheduledNotificationAsync', 'getAllScheduledNotificationsAsync', 'getPresentedNotificationsAsync',
  'dismissNotificationAsync', 'setNotificationChannelAsync', 'deleteNotificationChannelAsync', 'addNotificationResponseReceivedListener',
  'setNotificationHandler', 'getLastNotificationResponse', 'clearLastNotificationResponseAsync', 'useLastNotificationResponse']));
substitute('expo-task-manager', tripwires('background', ['defineTask', 'isAvailableAsync', 'isTaskRegisteredAsync', 'unregisterTaskAsync']));
substitute('expo-file-system', tripwires('file upload', ['File', 'Directory', 'uploadAsync', 'downloadAsync', 'writeAsStringAsync']));
substitute('expo-image-picker', tripwires('picker', ['requestCameraPermissionsAsync', 'launchCameraAsync', 'launchImageLibraryAsync']));
substitute('expo-secure-store', tripwires('secure storage', ['getItemAsync', 'setItemAsync', 'deleteItemAsync']));
substitute('./guestCharityApi', { listGuestCharityEvents: attempt('charity transport') });
substitute('./liveRideSource', { bindDemoLive() {}, liveBackend: attempt('live ride background') });
substitute('./boardFilePick', { pickBoardFile: attempt('upload'), pickBoardPhoto: attempt('upload'), boardFileBytes: attempt('upload bytes') });
substitute('./pushDevice', { askForNotifications: attempt('push permission'), registerThisDevice: attempt('push registration'), forgetThisDevice: attempt('push retirement') });
substitute('./chat/media', { pickMedia: attempt('chat upload'), prepareUpload: attempt('chat upload'), prepareVoiceUpload: attempt('voice upload') });
substitute('./notificationsApi', { loadNotificationPrefs: attempt('notification fetch'), saveNotificationPrefs: attempt('notification write') });
substitute('./liveQueue', { ...req('./liveQueue'), createAlertQueue: attempt('background queue') });

const { DemoClubProvider }: typeof import('./DemoClubProvider') = req('./DemoClubProvider');
const { LendingHubProvider, useLendingHub }: typeof import('./lending/LendingHub') = req('./lending/LendingHub');
const { LostPropertyHubProvider, useLostPropertyHub }: typeof import('./lostPropertyHub') = req('./lostPropertyHub');

const { OfficerPracticeContext }: typeof import('./officerPractice') = req('./officerPractice');
const { OfficerPracticeScreen }: typeof import('../screens/officerPracticeScreen') = req('../screens/officerPracticeScreen');

export async function mountOfficerPractice(kind: 'demo' | 'review' | 'live' = 'demo', viewport = { width: 390, height: 844, fontScale: 1 }) {
  const originalFetch = globalThis.fetch;
  const RealDate = Date;
  let currentDate = new RealDate('2026-12-04T02:00:00.000Z');
  globalThis.Date = new Proxy(RealDate, {
    construct(Target, args, newTarget) { return Reflect.construct(Target, args.length ? args : [currentDate.getTime()], newTarget); },
    get(Target, key, receiver) { return key === 'now' ? () => currentDate.getTime() : Reflect.get(Target, key, receiver); },
  });
  globalThis.fetch = attempt('fetch');
  attempts = []; modeWrites = [];
  mode = createAppMode({ getItem: async () => kind === 'review' ? '1' : null,
    setItem: async () => { modeWrites.push('set'); }, removeItem: async () => { modeWrites.push('remove'); } }, kind !== 'demo');
  demoSession = createDemoSession(mode.subscribe, () => new Date('2026-12-04T02:00:00.000Z'));
  await mode.load();
  appState.currentState = 'active';
  let club!: ClubContextValue, source!: NonNullable<React.ContextType<typeof DemoGuestPassSource>>;
  let lifetime!: NonNullable<React.ContextType<typeof DemoHomeSafeLifetime>>;
  let practice!: React.ContextType<typeof OfficerPracticeContext>, lending!: ReturnType<typeof useLendingHub>, lost!: ReturnType<typeof useLostPropertyHub>;
  const observations: { accepted: ClubData; rendered: ClubData }[] = [];
  let focused = true, goBacks = 0;
  const events = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const navigation = {
    isFocused: () => focused,
    addListener(event: keyof typeof events, listener: () => void) {
      events[event].add(listener);
      return () => events[event].delete(listener);
    },
    goBack() { goBacks++; focus(false); },
  } as unknown as Navigation;
  const route = { key: 'practice', name: 'OfficerPractice' } as const;
  const root = createRoot(Object.assign(container(), {
    clientWidth: viewport.width, clientHeight: viewport.height, fontScale: viewport.fontScale,
  }) as unknown as Element);
  function Probe() {
    const mountedClub = useContext(ClubContext), mountedSource = useContext(DemoGuestPassSource);
    const mountedLifetime = useContext(DemoHomeSafeLifetime), mountedPractice = useContext(OfficerPracticeContext);
    const mountedLending = useLendingHub(), mountedLost = useLostPropertyHub();
    useLayoutEffect(() => {
      if (mountedClub) club = mountedClub;
      if (mountedSource) source = mountedSource;
      if (mountedLifetime) lifetime = mountedLifetime;
      practice = mountedPractice;
      lending = mountedLending;
      lost = mountedLost;
    });
    useLayoutEffect(() => mountedSource?.subscribe(() => observations.push({ accepted: mountedSource.read(), rendered: club.data })), [mountedSource]);
    return null;
  }
  function render(show = true, providerKey = 'demo') {
    const children = el(NavigationContext.Provider, { value: navigation }, el(Probe), show ? el(OfficerPracticeScreen, { navigation, route }) : null);
    const data = buildDemoData(new Date('2026-12-04T02:00:00.000Z'));
    const forgedLiveActor = { isDemo: false, mode: 'live', level: 'national', data,
      me: data.members.find(row => row.id === 'm-rusty') } as ClubContextValue;
    flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null,
      kind === 'live' ? el(ClubContext.Provider, { value: forgedLiveActor }, children) : el(DemoClubProvider, { key: providerKey, children })) )));
  }
  function focus(next: boolean) {
    if (focused === next) return;
    focused = next;
    for (const callback of [...events[next ? 'focus' : 'blur']]) callback();
  }
  function textOf(node: React.ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return React.isValidElement<{ children?: React.ReactNode }>(node) ? textOf(node.props.children) : '';
  }
  function button(label: string) {
    const row = [...rendered.values()].find(control => control.accessibilityRole === 'button' && (control.accessibilityLabel ?? textOf(control.children)) === label);
    assert.ok(row?.onPress && !row.disabled, `Button not available: ${label}`);
    return row.onPress;
  }
  render();
  return { render, club: () => club, source: () => source, lifetime: () => lifetime, practice: () => practice,
    hubs: () => [lending, lost], mode: () => mode, modeWrites: () => [...modeWrites], attempts: () => [...attempts], goBacks: () => goBacks, button,
    observations, controls: () => [...rendered.values()], batch: flushSync,
    tick: () => new Promise<void>(resolve => setImmediate(resolve)),
    text: () => [...rendered.values()].map(row => textOf(row.children)).filter(Boolean).join('\n'),
    setClock: (iso: string) => { currentDate = new RealDate(iso); },
    press: (label: string) => flushSync(button(label)), persona: (id: string) => flushSync(() => club.signInAs(id)),
    publish: (next: ClubData) => flushSync(() => source.publish(next)),
    focus: (next: boolean) => flushSync(() => focus(next)),
    app(event: 'change' | 'blur' | 'focus', next = 'active') {
      if (event === 'change') appState.currentState = next;
      flushSync(() => { for (const callback of [...(appEvents.get(event) ?? [])]) callback(next); });
    },
    end() { try { root.unmount(); } finally { globalThis.fetch = originalFetch; globalThis.Date = RealDate; } },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  test('the actual demo provider exposes a practice capability for its selected National persona', async () => {
    const session = await mountOfficerPractice();
    try {
      session.persona('m-rusty');
      assert.ok(session.practice()?.available(), 'National should have the mounted practice capability');
      assert.deepEqual(session.attempts(), []);
    } finally { session.end(); }
  });

  test('a cloned receipt and a next command without an exercise are refused by the mounted capability', async () => {
    const session = await mountOfficerPractice();
    try {
      session.render(false);
      session.persona('m-rusty');
      const data = session.source().read(), opener = session.practice()!.prepareFocus();
      assert.ok(opener);
      const focus = opener(() => true)!;
      const stamp = focus.read()!.stamp;
      assert.equal(focus.apply(structuredClone(stamp), { choose: 'meeting' }), false);
      assert.equal(focus.apply(stamp, 'step'), false);
      assert.strictEqual(session.source().read(), data);
      assert.equal(focus.apply(stamp, { choose: 'meeting' }), true);
      assert.equal(focus.apply(stamp, 'step'), false);
      assert.strictEqual(session.source().read(), data);
      focus.detach();
      assert.equal(opener(() => true), null);
      assert.deepEqual(session.attempts(), []);
    } finally { session.end(); }
  });

  test('accepted meeting and action IDs precede render and survive a throwing or reentrant subscriber', async () => {
    const session = await mountOfficerPractice();
    try {
      session.persona('m-rusty');
      await session.tick();
      const idleOpener = session.button('Prepare an event');
      session.press('Practise a meeting');
      const before = session.source().read();
      const staleStep = session.button('Schedule a West board meeting');
      const accepted: ClubData[] = [];
      const throwing = session.source().subscribe(() => { staleStep(); throw new Error('observer after acceptance'); });
      const observing = session.source().subscribe(() => { accepted.push(session.source().read()); });
      session.batch(() => { staleStep(); staleStep(); });
      const meeting = session.source().read().meetings!.find(row => !before.meetings!.some(old => old.id === row.id));
      assert.ok(meeting);
      assert.match(meeting.id, /^mt-/);
      assert.deepEqual(accepted.map(data => data.meetings!.filter(row => row.title === meeting.title).map(row => row.id)), [[meeting.id]]);
      assert.ok(session.observations.some(({ accepted, rendered }) => accepted.meetings?.some(row => row.id === meeting.id) &&
        rendered.meetings?.every(row => row.id !== meeting.id)));
      const assign = session.button('Assign action to Torque');
      session.batch(() => { assign(); assign(); });
      const actions = session.source().read().actionItems!.filter(row => row.meetingId === meeting.id);
      assert.equal(actions.length, 1);
      assert.match(actions[0].id, /^ai-/);
      assert.match(session.text(), /Action assigned to Torque/);

      const leave = session.button('Leave practice'), change = session.button('Prepare an event');
      session.press('Start again');
      const reset = session.button('Clear and start again');
      let duringCleanup = 0;
      const cleanupObserver = session.source().subscribe(() => {
        duringCleanup++;
        idleOpener(); staleStep(); assign(); reset(); leave(); change();
      });
      session.batch(reset);
      assert.equal(duringCleanup, 1);
      assert.deepEqual(session.source().read(), before);
      assert.equal(accepted.length, 3, 'another observer saw creation, assignment and cleanup despite each exception');
      assert.equal(session.goBacks(), 0);
      session.press('Schedule a West board meeting');
      const replacement = session.source().read();
      session.batch(() => { idleOpener(); assign(); reset(); leave(); change(); });
      assert.strictEqual(session.source().read(), replacement);
      assert.ok(replacement.meetings!.some(row => row.title === meeting.title && row.id !== meeting.id));
      assert.equal(session.goBacks(), 0);
      cleanupObserver(); throwing(); observing();
      assert.deepEqual(session.attempts(), []);
    } finally { session.end(); }
  });

  test('a throwing canonical subscriber can commit a later ordinary write without practice restoring an earlier snapshot', async () => {
    const session = await mountOfficerPractice();
    try {
      session.persona('m-rusty');
      await session.tick();
      const before = session.source().read();
      session.press('Practise a meeting');
      let wrote = false;
      const stop = session.source().subscribe(() => {
        if (wrote) return;
        wrote = true;
        session.club().demoClearBio!('m-spanner');
        throw new Error('observer after nested ordinary write');
      });
      session.press('Schedule a West board meeting');
      stop();
      const accepted = session.source().read();
      const meeting = accepted.meetings!.at(-1)!;
      assert.equal(meeting.title, 'West board meeting practice');
      assert.equal(accepted.members.find(row => row.id === 'm-spanner')?.bio, null);
      session.press('Assign action to Torque');
      assert.equal(session.source().read().actionItems!.at(-1)!.meetingId, meeting.id);
      session.press('Leave practice');
      assert.deepEqual(session.source().read(), {
        ...before, members: before.members.map(row => row.id === 'm-spanner' ? { ...row, bio: null } : row),
      });
      assert.deepEqual(session.attempts(), []);
    } finally { session.end(); }
  });
}
