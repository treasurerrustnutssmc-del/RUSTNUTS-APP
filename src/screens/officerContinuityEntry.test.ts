import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import React, { createContext, createElement as el, useContext, useEffect, useId, useLayoutEffect } from 'react';
import { ClubContext, type ClubContextValue } from '../data/clubContext';
import { buildDemoData } from '../data/demoData';
import { createDemoGuestPassSource, DemoGuestPassSource } from '../data/demoGuestPassSource';
import { createGuardedAuthStorage } from '../data/guardedAuthStorage';
import { createClubCache } from '../data/offlineCache';
import { createAppMode } from '../data/appMode';
import { friendlyError } from '../data/friendlyError';
import { createDemoHomeSafeLifetime, createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../data/homeSafeLifetime';
import { createMaintenanceExportNativeTransport } from '../data/maintenanceExportNativeTransport';
import { createLiveOfficerContinuityChanges, LiveOfficerContinuityChanges } from '../data/officerContinuityLiveChanges';
import { createOfficerPractice, OfficerPracticeContext } from '../data/officerPractice';
import { accessLevel } from '../domain/access';
import type { BoardFolderRef } from '../domain/boardFiles';
import type { BoardFile, ClubData } from '../domain/types';
import type { RootScreen } from '../navigation/types';

const require = createRequire(import.meta.url);
const { createRoot }: { createRoot(container: Element): { render(tree: React.ReactNode): void; unmount(): void } } = require('react-dom/client');
const { flushSync }: { flushSync<T>(update: () => T): T } = require('react-dom');
const windowStub = { HTMLIFrameElement: class {} };
const documentStub = Object.assign(new EventTarget(), { nodeType: 9, defaultView: windowStub, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: documentStub, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(documentStub, { documentElement: container() });
Object.assign(globalThis, { window: windowStub });

function substitute(name: string, exports: unknown) {
  const path = require.resolve(name);
  require.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}

type HostProps = { children?: React.ReactNode; accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void;
  onChangeText?: (value: string) => void; accessibilityLiveRegion?: string; disabled?: boolean; numberOfLines?: number;
  selectable?: boolean; style?: unknown };
const hosts = new Map<string, HostProps>();
function Host(props: HostProps) {
  const id = useId();
  useLayoutEffect(() => { hosts.set(id, props); return () => { hosts.delete(id); }; });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}

function words(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  return React.isValidElement<{ children?: React.ReactNode }>(node) ? words(node.props.children) : '';
}

type FocusNavigation = { isFocused(): boolean; addListener(event: string, listener: () => void): () => void };
const FocusContext = createContext<FocusNavigation | null>(null);
substitute('@react-navigation/native', {
  useFocusEffect(effect: () => void | (() => void)) {
    const navigation = useContext(FocusContext);
    useEffect(() => {
      if (!navigation) return;
      let stop: void | (() => void);
      const detach = () => { stop?.(); stop = undefined; };
      const attach = () => { detach(); stop = effect(); };
      const offFocus = navigation.addListener('focus', attach);
      const offBlur = navigation.addListener('blur', detach);
      if (navigation.isFocused()) attach();
      return () => { detach(); offFocus(); offBlur(); };
    }, [effect, navigation]);
  },
});

const appEvents = new Map<string, Set<(state: string) => void>>();
const appState = {
  currentState: 'active',
  addEventListener(event: string, listener: (state: string) => void) {
    const listeners = appEvents.get(event) ?? new Set();
    appEvents.set(event, listeners);
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  },
};
substitute('react-native', {
  Platform: { OS: 'android', select: (platforms: { android?: unknown; default?: unknown }) => platforms.android ?? platforms.default },
  View: Host, Text: Host, Pressable: Host, ScrollView: Host, TextInput: Host, ActivityIndicator: Host, AppState: appState,
  Keyboard: { addListener: () => ({ remove() {} }) },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
});
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }) });
substitute('@expo/vector-icons', { Ionicons: () => null });
for (const name of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc']) substitute(`../../assets/${name}.png`, 1);
substitute('../data/ClubStore', { useClub: require('../data/clubContext').useClub });
const unexpected = () => { throw new Error('Board file entry made an unexpected external call'); };
substitute('../data/boardFilePick', { pickBoardFile: unexpected, pickBoardPhoto: unexpected });
substitute('../ui/openLink', { openLink: unexpected });
substitute('../data/config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic-public' });
substitute('../data/supabase', { accountAuthStorage: unexpected, supabase: unexpected });

