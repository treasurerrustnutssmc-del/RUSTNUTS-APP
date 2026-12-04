import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useLayoutEffect } from 'react';
import { ClubContext, useClub, type ClubContextValue } from './clubContext';
import { ChatContext, useChat, type ChatContextValue } from './chat/chatContext';
import { createLiveHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { AlbumExportLocalContent, createAlbumExportLocalContent } from './albumExportLocalContent';
import { buildDemoData } from './demoData';
import { createAppMode } from './appMode';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createUnavailableKnowledgeSource } from './knowledgeShelf/controller';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class { } };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win, location: new URL('https://synthetic.invalid/') });
function substitute(name: string, exports: unknown) {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}
const now = new Date('2026-12-04T02:00:00Z');
const memory = { getItem: async () => null, setItem: async () => { }, removeItem: async () => { } };
const mode = createAppMode(memory, true);
let live = false;
const storage = createGuardedAuthStorage(memory, 'synthetic-auth');
let activeSdk: unknown;
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now }, liveDataOn: () => live });
substitute('./supabase', { supabase: () => activeSdk, accountAuthStorage: () => storage, friendlyError: (error: unknown) => error });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local-only' });
substitute('expo-crypto', {
  randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_alg: string, value: string) => createHash('sha256').update(value).digest('hex'),
  digest: async (_alg: string, value: Uint8Array) => Uint8Array.from(createHash('sha256').update(value).digest()).buffer
});
let platform: 'web' | 'android' = 'web';
let appState: string | null = 'active';
type WebEvents = { isAvailable: boolean; addEventListener(name: string, receive: (value: string) => void): { remove(): void } };
let installedWebEvents: WebEvents | null = null;
const activityListeners = new Map<string, Set<(value: string) => void>>();
const emitActivity = (event: string, value = '') => {
  if (event === 'change') appState = value;
  for (const receive of activityListeners.get(event) ?? []) receive(value);
};
substitute('react-native', {
  Platform: { get OS() { return platform; }, select: (values: { web?: unknown; android?: unknown; default?: unknown }) => values[platform] ?? values.default },
  AppState: {
    get currentState() { return appState; }, addEventListener: (event: string, receive: (value: string) => void) => {
      if (platform === 'web' && installedWebEvents) return installedWebEvents.addEventListener(event, receive);
      if (platform === 'web' && !['change', 'memoryWarning'].includes(event)) throw Error('Unsupported web AppState event: ' + event);
      const group = activityListeners.get(event) ?? new Set();
      activityListeners.set(event, group);
      group.add(receive);
      return { remove: () => group.delete(receive) };
    }
  }
});
substitute('@react-native-async-storage/async-storage', memory);
substitute('./liveRideSource', { bindDemoLive() { } });
substitute('./chat/demoMedia', { DEMO_MEDIA: {} });
for (const path of ['./guestCharityApi', './chat/media', './clearChatNotifications', './pushDevice', './reportPdfFile', './boardFilePick', 'expo-file-system']) substitute(path, {});
const { DemoClubProvider } = req('./DemoClubProvider');
const { ChatProvider } = req('./chat/ChatProvider');
const { SocialProvider } = req('./social/SocialProvider');
const { LendingHubProvider } = req('./lending/LendingHub');
const { LostPropertyHubProvider } = req('./lostPropertyHub');
const demoAdapter: typeof import('./savedCollectionsDemo') = req('./savedCollectionsDemo');
type DemoStore = ReturnType<typeof demoAdapter.createSavedCollectionsDemo>;
type DemoBind = Parameters<DemoStore['bind']>[0];
let realStore: DemoStore;
const demoBindings = new Map<string, DemoBind>();
substitute('./savedCollectionsDemo', {
  ...demoAdapter, createSavedCollectionsDemo: (options: Parameters<typeof demoAdapter.createSavedCollectionsDemo>[0]) => {
    realStore = demoAdapter.createSavedCollectionsDemo(options);
    const store = realStore;
    return {
      ...store, bind: (input: DemoBind) => {
        demoBindings.set(input.ownerId, input);
        return store.bind(input);
      }
    };
  }
});
const feature: typeof import('./MemberBookmarksProvider') = req('./MemberBookmarksProvider');
const tick = () => new Promise<void>(r => setImmediate(r));
async function settle() {
  await tick();
  await tick();
  flushSync(() => { });
}

let beforeDemoLookup: (() => Promise<void>) | null = null;
function InterceptSource({ children }: { children: React.ReactNode }) {
  const real = useChat();
  const value = React.useMemo(() => ({
    ...real, lookupMessage: async (id: string) => {
      await beforeDemoLookup?.();
      return real.lookupMessage(id);
    }
  }), [real]);
  return el(ChatContext.Provider, { value }, children);
}
function mount(Club: React.ComponentType<{ children?: React.ReactNode }> = DemoClubProvider) {
  const root = createRoot(container());
  let club!: ClubContextValue, chat!: ChatContextValue, saved!: ReturnType<typeof feature.useMemberBookmarks>;
  function Probe() {
    const c = useClub(), ch = useChat(), s = feature.useMemberBookmarks();
    useLayoutEffect(() => {
      club = c;
      chat = ch;
      saved = s;
    });
    return null;
  }
  const render = () => flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null,
    el(Club, null, el(ChatProvider, null, el(SocialProvider, null, el(InterceptSource, { children: el(feature.MemberBookmarksProvider, { children: el(Probe) }) }))))))));
  render();
  return {
    get club() { return club; }, get chat() { return chat; }, get saved() { return saved; },
    readSaved: () => saved, signIn: (id: string) => flushSync(() => club.signInAs(id)), close: () => flushSync(() => root.unmount()), render
  };
}

