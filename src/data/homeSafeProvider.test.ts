import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import React, { createElement as el, useContext, useLayoutEffect } from 'react';
import { useClub, type ClubContextValue } from './clubContext';
import { useChat, type ChatContextValue } from './chat/chatContext';
import { createAppMode } from './appMode';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { buildDemoData } from './demoData';
import { createHomeSafeDemoReceipts } from './chat/homeSafeDemo';
import { HOME_SAFE_RECIPIENTS_CHANGED } from '../domain/homeSafe';
import { DemoGuestPassSource, type createDemoGuestPassSource } from './demoGuestPassSource';
import { LiveHomeSafeLifetime } from './homeSafeLifetime';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
// React DOM only renders providers and a null probe. Its container needs no UI implementation.
const windowStub = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: windowStub, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml',
});
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: windowStub });

const now = new Date();
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, true);
let live = false;
let digest = async (value: string) => createHash('sha256').update(value).digest('hex');
function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const url = 'https://synthetic.invalid';
const actor = 'aaaaaaaa-1111-4111-8111-111111111111';
const peer = 'bbbbbbbb-1111-4111-8111-111111111111';
const other = 'cccccccc-1111-4111-8111-111111111111';
let authOwner = actor;
let tokenOverride: string | undefined;
const authListeners = new Set<(event: string, session: unknown) => void>();
const session = () => ({ user: { id: authOwner }, access_token: tokenOverride ?? 'synthetic-' + authOwner });
const sessionToken = (sessionId: string, iat: number) => [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: actor, session_id: sessionId, iat })).toString('base64url'), 'eA',
].join('.');
const disk = new Map<string, string>();
const storage = createGuardedAuthStorage({
  getItem: key => disk.get(key) ?? null, setItem: (key, value) => { disk.set(key, value); },
  removeItem: key => { disk.delete(key); },
}, 'auth');
function authEvent(id: string | null) {
  authOwner = id ?? '';
  for (const listener of authListeners) listener(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? session() : null);
}
let listAttempts = 0;
const client = {
  auth: {
    getSession: async (): Promise<{ data: { session: ReturnType<typeof session> | null }; error: Error | null }> =>
      ({ data: { session: authOwner ? session() : null }, error: null }),
    onAuthStateChange(fn: (event: string, session: unknown) => void) {
      authListeners.add(fn);
      return { data: { subscription: { unsubscribe: () => authListeners.delete(fn) } } };
    },
  },
  rpc: async (name: string) => {
    if (name === 'chat_list') { listAttempts++; return { data: null, error: new Error('list unavailable') }; }
    return { data: [], error: null };
  },
  from: () => ({ select: async () => ({ data: [], error: null }) }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {},
};
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: (_algo: string, value: string) => digest(value) });
const Pass = ({ children }: { children?: React.ReactNode }) => children;
substitute('react-native', { Platform: { OS: 'web', select: (values: { web?: unknown; default?: unknown }) => values.web ?? values.default }, View: Pass, ActivityIndicator: () => null, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
substitute('./config', { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic' });
substitute('./supabase', { supabase: () => client, accountAuthStorage: () => storage, friendlyError: (e: unknown) => e });
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now }, liveDataOn: () => live,
  useAppMode: () => React.useSyncExternalStore(mode.subscribe, () => mode.reviewing() ? 'review' : 'demo') });
substitute('./chat/demoMedia', { DEMO_MEDIA: {} });
substitute('./chat/media', {});
substitute('./clearChatNotifications', {});
let asyncStorageDisk: Map<string, string> | undefined;
const asyncStorage = {
  getItem: async (key: string) => asyncStorageDisk?.get(key) ?? null,
  setItem: async (key: string, value: string) => { asyncStorageDisk?.set(key, value); },
  removeItem: async (key: string) => { asyncStorageDisk?.delete(key); },
};
substitute('@react-native-async-storage/async-storage', asyncStorage);
substitute('./guestCharityApi', {});
substitute('./liveRideSource', { bindDemoLive() {} });
let liveMemberApproval: 'approved' | 'suspended' = 'approved';
let liveMemberId = actor;
let readCachedOwner: ((read: () => Promise<string | null>) => Promise<string | null>) | undefined;
let observeAccepted: ((approval: string) => void) | undefined;
const cacheModule: typeof import('./offlineCache') = req('./offlineCache');
substitute('./offlineCache', { ...cacheModule, createClubCache(...args: Parameters<typeof cacheModule.createClubCache>) {
  const cache = cacheModule.createClubCache(...args);
  return { ...cache, lastUser: () => readCachedOwner ? readCachedOwner(cache.lastUser) : cache.lastUser(), save(...accepted: Parameters<typeof cache.save>) {
    observeAccepted?.(accepted[1].members.find(m => m.id === accepted[0])!.approval);
    return cache.save(...accepted);
  } };
} });
let beforeClubLoad: (() => Promise<void>) | undefined;
substitute('./liveData', { loadClub: async () => {
  if (beforeClubLoad) await beforeClubLoad();
  const data = buildDemoData(now);
  data.members = [{ ...data.members[0], id: liveMemberId, approval: liveMemberApproval, status: 'full' }];
  return data;
} });
substitute('./notificationsApi', { loadNotificationPrefs: async () => null });
for (const path of ['./pushDevice', './reportPdfFile', './boardFilePick']) substitute(path, {});
const { LiveClubProvider } = req('./LiveClubProvider');
const { liveVoteSnooze } = req('./liveVoteSnooze') as typeof import('./liveVoteSnooze');

let demoSource!: ReturnType<typeof createHomeSafeDemoReceipts>;
substitute('./chat/homeSafeDemo', {
  createHomeSafeDemoReceipts(...args: Parameters<typeof createHomeSafeDemoReceipts>) {
    demoSource = createHomeSafeDemoReceipts(...args);
    return demoSource;
  },
});
const { DemoClubProvider } = req('./DemoClubProvider');
const { ChatProvider } = req('./chat/ChatProvider');
const { LendingHubProvider } = req('./lending/LendingHub');
const { LostPropertyHubProvider } = req('./lostPropertyHub');
const feature: typeof import('./HomeSafeProvider') = req('./HomeSafeProvider');
function fixture(isLive = false) {
  live = isLive;
  let club!: ClubContextValue;
  let chat!: ChatContextValue;
  let home!: ReturnType<typeof feature.useHomeSafe>;
  let guestSource: ReturnType<typeof createDemoGuestPassSource> | null = null;
  let liveLifetime: React.ContextType<typeof LiveHomeSafeLifetime> = null;
  function Probe() {
    const c = useClub(), api = useChat();
    const state = feature.useHomeSafe();
    const source = useContext(DemoGuestPassSource);
    const lifetime = useContext(LiveHomeSafeLifetime);
    useLayoutEffect(() => { club = c; chat = api; home = state; guestSource = source; liveLifetime = lifetime; });
    return null;
  }
  const root = createRoot(container());
  const render = () => flushSync(() => {
    const children = el(ChatProvider, null, el(feature.HomeSafeProvider, null, el(Probe)));
    root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(isLive ? LiveClubProvider : DemoClubProvider, null, children))));
  });
  render();
  const signIn = (id: string) => flushSync(() => club.signInAs(id));
  if (!isLive) signIn('m-torque');
  return { render, signIn, club: () => club, chat: () => chat, home: () => home, guestSource: () => guestSource,
    liveLifetime: () => liveLifetime!, end: () => root.unmount() };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