const digestModule = 'data:text/javascript,' + encodeURIComponent(
  "import { createHash } from 'node:crypto'; export const CryptoDigestAlgorithm = { SHA256: 'sha' }; export const CryptoEncoding = { BASE64: 'b64' }; export async function digestStringAsync(_algorithm, value) { return createHash('sha256').update(value).digest('base64'); }",
);
substitute('expo-crypto', { randomUUID });
registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'expo-crypto' && context.conditions.includes('import') ? { shortCircuit: true, url: digestModule } : next(specifier, context);
  },
});

const printHtml: string[] = [], shares: string[] = [];
const transport = createMaintenanceExportNativeTransport({
  assets: async () => ({ logoSrc: null, fontSrc: null }), available: async () => true,
  print: async html => { printHtml.push(html); return '/synthetic.pdf'; },
  rename: async (_uri, name) => '/cache/' + name,
  share: async uri => { shares.push(uri); }, remove() {},
});
substitute('../data/clubYearReportTransport', {
  createTitledReportTransport(title: string) { assert.equal(title, 'Officer handover index'); return transport; },
});

const navigatorSource = readFileSync(new URL('../navigation/RootNavigator.tsx', import.meta.url), 'utf8');
const officerRoutes = {
  OfficerContinuity: { component: 'OfficerContinuityScreen', path: '../screens/officerContinuityScreen' },
  OfficerPractice: { component: 'OfficerPracticeScreen', path: '../screens/officerPracticeScreen' },
} as const;
type OfficerRoute = keyof typeof officerRoutes;
function registered<K extends OfficerRoute>(name: K): React.ComponentType<RootScreen<K>> {
  const { component, path } = officerRoutes[name];
  const entries = [...navigatorSource.matchAll(new RegExp(`<Stack.Screen name="${name}" component=\\{(\\w+)\\}`, 'g'))];
  assert.equal(entries.length, 1, `${name} has a single stack registration`);
  assert.equal(entries[0]?.[1], component);
  assert.ok(entries[0].index > navigatorSource.indexOf('<Stack.Screen name="BoardFolder"'), `${name} is in the club stack`);
  if (name === 'OfficerPractice') assert.match(navigatorSource.slice(0, entries[0].index), /\{isDemo \? $/);
  assert.ok(navigatorSource.includes(`import { ${component} } from '${path}';`), `${name} imports its actual screen`);
  return require(path)[component];
}

const { BoardFilesScreen, BoardFolderScreen }: typeof import('./boardFiles') = require('./boardFiles');
const now = '2026-12-04T02:00:00.000Z';
const national = 'm-rusty', secretary = 'm-torque', ordinary = 'm-kerry';
const west = { chapterId: 'ch-west', role: 'secretary' } as const;
const nationalSeat = { chapterId: null, role: 'nec_secretary' } as const;
const clubInfo = { chapterId: null, role: null } as const;
const liveWest = { chapterId: '85d0529e-df76-4e55-9dd3-436491cab582', role: 'secretary' } as const;

function mountEntries(isDemo = true, viewport = { width: 390, scale: 1 }, liveProvider?: React.ComponentType<React.PropsWithChildren>) {
  const seed = buildDemoData(new Date(now));
  const data = isDemo ? seed : { ...seed, chapters: seed.chapters.map(chapter => chapter.id === west.chapterId ? { ...chapter, id: liveWest.chapterId } : chapter) };
  const accepted = createDemoGuestPassSource(data);
  const me = (id: string) => accepted.read().members.find(member => member.id === id) ?? null;
  const demo = createDemoHomeSafeLifetime(me(national), data.members);
  const live = createLiveHomeSafeLifetime();
  const liveChanges = createLiveOfficerContinuityChanges();
  const practice = createOfficerPractice({ read: accepted.read, now: () => now, selected: demo.selectedPersonaId,
    capturePersona: demo.capturePersona, commit: accepted.publish, discard: accepted.publish, mounted: () => true });
  const stopPractice = accepted.subscribe(practice.sourceChanged);
  let memberId = national;
  let focused = true;
  const navigationCalls: unknown[][] = [];
  let followedCount = 0;
  const navigationEvents = new Map<string, Set<() => void>>();
  const navigation = {
    isFocused: () => focused,
    navigate: (...args: unknown[]) => { navigationCalls.push(args); },
    setOptions() {},
    addListener(event: string, listener: () => void) {
      const listeners = navigationEvents.get(event) ?? new Set();
      navigationEvents.set(event, listeners);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const root = createRoot(Object.assign(container(), { clientWidth: viewport.width, clientHeight: 844, fontScale: viewport.scale }) as unknown as Element);
  let ended = false;
  let at: 'index' | 'folder' | OfficerRoute = 'index', params: unknown = west;
  function render() {
    const current = me(memberId);
    const source = accepted.read();
    const club = { isDemo, mode: isDemo ? 'demo' : 'live', me: current, data: source, today: '2026-12-04',
      level: accessLevel(current, source.positions), refresh: async () => {} } as ClubContextValue;
    const screen = at === 'OfficerContinuity' ? el(registered(at), {
      navigation: navigation as unknown as RootScreen<'OfficerContinuity'>['navigation'],
      route: { key: 'continuity', name: at, params: params as BoardFolderRef },
    }) : at === 'OfficerPractice' ? el(registered(at), {
      navigation: navigation as unknown as RootScreen<'OfficerPractice'>['navigation'], route: { key: 'practice', name: at },
    }) : at === 'folder'
      ? el(BoardFolderScreen, { navigation: navigation as unknown as RootScreen<'BoardFolder'>['navigation'],
        route: { key: 'folder', name: 'BoardFolder', params: params as BoardFolderRef } })
      : el(BoardFilesScreen, { navigation: navigation as unknown as RootScreen<'BoardFiles'>['navigation'], route: { key: 'index', name: 'BoardFiles' } });
    const body = liveProvider ? el(liveProvider, null, screen) : isDemo ? el(DemoHomeSafeLifetime.Provider, { value: demo },
      el(DemoGuestPassSource.Provider, { value: accepted }, el(OfficerPracticeContext.Provider, { value: practice.context }, screen)))
      : el(LiveHomeSafeLifetime.Provider, { value: live },
        el(LiveOfficerContinuityChanges.Provider, { value: liveChanges.observation }, screen));
    root.render(el(FocusContext.Provider, { value: navigation }, el(ClubContext.Provider, { value: club }, body)));
  }
  function select(id: string) {
    memberId = id;
    demo.select(id);
    live.publishDirectory(data.members, id);
    live.session(id);
  }
  function focus(value: boolean) {
    focused = value;
    for (const callback of navigationEvents.get(value ? 'focus' : 'blur') ?? []) callback();
  }
  function focusApp(value: 'active' | 'background') {
    appState.currentState = value;
    for (const callback of appEvents.get('change') ?? []) callback(value);
  }
  function controls(label: string) {
    return [...hosts.values()].filter(host => host.accessibilityRole === 'button' &&
      (host.accessibilityLabel?.startsWith(label) ?? words(host.children) === label));
  }
  function press(label: string) {
    const matches = controls(label);
    assert.equal(matches.length, 1, `One ${label} button`);
    const callback = matches[0]?.onPress;
    assert.ok(callback && !matches[0].disabled, `${label} has an enabled handler`);
    return callback;
  }
  function goTo(destination: typeof at, value?: unknown) {
    flushSync(() => { focus(false); });
    flushSync(() => { at = destination; params = value; render(); });
    flushSync(() => { focus(true); });
  }
  select(national);
  flushSync(render);
  return { controls, press, focus, focusApp, accepted, clubSource: data, navigationCalls, pointTo: select,
    member: (id: string) => flushSync(() => { select(id); render(); }),
    moveLiveIdentity: (id: string) => flushSync(() => { live.publishDirectory(data.members, id); live.session(id); }),
    windowFocus(next: boolean) {
      flushSync(() => { for (const listener of appEvents.get(next ? 'focus' : 'blur') ?? []) listener('active'); });
    },
    publishLive(snapshot: ClubData) { liveChanges.publish(); accepted.publish(snapshot); },
    back: (destination: 'index' | 'folder', value?: unknown) => goTo(destination, value),
    openHandover: (folder: BoardFolderRef) => goTo('OfficerContinuity', folder),
    followNavigation() {
      assert.ok(navigationCalls.length > followedCount, 'Expected a new navigation action');
      followedCount = navigationCalls.length;
      const [destination, scope] = navigationCalls.at(-1) ?? [];
      assert.ok(destination === 'BoardFolder' || destination === 'OfficerContinuity' || destination === 'OfficerPractice');
      goTo(destination === 'BoardFolder' ? 'folder' : destination, scope);
    },
    folder: (value: unknown) => flushSync(() => { at = 'folder'; params = value; render(); }),
    render: () => flushSync(render),
    references() {
      return [...hosts.values()].filter(host => host.selectable && /^[A-Za-z0-9_-]{43}$/.test(words(host.children)))
        .map(host => ({ text: words(host.children), clamp: host.numberOfLines }));
    },
    printableFileRows() {
      return [...hosts.values()].flatMap(host => {
        const [detail, reference] = React.Children.toArray(host.children).map(words);
        return detail?.startsWith('PDF · Added ') && /^[A-Za-z0-9_-]{43}$/.test(reference ?? '') ? [{ detail, reference }] : [];
      });
    },
    enterReference(value: string) {
      const field = [...hosts.values()].find(host => host.accessibilityLabel === 'Full record reference');
      assert.ok(field?.onChangeText);
      flushSync(() => field.onChangeText!(value));
    },
    announcements: () => [...hosts.values()].filter(host => host.accessibilityLiveRegion === 'polite').map(host => words(host.children)),
    text: () => [...hosts.values()].flatMap(host => React.Children.toArray(host.children).filter(node => typeof node === 'string')).join(' '),
    end() {
      if (ended) return;
      ended = true;
      flushSync(() => root.unmount()); stopPractice(); focusApp('active');
    },
  };
}

test('every permitted folder offers one fully labelled handover carrying only its exact folder ref', () => {
  const app = mountEntries();
  try {
    app.press('Club info')();
    assert.deepEqual(app.navigationCalls.at(-1), ['BoardFolder', clubInfo]);
    for (const scope of [west, { chapterId: 'ch-north', role: 'president' }, nationalSeat, clubInfo]) {
      app.folder(scope);
      app.press('Handover preview')();
      assert.deepEqual(app.navigationCalls.at(-1), ['OfficerContinuity', scope]);
      assert.equal(app.controls('Handover preview')[0]?.accessibilityLabel, 'Handover preview');
    }
  } finally { app.end(); }
});

test('a denied viewer and missing, malformed or removed folder scopes have no handover button', () => {
  const app = mountEntries();
  try {
    for (const scope of [undefined, {}, { role: null }, { chapterId: null }, { chapterId: 'ch-west', role: null },
      { chapterId: null, role: 'nec_auditor' }, { ...clubInfo, rogue: true }, { chapterId: 'ch-missing', role: 'secretary' }]) {
      app.folder(scope);
      assert.equal(app.controls('Handover preview').length, 0);
      assert.match(app.text(), /Not here/);
    }
    app.member(ordinary);
    app.folder(clubInfo);
    assert.equal(app.controls('Handover preview').length, 0);
    assert.match(app.text(), /Not here/);
    assert.deepEqual(app.navigationCalls, []);
  } finally { app.end(); }
});

test('a saved index row cannot open a removed chapter after the accepted demo source changes', () => {
  const app = mountEntries();
  try {
    const previous = app.press('West Secretary');
    const remaining = app.clubSource.chapters.filter(chapter => chapter.id !== west.chapterId);
    flushSync(() => { app.accepted.publish({ ...app.clubSource, chapters: remaining }); previous(); });
    app.render();
    assert.equal(app.controls('West Secretary').length, 0);
    previous();
    assert.deepEqual(app.navigationCalls, []);
    flushSync(() => app.accepted.publish(app.clubSource));
    app.render();
    app.press('West Secretary')();
    assert.deepEqual(app.navigationCalls, [['BoardFolder', west]]);
  } finally { app.end(); }
});

test('a saved index row stays retired after navigation blur and return', () => {
  const app = mountEntries();
  try {
    const previous = app.press('West Secretary');
    flushSync(() => { app.focus(false); previous(); });
    app.back('index');
    previous();
    assert.deepEqual(app.navigationCalls, []);
    app.press('West Secretary')();
    assert.deepEqual(app.navigationCalls, [['BoardFolder', west]]);
  } finally { app.end(); }
});

test('Board files keeps one Meetings and votes shortcut and guides a chapter officer to choose National', () => {
  const app = mountEntries();
  try {
    app.member(secretary);
    app.press('Meetings and votes')();
    assert.deepEqual(app.navigationCalls, [['Business']]);
    assert.match(app.text(), /Choose National in the Demo strip to practise as Rusty\./);
    assert.equal(app.controls('Officer practice').length, 0);
    app.member(national);
    app.press('Officer practice')();
    assert.deepEqual(app.navigationCalls, [['Business'], ['OfficerPractice']]);
    assert.equal(app.controls('Officer practice')[0]?.accessibilityLabel, 'Officer practice. Practise in the fictional club.');
    assert.doesNotMatch(app.text(), /Choose National in the Demo strip/);
  } finally { app.end(); }
});

test('live Board files retains the signpost and permits a valid folder without offering demo practice', () => {
  const app = mountEntries(false);
  try {
    assert.equal(app.controls('Meetings and votes').length, 1);
    assert.doesNotMatch(app.text(), /Officer practice|Choose National/);
    app.folder(liveWest);
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, [['OfficerContinuity', liveWest]]);
  } finally { app.end(); }
});

test('offline startup restores ordinary Board navigation for the saved owner without checked handover access', async () => {
  const seed = buildDemoData(new Date(now));
  const actor = { ...seed.members.find(row => row.id === secretary)!, id: '00000000-0000-4000-a000-000000000001', chapterId: liveWest.chapterId };
  const savedFile = { ...clubInfo, id: '00000000-0000-4000-a000-000000000002', name: 'Saved club paperwork.pdf',
    addedBy: actor.id, addedAt: now, path: 'synthetic/offline.pdf', sizeBytes: 300 };
  const saved = { ...seed, members: [actor], chapters: [{ ...seed.chapters[0], id: liveWest.chapterId }],
    positions: [{ ...liveWest, id: '00000000-0000-4000-a000-000000000003', memberId: actor.id, startedOn: '2025-01-01', endedOn: null }],
    boardFiles: [savedFile] };
  const values = new Map<string, string>();
  const disk = { getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); } };
  await createClubCache(disk).save(actor.id, saved, now);
  const storage = createGuardedAuthStorage(disk, 'synthetic-auth');
  let authReads = 0, captures = 0;
  const observedStorage = { ...storage, capture() { captures++; return storage.capture(); } };
  let onAuth: ((event: string, session: null) => void) | undefined;
  substitute('@react-native-async-storage/async-storage', disk);
  substitute('../data/supabase', { accountAuthStorage: () => observedStorage, friendlyError, supabase: () => ({ auth: {
    async getSession() { authReads++; return { data: { session: null }, error: new Error('Network request failed') }; },
    onAuthStateChange(listener: NonNullable<typeof onAuth>) {
      onAuth = listener;
      listener('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe() { onAuth = undefined; } } } };
    },
  } }) });
  substitute('../data/liveData', { loadClub: unexpected });
  const appMode = createAppMode(disk, true);
  await appMode.load();
  substitute('../data/reviewMode', { appMode, demoSession: { now: () => new Date(now) }, liveDataOn: appMode.liveDataOn });
  for (const path of ['reportPdfFile', 'chat/media', 'guestCharityApi', 'pushDevice']) substitute('../data/' + path, {});
  const { LiveClubProvider }: typeof import('../data/LiveClubProvider') = require('../data/LiveClubProvider');
  const { LendingHubProvider }: typeof import('../data/lending/LendingHub') = require('../data/lending/LendingHub');
  const { LostPropertyHubProvider }: typeof import('../data/lostPropertyHub') = require('../data/lostPropertyHub');
  const observed: { club: ClubContextValue | null } = { club: null };
  function ObserveClub({ children }: React.PropsWithChildren) {
    const current = useContext(ClubContext);
    useLayoutEffect(() => { observed.club = current; });
    return children;
  }
  function OfflineProvider({ children }: React.PropsWithChildren) {
    return el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(LiveClubProvider, null, el(ObserveClub, null, children))));
  }
  const previousFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => { requests++; return unexpected(); };
  const app = mountEntries(false, undefined, OfflineProvider);
  const beforePrint = printHtml.length, beforeShare = shares.length;
  try {
    await tick();
    assert.equal(observed.club?.savedAt, now);
    assert.equal(observed.club?.me?.id, actor.id);
    const oldBusiness = app.press('Meetings and votes'), oldFolder = app.press('Club info');
    app.windowFocus(false);
    app.windowFocus(true);
    oldBusiness(); oldFolder();
    assert.deepEqual(app.navigationCalls, []);
    app.press('Meetings and votes')();
    app.press('Club info')();
    assert.deepEqual(app.navigationCalls, [['Business'], ['BoardFolder', clubInfo]]);
    app.followNavigation();
    assert.match(app.text(), /Saved club paperwork\.pdf/);
    app.press('Handover preview')();
    assert.equal(app.navigationCalls.length, 2);

    // A restored/forged route still runs the real reader with a valid owner UUID and no session.
    const readsBeforePreview = authReads, capturesBeforePreview = captures;
    app.openHandover(clubInfo);
    await tick();
    flushSync(app.press('Refresh handover'));
    await tick();
    assert.match(app.text(), /Current access could not be confirmed/);
    assert.doesNotMatch(app.text(), /Saved club paperwork/);
    assert.deepEqual(app.references(), []);
    for (const label of ['Find reference', 'Preview printable index', 'Share PDF']) assert.equal(app.controls(label).length, 0);
    assert.equal(authReads, readsBeforePreview);
    assert.ok(captures >= capturesBeforePreview + 2, 'the mounted live reader rechecked the absent session on entry and refresh');
    assert.equal(requests, 0);
    assert.equal(printHtml.length, beforePrint);
    assert.equal(shares.length, beforeShare);

    app.back('index');
    const previous = app.press('Club info');
    assert.ok(onAuth);
    flushSync(() => { onAuth!('SIGNED_OUT', null); previous(); });
    previous();
    assert.equal(app.controls('Club info').length, 0);
    assert.equal(app.navigationCalls.length, 2);
  } finally { app.end(); globalThis.fetch = previousFetch; }
});

