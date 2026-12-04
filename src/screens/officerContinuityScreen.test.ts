import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useId, useLayoutEffect } from 'react';
import { ClubContext, type ClubContextValue } from '../data/clubContext';
import { buildDemoData } from '../data/demoData';
import { createDemoGuestPassSource, DemoGuestPassSource } from '../data/demoGuestPassSource';
import { createDemoHomeSafeLifetime, createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../data/homeSafeLifetime';
import { createGuardedAuthStorage } from '../data/guardedAuthStorage';
import { createLiveOfficerContinuityChanges, LiveOfficerContinuityChanges } from '../data/officerContinuityLiveChanges';
import type { BoardFolderRef } from '../domain/boardFiles';
import type { RootScreen } from '../navigation/types';

const req = createRequire(import.meta.url);
const { createRoot }: { createRoot(container: Element): { render(tree: React.ReactNode): void; unmount(): void } } = req('react-dom/client');
const { flushSync }: { flushSync<T>(update: () => T): T } = req('react-dom');

const win = { HTMLIFrameElement: class {} };
const dom = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: dom, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(dom, { documentElement: container() });
Object.assign(globalThis, { window: win });

function substitute(name: string, exports: unknown) {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}
type Control = {
  children?: React.ReactNode; accessibilityRole?: string; accessibilityLabel?: string; accessibilityLiveRegion?: string;
  onPress?: () => void; onChangeText?: (s: string) => void; disabled?: boolean; numberOfLines?: number; selectable?: boolean;
  style?: unknown;
};
const rendered = new Map<string, Control>();
function Host(props: Control) {
  const id = useId();
  useLayoutEffect(() => {
    rendered.set(id, props);
    return () => { rendered.delete(id); };
  });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}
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
const platform = { OS: 'android', select: (values: { android?: unknown; default?: unknown }) => values.android ?? values.default };
substitute('react-native', {
  Platform: platform, AppState: appState, View: Host, Text: Host, Pressable: Host, ScrollView: Host,
  TextInput: Host, ActivityIndicator: Host, RefreshControl: Host,
  Keyboard: { addListener: () => ({ remove() {} }) }, StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
});
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }) });
substitute('@expo/vector-icons', { Ionicons: () => null });
for (const name of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc']) substitute('../../assets/' + name + '.png', 1);

const cryptoModule = 'data:text/javascript,' + encodeURIComponent(
  "import {createHash} from 'node:crypto'; export const CryptoDigestAlgorithm={SHA256:'sha'}; export const CryptoEncoding={BASE64:'b64'}; export async function digestStringAsync(_algo,value){return createHash('sha256').update(value).digest('base64')}",
);
registerHooks({
  resolve(specifier, context, next) { return specifier === 'expo-crypto' ? { shortCircuit: true, url: cryptoModule } : next(specifier, context); },
});

const handoffs: string[] = [], html: string[] = [];
let prepareDelay: (() => Promise<void>) | null = null;
const { createMaintenanceExportNativeTransport }: typeof import('../data/maintenanceExportNativeTransport') = req('../data/maintenanceExportNativeTransport');
const transport = createMaintenanceExportNativeTransport({
  assets: async () => ({ logoSrc: null, fontSrc: null }), available: async () => true,
  print: async value => { html.push(value); await prepareDelay?.(); return '/generated.pdf'; },
  rename: async (_path, name) => '/cache/' + name,
  share: async uri => { handoffs.push(uri); }, remove() {},
});
substitute('../data/clubYearReportTransport', { createTitledReportTransport: () => transport });
substitute('../data/config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic-public' });
const noLive = () => { throw new Error('A demo view must not access live auth or storage'); };
let authStorage: ReturnType<typeof createGuardedAuthStorage> | null = null;
let sdkSession: { user: { id: string }; access_token: string } | null = null;
substitute('../data/supabase', {
  accountAuthStorage: () => authStorage ?? noLive(),
  supabase: () => authStorage ? { auth: { getSession: async () => ({ data: { session: sdkSession }, error: null }) } } : noLive(),
});

type Screen = RootScreen<'OfficerContinuity'>;
const screenModule = (() => {
  try { return req('../screens/officerContinuityScreen') as typeof import('../screens/officerContinuityScreen'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND' || !String(error).includes("Cannot find module '../screens/officerContinuityScreen'")) throw error;
    return null;
  }
})();

const checkedAt = '2026-12-04T04:00:00.000Z';
const folder = { chapterId: 'ch-west', role: 'secretary' } as const;
const base = buildDemoData(new Date(checkedAt));
const viewer = base.members.find(member => member.id === 'm-torque')!;
const files = Array.from({ length: 15 }, (_, i) => ({
  ...folder, id: 'synthetic-' + i, name: 'Private-report-' + String(i).padStart(2, '0') + '.pdf',
  addedAt: checkedAt, path: 'secret/synthetic', sizeBytes: 15, addedBy: viewer.id,
}));
const initial = { ...base, boardFiles: files, actionItems: [{
  id: 'fictional-action', chapterId: 'ch-west', title: 'Fictional private task', dueOn: null, doneOn: null,
  meetingId: null, ownerId: viewer.id,
}] };
const flatten = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flatten).join('');
  return '';
};
async function tick() {
  // Drain async synthetic source/projector work and React's committed updates.
  for (let n = 0; n < 5; n++) await new Promise(resolve => setImmediate(resolve));
  flushSync(() => {});
}

