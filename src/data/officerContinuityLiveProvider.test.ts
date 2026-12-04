import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useContext, useId, useLayoutEffect } from 'react';
import { useClub, type ClubContextValue } from './clubContext';
import { createAppMode } from './appMode';
import { buildDemoData } from './demoData';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { LiveOfficerContinuityChanges } from './officerContinuityLiveChanges';
import type { BoardFile, ClubData, Position } from '../domain/types';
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

type Control = { children?: React.ReactNode; accessibilityRole?: string; accessibilityLabel?: string;
  onPress?: () => void; onChangeText?: (value: string) => void; selectable?: boolean };
const rendered = new Map<string, Control>();
function Host(props: Control) {
  const id = useId();
  useLayoutEffect(() => { rendered.set(id, props); return () => { rendered.delete(id); }; });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}
substitute('react-native', {
  Platform: { OS: 'web', select: (values: { web?: unknown; default?: unknown }) => values.web ?? values.default },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  View: Host, Text: Host, Pressable: Host, ScrollView: Host, TextInput: Host, RefreshControl: Host, ActivityIndicator: Host,
  Keyboard: { addListener: () => ({ remove() {} }) }, StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
});
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }) });
substitute('@expo/vector-icons', { Ionicons: () => null });
for (const name of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc']) substitute('../../assets/' + name + '.png', 1);

substitute('expo-crypto', { randomUUID });
const cryptoModule = 'data:text/javascript,' + encodeURIComponent(
  "import {createHash} from 'node:crypto'; export const CryptoDigestAlgorithm={SHA256:'sha'}; export const CryptoEncoding={BASE64:'b64'}; export async function digestStringAsync(_algo,value){return createHash('sha256').update(value).digest('base64')}",
);
registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'expo-crypto' && context.conditions.includes('import') ? { shortCircuit: true, url: cryptoModule } : next(specifier, context);
  },
});

const disk = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
const sessionStore = createGuardedAuthStorage(disk, 'synthetic-continuity');
const mode = createAppMode(disk, true);
const uid = (n: number) => '00000000-0000-4000-a000-' + String(n).padStart(12, '0');
const now = '2026-12-04T04:00:00.000Z';
const seed = buildDemoData(new Date(now));
const chapter = { ...seed.chapters[0], id: uid(2), name: 'West' };
const other = { ...seed.chapters[1], id: uid(3), name: 'North' };
const actor = { ...seed.members.find(member => member.id === 'm-torque')!, id: uid(1), chapterId: chapter.id };
const folder = { chapterId: chapter.id, role: 'secretary' } as const;
const position: Position = { ...folder, id: uid(4), memberId: actor.id, startedOn: '2026-01-01', endedOn: null };
const file: BoardFile = { ...folder, id: uid(5), name: 'Synthetic private paperwork.pdf', addedAt: now,
  path: 'synthetic/private.pdf', addedBy: actor.id, sizeBytes: 418 };
const baseline: ClubData = { ...seed, chapters: [chapter, other], members: [actor],
  positions: [position], boardFiles: [file], actionItems: [] };
const session = { user: { id: actor.id }, access_token: [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: actor.id, session_id: uid(6) })).toString('base64url'), 'c2ln',
].join('.') };
let accepted = baseline;
const providerReads: ClubData[] = [];
const handoffs: string[] = [];
const { createMaintenanceExportNativeTransport }: typeof import('./maintenanceExportNativeTransport') = req('./maintenanceExportNativeTransport');
const transport = createMaintenanceExportNativeTransport({
  assets: async () => ({ logoSrc: null, fontSrc: null }), available: async () => true,
  print: async () => '/generated.pdf', rename: async (_path, name) => '/cache/' + name,
  share: async uri => { handoffs.push(uri); }, remove() {},
});
substitute('./clubYearReportTransport', { createTitledReportTransport: () => transport });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'test-public' });
substitute('./liveData', { loadClub: async () => { providerReads.push(accepted); return { ...accepted }; } });
substitute('./supabase', { accountAuthStorage: () => sessionStore, friendlyError: (error: unknown) => error, supabase: () => ({
  auth: { getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
}) });
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => new Date(now) }, liveDataOn: () => true });
substitute('@react-native-async-storage/async-storage', disk);
substitute('./notificationsApi', { loadNotificationPrefs: async () => null });
for (const path of ['./reportPdfFile', './boardFilePick', './chat/media', './guestCharityApi', './pushDevice']) substitute(path, {});