test('a live authority change retires a rendered folder even before the club projection changes', () => {
  const app = mountEntries(false);
  try {
    app.folder(liveWest);
    const previous = app.press('Handover preview');
    app.moveLiveIdentity(secretary);
    previous();
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, []);
    app.member(secretary);
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, [['OfficerContinuity', liveWest]]);
  } finally { app.end(); }
});

test('accepted live role and chapter changes retire saved controls before a same-batch return', () => {
  const app = mountEntries(false);
  try {
    app.folder(liveWest);
    for (const changed of [{ ...app.clubSource, positions: [] }, { ...app.clubSource, chapters: [] }]) {
      const previous = app.press('Handover preview');
      const count = app.navigationCalls.length;
      flushSync(() => { app.publishLive(changed); previous(); app.publishLive(app.clubSource); previous(); });
      previous();
      assert.equal(app.navigationCalls.length, count);
      app.press('Handover preview')();
      assert.deepEqual(app.navigationCalls.at(-1), ['OfficerContinuity', liveWest]);
    }
  } finally { app.end(); }
});

test('a Board folder opened under Android window blur does not dispatch until native focus', () => {
  const app = mountEntries();
  try {
    app.windowFocus(false);
    app.folder(west);
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, []);
    app.windowFocus(true);
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, [['OfficerContinuity', west]]);
  } finally { app.windowFocus(true); app.end(); }
});