function mount(width = 390, fontScale = 1, params?: BoardFolderRef, binding?: {
  club: ClubContextValue;
  lifetime: ReturnType<typeof createLiveHomeSafeLifetime>;
  observe?: boolean;
}) {
  assert.ok(screenModule?.OfficerContinuityScreen, 'The handover entry must render the actual screen');
  const Component = screenModule.OfficerContinuityScreen;
  const changes = createLiveOfficerContinuityChanges();
  const lifetime = createDemoHomeSafeLifetime(viewer, base.members), source = createDemoGuestPassSource(initial);
  let focused = true, selected = arguments.length > 2 ? params : folder;
  const events = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const navigation = {
    isFocused: () => focused,
    addListener(name: keyof typeof events, callback: () => void) {
      events[name].add(callback);
      return () => events[name].delete(callback);
    },
  } as unknown as Screen['navigation'];
  appState.currentState = 'active';
  handoffs.length = 0;
  html.length = 0;
  const root = createRoot(Object.assign(container(), { clientWidth: width, clientHeight: 844, fontScale }) as unknown as Element);
  const render = () => {
    const view = el(Component, { route: { name: 'OfficerContinuity', key: 'handover', params: selected } as Screen['route'], navigation });
    const content = binding ? el(LiveHomeSafeLifetime.Provider, { value: binding.lifetime },
      el(LiveOfficerContinuityChanges.Provider, { value: binding.observe === false ? null : changes.observation }, view))
      : el(DemoHomeSafeLifetime.Provider, { value: lifetime }, el(DemoGuestPassSource.Provider, { value: source }, view));
    const club = binding?.club ?? { mode: 'demo', isDemo: true, data: base, me: viewer, today: '2026-12-04' } as ClubContextValue;
    flushSync(() => root.render(el(ClubContext.Provider, { value: club }, content)));
  };
  render();
  const controls = () => [...rendered.values()];
  const press = (label: string) => {
    const action = controls().find(control => control.accessibilityRole === 'button' && flatten(control.children).includes(label));
    const button = action ?? controls().find(control => control.accessibilityRole === 'button' &&
      Array.isArray(control.children) && control.children.some((child: unknown) => React.isValidElement<{ children?: React.ReactNode }>(child) && flatten(child.props.children) === label));
    assert.ok(button?.onPress, 'Expected enabled button: ' + label);
    return button.onPress;
  };
  return {
    lifetime, source, press, controls, text: () => controls().map(control => flatten(control.children)).join('\n'),
    enter(value: string) {
      const input = controls().find(control => control.accessibilityLabel === 'Full record reference');
      assert.ok(input?.onChangeText);
      flushSync(() => input.onChangeText!(value));
    },
    blur() { flushSync(() => { focused = false; events.blur.forEach(fn => fn()); }); },
    focus() { flushSync(() => { focused = true; events.focus.forEach(fn => fn()); }); },
    windowFocus(next: boolean) { flushSync(() => appEvents.get(next ? 'focus' : 'blur')?.forEach(fn => fn('active'))); },
    app(next: string) { flushSync(() => { appState.currentState = next; appEvents.get('change')?.forEach(fn => fn(next)); }); },
    scope(next: BoardFolderRef) { selected = next; render(); },
    close: () => flushSync(() => root.unmount()),
  };
}