const { LiveClubProvider }: typeof import('./LiveClubProvider') = req('./LiveClubProvider');
const { LendingHubProvider }: typeof import('./lending/LendingHub') = req('./lending/LendingHub');
const { LostPropertyHubProvider }: typeof import('./lostPropertyHub') = req('./lostPropertyHub');
const { OfficerContinuityScreen }: typeof import('../screens/officerContinuityScreen') = req('../screens/officerContinuityScreen');

const navigation = { isFocused: () => true, addListener: () => () => {} } as unknown as RootScreen<'OfficerContinuity'>['navigation'];
const route = { name: 'OfficerContinuity', key: 'synthetic-handover', params: folder } as const;
const counted = (rows: object[]) => new Response(JSON.stringify(rows), {
  headers: { 'content-type': 'application/json', 'content-range': rows.length ? '0-0/1' : '*/0' },
});
const flatten = (node: React.ReactNode): string => {
  if (typeof node === 'string') return node;
  return Array.isArray(node) ? node.map(flatten).join('') : '';
};
async function tick() {
  for (let n = 0; n < 5; n++) await new Promise(resolve => setImmediate(resolve));
}
async function mounted(showHandover = true) {
  let club!: ClubContextValue;
  let observer: React.ContextType<typeof LiveOfficerContinuityChanges> = null;
  let commits = 0;
  const priorFetch = globalThis.fetch;
  let checkedRequests = 0;
  accepted = baseline;
  handoffs.length = 0;
  providerReads.length = 0;
  globalThis.fetch = async (input, init) => {
    checkedRequests++;
    const target = new URL(String(input));
    assert.equal(target.origin, 'https://synthetic.invalid');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + session.access_token);
    const owner = accepted.members[0];
    switch (target.pathname) {
      case '/rest/v1/members':
        return target.searchParams.get('select') === 'id,chapter_id,approval,status'
          ? counted([{ id: owner.id, chapter_id: owner.chapterId, approval: owner.approval, status: owner.status }])
          : counted([{ id: owner.id, full_name: 'Synthetic officer', road_name: null }]);
      case '/rest/v1/chapters':
        return counted([{ id: chapter.id, name: chapter.name }]);
      case '/rest/v1/positions':
        return counted(accepted.positions.map(row => ({ id: row.id, member_id: row.memberId, chapter_id: row.chapterId,
          role: row.role, started_on: row.startedOn, ended_on: row.endedOn, acting_until: null, covers: null })));
      case '/rest/v1/board_files':
        return counted((accepted.boardFiles ?? []).map(row => ({ id: row.id, chapter_id: row.chapterId,
          role: row.role, name: row.name, added_at: row.addedAt })));
      case '/rest/v1/rpc/club_business':
        return new Response(JSON.stringify({ action_items: [] }), { headers: { 'content-type': 'application/json' } });
      default:
        assert.fail('Unexpected synthetic endpoint: ' + target.pathname);
    }
  };
  function Probe() {
    const value = useClub();
    const changes = useContext(LiveOfficerContinuityChanges);
    useLayoutEffect(() => { club = value; observer = changes; commits++; });
    return showHandover ? el(OfficerContinuityScreen, { navigation, route }) : null;
  }
  const root = createRoot(container() as unknown as Element);
  flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(LiveClubProvider, null, el(Probe))))));
  await tick();
  flushSync(() => {});
  const controls = () => [...rendered.values()];
  return {
    commits: () => commits,
    club: () => club,
    observe(listener: () => void) {
      assert.ok(observer);
      return observer.subscribe(listener);
    },
    checkedRequests: () => checkedRequests,
    text: () => controls().map(row => flatten(row.children)).join('\n'),
    button(label: string) {
      const button = controls().find(row => row.accessibilityRole === 'button' && Array.isArray(row.children) &&
        row.children.some((child: unknown) => React.isValidElement<{ children?: React.ReactNode }>(child) && flatten(child.props.children) === label));
      assert.ok(button?.onPress, 'Expected enabled button ' + label);
      return button.onPress;
    },
    reference() {
      const row = controls().find(row => row.selectable && /^[A-Za-z0-9_-]{43}$/.test(flatten(row.children)));
      assert.ok(row);
      return flatten(row.children);
    },
    enter(value: string) {
      const field = controls().find(row => row.accessibilityLabel === 'Full record reference');
      assert.ok(field?.onChangeText);
      flushSync(() => field.onChangeText!(value));
    },
    close() { flushSync(() => root.unmount()); globalThis.fetch = priorFetch; },
  };
}