test('saved folder controls retire on focus, foreground, exact scope or authority transitions', () => {
  const app = mountEntries();
  try {
    app.folder(west);
    for (const transition of [() => { app.focus(false); app.focus(true); },
      () => { app.focusApp('background'); app.focusApp('active'); },
      () => { app.pointTo(secretary); app.pointTo(national); },
      () => { app.accepted.publish({ ...app.clubSource, chapters: [] }); app.accepted.publish(app.clubSource); }]) {
      const old = app.press('Handover preview');
      flushSync(() => { transition(); old(); });
      old();
      assert.deepEqual(app.navigationCalls, []);
      app.render();
    }
    const previousFolder = app.press('Handover preview');
    app.folder(clubInfo);
    previousFolder();
    assert.deepEqual(app.navigationCalls, []);
    app.press('Handover preview')();
    assert.deepEqual(app.navigationCalls, [['OfficerContinuity', clubInfo]]);
  } finally { app.end(); }
});

test('saved practice control is retired on blur, same-batch persona return and unmount', () => {
  const app = mountEntries();
  try {
    let old = app.press('Officer practice');
    const oldShortcut = app.press('Meetings and votes');
    flushSync(() => { app.focus(false); old(); app.focus(true); old(); });
    old();
    oldShortcut();
    assert.deepEqual(app.navigationCalls, []);
    old = app.press('Officer practice');
    flushSync(() => { app.pointTo(secretary); app.pointTo(national); old(); });
    old();
    assert.deepEqual(app.navigationCalls, []);
    app.press('Officer practice')();
    old = app.press('Officer practice');
    app.end();
    old();
    assert.deepEqual(app.navigationCalls, [['OfficerPractice']]);
  } finally { app.end(); }
});