test('actual demo source Save gives the ordinary row its own instance and starts it unfiled in the joined read', async () => {
  live = false;
  const h = mount();
  try {
    h.signIn('m-torque');
    await settle();
    const ref = { kind: 'route' as const, targetId: h.club.data.routes![0].id };
    assert.equal(await h.saved.set(ref, true), true);
    await settle();
    const row = h.saved.entries?.find(r => r.targetId === ref.targetId);
    assert.ok(row?.target);
    assert.match(row.instanceId ?? '', /^[0-9a-f-]{36}$/, 'ordinary Save must independently identify this incarnation');
    await h.saved.collections.refreshJoined();
    await settle();
    assert.deepEqual(h.saved.collections.joined.rows, [{ ...row, collectionIds: [] }]);
  } finally { h.close(); }
});

function newCollection(name: string) {
  const requestId = randomUUID();
  return { op: 'create' as const, requestId, collectionId: requestId, name };
}
function gate() {
  let release!: () => void, enter!: () => void;
  const wait = new Promise<void>(r => { release = r; }), hit = new Promise<void>(r => { enter = r; });
  return {
    hit, release, hold: async () => {
      enter();
      await wait;
    }
  };
}
test('member and Family own equal names independently, report a Saved message to a tombstone and unsave removes only its links', async () => {
  live = false;
  const h = mount(), first = newCollection('Sunday ride'), family = newCollection('Sunday ride');
  try {
    h.signIn('m-spanner');
    await settle();
    await h.saved.collections.apply(first);
    await settle();
    h.signIn('m-kerry');
    await settle();
    const ref = { kind: 'message' as const, targetId: h.chat.messages('family').find(m => m.authorId === 'm-spanner')!.id };
    assert.equal(await h.saved.set(ref, true), true);
    await h.saved.collections.apply(family);
    await h.saved.collections.refreshJoined();
    await settle();
    const row = h.saved.collections.joined.rows![0];
    await h.saved.collections.apply({
      op: 'setItem', requestId: randomUUID(), collectionId: family.collectionId,
      expectedRevision: 1, ref, present: true, instanceId: row.instanceId
    });
    await settle();
    assert.deepEqual(h.saved.collections.joined.rows![0].collectionIds, [family.collectionId]);
    await h.chat.report(ref.targetId, 'Test report');
    await settle();
    const hidden = h.saved.collections.joined.rows![0];
    assert.equal(hidden.target, null);
    assert.deepEqual(hidden.collectionIds, [family.collectionId]);
    assert.equal(await h.saved.message(ref.targetId), null);
    assert.equal(await h.saved.set(ref, false), true);
    await settle();
    assert.deepEqual(h.saved.collections.joined.rows, []);
    assert.deepEqual(h.saved.collections.index?.links, []);
    h.signIn('m-spanner');
    await settle();
    assert.deepEqual(h.saved.collections.index?.collections.map(c => c.id), [first.collectionId]);
    h.signIn('m-torque');
    await settle();
    await h.club.suspendAccess('m-spanner');
    await settle();
    h.signIn('m-spanner');
    await settle();
    assert.equal(h.readSaved().collections.index, null);
    h.signIn('m-torque');
    await settle();
    await h.club.restoreAccess('m-spanner');
    await settle();
    h.signIn('m-spanner');
    await settle();
    assert.deepEqual(h.saved.collections.index?.collections.map(c => c.id), [first.collectionId]);
  } finally { h.close(); }
});
for (const boundary of ['ABA', 'erasure'] as const) test('a demo source promise cannot save or navigate across ' + boundary, async () => {
  live = false;
  const h = mount(), delay = gate();
  try {
    h.signIn('m-spanner');
    await settle();
    const ref = { kind: 'message' as const, targetId: h.chat.messages('family')[0].id };
    const collection = newCollection('Only mine');
    await h.saved.collections.apply(collection);
    await settle();
    const old = h.saved, view = old.capture();
    beforeDemoLookup = delay.hold;
    const save = old.set(ref, true);
    await delay.hit;
    if (boundary === 'ABA') flushSync(() => {
      h.club.signInAs('m-kerry');
      h.club.signInAs('m-spanner');
    });
    else await h.club.deleteMyAccount();
    beforeDemoLookup = null;
    delay.release();
    assert.equal(await save, false);
    await settle();
    assert.equal(view(), false);
    assert.equal(h.saved.collections.confirmed, null);
    assert.equal(h.saved.collections.pending, null);
    if (boundary === 'ABA') {
      assert.deepEqual(h.saved.entries, []);
      assert.deepEqual(h.saved.collections.index?.collections.map(c => c.id), [collection.collectionId]);
    } else {
      assert.equal(h.club.me, null);
      assert.equal(h.saved.entries, null);
      assert.equal(h.saved.collections.index, null);
    }
  } finally {
    beforeDemoLookup = null;
    delay.release();
    h.close();
  }
});

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const actor = uid(1), peer = uid(2), chatId = uid(3), messageId = uid(4);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'content-range': '*/0' } });
type RemoteRead = (route: string, args: Record<string, unknown>, uri: URL) => Promise<Response | undefined>;
function mountLive() {
  live = true;
  const knowledgeShelfSource = createUnavailableKnowledgeSource();
  const prior = globalThis.fetch;
  const club = buildDemoData(now);
  const owners = [actor, peer].map((id, i) => ({ ...club.members.find(m => m.id === (i ? 'm-spanner' : 'm-torque'))!, id }));
  club.members.push(...owners);
  let owner: string | null = actor, sid = uid(20), sequence = 1;
  let sdkSid: string | undefined, concealed = false;
  const session = () => owner ? {
    user: { id: owner }, access_token: [
      Buffer.from('{"alg":"HS256"}').toString('base64url'),
      Buffer.from(JSON.stringify({ sub: owner, session_id: sdkSid ?? sid, seq: sequence })).toString('base64url'), 'eA'].join('.')
  } : null;
  let sdkError: unknown = null;
  let getWait: (() => Promise<void>) | undefined, selectHook: (() => void) | undefined;
  let remoteRead: RemoteRead | undefined;
  let sdkRows: unknown[] = [], reported = false, blocked = false;
  const ordinaryQueries: string[] = [];
  const lifetime = createLiveHomeSafeLifetime(storage.sessionIdentity), disconnect = lifetime.connectSessionIdentity();
  const publish = () => {
    storage.observeAuthSession(session());
    lifetime.publishDirectory(club.members, owner);
    lifetime.session(owner);
  };
  publish();
  const album = createAlbumExportLocalContent(club);
  const target = { title: 'Family', excerpt: 'Current', archived: false, conversation_id: chatId };
  const source = {
    id: messageId, conversation_id: chatId, author_id: peer, body: 'Current', created_at: now.toISOString(),
    removed_at: null, reply_to_id: null, message_reactions: [], message_media: []
  };
  let instance = uid(5);
  const index = () => ({ collections: [{ id: uid(6), name: 'Sunday', revision: 1 }], refs: [{ kind: 'message', targetId: messageId, instanceId: instance }], links: [] });
  const list = () => [{ kind: 'message', target_id: messageId, instance_id: instance, saved_at: now.toISOString(), target }];
  const calls: { route: string; bearer: string; args: Record<string, unknown>; uri: URL }[] = [];
  globalThis.fetch = async (input, init) => {
    const uri = new URL(String(input)), route = uri.pathname.split('/').at(-1)!;
    const args: Record<string, unknown> = init?.body ? JSON.parse(String(init.body)) : {};
    const bearer = new Headers(init?.headers).get('Authorization')!;
    calls.push({ route, bearer, args, uri });
    const custom = await remoteRead?.(route, args, uri);
    if (custom) return custom;
    switch (route) {
      case 'member_bookmarks': return json(list());
      case 'member_saved_collections': return json(index());
      case 'member_bookmark_target': return json(target);
      case 'messages': return json(source);
      case 'club_history': return json([]);
      case 'set_member_bookmark': return json(null);
      case 'apply_saved_collection': {
        const c = args.p_command as ReturnType<typeof newCollection>;
        return json({ requestId: c.requestId, collectionId: c.collectionId, outcome: 'applied' });
      }
      default: return json([]);
    }
  };
  activeSdk = {
    auth: {
      getSession: async () => {
        const captured = session();
        await getWait?.();
        return { data: { session: sdkError ? null : captured }, error: sdkError };
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { } } } })
    },
    rpc: async (name: string) => {
      if (name === 'report_message') reported = true;
      if (name === 'set_block') blocked = true;
      return { data: name === 'my_open_reports' && reported ? [{ kind: 'message', target_id: messageId }] : [], error: null };
    },
    from: (table: string) => {
      ordinaryQueries.push(table);
      const q = new Proxy({ then: (r: (v: unknown) => unknown) => Promise.resolve({ data: table === 'member_blocks' && blocked ? [{ blocker_id: actor, blocked_id: peer }] : sdkRows, error: null, count: 0 }).then(r) }, {
        get: (t, k) => k === 'maybeSingle' ? () => Promise.resolve({ data: sdkRows[0] ?? null, error: null }) : k in t ? Reflect.get(t, k) : () => q
      });
      return q;
    }, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() { },
  };
  // The pre-existing transport constructs Headers for every real SDK dispatch. A one-shot hook
  // inside assertBearer changes identity after token selection, before the underlying fetch.
  const assertBearer = storage.assertBearer;
  storage.assertBearer = headers => {
    assertBearer(headers);
    selectHook?.();
  };
  function Club({ children }: { children?: React.ReactNode }) {
    const me = concealed ? null : owners.find(o => o.id === owner) ?? null;
    return el(ClubContext.Provider, { value: { me, data: club, isDemo: false, today: '2026-12-04', knowledgeShelfSource } as ClubContextValue },
      el(LiveHomeSafeLifetime.Provider, { value: lifetime }, el(AlbumExportLocalContent.Provider, { value: album.capture }, children)));
  }
  const h = mount(Club);
  return {
    h, source, index, list, calls, ordinaryQueries,
    setRemote: (cb?: RemoteRead) => { remoteRead = cb; }, setWait: (cb?: () => Promise<void>) => { getWait = cb; },
    beforeFetch: (cb?: () => void) => { selectHook = cb; }, bearer: () => 'Bearer ' + session()!.access_token,
    failSessionLookup: (error: unknown) => { sdkError = error; },
    eraseCurrent: () => lifetime.erase(actor),
    dropDirectory: () => lifetime.publishDirectory([], owner),
    hideProjection: () => { concealed = true; h.render(); },
    hideMember: () => {
      concealed = true;
      lifetime.publishDirectory([], owner);
      h.render();
    },
    suspendDirectory: () => lifetime.publishDirectory(club.members.map(m => m.id === owner ? { ...m, approval: 'suspended' } : m), owner),
    drift: () => { sdkSid = randomUUID(); }, suspend: () => {
      owners[0].approval = 'suspended';
      publish();
      h.render();
    },
    rotate: () => {
      sequence++;
      publish();
    }, replace: () => { instance = randomUUID(); }, setOrdinary: (rows: unknown[]) => { sdkRows = rows; },
    switchTo: (id: string | null, newSession = true) => {
      owner = id;
      if (newSession) sid = randomUUID();
      publish();
    },
    close: () => {
      h.close();
      disconnect();
      storage.assertBearer = assertBearer;
      globalThis.fetch = prior;
    },
  };
}