async function liveFixture() {
  const h = fixture(true);
  await settle(); h.render();
  assert.equal(h.club().me?.id, actor);
  return h;
}

test('same-member replacement before persistence or auth publication retires an actual delayed Send', async () => {
  tokenOverride = sessionToken(peer, 1);
  await storage.storage.setItem('auth', JSON.stringify(session()));
  const h = await liveFixture();
  const getSession = client.auth.getSession, originalFetch = globalThis.fetch;
  let entered!: () => void, release!: () => void;
  const waiting = new Promise<void>(done => { entered = done; });
  const gate = new Promise<void>(done => { release = done; });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('null'); };
  try {
    const tap = h.home().capture();
    const access = h.liveLifetime().captureIdentity();
    client.auth.getSession = async () => { const old = await getSession(); entered(); await gate; return old; };
    const send = h.home().begin([peer]);
    await waiting;
    tokenOverride = sessionToken(other, 2);
    const changed = storage.storage.setItem('auth', JSON.stringify(session()));
    tokenOverride = sessionToken(peer, 3);
    const back = storage.storage.setItem('auth', JSON.stringify(session()));
    release();
    await Promise.all([send, changed, back]);
    assert.equal(calls, 0, 'an old Send cannot dispatch after same-actor session ABA');
    assert.equal(tap(), false);
    assert.equal(access(), false);
  } finally { release(); client.auth.getSession = getSession; globalThis.fetch = originalFetch; h.end(); tokenOverride = undefined; }
});

test('the mounted auth callback completes after a non-string access token invalidates the session', async () => {
  tokenOverride = sessionToken(peer, 1);
  const h = await liveFixture();
  try {
    const lifetime = h.liveLifetime();
    const guard = lifetime.captureSessionIdentity();
    assert.ok(guard());
    const email = 'updated@synthetic.invalid';
    for (const fn of authListeners) fn('SIGNED_IN', { user: { id: actor, email }, access_token: { unexpected: true } });
    await settle(); h.render();
    assert.equal(h.club().authEmail, email);
    assert.equal(guard(), false);
    assert.equal(lifetime.captureSessionIdentity()(), false);
  } finally { h.end(); tokenOverride = undefined; }
});