async function inBatch(action: () => Promise<void>) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  try { await React.act(action); }
  finally { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false }); }
}

for (const change of ['role', 'chapter'] as const) {
  const changedSnapshot = () => change === 'role' ? { ...baseline, positions: [] }
    : { ...baseline, members: [{ ...actor, chapterId: other.id }] };

  test('the actual live provider publishes both accepted ' + change + ' transitions before a React commit', async () => {
    const view = await mounted(false);
    try {
      const before = view.commits();
      const observations: number[] = [];
      const unsubscribe = view.observe(() => observations.push(view.commits()));
      try {
        await inBatch(async () => {
          const refresh = view.club().refresh;
          accepted = changedSnapshot();
          await refresh();
          accepted = baseline;
          await refresh();
          assert.deepEqual(observations, [before, before]);
          assert.equal(view.commits(), before);
        });
      } finally { unsubscribe(); }
    } finally { view.close(); }
  });

  test('the mounted handover retires its old printable action after a same-session ' + change + ' change and return', async () => {
    const view = await mounted();
    try {
      assert.equal(view.club().me?.id, actor.id);
      assert.match(view.text(), /Synthetic private paperwork/);
      flushSync(view.button('Preview printable index'));
      const obsolete = view.button('Print / save PDF');
      const refresh = view.club().refresh;
      const previousLoads = providerReads.length;
      await inBatch(async () => {
        accepted = changedSnapshot();
        await refresh();
        const changed = accepted;
        accepted = baseline;
        await refresh();
        assert.deepEqual(providerReads.slice(previousLoads), [changed, baseline]);

        obsolete();
      });
      await tick();
      assert.deepEqual(handoffs, [], 'the old control cannot use restored authority to print a former capture');
      assert.match(view.text(), /Synthetic private paperwork/);
      assert.doesNotMatch(view.text(), /Print \/ save PDF/);
    } finally { view.close(); }
  });
}

test('an accepted record removal invalidates a retained lookup while the previous live UI remains committed', async () => {
  const view = await mounted();
  try {
    const reference = view.reference();
    view.enter(reference);
    const obsolete = view.button('Find reference');
    const refresh = view.club().refresh;
    const before = view.commits();
    const invoked: { commit: number; oldUI: boolean }[] = [];
    const unsubscribe = view.observe(() => {
      invoked.push({ commit: view.commits(), oldUI: /Synthetic private paperwork/.test(view.text()) });
      obsolete();
    });
    try {
      await inBatch(async () => {
        accepted = { ...baseline, boardFiles: [] };
        await refresh();
        assert.equal(providerReads.at(-1), accepted);
      });
    } finally { unsubscribe(); }
    assert.deepEqual(invoked, [{ commit: before, oldUI: true }]);
    await tick();
    assert.match(view.text(), /No files recorded/);
    assert.doesNotMatch(view.text(), /Synthetic private paperwork|Matching record/);
    const requests = view.checkedRequests();
    view.enter(reference);
    flushSync(view.button('Find reference'));
    assert.match(view.text(), /can’t be matched in your current view/);
    assert.equal(view.checkedRequests(), requests, 'matching is local and never makes a request by reference');
  } finally { view.close(); }
});