test('live focused Saved uses the original bearer for both resolves and exact message read, with no publication to ordinary chat', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    const bearer = r.bearer(), album = h.chat.albumContentRevision;
    let rotated = false;
    r.setRemote(async name => {
      if (name === 'member_bookmark_target' && !rotated) {
        rotated = true;
        r.rotate();
      }
      return undefined;
    });
    r.calls.length = 0;
    r.ordinaryQueries.length = 0;
    const result = await h.saved.message(messageId);
    assert.equal(result?.message.body, 'Current');
    assert.deepEqual(r.calls.map(c => c.route), ['member_bookmark_target', 'messages', 'member_bookmark_target']);
    for (const c of r.calls) assert.equal(c.bearer, bearer);
    assert.deepEqual(r.calls[0].args, { p_kind: 'message', p_target: messageId });
    assert.equal(r.calls[1].uri.searchParams.get('id'), 'eq.' + messageId);
    assert.match(r.calls[1].uri.searchParams.get('select')!, /message_poll_votes/);
    assert.deepEqual(r.ordinaryQueries, []);
    assert.deepEqual(h.chat.messages(chatId), []);
    assert.equal(h.chat.albumContentRevision, album);
    r.setOrdinary([r.source]);
    assert.equal((await h.chat.lookupMessage(messageId))?.id, messageId);
    assert.deepEqual(r.ordinaryQueries, ['messages']);
  } finally { r.close(); }
});