test('the mounted source keeps the journal through rotation and suspension, then retires it through auth or unmount', async () => {
  tokenOverride = sessionToken(peer, 1);
  const h = await liveFixture();
  let mounted = true;
  try {
    const lifetime = h.liveLifetime();
    const journal = lifetime.captureSessionIdentity();
    const access = lifetime.captureIdentity();
    assert.ok(journal(), 'initial getSession supplies the real session identity');
    tokenOverride = sessionToken(peer, 2);
    for (const fn of authListeners) fn('TOKEN_REFRESHED', session());
    await storage.storage.setItem('auth', JSON.stringify(session()));
    assert.ok(journal());
    assert.ok(access());
    liveMemberApproval = 'suspended';
    await h.club().refresh();
    assert.equal(access(), false);
    assert.ok(journal(), 'the same actor may check an existing receipt');
    tokenOverride = sessionToken(other, 3);
    authEvent(actor);
    assert.equal(journal(), false);
    const replacement = lifetime.captureSessionIdentity();
    assert.ok(replacement());
    h.end(); mounted = false;
    assert.equal(replacement(), false);
  } finally { if (mounted) h.end(); liveMemberApproval = 'approved'; tokenOverride = undefined; }
});

test('actual demo guest pass source keeps authoritative members when Family view filters the club', () => {
  const h = fixture();
  try {
    const source = h.guestSource();
    assert.ok(source, 'DemoClubProvider publishes the authoritative guest pass source');
    const members = source.read().members;
    h.signIn('m-kerry');
    assert.equal(h.club().level, 'family');
    assert.ok(h.club().data.members.length < members.length);
    assert.equal(source.read().members, members);
    assert.ok(source.read().members.some(member => member.id === 'm-torque'));
  } finally { h.end(); }
});

test('actual demo source reports every accepted change before batched rendering and keeps functional updates', async () => {
  const h = fixture();
  try {
    const source = h.guestSource();
    assert.ok(source);
    const observed: (string | null)[] = [];
    const off = source.subscribe(() => observed.push(source.read().members.find(member => member.id === 'm-torque')!.bio));
    flushSync(() => {
      h.club().demoClearBio!('m-torque');
      h.club().demoClearBio!('m-spanner');
    });
    off();
    assert.equal(observed.length, 2);
    assert.deepEqual(observed, [null, null]);
    assert.equal(source.read().members.find(member => member.id === 'm-torque')!.bio, null);
    assert.equal(source.read().members.find(member => member.id === 'm-spanner')!.bio, null);
  } finally { h.end(); }
});
test('fix1 actual live publisher invalidates pending dispatch on batched access loss and restoration', async () => {
  liveMemberApproval = 'approved';
  const h = await liveFixture();
  const originalFetch = globalThis.fetch, getSession = client.auth.getSession;
  let dispatches = 0;
  globalThis.fetch = async () => { dispatches++; return new Response('null'); };
  try {
    await settle(); h.render();
    assert.equal(h.club().me?.id, actor);
    const capture = h.home().capture();
    await h.club().refresh();
    assert.ok(capture()); // An accepted same-owner, still-approved refresh preserves this capture.
    let entered!: () => void, resume!: () => void;
    const entering = new Promise<void>(done => { entered = done; });
    const gate = new Promise<void>(done => { resume = done; });
    client.auth.getSession = async () => { client.auth.getSession = getSession; entered(); await gate; return getSession(); };
    const pending = h.home().begin([peer]);
    await entering;
    // Two accepted loads complete in the same turn, before the caller's delayed token resolves.
    const accepted: string[] = [];
    let viewAtSuspension: string | undefined, guardAtSuspension: boolean | undefined;
    observeAccepted = approval => {
      accepted.push(approval);
      if (approval === 'suspended') { viewAtSuspension = h.club().me?.approval; guardAtSuspension = capture(); }
    };
    liveMemberApproval = 'suspended';
    await h.club().refresh();
    liveMemberApproval = 'approved';
    await h.club().refresh();
    resume(); await pending; h.render();
    assert.equal(h.club().me?.approval, 'approved');
    assert.deepEqual(accepted, ['suspended', 'approved']);
    assert.equal(viewAtSuspension, 'approved');
    assert.equal(guardAtSuspension, false);
    assert.equal(dispatches, 0);
    assert.equal(capture(), false);
    assert.equal(h.home().snapshot.phase, 'draft');
    assert.ok(h.home().capture()());
  } finally { observeAccepted = undefined; client.auth.getSession = getSession; globalThis.fetch = originalFetch; h.end(); }
});