test('the real handover screen shows private checked details, local exact matching and an exact printable view', async () => {
  for (const [width, scale] of [[320, 2], [390, 1]]) {
    const screen = mount(width, scale);
    try {
      await tick();
      assert.match(screen.text(), /West/);
      assert.match(screen.text(), /Fictional private task/);
      assert.match(screen.text(), /Owner · Torque/);
      assert.match(screen.text(), /No date set/);
      assert.doesNotMatch(screen.text(), /Share PDF|Add file|Remove file/);
      assert.match(screen.text(), /Showing 1–12 of 15/);
      const references = screen.controls().filter(control => control.selectable && /^[A-Za-z0-9_-]{43}$/.test(flatten(control.children)));
      assert.ok(references.length >= 12);
      assert.ok(references.every(control => control.numberOfLines === undefined));
      const reference = flatten(references[0].children);
      screen.enter(reference.slice(0, 40));
      flushSync(screen.press('Find reference'));
      assert.match(screen.text(), /can’t be matched in your current view/);
      screen.enter(reference);
      flushSync(screen.press('Find reference'));
      assert.match(screen.text(), /Matching record/);
      flushSync(screen.press('Preview printable index'));
      assert.match(screen.text(), /Officer handover index/);
      assert.doesNotMatch(screen.text(), /Private-report|Fictional private task|Torque/);
      assert.match(screen.text(), /15 checked records/);
      flushSync(screen.press('Share PDF'));
      await tick();
      assert.deepEqual(handoffs, ['/cache/Officer-handover-index.pdf']);
      assert.match(screen.text(), /Check the destination/);
      assert.match(html[0], /15 checked records/);
      assert.doesNotMatch(html[0], /Private-report|Fictional private task|Torque/);
    } finally { screen.close(); }
  }
});

test('the real screen clears saved private controls on persona ABA, blur, background and scope changes', async () => {
  const screen = mount();
  try {
    await tick();
    flushSync(screen.press('Preview printable index'));
    const stale = screen.press('Share PDF');
    flushSync(() => { screen.lifetime.select('m-spanner'); screen.lifetime.select(viewer.id); stale(); });
    assert.doesNotMatch(screen.text(), /Private-report|Fictional private task|Share PDF/);
    await tick();
    assert.match(screen.text(), /Fictional private task/);
    stale();
    screen.blur();
    assert.doesNotMatch(screen.text(), /Private-report|Fictional private task/);
    screen.focus();
    await tick();
    assert.match(screen.text(), /Private-report/);
    screen.app('background');
    assert.doesNotMatch(screen.text(), /Private-report|Fictional private task/);
    screen.app('active');
    await tick();
    screen.scope({ chapterId: null, role: null });
    await tick();
    assert.match(screen.text(), /Club info/);
    assert.doesNotMatch(screen.text(), /Fictional private task|Private-report/);
    stale();
    await tick();
    assert.deepEqual(handoffs, []);
  } finally { screen.close(); }
});

test('a missing parameter is denied while explicit Club info remains a valid read-only scope', async () => {
  const screen = mount(390, 1, undefined);
  try {
    await tick();
    assert.match(screen.text(), /This folder could not be opened/);
    assert.doesNotMatch(screen.text(), /Preview printable index|Private-report/);
    screen.scope({ chapterId: null, role: null });
    await tick();
    assert.match(screen.text(), /Club info/);
    assert.doesNotMatch(screen.text(), /Current duty holders|Open meeting actions/);
  } finally { screen.close(); }
});