for (const held of ['member_bookmarks', 'member_saved_collections']) test('a replacement between independent live snapshots with delayed ' + held + ' retries both exactly once', async () => {
  const r = mountLive(), { h } = r, delay = gate(), retry = gate();
  let holding = true, lists = 0, indices = 0;
  try {
    await settle();
    await h.saved.collections.refreshJoined();
    await settle();
    const captured = h.saved.capture(), old = h.saved.collections.apply, first = h.saved.collections.joined.rows![0];
    r.setRemote(async route => {
      if (route === 'member_bookmarks') lists++; else if (route === 'member_saved_collections') indices++; else return;
      if (route === held && holding) {
        holding = false;
        await delay.hold();
      }
      else if (route === held) await retry.hold();
      return json(route === 'member_bookmarks' ? r.list() : r.index());
    });
    const reading = h.saved.collections.refreshJoined();
    await delay.hit;
    await settle();
    assert.equal(h.saved.collections.joined.rows, null);
    r.replace();
    delay.release();
    await retry.hit;
    await settle();
    assert.equal(h.saved.collections.joined.rows, null);
    retry.release();
    await reading;
    await settle();
    const row = h.readSaved().collections.joined.rows![0];
    assert.notEqual(row.instanceId, first.instanceId);
    assert.equal(captured(), false, 'observed replacement retires the old open callback');
    assert.equal(row.savedAt, first.savedAt);
    assert.deepEqual([lists, indices], [2, 2]);
    const before = r.calls.filter(c => c.route === 'apply_saved_collection').length;
    await old({ op: 'setItem', requestId: randomUUID(), collectionId: uid(6), expectedRevision: 1, ref: { kind: 'message', targetId: messageId }, present: true, instanceId: first.instanceId });
    assert.equal(r.calls.filter(c => c.route === 'apply_saved_collection').length, before);
  } finally {
    delay.release();
    retry.release();
    r.close();
  }
});

for (const stage of ['getSession', 'middle token selection', 'middle fetch'] as const) {
  for (const transition of ['renew', 'ABA', 'sign-out'] as const) test('live ' + transition + ' during ' + stage + ' retires the focused reader', async () => {
    const r = mountLive(), { h } = r, delay = gate();
    try {
      await settle();
      const bearer = r.bearer(), view = h.saved.capture(), start = h.chat.albumContentRevision;
      const boundary = () => {
        if (transition === 'ABA') r.switchTo(peer);
        r.switchTo(transition === 'sign-out' ? null : actor);
      };
      if (stage === 'getSession') r.setWait(delay.hold);
      if (stage === 'middle token selection') r.setRemote(async name => {
        if (name === 'member_bookmark_target') r.beforeFetch(() => {
          r.beforeFetch();
          boundary();
        });
        return undefined;
      });
      if (stage === 'middle fetch') r.setRemote(async route => {
        if (route === 'messages') await delay.hold();
        return undefined;
      });
      r.calls.length = 0;
      r.ordinaryQueries.length = 0;
      let navigated = 0;
      const read = h.saved.message(messageId).then(value => { if (value && view()) navigated++; }, () => { });
      if (stage !== 'middle token selection') {
        await delay.hit;
        r.setWait();
        boundary();
        delay.release();
      }
      await read;
      await settle();
      assert.equal(view(), false);
      assert.equal(navigated, 0);
      const relevant = r.calls.filter(c => ['member_bookmark_target', 'messages'].includes(c.route));
      const expected = stage === 'getSession' ? [] : stage === 'middle fetch' ? ['member_bookmark_target', 'messages'] : ['member_bookmark_target'];
      assert.deepEqual(relevant.map(c => c.route), expected);
      assert.ok(relevant.every(c => c.bearer === bearer));
      assert.deepEqual(h.chat.messages(chatId), []);
      assert.equal(h.chat.albumContentRevision, start);
      assert.equal(h.saved.collections.pending, null);
      assert.equal(h.saved.collections.confirmed, null);
    } finally {
      delay.release();
      r.close();
    }
  });
}
test('replacement after a live Apply dispatch cannot publish its historical response into the successor', async () => {
  const r = mountLive(), { h } = r, delay = gate();
  try {
    await settle();
    const command = newCollection('Only mine'), bearer = r.bearer(), view = h.saved.capture();
    r.setRemote(async route => {
      if (route === 'apply_saved_collection') await delay.hold();
      return undefined;
    });
    const write = h.saved.collections.apply(command);
    await delay.hit;
    r.switchTo(peer);
    r.switchTo(actor);
    delay.release();
    await write;
    await settle();
    assert.equal(view(), false);
    assert.equal(h.saved.collections.pending, null);
    assert.equal(h.saved.collections.confirmed, null);
    assert.deepEqual(r.calls.filter(c => c.route === 'apply_saved_collection').map(c => c.bearer), [bearer]);
  } finally {
    delay.release();
    r.close();
  }
});
test('unequal retry, malformed instance and failed index hide joined items; All Saved remains independent and a newer pair wins', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    let lists = 0, indices = 0;
    r.setRemote(async route => {
      if (route === 'member_bookmarks') lists++;
      if (route === 'member_saved_collections') {
        indices++;
        const idx = r.index();
        idx.refs[0].instanceId = randomUUID();
        return json(idx);
      }
    });
    await h.saved.collections.refreshJoined();
    await settle();
    assert.deepEqual([lists, indices], [2, 2]);
    assert.equal(h.saved.collections.joined.phase, 'error');
    assert.equal(h.saved.collections.joined.rows, null);
    lists = 0;
    indices = 0;
    r.setRemote(async route => {
      if (route === 'member_bookmarks') {
        lists++;
        return json([{ ...r.list()[0], instance_id: null }]);
      }
      if (route === 'member_saved_collections') indices++;
    });
    await h.saved.collections.refreshJoined();
    await settle();
    assert.deepEqual([lists, indices], [1, 1]);
    assert.equal(h.saved.collections.joined.phase, 'error');
    r.setRemote(async route => route === 'member_saved_collections' ? json({ code: 'PGRST202', message: 'Missing function' }, 404) : undefined);
    await h.saved.refresh();
    await h.saved.collections.refresh();
    await settle();
    assert.equal(h.saved.collections.phase, 'error');
    assert.equal(h.saved.collections.joined.rows, null);
    assert.equal(h.saved.entries?.length, 1);
    const delay = gate();
    let intercepted = false;
    r.setRemote(async route => {
      if (route === 'member_bookmarks' && !intercepted) {
        intercepted = true;
        await delay.hold();
        return json(null);
      }
      return undefined;
    });
    const old = h.saved.collections.refreshJoined();
    await delay.hit;
    await h.saved.collections.refreshJoined();
    await settle();
    const current = h.readSaved().collections.joined.rows;
    assert.equal(current?.length, 1);
    delay.release();
    await old;
    await settle();
    assert.equal(h.saved.collections.joined.rows, current);
  } finally { r.close(); }
});