for (const final of ['m-rusty', 'm-spanner']) test('fix1 stale demo delete cannot erase or sign out ' + final, async () => {
  const h = fixture();
  try {
    h.signIn('m-spanner'); const remove = h.club().deleteMyAccount;
    flushSync(() => { h.club().signInAs('m-rusty'); h.club().signInAs(final); });
    await assert.rejects(remove(), /account.*changed/i);
    h.render();
    assert.equal(h.club().me?.id, final);
    assert.equal(h.club().data.members.find(m => m.id === 'm-spanner')?.approval, 'approved');
    h.signIn('m-kerry');
    assert.equal(h.home().capture()(), false);
    await h.club().deleteMyAccount(); h.render();
    assert.equal(h.club().me, null);
    assert.equal(h.club().data.members.find(m => m.id === 'm-kerry')?.approval, 'declined');
  } finally { h.end(); }
});

test('fix1 retained demo deletion cannot clean up a disposed club source', async () => {
  const h = fixture();
  h.signIn('m-spanner');
  const retained = h.club().deleteMyAccount;
  h.end();
  await assert.rejects(retained(), /account.*changed/i);
});

test('fix1 erasure removes only the erased voter from surviving ordinary polls', async () => {
  const h = fixture();
  try {
    await h.chat().startPoll('club', 'Where?', ['East', 'West'], false);
    const poll = h.chat().messages('club').find(m => m.poll?.question === 'Where?')!.poll!;
    await h.chat().votePoll(poll.messageId, [poll.options[0].id]);
    h.signIn('m-spanner'); await h.chat().votePoll(poll.messageId, [poll.options[1].id]);
    assert.equal(h.chat().messages('club').find(m => m.id === poll.messageId)?.poll?.votes.length, 2);
    await h.club().deleteMyAccount(); h.render(); h.signIn('m-torque');
    assert.deepEqual(h.chat().messages('club').find(m => m.id === poll.messageId)?.poll?.votes,
      [{ optionId: poll.options[0].id, memberId: 'm-torque' }]);
  } finally { h.end(); }
});

test('fix1 retained bookmark lookup follows current DM photo removal', async () => {
  const h = fixture();
  try {
    const thread = await h.chat().openDirect('m-spanner');
    await h.chat().send(thread, 'photo', [{ kind: 'photo', uri: 'synthetic-photo', width: 4, height: 4,
      durationMs: null, fileSize: 50, mimeType: 'image/jpeg' }], null); h.render();
    const item = h.chat().messages(thread).find(m => m.body === 'photo')!;
    const ref = { kind: 'chat_media' as const, targetId: item.media[0].id };
    const retained = h.chat();
    assert.ok(await retained.lookupMedia(ref));
    await retained.remove(item.id);
    assert.equal(await retained.lookupMedia(ref), null);
  } finally { h.end(); }
});

test('fix1 retained moderation lookup follows subsequent messages and conversation membership', async () => {
  const h = fixture();
  try {
    const retained = h.chat();
    const source = demoSource.getChat().messages.find(m => m.authorId === 'm-rusty' && m.conversationId === 'club')!;
    await retained.report(source.id, 'review');
    assert.ok((await retained.reports()).some(r => r.message.id === source.id));
    demoSource.setChat(chat => ({ ...chat, messages: chat.messages.filter(m => m.id !== source.id) }));
    assert.ok(!(await retained.reports()).some(r => r.message.id === source.id));
  } finally { h.end(); }
});

test('fix1 retained photo, search, wall and site-gallery readers cannot expose the signed-out source', async () => {
  const h = fixture();
  try {
    const old = h.chat();
    assert.ok((await old.photos()).length);
    const wall = (await old.rideWalls())[0];
    assert.ok((await old.galleryForSite()).length);
    await h.club().signOut(); h.render();
    assert.deepEqual(await old.photos(), []);
    assert.equal((await old.searchPhotos({})).total, 0);
    assert.equal((await old.searchAlbums({})).total, 0);
    assert.deepEqual((await old.searchOptions()).authorIds, []);
    assert.deepEqual(await old.rideWalls(), []);
    await assert.rejects(old.rideWall(wall.ride.id));
    assert.deepEqual(await old.galleryForSite(), []);
    await assert.rejects(old.mediaUrl('demo/servo-night.jpg'));
  } finally { h.end(); }
});

