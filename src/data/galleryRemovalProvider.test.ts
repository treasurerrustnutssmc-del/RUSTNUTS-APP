import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createElement as el, useLayoutEffect } from 'react';
import { ClubContext, useClub, type ClubContextValue } from './clubContext';
import { useChat, type ChatContextValue } from './chat/chatContext';
import { useSocial, type SocialContextValue } from './social/socialContext';
import { createAppMode } from './appMode';
import { fixtureData } from './parityFixture.testkit';
const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'); const { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) { const id = req.resolve(name); req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module; }
const now = new Date('2026-12-03T00:00:00Z');
const appEvents = new Set<(value: string) => void>();
let liveMode = false;
const liveActor = 'aaaaaaaa-1111-4111-8111-111111111111';
const liveClient = {
  auth: { getSession: async () => ({ data: { session: { user: { id: liveActor }, access_token: 'synthetic-A' } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  rpc: async () => ({ data: [], error: null }),
  from: () => ({ select: async () => ({ data: [], error: null }) }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
};
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, true);
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: (_: string, s: string) => createHash('sha256').update(s).digest('hex') });
substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default }, AppState: { currentState: 'active', addEventListener: (_: string, fn: (value: string) => void) => { appEvents.add(fn); return { remove() { appEvents.delete(fn); } }; } } });
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now }, liveDataOn: () => liveMode });
substitute('./supabase', { supabase: () => liveClient, friendlyError: (e: unknown) => e,
  accountAuthStorage: () => ({ capture: () => () => {}, assertBearer() {} }) });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic' });
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
for (const name of ['./chat/demoMedia', './chat/media', './clearChatNotifications', './guestCharityApi', './pushDevice', './reportPdfFile', './boardFilePick']) substitute(name, name.endsWith('demoMedia') ? { DEMO_MEDIA: {} } : {});
substitute('./liveRideSource', { bindDemoLive() {} });
const { DemoClubProvider } = req('./DemoClubProvider');
const { ChatProvider } = req('./chat/ChatProvider');
const { SocialProvider } = req('./social/SocialProvider');
const { LendingHubProvider } = req('./lending/LendingHub');
const { LostPropertyHubProvider } = req('./lostPropertyHub');
const tick = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); };
function fixture() {
  liveMode = false;
  let club!: ClubContextValue, chat!: ChatContextValue, social!: SocialContextValue;
  function Probe() { const c = useClub(), h = useChat(), s = useSocial(); useLayoutEffect(() => { club = c; chat = h; social = s; }); return null; }
  const root = createRoot(container());
  const render = () => flushSync(() => root.render(el(LostPropertyHubProvider, null, el(LendingHubProvider, null, el(DemoClubProvider, null,
    el(ChatProvider, null, el(SocialProvider, null, el(Probe))))))));
  render();
  return { render, club: () => club, chat: () => chat, social: () => social,
    signIn: (id: string) => flushSync(() => club.signInAs(id)), end: () => flushSync(() => root.unmount()) };
}

test('actual demo providers share gallery submission, hiding, board decisions and own history', async () => {
  const h = fixture();
  try {
    h.signIn('m-rusty');
    await h.chat().addToGallery({ rideId: null, caption: 'Test gallery', websiteOk: false, consent: true,
      files: [{ kind: 'photo', uri: 'synthetic-photo', width: 10, height: 10, durationMs: null, mimeType: 'image/jpeg', fileSize: 20 }] });
    await tick(); h.render();
    const photo = (await h.chat().searchPhotos({ query: 'Test gallery' })).items[0]; assert.ok(photo);
    h.signIn('m-spanner');
    assert.ok(h.chat().galleryRemoval, 'Chat must expose the guarded gallery request capability');
    const session = h.chat().galleryRemoval.open(photo.id); session.edit('Please check it');
    const first = session.submit(); const duplicate = session.submit();
    const receipt = await first; assert.equal(await duplicate, null); assert.ok(receipt);
    await tick(); h.render();
    assert.equal((await h.chat().searchPhotos({ query: 'Test gallery' })).total, 0);
    assert.equal(await h.chat().lookupMedia({ kind: 'gallery_media', targetId: photo.id }), null);
    assert.ok(h.social().myOpenReports.some(r => r.kind === 'gallery_media' && r.targetId === photo.id));
    h.signIn('m-torque');
    const reports = await h.social().contentReports(); assert.equal(reports.filter(r => r.id === receipt!.id).length, 1);
    assert.ok(await h.chat().galleryRemoval.reviewMedia(receipt!.id));
    await h.social().resolveContentReport(receipt!.id, false); await tick(); h.render();
    assert.equal(await h.chat().galleryRemoval.reviewMedia(receipt!.id), null);
    h.signIn('m-spanner');
    assert.equal((await h.chat().galleryRemoval.mine()).items[0].outcome, 'dismissed');
    assert.equal((await h.chat().searchPhotos({ query: 'Test gallery' })).total, 1);
    const revision = h.chat().galleryRevision;
    for (const callback of [...appEvents]) callback('active'); await tick(); h.render();
    assert.notEqual(h.chat().galleryRevision, revision, 'foreground must invalidate loaded photo pages and previews');
  } finally { h.end(); }
});