test('a mounted live write loses its reply, preserves a frozen request across failed retry and check, and confirms only from a correlated receipt', async () => {
  const r = mountLive(), { h } = r, dispatch = gate();
  try {
    await settle();
    const c = newCollection('Sunday'), original = { ...c };
    let applied = false, checks = 0, attempts = 0;
    r.setRemote(async (route, args) => {
      if (route === 'apply_saved_collection') {
        attempts++;
        assert.deepEqual(args.p_command, original);
        if (attempts === 1) {
          await dispatch.hold();
          applied = true;
          throw Error('Lost accepted reply');
        }
        if (attempts === 2) return json({ code: 'P0001', message: 'D08_ACCOUNT' }, 400);
        throw Error('Lost retry, collection since deleted');
      }
      if (route === 'member_saved_collections' && applied) return json({ collections: [], refs: [], links: [] });
      if (route === 'check_saved_collection') {
        checks++;
        assert.deepEqual(args.p_command, original);
        if (checks === 1) return json({ code: 'P0001', message: 'D08_BAD_COMMAND' }, 400);
        return json({ requestId: c.requestId, collectionId: c.collectionId, outcome: checks === 2 ? 'unconfirmed' : 'applied' });
      }
    });
    const write = h.saved.collections.apply(c);
    await dispatch.hit;
    await settle();
    assert.equal(h.saved.collections.outcome, 'sending');
    c.name = 'Different';
    await h.saved.collections.apply(newCollection('Other'));
    await h.saved.collections.check();
    assert.deepEqual([attempts, checks], [1, 0]);
    dispatch.release();
    await write;
    await settle();
    assert.equal(h.saved.collections.outcome, 'uncertain');
    await h.saved.collections.retry();
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.collections.outcome, 'uncertain');
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.collections.outcome, 'unconfirmed');
    await h.saved.collections.retry();
    await settle();
    assert.deepEqual(h.saved.collections.pending, original);
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.collections.outcome, 'idle');
    assert.equal(h.saved.collections.consumeConfirmed(original.requestId, original.collectionId)?.destination, 'index');
    assert.equal(h.saved.collections.consumeConfirmed(original.requestId, original.collectionId), null);
    assert.deepEqual([attempts, checks], [3, 3]);
  } finally {
    dispatch.release();
    r.close();
  }
});
test('first live refusal leaves the edit correctable, and locally invalid commands reach no RPC', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    r.calls.length = 0;
    await h.saved.collections.apply(newCollection('  '));
    await settle();
    assert.equal(h.saved.collections.outcome, 'refused');
    assert.equal(h.saved.collections.pending, null);
    assert.equal(r.calls.length, 0);
    r.setRemote(async route => route === 'apply_saved_collection' ? json({ code: 'P0001', message: 'D08_NAME_TAKEN' }, 400) : undefined);
    await h.saved.collections.apply(newCollection('Existing'));
    await settle();
    assert.equal(h.saved.collections.outcome, 'refused');
    assert.match(h.saved.collections.error!, /already/);
    assert.equal(h.saved.collections.pending, null);
    r.setRemote();
    const c = newCollection('Fresh');
    await h.saved.collections.apply(c);
    await settle();
    assert.equal(h.saved.collections.confirmed?.requestId, c.requestId);
    await h.saved.collections.apply(newCollection('Next'));
    await settle();
    assert.equal(h.saved.collections.consumeConfirmed(c.requestId, c.collectionId), null);
  } finally { r.close(); }
});

test('background masks private reads and a pending change, and foreground recovers the same uncertain request', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    const c = newCollection('Pending before background');
    r.setRemote(async route => route === 'apply_saved_collection' ? json({ gateway: 'unknown' }, 503) : undefined);
    await h.saved.collections.apply(c);
    await h.saved.collections.refreshJoined();
    await settle();
    const view = h.saved.capture();
    assert.deepEqual(h.saved.collections.pending, c);
    flushSync(() => emitActivity('change', 'background'));
    await settle();
    assert.equal(view(), false);
    assert.equal(h.saved.entries, null);
    assert.equal(h.saved.collections.index, null);
    assert.equal(h.saved.collections.joined.rows, null);
    assert.equal(h.saved.collections.pending, null);
    flushSync(() => emitActivity('change', 'active'));
    await settle();
    assert.equal(h.saved.collections.outcome, 'uncertain');
    assert.deepEqual(h.saved.collections.pending, c);
    assert.equal(h.saved.collections.phase, 'ready');
    assert.equal(h.readSaved().collections.joined.rows?.length, 1);
  } finally { r.close(); }
});