test('fix1 retained same-owner photo readers stop resolving a removed local gallery source', async () => {
  const h = fixture();
  try {
    const session = h.chat().gallerySession('synthetic-photo', {
      rideId: 'r-past-1', albumChosen: true, caption: 'Synthetic marker', websiteOk: true, consent: true, requireRecentAlbum: false,
      files: [{ id: 'one', label: 'Photo', media: { kind: 'photo', uri: 'file:///synthetic-private.jpg',
        width: 4, height: 4, fileSize: 50, durationMs: null, mimeType: 'image/jpeg' } }],
    });
    assert.equal((await session.submit())?.count, 1); h.render();
    const retained = h.chat();
    const file = (await retained.galleryForSite()).find(item => item.caption === 'Synthetic marker')!;
    assert.equal(await retained.mediaUrl(file.path), 'file:///synthetic-private.jpg');
    assert.ok((await retained.rideWall('r-past-1')).media.some(item => item.id === file.id));
    await retained.removeGalleryItem(file.id);
    assert.ok(!(await retained.photos()).some(item => item.id === file.id));
    assert.equal((await retained.searchPhotos({ query: 'Synthetic marker' })).total, 0);
    assert.ok(!(await retained.rideWall('r-past-1')).media.some(item => item.id === file.id));
    assert.ok(!(await retained.galleryForSite()).some(item => item.id === file.id));
    await assert.rejects(retained.mediaUrl(file.path));
  } finally { h.end(); }
});

test('ordinary DM and Home Safe share messages, receipts, reports and current deletion state', async () => {
  const h = fixture();
  try {
    assert.ok(h.chat().homeSafe, 'actual chat context exposes its Home Safe capability');
    const initial = h.chat();
    await h.home().begin(['m-spanner']);
    h.render();
    const receipt = h.home().snapshot.receipt!;
    const { conversationId: thread, messageId: message } = receipt.items[0];
    assert.ok(thread && message);
    assert.equal(h.chat().messages(thread).find(m => m.id === message)?.authorId, 'm-torque');
    assert.equal(await initial.openDirect('m-spanner'), thread);
    await initial.send(thread, 'ordinary', [], null);
    await initial.edit(message, 'edited');
    h.render();
    assert.deepEqual(h.chat().messages(thread).map(m => m.body), ['edited', 'ordinary']);
    h.signIn('m-spanner');
    await h.chat().report(message, 'review this');
    h.render();
    assert.ok(!h.chat().messages(thread).some(m => m.id === message));
    h.signIn('m-torque');
    await h.chat().remove(message);
    await h.chat().openDirect('m-spanner');
    assert.equal((await h.chat().homeSafe.checkHomeSafe(receipt.requestId))?.items[0].outcome, 'removed');
  } finally { h.end(); }
});

test('retained ordinary mutation cannot write for a replacement demo persona', async () => {
  const h = fixture();
  try {
    const original = h.chat();
    flushSync(() => { h.club().signInAs('m-rusty'); h.club().signInAs('m-torque'); });
    await assert.rejects(original.openDirect('m-spanner'), /account.*changed/i);
  } finally { h.end(); }
});