test('the mounted live screen rejects same-user session replacement while a PDF is pending', async () => {
  const uid = (n: number) => '00000000-0000-4000-a000-' + String(n).padStart(12, '0');
  const member = { ...viewer, id: uid(1), chapterId: uid(2) };
  const selected = { chapterId: member.chapterId, role: 'secretary' } as const;
  const storageKey = 'synthetic-officer-auth';
  const memory = new Map<string, string>();
  const storage = createGuardedAuthStorage({
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => { memory.set(key, value); },
    removeItem: key => { memory.delete(key); },
  }, storageKey);
  const cookie = (sessionId: string) => ({
    user: { id: member.id },
    access_token: [Buffer.from('{"alg":"HS256"}').toString('base64url'),
      Buffer.from(JSON.stringify({ sub: member.id, session_id: sessionId })).toString('base64url'), 'c2ln'].join('.'),
  });
  const replace = (id: string) => {
    sdkSession = cookie(id);
    return storage.storage.setItem(storageKey, JSON.stringify(sdkSession));
  };
  await replace(uid(3));
  authStorage = storage;
  const lifetime = createLiveHomeSafeLifetime(storage.sessionIdentity);
  const stop = lifetime.connectSessionIdentity();
  lifetime.publishDirectory([member], member.id);
  lifetime.session(member.id);
  const position = { id: uid(5), memberId: member.id, chapterId: member.chapterId, role: 'secretary' as const, startedOn: '2025-01-01', endedOn: null };
  const club = { mode: 'live', isDemo: false, data: { ...base, positions: [position] }, me: member, today: '2026-12-04' } as ClubContextValue;

  let enterPrint!: () => void, releasePrint!: () => void;
  const entered = new Promise<void>(done => { enterPrint = done; });
  const pending = new Promise<void>(done => { releasePrint = done; });
  prepareDelay = () => { enterPrint(); return pending; };
  const priorFetch = globalThis.fetch;
  const requests: string[] = [];
  const counted = (rows: unknown[]) => new Response(JSON.stringify(rows), {
    headers: { 'content-type': 'application/json', 'content-range': rows.length ? '0-0/1' : '*/0' },
  });
  const bearer = 'Bearer ' + cookie(uid(4)).access_token;
  globalThis.fetch = async (input, init) => {
    const target = new URL(String(input));
    assert.equal(target.origin, 'https://synthetic.invalid');
    const header = new Headers(init?.headers).get('authorization') ?? '';
    const newSession = header === bearer;
    requests.push(header);
    switch (target.pathname) {
      case '/rest/v1/members':
        return target.searchParams.get('select') === 'id,chapter_id,approval,status'
          ? counted([{ id: member.id, chapter_id: member.chapterId, status: 'full', approval: 'approved' }])
          : counted([{ id: member.id, full_name: newSession ? 'Replacement officer' : 'Previous officer', road_name: null }]);
      case '/rest/v1/chapters':
        return counted([{ id: selected.chapterId, name: 'West' }]);
      case '/rest/v1/positions':
        return counted([{ id: position.id, member_id: member.id, chapter_id: selected.chapterId, role: 'secretary',
          started_on: position.startedOn, ended_on: null, acting_until: null, covers: null }]);
      case '/rest/v1/board_files':
        return counted([{ id: uid(6), chapter_id: selected.chapterId, role: 'secretary',
          name: newSession ? 'Replacement private.pdf' : 'Previous private.pdf', added_at: checkedAt }]);
      case '/rest/v1/rpc/club_business':
        return new Response(JSON.stringify({ action_items: [] }), { headers: { 'content-type': 'application/json' } });
      default:
        assert.fail('Unexpected synthetic endpoint');
    }
  };
  const unobserved = mount(390, 1, selected, { club, lifetime, observe: false });
  try {
    await tick();
    assert.match(unobserved.text(), /Current access could not be checked/);
    assert.equal(requests.length, 0, 'missing live observation fails before reading a folder');
  } finally { unobserved.close(); }
  const view = mount(390, 1, selected, { club, lifetime });
  try {
    await tick();
    assert.match(view.text(), /Previous private/);
    flushSync(view.press('Preview printable index'));
    const oldButton = view.press('Share PDF');
    flushSync(oldButton);
    await entered;
    let update!: Promise<void>;
    flushSync(() => { update = replace(uid(4)); oldButton(); });
    assert.doesNotMatch(view.text(), /Previous private|Share PDF/);
    await update;
    releasePrint();
    await tick();
    assert.deepEqual(handoffs, []);
    assert.match(view.text(), /Replacement private/);
    assert.doesNotMatch(view.text(), /Previous private/);
    assert.ok(requests.includes(bearer));
    flushSync(() => { lifetime.erase(member.id); oldButton(); });
    await tick();
    assert.doesNotMatch(view.text(), /Replacement private|Preview printable index/);
    assert.deepEqual(handoffs, []);
  } finally {
    releasePrint();
    prepareDelay = null;
    globalThis.fetch = priorFetch;
    authStorage = null;
    sdkSession = null;
    view.close();
    stop();
  }
});

test('a checked file remains accessible when the action source fails and old action matching clears', async () => {
  const screen = mount();
  try {
    await tick();
    const actions = screen.controls().filter(control => control.selectable && /^[A-Za-z0-9_-]{43}$/.test(flatten(control.children)));
    assert.equal(actions.length, 13);
    const actionReference = flatten(actions.at(-1)?.children);
    screen.enter(actionReference);
    flushSync(screen.press('Find reference'));
    assert.match(screen.text(), /Matching record/);
    flushSync(() => screen.source.publish({ ...initial, actionItems: null } as unknown as typeof initial));
    await tick();
    assert.match(screen.text(), /Private-report/);
    assert.match(screen.text(), /This source couldn’t be checked/);
    assert.doesNotMatch(screen.text(), /Fictional private task|Preview printable index|Matching record/);
    screen.enter(actionReference);
    flushSync(screen.press('Find reference'));
    assert.match(screen.text(), /can’t be matched in your current view/);
  } finally { screen.close(); }
});

test('an active Android window stays blurred across a folder remount until native focus', async () => {
  const screen = mount();
  try {
    await tick();
    assert.match(screen.text(), /Private-report/);
    screen.windowFocus(false);
    assert.doesNotMatch(screen.text(), /Private-report/);
    screen.scope({ chapterId: null, role: null });
    await tick();
    assert.doesNotMatch(screen.text(), /Club info|Preview printable index/);
    screen.windowFocus(true);
    await tick();
    assert.match(screen.text(), /Club info/);
    assert.match(screen.text(), /Preview printable index/);
  } finally {
    screen.windowFocus(true);
    screen.close();
  }
});