test('ordinary Save and refresh finish while the collection transport is still waiting', async () => {
  const r = mountLive(), { h } = r, delay = gate();
  try {
    await settle();
    await h.saved.collections.refreshJoined();
    await settle();
    r.setRemote(async route => {
      if (route === 'member_saved_collections') await delay.hold();
      return undefined;
    });
    let completed = false;
    const saved = h.saved.set({ kind: 'message', targetId: messageId }, true).then(result => { completed = result; });
    await delay.hit;
    await settle();
    assert.equal(completed, true);
    let ordinaryRead = false;
    const refreshed = h.saved.refresh().then(() => { ordinaryRead = true; });
    await settle();
    assert.equal(ordinaryRead, true);
    assert.equal(h.saved.entries?.[0].targetId, messageId);
    delay.release();
    await saved;
    await refreshed;
  } finally {
    delay.release();
    r.close();
  }
});

test('actual account erasure synchronously purges its existing refs, collection and receipt while another owner keeps theirs', async () => {
  live = false;
  const h = mount(), mine = newCollection('My Sunday'), other = newCollection('My Sunday');
  try {
    const saveFor = async (id: string, c: ReturnType<typeof newCollection>) => {
      h.signIn(id);
      await settle();
      const row = { kind: 'route' as const, targetId: h.club.data.routes![0].id };
      await h.saved.set(row, true);
      await h.saved.collections.apply(c);
      await settle();
      return { me: h.club.me!, club: h.club.data };
    };
    const a = await saveFor('m-spanner', mine);
    await saveFor('m-torque', other);
    h.signIn('m-spanner');
    await settle();
    const binding = demoBindings.get('m-spanner')!;
    assert.deepEqual(binding.records().map(row => row.memberId).sort(), ['m-spanner', 'm-torque']);
    const erased = h.club.deleteMyAccount();
    assert.deepEqual(binding.records().map(row => row.memberId), ['m-torque']);
    await erased;
    await settle();
    // Inspect the actual store after erasure independently of the UI's retired persona guard.
    const after = realStore.bind({
      ...binding, guard: () => { }, readSources: async () => ({
        me: a.me, sources: {
          club: a.club, conversations: [], messages: [], blocks: [], reportedMessageIds: [],
        }
      })
    });
    assert.deepEqual(await after.index(), { collections: [], refs: [], links: [] });
    assert.equal((await after.check(mine)).outcome, 'unconfirmed');
    h.signIn('m-torque');
    await settle();
    assert.equal(h.saved.entries?.length, 1);
    assert.equal(h.saved.collections.index?.collections[0].id, other.collectionId);
  } finally { h.close(); }
});
test('suspended live owner can still globally unsave without positive Save, private list or collection RPCs', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    r.suspend();
    await settle();
    r.calls.length = 0;
    const ref = { kind: 'message' as const, targetId: messageId };
    assert.equal(await h.saved.set(ref, true), false);
    await h.saved.collections.apply(newCollection('No access'));
    assert.equal(await h.saved.set(ref, false), true);
    assert.deepEqual(r.calls.map(c => c.route), ['set_member_bookmark']);
    assert.deepEqual(r.calls[0].args, { p_kind: 'message', p_target: messageId, p_saved: false });
    assert.equal(h.saved.collections.index, null);
  } finally { r.close(); }
});
test('unannounced different SDK login retires private provider output before its token can dispatch', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    await h.saved.collections.refreshJoined();
    await settle();
    assert.equal(h.saved.collections.joined.rows?.length, 1);
    const previous = h.saved.capture();
    r.calls.length = 0;
    r.drift();
    await assert.rejects(h.saved.message(messageId));
    await settle();
    assert.equal(previous(), false);
    assert.equal(h.saved.entries, null);
    assert.equal(h.saved.collections.index, null);
    assert.equal(h.saved.collections.joined.rows, null);
    assert.equal(h.saved.collections.pending, null);
    assert.equal(r.calls.length, 0);
  } finally { r.close(); }
});

test('published access controls private reads even while the live club projection still shows approved', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    r.calls.length = 0;
    r.suspendDirectory();
    await settle();
    assert.equal(h.club.me?.approval, 'approved');
    assert.equal(await h.saved.set({ kind: 'message', targetId: messageId }, true), false);
    assert.equal(h.saved.collections.index, null);
    assert.equal(r.calls.some(c => ['member_bookmarks', 'member_saved_collections', 'set_member_bookmark'].includes(c.route)), false);
  } finally { r.close(); }
});
test('global live cleanup can remove the signed-in owner ref when the roster row is absent', async () => {
  const r = mountLive(), { h } = r;
  try {
    await settle();
    r.hideMember();
    await settle();
    r.calls.length = 0;
    assert.equal(h.club.me, null);
    const ref = { kind: 'message' as const, targetId: messageId };
    assert.equal(await h.saved.set(ref, true), false);
    assert.equal(await h.saved.set(ref, false), true);
    assert.deepEqual(r.calls.map(c => [c.route, c.bearer]), [['set_member_bookmark', r.bearer()]]);
  } finally { r.close(); }
});

for (const source of ['report', 'block']) test('Saved focused live read discards a delayed row after the owner observes a ' + source, async () => {
  const r = mountLive(), { h } = r, delay = gate();
  try {
    await settle();
    const previous = h.saved.capture();
    r.calls.length = 0;
    r.setRemote(async route => {
      if (route === 'messages') await delay.hold();
      return undefined;
    });
    const reading = h.saved.message(messageId);
    await delay.hit;
    if (source === 'report') await h.chat.report(messageId, 'Review this message'); else await h.chat.setBlock(peer, true);
    await settle();
    assert.equal(previous(), false);
    delay.release();
    await assert.rejects(reading);
    r.setRemote();
    if (source === 'report') assert.ok(h.chat.reportedMessageIds.includes(messageId));
    else assert.ok(h.chat.blocks.some(b => b.blockedId === peer));
    assert.equal(await h.saved.message(messageId), null);
    assert.deepEqual(h.chat.messages(chatId), []);
  } finally {
    delay.release();
    r.close();
  }
});
test('an old confirmation cannot be consumed even inside the same React batch as a persona switch', async () => {
  live = false;
  const h = mount();
  try {
    h.signIn('m-spanner');
    await settle();
    const c = newCollection('My new collection');
    await h.saved.collections.apply(c);
    await settle();
    const old = h.saved.collections;
    assert.ok(old.confirmed);
    flushSync(() => {
      h.club.signInAs('m-kerry');
      h.club.signInAs('m-spanner');
      assert.equal(old.consumeConfirmed(c.requestId, c.collectionId), null);
    });
  } finally { h.close(); }
});