test('confirmed deletion purges the unreported source while preserving reported evidence for moderation', async () => {
  const h = fixture();
  try {
    await assert.rejects(h.club().deleteMyAccount());
    await h.home().begin(['m-spanner']); h.render();
    const requestId = h.home().snapshot.receipt!.requestId;
    h.signIn('m-spanner');
    await h.club().acceptPostingRules(); h.render();
    const thread = await h.chat().openDirect('m-rusty');
    await h.chat().send(thread, 'unreported private source', [], null); h.render();
    await h.chat().send(thread, 'reported private source', [], null); h.render();
    const reported = h.chat().messages(thread).find(m => m.body === 'reported private source')!;
    h.signIn('m-rusty'); await h.chat().report(reported.id, 'review');
    h.signIn('m-spanner');
    const retained = h.chat();
    await h.club().deleteMyAccount(); h.render();
    assert.equal(await retained.lookupMessage(reported.id), null);
    assert.deepEqual(retained.messages(thread), []);
    h.signIn('m-rusty');
    assert.equal(h.chat().messages(thread).some(m => m.body === 'unreported private source'), false);
    assert.ok((await h.chat().reports()).some(r => r.message.body === 'reported private source'));
    h.signIn('m-torque');
    assert.deepEqual((await h.chat().homeSafe.checkHomeSafe(requestId))?.items, [
      { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' },
    ]);
  } finally { h.end(); }
});

test('a post-commit chat observer cannot interrupt confirmed demo account cleanup', async () => {
  const h = fixture();
  try {
    h.signIn('m-spanner');
    const off = demoSource.subscribe(() => { throw new Error('observer lost'); });
    try { await h.club().deleteMyAccount(); } finally { off(); }
    h.render();
    assert.equal(h.club().me, null);
    assert.equal(h.club().data.members.find(m => m.id === 'm-spanner')?.approval, 'declined');
  } finally { h.end(); }
});

test('demo persona ABA before React publication cancels the original Send and ordinary callback', async () => {
  const h = fixture();
  try {
    const original = h.chat();
    assert.ok(original.homeSafe);
    const send = h.home().begin(['m-spanner']);
    const guard = original.homeSafe.capture();
    flushSync(() => { h.club().signInAs('m-rusty'); h.club().signInAs('m-torque'); });
    await send;
    assert.equal(guard(), false);
    await assert.rejects(original.openDirect('m-spanner'), /account.*changed/i);
    assert.equal(h.home().snapshot.phase, 'draft');
    assert.equal(h.chat().list.some(s => s.conversation.id === 'direct:m-spanner:m-torque'), false);
  } finally { h.end(); }
});

test('same-owner demo profile refresh preserves a delayed Send but a review switch ends its lifetime', async () => {
  const h = fixture();
  try {
    assert.ok(h.chat().homeSafe);
    const hash = digest;
    let release!: () => void;
    digest = value => new Promise<string>(resolve => { release = () => { void hash(value).then(resolve); }; });
    const task = h.home().begin(['m-spanner']);
    await settle();
    const guard = h.chat().homeSafe.capture();
    flushSync(() => h.club().demoClearBio!('m-torque'));
    assert.equal(guard(), true);
    release(); await task; h.render();
    assert.equal(h.home().snapshot.phase, 'confirmed');
    digest = hash;
    await mode.startReview();
    assert.equal(guard(), false);
    h.render();
    assert.equal(h.home().snapshot.receipt, null);
  } finally { await mode.endReview(); h.end(); }
});

test('a recipient suspension during the demo digest refuses the send before React publishes the new directory', async () => {
  const h = fixture();
  const hash = digest;
  let release!: () => void;
  digest = value => new Promise<string>(resolve => { release = () => { void hash(value).then(resolve); }; });
  try {
    const pending = h.home().begin(['m-spanner']);
    await settle();
    const suspended = h.club().suspendAccess('m-spanner');
    release(); await suspended; await pending; h.render();
    assert.equal(h.home().snapshot.phase, 'refused');
    assert.equal(h.chat().list.some(row => row.conversation.id === 'direct:m-spanner:m-torque'), false);
  } finally { digest = hash; h.end(); }
});

test('the initiating live Send captures storage before dispatch even if auth events have not arrived', async () => {
  await storage.storage.setItem('auth', JSON.stringify(session()));
  const h = await liveFixture();
  const saved = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('null'); };
  try {
    const oldKey = h.home().snapshot.sessionKey;
    const task = h.home().begin([peer]);
    const away = storage.storage.setItem('auth', JSON.stringify({ user: { id: other }, access_token: 'synthetic-b' }));
    const back = storage.storage.setItem('auth', JSON.stringify(session()));
    await Promise.all([away, back, task]); h.render();
    assert.equal(calls, 0);
    assert.equal(h.home().snapshot.phase, 'draft');
    assert.notEqual(h.home().snapshot.sessionKey, oldKey);
  } finally { globalThis.fetch = saved; h.end(); }
});

test('live confirmed receipt survives ordinary list failure, and audited first refusal clears the attempt', async () => {
  await storage.storage.setItem('auth', JSON.stringify(session()));
  const h = await liveFixture();
  const before = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls++;
    const args = JSON.parse(String(init?.body));
    const body = calls === 1 ? { request_id: args.p_request, declared_at: args.p_declared_at, recorded_at: args.p_declared_at,
      total: 1, items: [{ recipient_id: peer, conversation_id: randomUUID(), message_id: randomUUID(), outcome: 'saved' }] }
      : { code: 'P0001', message: HOME_SAFE_RECIPIENTS_CHANGED };
    return new Response(JSON.stringify(body), { status: calls === 1 ? 200 : 400, headers: { 'content-type': 'application/json' } });
  };
  try {
    assert.ok(h.chat().homeSafe);
    await settle();
    const beforeSend = listAttempts;
    await h.home().begin([peer]); h.render();
    assert.equal(listAttempts, beforeSend + 1);
    assert.equal(h.home().snapshot.phase, 'confirmed');
    await h.home().begin([peer]); h.render();
    assert.equal(h.home().snapshot.phase, 'refused');
    assert.equal(h.home().snapshot.error?.message, HOME_SAFE_RECIPIENTS_CHANGED);
    assert.equal(h.home().snapshot.intent, null);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = before; h.end(); }
});

test('store observer loss, hard DM deletion and reopening recover the original tuple without restoring a message', async () => {
  const h = fixture();
  try {
    const off = demoSource.subscribe(() => { throw new Error('observer lost'); });
    await h.home().begin(['m-spanner']); h.render();
    off();
    const pending = h.home().snapshot;
    assert.equal(pending.phase, 'unconfirmed');
    assert.ok(pending.intent);
    const original = await h.chat().homeSafe.checkHomeSafe(pending.intent.requestId);
    const chatId = original!.items[0].conversationId!;
    demoSource.setChat(chat => ({ ...chat, conversations: chat.conversations.filter(c => c.id !== chatId),
      messages: chat.messages.filter(m => m.conversationId !== chatId) }));
    assert.equal(await h.chat().openDirect('m-spanner'), chatId);
    await h.home().retry(); h.render();
    assert.deepEqual(h.home().snapshot.receipt?.items, [
      { recipientId: 'm-spanner', conversationId: null, messageId: null, outcome: 'removed' },
    ]);
    assert.equal(h.home().snapshot.receipt?.requestId, pending.intent.requestId);
    assert.deepEqual(h.chat().messages(chatId), []);
  } finally { h.end(); }
});