test('actual live gallery provider uses the captured token and refuses dispatch after sign-out and restore during session lookup', async () => {
  liveMode = true;
  const { LiveHomeSafeLifetime, createLiveHomeSafeLifetime } = req('./homeSafeLifetime') as typeof import('./homeSafeLifetime');
  const data = fixtureData(); const me = { ...data.members[0], id: liveActor, approval: 'approved' as const, status: 'full' as const };
  data.members = [me]; const lifetime = createLiveHomeSafeLifetime(); lifetime.publishDirectory([me], me.id); lifetime.session(me.id);
  let chat!: ChatContextValue;
  function Probe() { const api = useChat(); useLayoutEffect(() => { chat = api; }); return null; }
  const root = createRoot(container()); const render = () => flushSync(() => root.render(el(ClubContext.Provider,
    { value: { data, me, mode: 'live' } as ClubContextValue }, el(LiveHomeSafeLifetime.Provider, { value: lifetime }, el(ChatProvider, null, el(Probe))))));
  const originalFetch = globalThis.fetch; const getSession = liveClient.auth.getSession; let dispatches = 0; let token: string | null = null;
  globalThis.fetch = async (_url, init) => { dispatches++; token = new Headers(init?.headers).get('Authorization');
    const body = JSON.parse(String(init?.body)); return Response.json({ id: 'receipt', target_id: body.p_target, reason: body.p_reason,
      created_at: '2026-12-03T00:00:00Z', resolved_at: null, outcome: null }); };
  try {
    render(); await tick(); render();
    const status = await chat.galleryRemoval.request({ targetId: 'gallery', clientRef: 'first-key', reason: 'Reason' });
    assert.equal(status.id, 'receipt'); assert.equal(token, 'Bearer synthetic-A'); assert.equal(dispatches, 1);
    let release!: () => void; let entered!: () => void; const starting = new Promise<void>(done => { entered = done; });
    liveClient.auth.getSession = async () => { entered(); await new Promise<void>(done => { release = done; }); return getSession(); };
    const pending = chat.galleryRemoval.request({ targetId: 'other', clientRef: 'second-key', reason: '' });
    await starting; lifetime.session(null); lifetime.session(liveActor); render(); release();
    await assert.rejects(pending, /account|access/i); assert.equal(dispatches, 1, 'invalidated provider must never dispatch its gallery RPC');
  } finally { liveClient.auth.getSession = getSession; globalThis.fetch = originalFetch; flushSync(() => root.unmount()); liveMode = false; }
});

test('retained request actions cannot dispatch after an actual A to B to A provider cycle', async () => {
  const h = fixture();
  try {
    h.signIn('m-spanner');
    assert.ok(h.chat().galleryRemoval, 'Chat must expose the guarded gallery request capability');
    const api = h.chat().galleryRemoval;
    const before = api.begin();
    h.signIn('m-rusty'); h.signIn('m-spanner');
    assert.throws(before, /account|access/i);
    await assert.rejects(api.mine(undefined, before), /account|access/i);
  } finally { h.end(); }
});

test('actual demo gallery allows approved Introduced viewers, requests, history and own takedown without widening Home Safe', async () => {
  const h = fixture();
  try {
    h.signIn('m-rusty');
    const family = h.club().data.members.find(member => member.status === 'family');
    await h.chat().addToGallery({ rideId: null, caption: 'Introduced viewer source', websiteOk: false, consent: true,
      files: [{ kind: 'photo', uri: 'gallery/synthetic/introduced.jpg', width: 10, height: 10, durationMs: null, mimeType: 'image/jpeg', fileSize: 20 }] });
    await tick(); h.render();
    const photo = (await h.chat().searchPhotos({ query: 'Introduced viewer source' })).items[0]; assert.ok(photo);
    h.signIn('m-ben');
    assert.equal(h.club().me?.status, 'introduced'); assert.equal(h.club().me?.approval, 'approved');
    assert.equal(h.chat().homeSafe.capture()(), false, 'Introduced members remain ineligible for Home Safe');
    const guard = h.chat().galleryRemoval.begin(); guard();
    assert.ok(await h.chat().lookupMedia({ kind: 'gallery_media', targetId: photo.id }));
    assert.ok(await h.chat().mediaUrl(photo.path));
    const session = h.chat().galleryRemoval.open(photo.id); session.edit('Introduced viewer request');
    assert.ok(await session.submit()); await tick(); h.render();
    assert.equal((await h.chat().galleryRemoval.mine()).items[0].reason, 'Introduced viewer request');
    await h.chat().addToGallery({ rideId: null, caption: 'Introduced own source', websiteOk: false, consent: true,
      files: [{ kind: 'photo', uri: 'gallery/synthetic/own.jpg', width: 10, height: 10, durationMs: null, mimeType: 'image/jpeg', fileSize: 20 }] });
    await tick(); h.render();
    const own = (await h.chat().searchPhotos({ query: 'Introduced own source' })).items[0]; assert.ok(own);
    await h.chat().removeGalleryItem(own.id); await tick(); h.render();
    assert.equal(await h.chat().lookupMedia({ kind: 'gallery_media', targetId: own.id }), null);
    for (const denied of [family]) {
      assert.ok(denied); h.signIn(denied.id);
      assert.throws(() => h.chat().galleryRemoval.begin(), /approved|account|access|Sign in/i);
    }
  } finally { h.end(); }
});