test('the registered practice screen opens from Board files and returns to a fresh entry', () => {
  const app = mountEntries();
  try {
    const previous = app.press('Officer practice');
    flushSync(previous);
    app.followNavigation();
    assert.match(app.text(), /Fictional club · Rusty, National/);
    app.press('Practise a meeting');
    app.back('index');
    previous();
    assert.deepEqual(app.navigationCalls, [['OfficerPractice']]);
    app.press('Officer practice')();
    assert.deepEqual(app.navigationCalls, [['OfficerPractice'], ['OfficerPractice']]);
  } finally { app.end(); }
});

async function tick() {
  for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve));
  flushSync(() => {});
}

function fictionalFile(id: string, addedAt: string): BoardFile {
  return { ...west, id, name: 'Private same-looking folder copy.pdf', addedAt,
    path: `synthetic-storage/${id}`, sizeBytes: 18, addedBy: national };
}

function expectedReference(id: string) {
  const sourceIdentity = ['rustnuts-officer-index', 1, 'demo', 'board_files', west.chapterId, west.role, id];
  return createHash('sha256').update(JSON.stringify(sourceIdentity)).digest('base64url');
}

function receiptRows(html: string) {
  return [...html.matchAll(/<li><span>([^<]+)<\/span> <code class="reference">([^<]+)<\/code><\/li>/g)]
    .map(([, detail, reference]) => ({ detail, reference }));
}