test('both public capabilities reject expired initiating guards even with the same current owner', async () => {
  const saved = globalThis.fetch;
  let dispatched = 0;
  globalThis.fetch = async () => { dispatched++; throw new Error('unexpected call'); };
  try {
    for (const isLive of [false, true]) {
      const h = isLive ? await liveFixture() : fixture();
      try {
        const api = h.chat().homeSafe;
        const requestId = randomUUID();
        const intent = { requestId, recipientIds: [isLive ? peer : 'm-spanner'], declaredAt: new Date().toISOString() };
        await assert.rejects(api.sendHomeSafe(intent, () => false), { kind: 'account_changed' });
        await assert.rejects(api.checkHomeSafe(requestId, () => false), { kind: 'account_changed' });
        if (!isLive) assert.equal(await api.checkHomeSafe(requestId), null);
      } finally { h.end(); }
    }
    assert.equal(dispatched, 0);
  } finally { globalThis.fetch = saved; }
});

test('App scopes the foreground controller above navigation and replaces demo sources after batched review switches', async () => {
  live = false;
  let club!: ClubContextValue, chat!: ChatContextValue, home!: ReturnType<typeof feature.useHomeSafe>;
  function Screen() {
    const c = useClub(), api = useChat(), view = feature.useHomeSafe();
    useLayoutEffect(() => { club = c; chat = api; home = view; });
    return null;
  }
  for (const [path, name] of [
    ['./GuestEventPassProvider', 'GuestEventPassProvider'], ['./rideVoice', 'RideVoiceProvider'],
    ['./social/SocialProvider', 'SocialProvider'], ['./lending/LendingProvider', 'LendingProvider'],
    ['./MemberBookmarksProvider', 'MemberBookmarksProvider'], ['./BikeMaintenanceProvider', 'BikeMaintenanceProvider'],
    ['../ui/Toast', 'ToastProvider'],
  ]) substitute(path, { [name]: Pass });
  substitute('./maintenanceCostsProvider', { MaintenanceCostsProvider: Pass, MaintenanceCostsLifetimeProvider: Pass });
  substitute('./maintenanceAttachmentsProvider', { MaintenanceAttachmentsProvider: Pass, MaintenanceAttachmentsLifetimeProvider: Pass });
  substitute('expo-status-bar', { StatusBar: () => null });
  substitute('react-native-safe-area-context', { SafeAreaProvider: Pass,
    SafeAreaInsetsContext: React.createContext(null), useSafeAreaInsets: () => ({ top: 0 }) });
  let visit!: (open: boolean) => void;
  function Navigator() {
    const [open, setOpen] = React.useState(true);
    useLayoutEffect(() => { visit = setOpen; }, []);
    return open ? el(Screen) : null;
  }
  substitute('../navigation/RootNavigator', { RootNavigator: Navigator });
  for (const name of ['DemoBar', 'RefreshBanner', 'UpdateReadyStrip', 'ShareWaitingStrip']) {
    substitute('../ui/' + name, { [name]: () => null });
  }
  substitute('../ui/WillyWeatherCredit', { WillyWeatherLoadingCredit: () => null });
  substitute('../ui/DeviceCleanupNotice', { useDeviceCleanupPending: () => false, DeviceCleanupNotice: () => null });
  substitute('../useAppFonts', { useAppFonts: () => true });
  substitute('./appUpdate', { useUpdateReady: () => false });
  substitute('./shareIn', { useWaitingShare: () => null });
  const App = req('../../App').default;
  const root = createRoot(container());
  try {
    flushSync(() => root.render(el(App)));
    flushSync(() => club.signInAs('m-torque'));
    await home.begin(['m-spanner']); await settle();
    const originalKey = home.snapshot.sessionKey;
    flushSync(() => visit(false));
    flushSync(() => visit(true));
    assert.equal(home.snapshot.sessionKey, originalKey);
    const old = chat;
    assert.equal(home.snapshot.phase, 'confirmed');
    const request = home.snapshot.receipt!.requestId;
    flushSync(() => { void mode.startReview(); void mode.endReview(); });
    assert.equal(old.homeSafe.capture()(), false);
    flushSync(() => club.signInAs('m-torque'));
    assert.equal(home.snapshot.phase, 'draft');
    assert.equal(await chat.homeSafe.checkHomeSafe(request), null);
    assert.equal(chat.list.some(row => row.conversation.id === 'direct:m-spanner:m-torque'), false);
  } finally { root.unmount(); }
});