test('review web startup uses supported RNWeb AppState events', async () => {
  const module = req('react-native-web/dist/cjs/exports/AppState/index.js');
  const events: WebEvents = module.default ?? module;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document'), available = events.isAvailable;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  installedWebEvents = events;
  try {
    // Exercise the installed visibility-enabled RNWeb branch against the in-process EventTarget.
    events.isAvailable = true;
    const r = mountLive();
    try {
      await settle();
      assert.equal(r.h.saved.entries?.length, 1);
      Object.assign(doc, { visibilityState: 'hidden' });
      flushSync(() => doc.dispatchEvent(new Event('visibilitychange')));
      await settle();
      assert.equal(r.h.saved.entries, null);
      Object.assign(doc, { visibilityState: 'visible' });
      flushSync(() => doc.dispatchEvent(new Event('visibilitychange')));
      await settle();
      assert.equal(r.h.readSaved().entries?.length, 1);
    } finally { r.close(); }
  } finally {
    installedWebEvents = null;
    events.isAvailable = available;
    if (before) Object.defineProperty(globalThis, 'document', before);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('review Android window blur survives a renewed session and app-active signals before focus', async () => {
  platform = 'android';
  const r = mountLive(), { h } = r;
  try {
    await settle();
    assert.equal(h.saved.entries?.length, 1);
    flushSync(() => emitActivity('blur'));
    await settle();
    assert.equal(h.saved.entries, null);
    flushSync(() => r.switchTo(actor));
    await settle();
    assert.deepEqual([h.readSaved().entries, h.saved.collections.index, h.saved.capture()()], [null, null, false]);
    flushSync(() => emitActivity('change', 'active'));
    await settle();
    assert.equal(h.saved.capture()(), false);
    flushSync(() => emitActivity('change', 'background'));
    flushSync(() => emitActivity('focus'));
    await settle();
    assert.equal(h.readSaved().entries, null);
    flushSync(() => emitActivity('change', 'active'));
    await settle();
    assert.equal(h.readSaved().entries?.length, 1);
    assert.equal(h.saved.capture()(), true);
  } finally {
    emitActivity('focus'); appState = 'active'; r.close(); platform = 'web';
  }
});

for (const status of [401, 403]) test('review HTTP ' + status + ' keeps the frozen request across token rotation and later reads', async () => {
  const r = mountLive(), { h } = r, command = newCollection('Retain until confirmed');
  try {
    await settle();
    r.setRemote(async route => route === 'apply_saved_collection' ? json({ message: 'Reply lost' }, 503) : undefined);
    await h.saved.collections.apply(command);
    await settle();
    const revision = storage.sessionIdentity.revision(), previous = r.bearer();
    let denied = true;
    r.setRemote(async (route, args) => {
      if (route !== 'check_saved_collection') return;
      assert.deepEqual(args.p_command, command);
      if (denied) {
        denied = false;
        r.rotate();
        return json({ code: 'PGRST301', message: 'Expired credential' }, status);
      }
      return json({ requestId: command.requestId, collectionId: command.collectionId, outcome: 'applied' });
    });
    await h.saved.collections.check();
    await settle();
    assert.equal(storage.sessionIdentity.revision(), revision);
    assert.deepEqual(h.saved.collections.pending, command);
    assert.equal(h.saved.collections.outcome, 'uncertain');
    await h.saved.refresh();
    assert.equal((await h.saved.message(messageId))?.message.id, messageId);
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.entries?.length, 1);
    assert.equal(h.saved.collections.outcome, 'idle');
    assert.deepEqual(r.calls.filter(c => c.route === 'check_saved_collection').map(c => c.bearer), [previous, r.bearer()]);
    assert.equal(r.calls.filter(c => c.route === 'apply_saved_collection').length, 1);
  } finally { r.close(); }
});

test('review HTTP denial of read after acceptance leaves only read-only recovery', async () => {
  const r = mountLive(), { h } = r, command = newCollection('Acknowledged');
  try {
    await settle();
    r.setRemote(async route => route === 'member_saved_collections' ? json({ message: 'Expired credential' }, 401) : undefined);
    await h.saved.collections.apply(command);
    await settle();
    assert.equal(h.saved.collections.outcome, 'accepted-refresh-failed');
    assert.deepEqual(h.saved.collections.pending, command);
    r.rotate(); r.setRemote();
    await h.saved.collections.retry(); await h.saved.collections.check(); await h.saved.collections.refresh();
    await settle();
    assert.equal(h.saved.collections.outcome, 'idle');
    assert.equal(r.calls.filter(c => c.route === 'apply_saved_collection').length, 1);
    assert.equal(r.calls.filter(c => c.route === 'check_saved_collection').length, 0);
  } finally { r.close(); }
});

for (const first of ['directory', 'projection']) test('review negative cleanup keeps the signed-in owner when ' + first + ' disappears first', async () => {
  const r = mountLive(), { h } = r, ref = { kind: 'message' as const, targetId: messageId };
  try {
    await settle();
    if (first === 'directory') r.dropDirectory(); else r.hideProjection();
    await settle();
    assert.equal(h.club.me?.id ?? null, first === 'directory' ? actor : null);
    assert.equal(storage.sessionIdentity.capture(actor)(), true);
    r.calls.length = 0;
    assert.equal(await h.saved.set(ref, true), false);
    assert.equal(await h.saved.set(ref, false), true);
    assert.deepEqual(r.calls.map(c => [c.route, c.bearer, c.args]), [
      ['set_member_bookmark', r.bearer(), { p_kind: 'message', p_target: messageId, p_saved: false }],
    ]);
    const old = h.saved;
    r.switchTo(peer);
    assert.equal(await old.set(ref, false), false);
  } finally { r.close(); }
});

test('review failed SDK Check then successful receipt lookup reuse the frozen command', async () => {
  const r = mountLive(), { h } = r, command = newCollection('Lost response');
  try {
    await settle();
    r.setRemote(async route => route === 'apply_saved_collection' ? json({ message: 'Unavailable' }, 503) : undefined);
    await h.saved.collections.apply(command);
    r.failSessionLookup({ status: 403 });
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.collections.actionError, 'Couldn’t check this change.');
    assert.deepEqual(h.saved.collections.pending, command);
    assert.equal(r.calls.filter(c => c.route === 'check_saved_collection').length, 0);
    r.failSessionLookup(null);
    r.setRemote(async route => route === 'check_saved_collection' ?
      json({ requestId: command.requestId, collectionId: command.collectionId, outcome: 'unconfirmed' }) : undefined);
    await h.saved.collections.check();
    await settle();
    assert.equal(h.saved.collections.outcome, 'unconfirmed');
    assert.deepEqual(r.calls.filter(c => c.route === 'check_saved_collection').map(c => c.args), [{ p_command: command }]);
  } finally { r.close(); }
});

test('review mounted notice and action feedback follow their current metadata and request', async () => {
  const r = mountLive(), { h } = r, command = newCollection('Observed then deleted');
  try {
    await settle();
    let gone = false, offline = false;
    r.setRemote(async route => {
      if (offline && route === 'apply_saved_collection') return json({ code: 'P0001', message: 'D08_NAME_TAKEN' }, 400);
      if (route !== 'member_saved_collections') return;
      if (offline) return json({ message: 'Offline' }, 503);
      return json({ ...r.index(), collections: gone ? [] : [{ id: command.collectionId, name: command.name, revision: 1 }] });
    });
    await h.saved.collections.apply(command); await settle();
    gone = true;
    await h.saved.collections.refreshJoined(); await settle();
    assert.equal(h.saved.collections.consumeConfirmed(command.requestId, command.collectionId)?.destination, 'index');
    assert.equal(h.saved.collections.consumeConfirmed(command.requestId, command.collectionId), null);
    offline = true;
    await h.saved.collections.apply(newCollection('Duplicate')); await settle();
    const refusal = 'You already have a collection with that name.';
    assert.deepEqual([h.saved.collections.outcome, h.saved.collections.actionError, h.saved.collections.error], ['refused', refusal, refusal]);
    assert.equal(h.saved.collections.readError, 'Couldn’t refresh collections. Try again.');
    offline = false;
    await h.saved.collections.refresh(); await settle();
    assert.equal(h.saved.collections.actionError, refusal);
    assert.equal(h.saved.collections.readError, null);
  } finally { r.close(); }
});

for (const boundary of ['approval', 'erasure', 'renewal'] as const) test('review genuine ' + boundary + ' clears the original unresolved command', async () => {
  const r = mountLive(), { h } = r, command = newCollection('Retire with owner');
  try {
    await settle();
    r.setRemote(async route => route === 'apply_saved_collection' ? json({ message: 'Credential failed' }, 401) : undefined);
    await h.saved.collections.apply(command); await settle();
    assert.deepEqual(h.saved.collections.pending, command);
    const old = h.saved, guard = old.capture();
    if (boundary === 'approval') r.suspendDirectory();
    else if (boundary === 'erasure') r.eraseCurrent();
    else r.switchTo(actor);
    await settle();
    assert.equal(guard(), false);
    assert.equal(h.saved.collections.pending, null);
    assert.equal(h.saved.collections.confirmed, null);
    r.calls.length = 0; await old.collections.check(); await old.collections.retry();
    assert.equal(r.calls.length, 0);
    if (boundary !== 'renewal') {
      assert.equal(h.saved.entries, null); assert.equal(h.saved.collections.index, null);
      assert.equal(h.saved.collections.joined.rows, null);
    }
    if (boundary === 'erasure') assert.equal(await h.saved.set({ kind: 'message', targetId: messageId }, false), false);
  } finally { r.close(); }
});

test('review Android unknown initial app state waits for active even when the window is focused', async () => {
  platform = 'android';
  appState = null;
  const r = mountLive(), { h } = r;
  try {
    await settle();
    assert.deepEqual([h.saved.entries, h.saved.collections.index, h.saved.capture()()], [null, null, false]);
    flushSync(() => emitActivity('focus')); await settle();
    assert.equal(h.saved.capture()(), false);
    flushSync(() => emitActivity('change', 'active')); await settle();
    assert.equal(h.readSaved().entries?.length, 1);
  } finally { appState = 'active'; r.close(); platform = 'web'; }
});

test('round one provider captures the rendered read and rejects its replacement immediately and permanently', async () => {
  const r = mountLive(), { h } = r, delay = gate();
  try {
    await settle(); await h.saved.collections.refreshJoined(); await settle();
    const before = h.saved;
    const joined = before.collections.captureView('joined'), index = before.collections.captureView('index'), ordinary = before.capture();
    assert.equal(joined(), true); assert.equal(index(), true);
    r.setRemote(async name => { if (name === 'member_saved_collections') await delay.hold(); return undefined; });
    const reading = h.saved.collections.refreshJoined();
    assert.equal(joined(), false); assert.equal(before.collections.captureView('joined')(), false);
    assert.equal(index(), true); assert.equal(ordinary(), true);
    await delay.hit; await settle();
    assert.equal(h.saved.collections.captureView('joined')(), false);
    delay.release(); await reading; await settle();
    const newJoined = h.saved.collections.captureView('joined');
    assert.equal(newJoined(), true); assert.equal(joined(), false); assert.equal(index(), true);
    const metadata = h.saved.collections.refresh();
    assert.equal(index(), false); assert.equal(newJoined(), false); assert.equal(ordinary(), true);
    await metadata; await settle();
    assert.equal(before.collections.captureView('index')(), false);
    assert.equal(h.saved.collections.captureView('index')(), true); assert.equal(ordinary(), true);
    const newIndex = h.saved.collections.captureView('index');
    r.switchTo(actor);
    assert.equal(newIndex(), false);
  } finally { delay.release(); r.close(); }
});