const fileDate = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: '2-digit', year: 'numeric' });
function expectedPrintableRows(files: readonly BoardFile[]) {
  return files.map(file => ({ detail: 'PDF · Added ' + fileDate.format(new Date(file.addedAt)), reference: expectedReference(file.id) }));
}

test('a separate authorised successor matches the original printed reference after insertion and reordering, then sees it unmatched after removal', async () => {
  const original = fictionalFile('fixture-original', now);
  const lookalike = fictionalFile('fixture-lookalike', now);
  const inserted = fictionalFile('fixture-inserted', '2026-12-04T06:00:00.000Z');
  const moved = { ...original, addedAt: '2026-12-03T02:00:00.000Z' };
  const originalReference = expectedReference(original.id);
  const sameLookingReference = expectedReference(lookalike.id);
  const addedReference = expectedReference(inserted.id);
  const privateText = /Private same-looking|synthetic-storage|fixture-original|fixture-lookalike|fixture-inserted|m-rusty/;
  function visit(app: ReturnType<typeof mountEntries>) {
    app.press('West Secretary')();
    app.followNavigation();
    app.press('Handover preview')();
    app.followNavigation();
  }

  printHtml.length = 0;
  shares.length = 0;
  let referenceFromPrint: string | undefined;
  const first = mountEntries();
  try {
    first.accepted.publish({ ...first.clubSource, boardFiles: [original, lookalike], actionItems: [] });
    first.render();
    visit(first);
    await tick();
    assert.match(first.text(), /Private same-looking folder copy\.pdf/);
    assert.deepEqual(first.references().map(row => row.text).sort(), [originalReference, sameLookingReference].sort());
    flushSync(first.press('Preview printable index'));
    assert.match(first.text(), /Choose who gets a copy/);
    assert.doesNotMatch(first.text(), privateText);
    assert.deepEqual(first.references().map(row => row.text).sort(), [originalReference, sameLookingReference].sort());
    const originalRows = expectedPrintableRows([lookalike, original]);
    assert.deepEqual(first.printableFileRows(), originalRows);
    flushSync(first.press('Share PDF'));
    await tick();
    assert.deepEqual(shares, ['/cache/Officer-handover-index.pdf']);
    assert.equal(printHtml.length, 1);
    const printed = receiptRows(printHtml[0]);
    assert.deepEqual(printed, originalRows);
    referenceFromPrint = printed.find(row => row.reference === originalReference)?.reference;
    assert.doesNotMatch(printHtml[0], privateText);
  } finally { first.end(); }
  assert.ok(referenceFromPrint, 'The original reference came from the simulated print output');

  const successor = mountEntries(true, { width: 320, scale: 2 });
  try {
    successor.accepted.publish({ ...successor.clubSource, boardFiles: [inserted, lookalike, moved], actionItems: [] });
    successor.member(secretary);
    visit(successor);
    await tick();
    flushSync(successor.press('Refresh handover'));
    await tick();
    assert.deepEqual(successor.references().map(row => row.text), [addedReference, sameLookingReference, originalReference]);
    assert.ok(successor.references().every(row => row.clamp === undefined));
    successor.enterReference(referenceFromPrint);
    flushSync(successor.press('Find reference'));
    assert.ok(successor.announcements().includes('Matching record'));
    assert.equal(successor.references().filter(row => row.text === referenceFromPrint).length, 2);
    assert.equal(successor.references().filter(row => row.text === sameLookingReference).length, 1);

    const oldFind = successor.press('Find reference');
    flushSync(successor.press('Preview printable index'));
    assert.match(successor.text(), /Choose who gets a copy/);
    assert.match(successor.text(), /3 checked records/);
    assert.doesNotMatch(successor.text(), privateText);
    assert.deepEqual(successor.references().map(row => row.text), [addedReference, sameLookingReference, originalReference]);
    const successorRows = expectedPrintableRows([inserted, lookalike, moved]);
    assert.deepEqual(successor.printableFileRows(), successorRows);
    flushSync(successor.press('Share PDF'));
    await tick();
    assert.deepEqual(receiptRows(printHtml[1]), successorRows);
    assert.doesNotMatch(printHtml[1], privateText);

    successor.back('folder', west);
    successor.accepted.publish({ ...successor.clubSource, boardFiles: [inserted, lookalike], actionItems: [] });
    successor.render();
    successor.press('Handover preview')();
    successor.followNavigation();
    await tick();
    oldFind();
    assert.doesNotMatch(successor.text(), /Matching record/);
    successor.enterReference(referenceFromPrint);
    flushSync(successor.press('Find reference'));
    assert.ok(successor.announcements().includes('This reference can’t be matched in your current view.'));
    assert.doesNotMatch(successor.text(), /Matching record/);
    assert.deepEqual(successor.references().map(row => row.text), [addedReference, sameLookingReference]);
    assert.deepEqual(shares, ['/cache/Officer-handover-index.pdf', '/cache/Officer-handover-index.pdf']);
  } finally { successor.end(); }
});