test('auth ABA during a live response suppresses the receipt and invalidates retained capability methods', async () => {
  const h = await liveFixture();
  const before = globalThis.fetch;
  let release!: () => void;
  let calls = 0;
  globalThis.fetch = async () => { calls++; await new Promise<void>(done => { release = done; }); return new Response('null'); };
  try {
    const api = h.chat().homeSafe;
    assert.ok(api);
    const guard = api.capture();
    authEvent(actor);
    assert.equal(guard(), true);
    const task = h.home().begin([peer]);
    await settle();
    assert.equal(calls, 1);
    authEvent(other); authEvent(actor);
    assert.equal(guard(), false);
    release(); await task; h.render();
    assert.equal(h.home().snapshot.phase, 'draft');
    await assert.rejects(api.checkHomeSafe(randomUUID(), guard), { kind: 'account_changed' });
    assert.equal(calls, 1);
  } finally { globalThis.fetch = before; h.end(); }
});

for (const nextOwner of [null, other]) {
  test(`a newer ${nextOwner ? 'replacement sign-in' : 'same-null sign-out'} wins over a delayed live startup session`, async () => {
    await liveVoteSnooze.setOwner(null);
    authOwner = actor;
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const delayed = new Promise<void>(resolve => { release = resolve; });
    readCachedOwner = async read => {
      enter();
      await delayed;
      return read();
    };
    const h = fixture(true);
    try {
      await entered;
      assert.equal(h.club().loading, true);
      liveMemberId = nextOwner ?? actor;
      authEvent(nextOwner);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      release();
      await settle();
      h.render();
      assert.equal(h.club().loading, false);
      assert.equal(h.club().loadError, null);
      assert.equal(h.club().me?.id ?? null, nextOwner);
      assert.equal(liveVoteSnooze.snapshot().owner?.id ?? null, nextOwner);
    } finally {
      release();
      h.end();
      readCachedOwner = undefined;
      liveMemberId = actor;
      authOwner = actor;
      await liveVoteSnooze.setOwner(null);
    }
  });
}

test('automatic recovery of a saved live session shows its cached club before the first network response', async () => {
  const cached = buildDemoData(now);
  const cachedName = 'Cached road name';
  cached.members = [{ ...cached.members[0], id: actor, status: 'full', roadName: cachedName }];
  asyncStorageDisk = new Map();
  await cacheModule.createClubCache(asyncStorage).save(actor, cached, now.toISOString());

  authOwner = actor;
  const getSession = client.auth.getSession;
  let recovered = false;
  client.auth.getSession = async () => {
    const result = await getSession();
    if (!recovered) {
      recovered = true;
      // The SDK notifies its subscribers during recovery, before getSession resolves.
      authEvent(actor);
    }
    return result;
  };
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const network = new Promise<void>(resolve => { release = resolve; });
  beforeClubLoad = async () => { enter(); await network; };

  const h = fixture(true);
  try {
    await entered;
    await settle();
    h.render();
    assert.equal(recovered, true);
    assert.equal(h.club().loading, false, 'the cached club is usable while the first fetch is pending');
    assert.equal(h.club().me?.id, actor);
    assert.equal(h.club().me?.roadName, cachedName);
    assert.equal(liveVoteSnooze.snapshot().owner?.id, actor);
    release();
    await settle();
    h.render();
    assert.equal(h.club().me?.id, actor);
    assert.notEqual(h.club().me?.roadName, cachedName, 'the network result replaces the cached member');
  } finally {
    release();
    await settle();
    h.end();
    beforeClubLoad = undefined;
    client.auth.getSession = getSession;
    asyncStorageDisk = undefined;
    await liveVoteSnooze.setOwner(null);
  }
});

test('an offline cached profile and expired stored credential cannot open a strict session capture', async () => {
  const data = buildDemoData(now);
  data.members = [{ ...data.members[0], id: actor, status: 'full', roadName: 'Saved member' }];
  asyncStorageDisk = new Map();
  await cacheModule.createClubCache(asyncStorage).save(actor, data, now.toISOString());
  tokenOverride = sessionToken(other, 1);
  await storage.storage.setItem('auth', JSON.stringify(session()));
  const getSession = client.auth.getSession;
  client.auth.getSession = async () => {
    await storage.storage.getItem('auth');
    return { data: { session: null }, error: new Error('Network request failed') };
  };
  const h = fixture(true);
  try {
    await settle(); h.render();
    assert.equal(h.club().me?.roadName, 'Saved member');
    assert.equal(h.liveLifetime().captureSessionIdentity()(), false);
  } finally { h.end(); client.auth.getSession = getSession; asyncStorageDisk = undefined; tokenOverride = undefined; }
});