test('actual live gallery keeps Introduced eligibility separate from Home Safe and publishes session-only generations', async () => {
  liveMode = true;
  const { LiveHomeSafeLifetime, createLiveHomeSafeLifetime } = req('./homeSafeLifetime') as typeof import('./homeSafeLifetime');
  const data = fixtureData(); let me: import('../domain/types').Member = { ...data.members[0], id: liveActor, approval: 'approved', status: 'introduced' };
  data.members = [me]; const lifetime = createLiveHomeSafeLifetime(); lifetime.publishDirectory([me], me.id); lifetime.session(me.id);
  let chat!: ChatContextValue;
  function Probe() { const api = useChat(); useLayoutEffect(() => { chat = api; }); return null; }
  const root = createRoot(container()); const render = () => flushSync(() => root.render(el(ClubContext.Provider,
    { value: { data, me, mode: 'live' } as ClubContextValue }, el(LiveHomeSafeLifetime.Provider, { value: lifetime }, el(ChatProvider, null, el(Probe))))));
  const originalFetch = globalThis.fetch; const dispatches: string[] = [];
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').at(-1)!; dispatches.push(name);
    if (String(url).includes('/storage/v1/')) return Response.json({ signedURL: '/object/sign/chat-media/gallery/synthetic/photo.jpg?token=synthetic' });
    if (name === 'bookmark_source_media') return Response.json({ id: 'photo', message_id: null, conversation_id: null, author_id: 'owner', kind: 'photo',
      path: 'gallery/synthetic/photo.jpg', poster_path: null, width: 10, height: 10, duration_ms: null, position: 0, gallery: true, created_at: '2026-12-03T00:00:00Z' });
    if (name === 'my_gallery_removal_requests') return Response.json({ items: [], nextCursor: null });
    if (name === 'request_gallery_removal') { const body = JSON.parse(String(init?.body)); return Response.json({ id: 'receipt', target_id: body.p_target,
      reason: body.p_reason || null, created_at: '2026-12-03T00:00:00Z', resolved_at: null, outcome: null }); }
    return Response.json(null);
  };
  try {
    render(); await tick(); render();
    assert.equal(chat.homeSafe.capture()(), false);
    const old = chat.galleryRemoval.begin(); old();
    assert.ok(await chat.lookupMedia({ kind: 'gallery_media', targetId: 'photo' }));
    assert.ok(await chat.mediaUrl('gallery/synthetic/photo.jpg'));
    assert.equal((await chat.galleryRemoval.request({ targetId: 'photo', clientRef: 'introduced-request', reason: '' })).id, 'receipt');
    await chat.galleryRemoval.mine(); await chat.removeGalleryItem('own-photo'); await tick(); render();
    assert.ok(dispatches.includes('remove_gallery_item')); assert.ok(dispatches.includes('my_gallery_removal_requests'));
    const sessionKey = (chat.galleryRemoval as { sessionKey?: number }).sessionKey;
    assert.equal(typeof sessionKey, 'number', 'Gallery display scope needs its own explicit session generation');
    const before = chat.galleryRemoval.begin(); const revision = chat.galleryRevision;
    lifetime.session(null); lifetime.session(liveActor); render();
    assert.notEqual((chat.galleryRemoval as { sessionKey?: number }).sessionKey, sessionKey);
    assert.equal(chat.galleryRevision, revision, 'session invalidation must not depend on a content revision');
    assert.throws(before, /account|access/i);
    const sameAccount = chat.galleryRemoval.begin(); sameAccount();
    me = { ...me, status: 'family' }; data.members = [me]; lifetime.publishDirectory([me], me.id); render();
    assert.throws(() => chat.galleryRemoval.begin(), /approved|account|access/i);
    const introduced = { ...me, status: 'introduced' as const }; lifetime.publishDirectory([introduced], me.id);
    assert.throws(sameAccount, /account|access/i, 'a gallery-ineligible interval cannot revive an old guard');
    me = { ...introduced, approval: 'suspended' }; data.members = [me]; lifetime.publishDirectory([me], me.id); render();
    assert.throws(() => chat.galleryRemoval.begin(), /approved|account|access/i);
  } finally { globalThis.fetch = originalFetch; flushSync(() => root.unmount()); liveMode = false; }
});
