import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { act, createElement, isValidElement, useEffect, useId, useLayoutEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createLendingHubState } from '../data/lending/lendingHubState';
import { createLendingLifecycle } from '../data/lending/lendingLifecycle';
import { createLendingSessions, LendingDateFinalRefusal, type LendingDraftCommand } from '../data/lending/lendingSession';
import { createLendingLive, lendingTransport, type LendingLive } from '../data/lending/lendingLive';
import { sampleLendingInstant } from '../domain/lendingReservations';
import { buildDemoData } from '../data/demoData';
import type { Block } from '../domain/chat';
import { colors } from '../brand';

const itemId = 'lending-demo-camping';
const owner = 'm-torque';
const borrower = 'm-spanner';
const earlier = 'm-chook';
const dates = { pickupOn: '2026-12-10', dueOn: '2026-12-12' };
const laterDates = { pickupOn: '2026-12-15', dueOn: '2026-12-15' };
const at = '2026-12-04T01:00:00.000Z';
const condition = 'The long green strap has two scratches. Leave the small bag inside the folded groundsheet.';
const blockedCopy = /Collection can’t go ahead yet\. The owner needs to check the item\./;
const requireLocal = createRequire(import.meta.url);

function load(path: string, seams: Record<string, unknown>) {
  const source = new URL(path, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function('require', 'exports', compiled)(
    (name: string) => Object.hasOwn(seams, name) ? seams[name] : name.endsWith('.png') ? 1 : createRequire(source)(name), exports,
  );
  return exports;
}
function textOf(value: ReactNode): string {
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(value)) return textOf(value.props.children);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

function mounted() {
  const { createRoot } = requireLocal('react-dom/client');
  const win = { HTMLIFrameElement: class {} };
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
  const container = Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
  Object.assign(doc, { documentElement: container });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Object.assign(globalThis, { window: win, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(container);
  const native = new Map<string, { kind: string; props: any }>();
  const edge = (kind: string) => function NativeBoundary(props: any) {
    const key = useId();
    useLayoutEffect(() => {
      native.set(key, { kind, props });
      return () => { native.delete(key); };
    });
    return props.children ?? null;
  };
  const wrap = ({ children }: { children?: ReactNode }) => children;
  // Host nodes expose their props to the test. Text terminates the native subtree.
  const Text = function NativeText(props: any) {
    const key = useId();
    useLayoutEffect(() => {
      native.set(key, { kind: 'Text', props });
      return () => { native.delete(key); };
    });
    return null;
  };
  const appListeners = new Set<(state: string) => void>();
  const AppState = { currentState: 'active', addEventListener: (_event: string, listener: (s: string) => void) => {
    appListeners.add(listener);
    return { remove: () => { appListeners.delete(listener); } };
  } };
  const focusListeners = new Set<() => void>();
  let focused = true;
  const subscribeFocus = (fn: () => void) => { focusListeners.add(fn); return () => { focusListeners.delete(fn); }; };
  const focusSnapshot = () => focused;
  const useIsFocused = () => useSyncExternalStore(subscribeFocus, focusSnapshot);
  const nav: { name: string; params?: any }[] = [];
  const navigate = (name: string, params?: unknown) => { nav.push({ name, params }); };
  const navigation = { navigate, popTo: navigate, push: navigate, isFocused: focusSnapshot };
  const navSeam = { useNavigation: () => navigation, useIsFocused, useFocusEffect: (callback: () => void | (() => void)) => {
    const active = useIsFocused();
    useEffect(() => active ? callback() : undefined, [active, callback]);
  } };
  let now = at, decisionDay = '2026-12-04', actor = borrower, mode: 'demo' | 'live' = 'demo', allowed = true, source = 0, nextKey = 0;
  let blocks: Block[] = [];
  const members = buildDemoData(new Date(at)).members.map(m => ({ ...m, postingRulesAcceptedOn: '2026-12-03' }));
  const hub = createLendingHubState({ now: () => now, newId: () => 'reservation-' + ++nextKey, sha256: async v => v });
  let deviceNow: string | null = null;
  const deviceInstant = () => sampleLendingInstant(() => deviceNow ?? now);
  const life = createLendingLifecycle();
  const sessions = createLendingSessions();
  const calls: LendingDraftCommand[] = [];
  const pageCalls: Parameters<LendingLive['listDateItems']>[0][] = [];
  const member = () => members.find(m => m.id === actor)!;
  const selectStoreActor = (id: string) => hub.setContext({
    me: members.find(m => m.id === id)!, members, authIds: members.map(m => m.id), today: decisionDay, blocks, reports: [],
  });
  const write = async (id: string, cmd: LendingDraftCommand) => {
    selectStoreActor(id);
    try { return await hub.store.execute({ ...cmd, requestId: 'seed-' + ++nextKey }, () => {}); }
    finally { selectStoreActor(actor); }
  };
  const api: LendingLive = {
    getItem: async id => hub.store.getItem(id),
    listDateItems: async q => { pageCalls.push(q); return hub.store.listDateItems(q); },
    getReservation: async id => hub.store.getReservation(id),
    listMyReservations: async q => hub.store.listMyReservations(q),
    listItems: async q => hub.store.listItems(q),
    getLoan: async id => hub.store.getLoan(id),
    listMyLoans: async q => hub.store.listMyLoans(q),
    execute: (cmd, guard) => hub.store.execute(cmd, guard),
  };
  const baseApi = { ...api };
  // Exercise the actual authenticated adapter and DTO parser over a local store-backed transport.
  function connectDatedLive() {
    const fetcher: typeof fetch = async (url, init) => {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer screen-' + actor);
      const args = JSON.parse(String(init?.body));
      const rpc = String(url).split('/').at(-1);
      assert.ok(rpc === 'lending_reservation' || rpc === 'act_on_lending_dates');
      const result = rpc === 'lending_reservation' ? await baseApi.getReservation(args.p_loan) :
        await baseApi.execute({ operation: args.p_action, loanId: args.p_loan, expectedRevision: args.p_revision,
          requestId: args.p_request, input: args.p_input }, life.capture());
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    };
    const live = createLendingLive({ begin: () => ({ actor, guard: life.capture() }), db: {
      auth: { getSession: async () => ({ data: { session: { user: { id: actor }, access_token: 'screen-' + actor } }, error: null }) },
      transport: (token, guard) => lendingTransport('https://synthetic.invalid', 'sb_publishable_synthetic', token, guard, fetcher),
    } });
    api.getReservation = live.getReservation;
    api.execute = live.execute;
  }
  selectStoreActor(actor);
  function useLending() {
    const guard = life.capture;
    const session = sessions.get(actor, mode);
    return {
      api, actor, mode, allowed, decisionDay, decisionInstant: deviceInstant, session,
      problem: 'Access is unavailable.',
      scope: JSON.stringify([actor, mode, allowed, source, decisionDay, blocks]),
      capture: guard,
      submit: async (draft?: LendingDraftCommand) => {
        const result = await session.submit(draft, () => 'screen-' + ++nextKey, guard(), async cmd => {
          const { requestId: _key, ...action } = cmd;
          calls.push(action);
          return api.execute(cmd, guard());
        });
        source++;
        draw();
        return result;
      },
    };
  }
  function useLendingSubmission() {
    const { session } = useLending();
    return useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  }
  const provider = { useLending, useLendingSubmission };
  const Platform = { OS: 'web', select: (value: any) => value.web ?? value.default };
  const theme = load('../theme.ts', { 'react-native': { Platform } });
  const ui = load('../ui/primitives.tsx', {
    '../theme': theme,
    '@expo/vector-icons': { Ionicons: () => null },
    'react-native': {
      AppState, Platform,
      StyleSheet: { create: (values: unknown) => values, hairlineWidth: 1 },
      ActivityIndicator: wrap, Image: wrap, ImageBackground: wrap, RefreshControl: wrap, Switch: wrap,
      ScrollView: (props: any) => createElement(edge('ScrollView'), props, props.refreshControl, props.children),
      Pressable: edge('Pressable'), TextInput: edge('TextInput'), View: wrap, Text,
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
  });
  const hooks = load('./lendingHooks.ts', {
    '@react-navigation/native': navSeam, 'react-native': { AppState }, '../data/lending/LendingProvider': provider,
  });
  const club = { useClub: () => ({ me: member(), today: decisionDay, isDemo: mode === 'demo', data: { members, chapters: [] }, refresh: async () => {} }) };
  const common = {
    '@react-navigation/native': navSeam, '../data/clubContext': club, '../data/lending/LendingProvider': provider,
    '../ui/primitives': ui, '../theme': theme, './lendingHooks': hooks, '../data/chat/ChatProvider': { useChat: () => ({ blocks }) },
    '../ui/ReportBox': { ReportBox: () => null }, '../data/reviewMode': { demoSession: { now: () => new Date(at) } },
  };
  const bits = load('./lendingBits.tsx', common);
  const reservations = load('./lendingReservations.tsx', { ...common, './lendingBits': bits });
  const lending = load('./lending.tsx', { ...common, 'react-native': { View: wrap }, './lendingBits': bits, './lendingReservations': reservations });
  const screens: Record<string, any> = {
    LendingLibrary: lending.LendingLibraryScreen, LendingItem: lending.LendingItemScreen, MyLoans: lending.MyLoansScreen,
    LendingLoan: lending.LendingLoanScreen, LendingDates: reservations.LendingDatesScreen,
    MyLendingReservations: reservations.MyLendingReservationsScreen, LendingReservation: reservations.LendingReservationScreen,
  };
  let route: { name: string; params?: any } = { name: 'LendingLibrary' };
  function draw() {
    life.update({ actor, allowed, mode, source: JSON.stringify(blocks) });
    selectStoreActor(actor);
    const Screen = screens[route.name];
    root.render(Screen ? createElement(Screen, { route, navigation }) : null);
  }
  const rows = (kind: string) => [...native.values()].filter(n => n.kind === kind).map(n => n.props);
  const button = (label: string) => rows('Pressable').find(p => (p.accessibilityLabel ?? textOf(p.children)) === label ||
    (!p.accessibilityLabel && textOf(p.children).startsWith(label)));
  const field = (label: string) => rows('TextInput').find(p => p.accessibilityLabel === label);
  const copy = () => rows('Text').map(p => textOf(p.children)).join('\n');
  async function press(label: string) {
    const target = button(label);
    assert.ok(target, 'Missing control ' + label + '\n' + copy());
    assert.equal(!!target.disabled, false, 'Disabled control ' + label);
    await act(async () => { target.onPress(); });
  }
  async function input(label: string, value: string) {
    const target = field(label);
    assert.ok(target, 'Missing input ' + label);
    await act(async () => { target.onChangeText(value); });
  }
  function go(name: string, params?: unknown) { return act(async () => { route = { name, params }; draw(); }); }
  async function follow(name: string) {
    const destination = nav.at(-1);
    assert.equal(destination?.name, name);
    await go(name, destination?.params);
  }
  async function as(id: string, selectedMode = mode) {
    await act(async () => { actor = id; mode = selectedMode; draw(); });
  }
  async function clock(value: string, announce = true) {
    await act(async () => { now = value; if (announce) { decisionDay = deviceInstant().day; draw(); } });
  }
  async function deviceClock(value: string) {
    await act(async () => { deviceNow = value; decisionDay = deviceInstant().day; draw(); });
  }
  function refresh() {
    const control = rows('ScrollView').find(p => p.refreshControl)?.refreshControl;
    assert.ok(control, 'Missing pull-to-refresh');
    return act(async () => { control.props.onRefresh(); });
  }
  return { api, baseApi, nav, calls, pageCalls, copy, button, field, press, input, go, follow, as, clock, deviceClock, connectDatedLive, refresh, write, hub,
    datetime: () => decisionDay,
    focus: (value: boolean) => act(async () => { focused = value; focusListeners.forEach(fn => fn()); }),
    app: (state: string) => act(async () => { AppState.currentState = state; appListeners.forEach(fn => fn(state)); }),
    access: (value: boolean) => act(async () => { allowed = value; draw(); }),
    block: (next: Block[]) => act(async () => { blocks = next; draw(); }),
    clean: async () => {
      await act(async () => { root.unmount(); });
      await new Promise(resolve => setImmediate(resolve));
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else Reflect.deleteProperty(globalThis, 'window');
      if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct); else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    },
  };
}
type Fixture = ReturnType<typeof mounted>;
function screenTest(name: string, scenario: (h: Fixture) => Promise<void>) {
  test(name, async () => {
    const h = mounted();
    try { await scenario(h); } finally { await h.clean(); }
  });
}

async function chooseDates(h: Fixture, first = '10122026', last = '12122026') {
  await h.go('LendingLibrary');
  await h.press('Choose dates');
  await h.follow('LendingDates');
  assert.equal(h.field('Planned pickup')?.value, '');
  assert.equal(h.field('Return by')?.value, '');
  assert.equal(h.field('Planned pickup')?.keyboardType, 'number-pad');
  await act(async () => { h.field('Planned pickup').onFocus({}); });
  const focusStyle = Object.assign({}, ...h.field('Planned pickup').style.flat().filter(Boolean));
  assert.equal(focusStyle.borderColor, colors.redText);
  await act(async () => { h.field('Planned pickup').onBlur({}); });
  await h.input('Planned pickup', first);
  await h.input('Return by', last);
  await h.press('Find gear');
}
async function request(h: Fixture, window = dates) {
  const created = await h.write(borrower, {
    operation: 'request_dates', itemId, input: { ...window, expectedDay: h.datetime(), expectedItemRevision: h.hub.store.getItem(itemId)?.revision ?? 1 },
  });
  assert.ok(created.reservationId);
  return created.reservationId;
}
async function acted(h: Fixture, who: string, id: string, operation: LendingDraftCommand['operation'], revision: number, input: Record<string, unknown> = {}) {
  return h.write(who, { operation, loanId: id, expectedRevision: revision, input });
}
async function confirm(h: Fixture, label: string, second: string) {
  const before = h.calls.length;
  await h.press(label);
  assert.equal(h.calls.length, before);
  await h.press(second);
  assert.equal(h.calls.length, before + 1);
}

async function ordinaryCollection(h: Fixture, acknowledged = false) {
  const loan = await h.write(earlier, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-06', expectedItemRevision: 1 } });
  assert.ok(loan.loanId);
  await acted(h, owner, loan.loanId, 'accept', 1);
  if (acknowledged) await acted(h, earlier, loan.loanId, 'acknowledge', 2);
  return loan.loanId;
}

for (const role of ['borrower', 'owner'] as const) {
  screenTest('late ordinary collection gives the ' + role + ' private cancellation and fresh-request guidance', async h => {
    const id = await ordinaryCollection(h, role === 'owner');
    const later = await request(h);
    await acted(h, owner, later, 'accept_dates', 1, { expectedDay: h.datetime() });
    await h.clock('2026-12-07T01:00:00Z');
    await h.as(role === 'owner' ? owner : earlier);
    await h.go('LendingLoan', { id });
    assert.deepEqual(h.hub.store.getLoan(id)?.actions, ['cancel']);
    assert.match(h.copy(), /collection can’t go ahead/i);
    assert.match(h.copy(), role === 'owner' ? /cancel[\s\S]*borrower can make a fresh request/i : /cancel[\s\S]*make a fresh request/i);
    assert.doesNotMatch(h.copy(), /then choose Agree to collect|Only mark Handed over|Spanner|10\/12\/2026|12\/12\/2026|another borrower|later collection|other reservation/i);
    assert.equal(h.button('Agree to collect'), undefined);
    assert.equal(h.button('Handed over'), undefined);
    await confirm(h, 'Cancel collection', 'Yes, cancel collection');
    assert.equal(h.hub.store.getLoan(id)?.state, 'cancelled');
  });
}

screenTest('late ordinary collection without a competing hold allows agreement and physical handover', async h => {
  const id = await ordinaryCollection(h);
  await h.clock('2026-12-07T01:00:00Z');
  await h.as(earlier);
  await h.go('LendingLoan', { id });
  assert.match(h.copy(), /then choose Agree to collect/);
  await confirm(h, 'Agree to collect', 'Agree to collect');
  await h.as(owner);
  assert.match(h.copy(), /Only mark Handed over when the borrower physically receives the item/);
  await confirm(h, 'Handed over', 'Handed over');
  assert.equal(h.hub.store.getLoan(id)?.state, 'out');
});

const dateDiscrepancy = /phone and the reservation service show different Melbourne dates/i;

screenTest('a phone ahead of pickup keeps the authenticated request and can withdraw it without a decision day', async h => {
  const id = await request(h);
  await h.as(borrower, 'live');
  h.connectDatedLive();
  await h.clock('2026-12-09T12:59:30Z');
  await h.deviceClock('2026-12-09T13:00:30Z');
  await h.go('LendingReservation', { id });
  const record = await h.api.getReservation(id);
  assert.ok(record?.kind === 'reservation' && record.timing === 'upcoming' && record.role === 'borrower');
  assert.match(h.copy(), /10\/12\/2026[\s\S]*12\/12\/2026/);
  assert.match(h.copy(), dateDiscrepancy);
  await h.press('Refresh reservation');
  assert.match(h.copy(), dateDiscrepancy);
  await confirm(h, 'Withdraw request', 'Yes, withdraw request');
  assert.deepEqual(h.calls, [{ operation: 'withdraw_dates', loanId: id, expectedRevision: record.revision, input: {} }]);
  const closed = await h.api.getReservation(id);
  assert.ok(closed?.kind === 'reservation' && closed.state === 'withdrawn');
});

screenTest('a phone behind pickup withholds the authenticated pickup impediment until the dates agree', async h => {
  const prior = await ordinaryCollection(h, true);
  const id = await request(h);
  await acted(h, owner, id, 'accept_dates', 1, { expectedDay: h.datetime(), conditionNote: condition });
  await acted(h, borrower, id, 'agree_dates', 2, { expectedDay: h.datetime() });
  await h.as(owner, 'live');
  h.connectDatedLive();
  await h.deviceClock('2026-12-09T12:59:30Z');
  await h.clock('2026-12-09T13:00:30Z');
  await h.go('LendingReservation', { id });
  const record = await h.api.getReservation(id);
  assert.ok(record?.kind === 'reservation' && record.timing === 'pickup_day' && record.pickupBlocked);
  assert.match(h.copy(), dateDiscrepancy);
  assert.ok(h.copy().includes(condition));
  assert.doesNotMatch(h.copy(), blockedCopy);
  assert.equal(h.button('Handed over'), undefined);
  assert.equal(h.button('Cancel collection')?.disabled, false);
  await h.deviceClock('2026-12-09T13:00:30Z');
  assert.doesNotMatch(h.copy(), dateDiscrepancy);
  assert.match(h.copy(), blockedCopy);
  await acted(h, owner, prior, 'cancel', 3);
  await h.refresh();
  await confirm(h, 'Handed over', 'Confirm handover');
  assert.deepEqual(h.calls, [{ operation: 'handover_dates', loanId: id, expectedRevision: record.revision, input: { expectedDay: dates.pickupOn } }]);
  assert.equal((await h.api.getReservation(id))?.kind, 'loan');
});

for (const phoneAhead of [true, false]) {
  screenTest('a phone ' + (phoneAhead ? 'ahead of' : 'behind') + ' the return cutoff retains closure and waits for a coherent review', async h => {
    const id = await request(h);
    await acted(h, owner, id, 'accept_dates', 1, { expectedDay: h.datetime() });
    await acted(h, borrower, id, 'agree_dates', 2, { expectedDay: h.datetime() });
    await h.as(owner, 'live');
    h.connectDatedLive();
    const before = '2026-12-12T12:59:30Z', after = '2026-12-12T13:00:30Z';
    await h.clock(phoneAhead ? before : after);
    await h.deviceClock(phoneAhead ? after : before);
    await h.go('LendingReservation', { id });
    const record = await h.api.getReservation(id);
    assert.ok(record?.kind === 'reservation' && record.actions.includes('handover_dates') === phoneAhead);
    assert.match(h.copy(), dateDiscrepancy);
    assert.doesNotMatch(h.copy(), /collection window ended|you can still collect|owner needs to check the item/i);
    assert.equal(h.button('Handed over'), undefined);
    assert.equal(h.button('Cancel collection')?.disabled, false);
    // Advance the lagging clock past midnight and read the same record again.
    if (phoneAhead) {
      await h.clock(after, false);
      await h.press('Refresh reservation');
    } else {
      await h.deviceClock(after);
    }
    assert.doesNotMatch(h.copy(), dateDiscrepancy);
    assert.match(h.copy(), /Collection window ended/);
    assert.equal(h.button('Handed over'), undefined);
    assert.equal(h.button('Cancel collection')?.disabled, false);
  });
}

screenTest('choose dates opens occupied gear for a later exact window and submits both reviewed dates', async h => {
  const existing = await h.write(earlier, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-08', expectedItemRevision: 1 } });
  await acted(h, owner, existing.loanId!, 'accept', 1);
  await chooseDates(h);
  const offer = h.hub.store.getItem(itemId)!;
  assert.equal(offer.available, false);
  await h.press(offer.title);
  await h.follow('LendingItem');
  assert.deepEqual(h.nav.at(-1)?.params, { id: itemId, dates });
  assert.deepEqual(h.pageCalls.at(-1), { itemId, ...dates, limit: 1 });
  assert.match(h.copy(), /Planned pickup[\s\S]*10\/12\/2026/);
  assert.match(h.copy(), /Return by[\s\S]*12\/12\/2026/);
  assert.equal(h.button('Request these dates')?.disabled, true);
  await h.press('I understand');
  await h.press('Request these dates');
  assert.deepEqual(h.calls, [{ operation: 'request_dates', itemId, input: { ...dates, expectedItemRevision: 1, expectedDay: '2026-12-04' } }]);
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  assert.match(h.copy(), /owner.*accept/i);
});

screenTest('a date review rejects mismatched revisions, hides previous private text, and supports error retry and no results', async h => {
  const offer = async () => {
    const item = await h.baseApi.getItem(itemId);
    return item && { ...item, description: 'Private terms for this offer' };
  };
  h.api.getItem = offer;
  await h.go('LendingItem', { id: itemId, dates });
  assert.match(h.copy(), /Private terms for this offer/);
  await h.press('I understand');
  h.api.listDateItems = async q => {
    const page = await h.baseApi.listDateItems(q);
    return { ...page, items: page.items.map(item => ({ ...item, revision: item.revision + 1 })) };
  };
  await h.refresh();
  assert.doesNotMatch(h.copy(), /Private terms for this offer/);
  assert.equal(h.button('I understand'), undefined);
  h.api.listDateItems = async () => { throw Error('synthetic network failure'); };
  await h.press('Try again');
  assert.match(h.copy(), /Try again/);
  assert.doesNotMatch(h.copy(), /Private terms for this offer/);
  h.api.listDateItems = h.baseApi.listDateItems;
  await h.press('Try again');
  assert.equal(h.button('Request these dates')?.disabled, true);
  h.api.getItem = async () => null;
  await h.refresh();
  assert.doesNotMatch(h.copy(), /Private terms for this offer|I understand/);
  h.api.getItem = h.baseApi.getItem;

  await chooseDates(h);
  h.api.listDateItems = async () => ({ items: [], nextCursor: null });
  await h.refresh();
  assert.match(h.copy(), /No gear available for those dates/);
});

screenTest('exact-window A responses cannot restore terms after navigating to B on the same item', async h => {
  const oldItem = deferred<Awaited<ReturnType<LendingLive['getItem']>>>();
  const oldHit = deferred<Awaited<ReturnType<LendingLive['listDateItems']>>>();
  const liveItem = await h.baseApi.getItem(itemId);
  assert.ok(liveItem);
  const pageA = await h.baseApi.listDateItems({ itemId, ...dates, limit: 1 });
  let reads = 0;
  h.api.getItem = id => ++reads === 1 ? oldItem.promise : h.baseApi.getItem(id);
  h.api.listDateItems = q => q.pickupOn === dates.pickupOn ? oldHit.promise : h.baseApi.listDateItems(q);
  await h.go('LendingItem', { id: itemId, dates });
  assert.equal(h.button('I understand'), undefined);
  await h.go('LendingItem', { id: itemId, dates: laterDates });
  assert.match(h.copy(), /15\/12\/2026/);
  await h.press('I understand');
  await act(() => {
    oldHit.resolve(pageA);
    oldItem.resolve({ ...liveItem, description: 'Stale A offer' });
  });
  assert.doesNotMatch(h.copy(), /Stale A offer|10\/12\/2026/);
  await h.press('Request these dates');
  assert.deepEqual(h.calls[0].input, { ...laterDates, expectedDay: '2026-12-04', expectedItemRevision: 1 });
});

screenTest('denied or unfocused dated sources cannot finish a pending read', async h => {
  const detail = deferred<Awaited<ReturnType<LendingLive['getItem']>>>();
  const liveItem = await h.baseApi.getItem(itemId);
  assert.ok(liveItem);
  h.api.getItem = () => detail.promise;
  await h.go('LendingItem', { id: itemId, dates });
  await h.access(false);
  await act(() => detail.resolve({ ...liveItem, description: 'Previous actor secret' }));
  assert.doesNotMatch(h.copy(), /Previous actor secret/);
  assert.equal(h.button('I understand'), undefined);
  h.api.getItem = h.baseApi.getItem;
  await h.as(earlier, 'live');
  await h.access(true);
  assert.doesNotMatch(h.copy(), /10\/12\/2026|12\/12\/2026|I understand/);
  await h.press('Choose new dates');
  await h.follow('LendingDates');
  assert.equal(h.field('Planned pickup')?.value, '');
  await h.go('LendingItem', { id: itemId, dates: laterDates });
  await h.press('I understand');
  await h.focus(false);
  assert.equal(h.button('I understand'), undefined);
  await h.focus(true);
  assert.equal(h.button('Request these dates')?.disabled, true);
});

screenTest('same mounted search resets dates and paging across mode, actor and input changes', async h => {
  await chooseDates(h);
  h.api.listDateItems = async q => ({ ...await h.baseApi.listDateItems(q), nextCursor: q.cursor ? null : 'next' });
  await h.refresh();
  await h.press('Next page');
  assert.equal(h.pageCalls.at(-1)?.cursor, 'next');
  await h.input('Return by', '13122026');
  assert.equal(h.button('Next page'), undefined);
  await h.press('Find gear');
  assert.equal(h.pageCalls.at(-1)?.cursor, null);
  assert.equal(h.pageCalls.at(-1)?.dueOn, '2026-12-13');
  await h.as(borrower, 'live');
  assert.equal(h.field('Planned pickup')?.value, '');
  await h.input('Planned pickup', '17122026');
  await h.as(earlier, 'live');
  assert.equal(h.field('Planned pickup')?.value, '');
});

screenTest('midnight cutoff refuses a stale review and a fresh day requires new unsent consent', async h => {
  await h.go('LendingItem', { id: itemId, dates });
  await h.press('I understand');
  const staleTap = h.button('Request these dates')!.onPress;
  await h.clock('2026-12-04T13:00:00.100Z', false);
  await act(() => { staleTap(); });
  assert.deepEqual(h.calls, []);
  await h.clock('2026-12-04T13:00:00.100Z');
  assert.match(h.copy(), /10\/12\/2026[\s\S]*12\/12\/2026/);
  assert.equal(h.button('Request these dates')?.disabled, true);
  await h.press('I understand');
  await h.clock('2026-12-09T13:00:00.100Z');
  assert.equal(h.button('Request these dates'), undefined);
  assert.doesNotMatch(h.copy(), /I understand/);
});

screenTest('paused late hold asks for exact agreement before disclosing only its own blocker to both participants', async h => {
  const old = await h.write(earlier, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-08', expectedItemRevision: 1 } });
  await acted(h, owner, old.loanId!, 'accept', 1, { conditionNote: 'Earlier private condition' });
  await acted(h, earlier, old.loanId!, 'acknowledge', 2);
  await acted(h, owner, old.loanId!, 'handover', 3);
  const id = await request(h);
  await acted(h, owner, id, 'accept_dates', 1, { expectedDay: '2026-12-04', conditionNote: condition });
  await h.write(owner, { operation: 'set_item_state', itemId, expectedRevision: 1, input: { state: 'paused' } });
  await h.clock('2026-12-10T13:00:00.001Z');
  await h.as(owner);
  await h.go('LendingReservation', { id });
  assert.match(h.copy(), /borrower.*agree[\s\S]*12\/12\/2026/i);
  assert.doesNotMatch(h.copy(), blockedCopy);
  assert.equal(h.button('Handed over'), undefined);

  await h.as(borrower);
  assert.match(h.copy(), new RegExp(condition.replaceAll('.', '\\.')));
  assert.match(h.copy(), /Planned pickup[\s\S]*10\/12\/2026/);
  await confirm(h, 'Agree to collect', 'Confirm agreement');
  assert.deepEqual(h.calls.at(-1), { operation: 'agree_dates', loanId: id, expectedRevision: 2, input: { expectedDay: '2026-12-11' } });
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  for (const id of [borrower, owner]) {
    await h.as(id);
    assert.match(h.copy(), blockedCopy);
    assert.doesNotMatch(h.copy(), /Earlier private condition|08\/12\/2026|Chook/);
    assert.equal(h.button('Handed over'), undefined);
  }

  await h.block([{ blockerId: owner, blockedId: borrower }]);
  assert.doesNotMatch(h.copy(), blockedCopy);
  await h.as(borrower);
  assert.doesNotMatch(h.copy(), blockedCopy);
  assert.equal(h.button('Cancel collection')?.disabled, false);
  await h.block([]);
  await h.as(owner);
  await h.go('LendingLoan', { id: old.loanId });
  await confirm(h, 'Confirm received back', 'Confirm received back');
  assert.equal(h.calls.at(-1)?.operation, 'confirm_return');
  await h.press('Open saved record');
  await h.follow('LendingLoan');

  await h.go('LendingReservation', { id });
  assert.match(h.copy(), /Planned pickup has passed\. You can still collect by 12\/12\/2026/);
  assert.doesNotMatch(h.copy(), blockedCopy);
  assert.equal(h.button('Handed over')?.disabled, false);
  await h.refresh();
  const read = await h.baseApi.getReservation(id);
  assert.equal(read?.kind, 'reservation');
  assert.equal(read?.kind === 'reservation' && read.revision, 3);
  assert.equal(read?.kind === 'reservation' && read.id, id);
  await h.as(borrower);
  assert.match(h.copy(), /Planned pickup has passed\. You can still collect by 12\/12\/2026/);
  assert.doesNotMatch(h.copy(), blockedCopy);
  await h.as(owner);
  await h.press('Handed over');
  assert.match(h.copy(), /physically giving/);
  await h.clock('2026-12-11T13:00:00.001Z');
  assert.equal(h.button('Confirm handover'), undefined);
  assert.match(h.copy(), /10\/12\/2026[\s\S]*12\/12\/2026/);
  assert.equal(h.button('Handed over')?.disabled, false);
  await h.press('Handed over');
  const armed = h.button('Confirm handover')!.onPress;
  await h.app('background');
  assert.equal(h.button('Confirm handover'), undefined);
  await h.app('active');
  assert.equal(h.button('Confirm handover'), undefined);
  const beforeStaleTap = h.calls.length;
  await act(async () => { armed(); });
  assert.equal(h.calls.length, beforeStaleTap);
  await h.press('Handed over');
  await h.as(borrower);
  assert.equal(h.button('Confirm handover'), undefined);
  await h.as(owner);
  await confirm(h, 'Handed over', 'Confirm handover');
  assert.deepEqual(h.calls.at(-1), { operation: 'handover_dates', loanId: id, expectedRevision: 3, input: { expectedDay: '2026-12-12' } });
  const count = h.calls.length;
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  await h.press('Open loan record');
  await h.follow('LendingLoan');
  assert.equal(h.nav.at(-1)?.params.id, id);
  assert.equal(h.calls.length, count);
  assert.match(h.copy(), /Planned pickup[\s\S]*10\/12\/2026[\s\S]*Handed over[\s\S]*12\/12\/2026/);

  await h.as(borrower);
  h.api.getReservation = async () => { throw Error('companion unavailable'); };
  await h.refresh();
  assert.doesNotMatch(h.copy(), /10\/12\/2026|companion unavailable/);
  await confirm(h, 'I’ve returned it', 'I’ve returned it');
  assert.equal(h.calls.at(-1)?.operation, 'claim_return');
  await h.press('Open saved record');
  await h.follow('LendingLoan');
  await h.as(owner);
  await confirm(h, 'Confirm received back', 'Confirm received back');
  await h.press('Open saved record');
  await h.follow('LendingLoan');
  await h.go('LendingItem', { id: itemId });
  assert.match(h.copy(), /Paused/);
  await h.press('List as available');
  assert.equal(h.calls.at(-1)?.operation, 'set_item_state');
});

screenTest('one-day request can be approved on the day and closes the next day without occupancy text', async h => {
  const id = await request(h, laterDates);
  await h.as(owner);
  await h.clock('2026-12-15T01:00:00.000Z');
  await h.go('LendingReservation', { id });
  assert.doesNotMatch(h.copy(), blockedCopy);
  await h.input('Condition before collection (optional)', condition);
  await confirm(h, 'Accept request', 'Accept these dates');
  assert.deepEqual(h.calls.at(-1), { operation: 'accept_dates', loanId: id, expectedRevision: 1,
    input: { expectedDay: '2026-12-15', conditionNote: condition } });
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  await h.clock('2026-12-15T13:00:00.001Z');
  assert.match(h.copy(), /Collection window ended/);
  assert.doesNotMatch(h.copy(), blockedCopy);
  assert.equal(h.button('Handed over'), undefined);
  await confirm(h, 'Cancel collection', 'Yes, cancel collection');
  assert.equal(h.calls.at(-1)?.operation, 'cancel_dates');
});

screenTest('withdraw and cancel use two taps and the replacement starts with fresh terms and agreement', async h => {
  const first = await request(h);
  await h.go('LendingReservation', { id: first });
  await confirm(h, 'Withdraw request', 'Yes, withdraw request');
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  await h.press('Choose new dates');
  await h.follow('LendingDates');
  assert.equal(h.field('Planned pickup')?.value, '');
  const second = await request(h);
  assert.notEqual(second, first);
  await acted(h, owner, second, 'accept_dates', 1, { expectedDay: h.datetime(), conditionNote: condition });
  await h.go('LendingReservation', { id: second });
  await confirm(h, 'Cancel collection', 'Yes, cancel collection');
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  const third = await request(h);
  await acted(h, owner, third, 'accept_dates', 1, { expectedDay: h.datetime(), conditionNote: 'Fresh condition' });
  await h.go('LendingReservation', { id: third });
  assert.doesNotMatch(h.copy(), /green strap/);
  assert.match(h.copy(), /Fresh condition/);
  assert.equal(h.button('Agree to collect')?.disabled, false);
});

screenTest('a lost negative reply recovers with neutral closure and an inaccessible resolver stays neutral', async h => {
  const id = await request(h);
  await h.as(owner);
  await h.go('LendingReservation', { id });
  await acted(h, owner, id, 'accept_dates', 1, { expectedDay: h.datetime() });
  const keys: string[] = [];
  h.api.execute = async (command, guard) => {
    keys.push(command.requestId);
    if (keys.length > 1) return h.baseApi.execute(command, guard);
    await assert.rejects(h.baseApi.execute(command, guard), LendingDateFinalRefusal);
    throw Error('reply lost');
  };
  await confirm(h, 'Accept request', 'Accept these dates');
  await h.press('Check this action');
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.match(h.copy(), /This action is closed\. Refresh your records to see what is available\./);
  assert.doesNotMatch(h.copy(), /No new record was created/);
  await h.press('Back to date reservations');
  await h.follow('MyLendingReservations');
  await h.go('LendingReservation', { id: 'inaccessible' });
  assert.match(h.copy(), /unavailable/i);
  assert.equal(h.button('Open loan record'), undefined);
});

screenTest('an earlier saved acceptance resolves to the current collected loan exactly once', async h => {
  const id = await request(h);
  await h.clock('2026-12-10T01:00:00.000Z');
  await h.as(owner);
  await h.go('LendingReservation', { id });
  await confirm(h, 'Accept request', 'Accept these dates');
  await acted(h, borrower, id, 'agree_dates', 2, { expectedDay: h.datetime() });
  await acted(h, owner, id, 'handover_dates', 3, { expectedDay: h.datetime() });
  await h.press('Open saved record');
  await h.follow('LendingReservation');
  const seeLoan = h.button('Open loan record')!;
  assert.ok(seeLoan);
  const opens = h.nav.length;
  await act(async () => { seeLoan.onPress(); seeLoan.onPress(); });
  assert.deepEqual(h.nav.slice(opens), [{ name: 'LendingLoan', params: { id } }]);
  assert.equal(h.calls.length, 1);
});

screenTest('a newer revision retires armed acceptance and keeps the condition draft inside its original record', async h => {
  const id = await request(h);
  await h.as(owner);
  await h.go('LendingReservation', { id });
  await h.input('Condition before collection (optional)', condition);
  await h.press('Accept request');
  const stale = h.button('Accept these dates')!.onPress;
  h.api.getReservation = async id => {
    const detail = await h.baseApi.getReservation(id);
    return detail?.kind === 'reservation' ? { ...detail, revision: detail.revision + 1 } : detail;
  };
  await h.refresh();
  assert.equal(h.button('Accept these dates'), undefined);
  assert.equal(h.field('Condition before collection (optional)')?.value, condition);
  assert.equal(h.button('Accept request')?.disabled, true);
  await act(async () => { stale(); });
  assert.deepEqual(h.calls, []);
  h.api.getReservation = async () => { throw Error('private read failed'); };
  await h.refresh();
  assert.equal(h.field('Condition before collection (optional)'), undefined);
  assert.doesNotMatch(h.copy(), /long green strap/);
  h.api.getReservation = h.baseApi.getReservation;
  await h.press('Try again');
  assert.equal(h.field('Condition before collection (optional)')?.value, condition);
  await h.as(borrower);
  assert.equal(h.field('Condition before collection (optional)'), undefined);
  assert.doesNotMatch(h.copy(), /long green strap/);
});

screenTest('a raced dated acceptance stays neutral after navigation and a fresh ordinary refusal keeps its useful copy', async h => {
  const id = await request(h);
  const ordinary = await h.write(borrower, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-10', expectedItemRevision: 1 } });
  await h.as(owner);
  await h.go('LendingReservation', { id });
  const prior = await h.write(earlier, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-10', expectedItemRevision: 1 } });
  await acted(h, owner, prior.loanId!, 'accept', 1);
  await confirm(h, 'Accept request', 'Accept these dates');
  const occupancyCopy = /already has an accepted or current loan|reserved within those dates|Collection can’t go ahead yet/;
  for (const destination of ['LendingReservation', 'MyLoans', 'LendingLibrary']) {
    if (destination !== 'LendingReservation') await h.go(destination);
    assert.doesNotMatch(h.copy(), occupancyCopy);
    assert.match(h.copy(), /Refresh and review the current record/);
  }

  await acted(h, owner, prior.loanId!, 'cancel', 2);
  await h.go('LendingLoan', { id: ordinary.loanId });
  const next = await h.write(earlier, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-10', expectedItemRevision: 1 } });
  await acted(h, owner, next.loanId!, 'accept', 1);
  await confirm(h, 'Accept request', 'Accept request');
  await h.go('MyLoans');
  assert.match(h.copy(), /already has an accepted or current loan/);
});

screenTest('an unsent owner condition needs explicit review before approval on the next Melbourne day', async h => {
  const id = await request(h);
  await h.as(owner);
  await h.go('LendingReservation', { id });
  const conditionLabel = 'Condition before collection (optional)';
  await h.input(conditionLabel, condition);
  await h.press('Accept request');
  const oldConfirm = h.button('Accept these dates')!.onPress;

  await h.clock('2026-12-04T13:00:00.100Z');
  assert.equal(h.button('Accept these dates'), undefined);
  assert.equal(h.field(conditionLabel)?.value, condition);
  assert.equal(h.button('Accept request')?.disabled, true);
  assert.match(h.copy(), /Melbourne date changed/);
  await act(async () => { oldConfirm(); });
  assert.deepEqual(h.calls, []);

  const edited = condition + ' Check the pegs too.';
  await h.input(conditionLabel, edited);
  assert.equal(h.button('Accept request')?.disabled, true);
  await h.press('Use this condition today');
  assert.equal(h.field(conditionLabel)?.value, edited);
  await confirm(h, 'Accept request', 'Accept these dates');
  assert.deepEqual(h.calls, [{ operation: 'accept_dates', loanId: id, expectedRevision: 1,
    input: { expectedDay: '2026-12-05', conditionNote: edited } }]);
});

screenTest('both date inputs announce day, month and four-digit year through their native hints', async h => {
  await h.go('LendingDates');
  for (const label of ['Planned pickup', 'Return by']) {
    const input = h.field(label);
    assert.equal(input?.accessibilityLabel, label);
    assert.match(input?.accessibilityHint ?? '', /day, month and four-digit year/i);
  }
});

screenTest('the date history reads its own scope and ordinary lists show only role-specific physical return cues', async h => {
  const id = await request(h);
  await acted(h, borrower, id, 'withdraw_dates', 1);
  await h.go('MyLoans');
  assert.doesNotMatch(h.copy(), /Withdrawn|Planned pickup/);
  await h.press('Date reservations');
  await h.follow('MyLendingReservations');
  assert.doesNotMatch(h.copy(), /Withdrawn/);
  await h.press('History');
  assert.match(h.copy(), /Withdrawn[\s\S]*10\/12\/2026/);
  assert.doesNotMatch(h.copy(), /Return due|Due back|waiting for receipt/);
  const old = await h.write(borrower, { operation: 'request_loan', itemId, input: { dueOn: '2026-12-05', expectedItemRevision: 1 } });
  await h.go('MyLoans');
  assert.doesNotMatch(h.copy(), /Return due tomorrow/);
  await acted(h, owner, old.loanId!, 'accept', 1);
  await acted(h, borrower, old.loanId!, 'acknowledge', 2);
  await acted(h, owner, old.loanId!, 'handover', 3);
  await h.refresh();
  assert.match(h.copy(), /Return due tomorrow/);
  await h.as(owner);
  assert.match(h.copy(), /Due back tomorrow/);
  await acted(h, borrower, old.loanId!, 'claim_return', 4);
  await h.refresh();
  assert.match(h.copy(), /confirm only when received/);
  await h.as(borrower);
  assert.match(h.copy(), /waiting for receipt/);
  await h.go('LendingLoan', { id: old.loanId });
  assert.match(h.copy(), /awaiting owner/);
});
