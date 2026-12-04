import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createElement as el, useLayoutEffect } from 'react';
import type { Member } from '../domain/types';
import { createGalleryUploadNamespace, createGalleryUploadPlan } from '../domain/galleryUploadJournal';
import { ClubContext, type ClubContextValue } from './clubContext';
import { useChat, type ChatContextValue } from './chat/chatContext';
import { useShareInbox } from './shareInbox';
import { createAppMode } from './appMode';
import { fixtureData } from './parityFixture.testkit';
import { createGalleryUploadLocalAdapters } from './galleryUploadJournal';
import { diskFixture, id, guard } from './galleryUploadLocal.testkit';

export { id, guard };
export const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) { const key = req.resolve(name); req.cache[key] = { id: key, filename: key, loaded: true, exports } as NodeJS.Module; }

const project = 'https://synthetic.invalid';
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, true);
const installation = diskFixture();
let adapters: ReturnType<typeof createGalleryUploadLocalAdapters> | null = null;
let authOwner: string | null = null, live = true;
let beforeSession: (() => Promise<void>) | undefined;
const ordinaryCalls: string[] = [];
const authListeners = new Set<(event: string, session: unknown) => void>();
const client = {
  auth: {
    async getSession() { await beforeSession?.(); return { data: { session: authOwner ? { user: { id: authOwner }, access_token: `synthetic-${authOwner}` } : null }, error: null }; },
    onAuthStateChange(callback: (event: string, session: unknown) => void) { authListeners.add(callback); return { data: { subscription: { unsubscribe() { authListeners.delete(callback); } } } }; },
  },
  rpc: async (name: string) => { ordinaryCalls.push(name); return { data: [], error: null }; },
  from: () => ({ select: async () => ({ data: [], error: null }) }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
};
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: (_algo: string, text: string) => createHash('sha256').update(text).digest('hex'),
  digest: async (_algo: string, bytes: ArrayBuffer) => { const out = createHash('sha256').update(new Uint8Array(bytes)).digest(); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength); } });
substitute('react-native', { Platform: { OS: 'ios', select: (values: { ios?: unknown; default?: unknown }) => values.ios ?? values.default },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => new Date('2026-12-03T00:00:00Z') }, liveDataOn: () => live });
substitute('./config', { SUPABASE_URL: project, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic' });
substitute('./supabase', { supabase: () => client, friendlyError: (error: unknown) => error,
  accountAuthStorage: () => ({ capture: () => () => {}, assertBearer() {} }) });
// Install the factory seam before importing any provider/runtime. The returned adapters are real.
substitute('./galleryUploadNative', { createNativeGalleryUploadAdapters: () => { assert.ok(adapters, 'Initialize actual disk adapters before mounting'); return adapters; } });
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
for (const name of ['./chat/demoMedia', './chat/media', './clearChatNotifications', './guestCharityApi', './pushDevice', './reportPdfFile', './boardFilePick']) substitute(name, name.endsWith('demoMedia') ? { DEMO_MEDIA: {} } : {});
substitute('./liveRideSource', { bindDemoLive() {} });
const { ChatProvider } = req('./chat/ChatProvider');
const { LiveHomeSafeLifetime, createLiveHomeSafeLifetime } = req('./homeSafeLifetime') as typeof import('./homeSafeLifetime');
const { galleryUploadRuntime } = req('./galleryUploadRuntime') as typeof import('./galleryUploadRuntime');
const { DemoClubProvider } = req('./DemoClubProvider');
const { LendingHubProvider } = req('./lending/LendingHub');
const { LostPropertyHubProvider } = req('./lostPropertyHub');
const { useClub } = req('./clubContext') as typeof import('./clubContext');

export const tick = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); };
export async function until(predicate: () => boolean, message = 'Provider state did not settle') {
  const deadline = Date.now() + 4000;
  while (!predicate()) { if (Date.now() > deadline) throw Error(message); await tick(); }
}
export async function closeInstallation() { (await installation).fault(); await (await installation).close(); }
export async function deviceOperations() { return [...(await installation).calls]; }
let serial = 100;
export async function providerFixture(status: Member['status'] = 'introduced') {
  live = true; beforeSession = undefined;
  const disk = await installation; disk.fault(); disk.capacity(2 ** 40);
  adapters ??= createGalleryUploadLocalAdapters(disk.disk, disk.preparation);
  const local = adapters, a = id(++serial), b = id(++serial), namespace = createGalleryUploadNamespace(project, a);
  const data = fixtureData();
  const members: Member[] = [{ ...data.members[0], id: a, approval: 'approved', status }, { ...data.members[0], id: b, approval: 'approved', status: 'full' }];
  data.members = members; let me: Member | null = members[0]; authOwner = a;
  const lifetime = createLiveHomeSafeLifetime(); lifetime.publishDirectory(members, a); lifetime.session(a);
  const objects = new Map<string, { bytes: ArrayBuffer; mime: string; metadata: Record<string, unknown> }>();
  const receipts = new Map<string, unknown>(), calls: { path: string; method: string; token: string | null; body?: unknown }[] = [];
  let pauseStorage = false, failPublish = false, deniedValidation = false;
  let serverMembership: Record<string, unknown> = { approval: 'approved', status, account_deleted_on: null };
  let beforeFetch: ((path: string, method: string) => Promise<void>) | undefined;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)), method = init?.method ?? 'GET', headers = new Headers(init?.headers);
    const call = { path: url.pathname, method, token: headers.get('authorization'), body: url.pathname.includes('/rest/') ? JSON.parse(String(init?.body ?? '{}')) : undefined };
    calls.push(call); await beforeFetch?.(url.pathname, method);
    assert.equal(url.origin, project, 'No request may leave the synthetic project');
    if (url.pathname === '/auth/v1/user') return deniedValidation ? Response.json({ msg: 'No access' }, { status: 401 }) : Response.json({ id: authOwner, aud: 'authenticated' });
    if (url.pathname.endsWith('/rpc/gallery_albums')) return deniedValidation ? Response.json({ code: '42501', message: 'Not approved' }, { status: 403 }) : Response.json([]);
    if (url.pathname === '/rest/v1/members') return Response.json([{ id: authOwner, ...serverMembership }]);
    if (url.pathname.endsWith('/rpc/submit_gallery_batch')) {
      const payload = call.body as { p_request: string; p_items: unknown[] };
      const previous = receipts.get(payload.p_request); if (previous) assert.deepEqual(payload, previous); else receipts.set(payload.p_request, payload);
      if (failPublish) throw Error('Synthetic receipt reply lost');
      return Response.json({ count: payload.p_items.length });
    }
    assert.ok(url.pathname.startsWith('/storage/v1/object/'), `Unexpected gallery request: ${url.pathname}`);
    const path = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\/object\/(?:info\/)?chat-media\/?/, ''));
    if (url.pathname.includes('/object/info/')) {
      if (pauseStorage) return Response.json({ statusCode: '503', error: 'offline', message: 'Offline' }, { status: 503 });
      const object = objects.get(path);
      return object ? Response.json({ id: id(8), name: path, bucket_id: 'chat-media', size: object.bytes.byteLength, content_type: object.mime, metadata: object.metadata })
        : Response.json({ statusCode: '404', error: 'not_found', message: 'Missing' }, { status: 404 });
    }
    if (method === 'POST') {
      assert.equal(headers.get('x-upsert'), 'false');
      objects.set(path, { bytes: (init!.body as ArrayBuffer).slice(0), mime: headers.get('content-type')!, metadata: JSON.parse(Buffer.from(headers.get('x-metadata')!, 'base64').toString()) });
      return Response.json({ Id: id(8), Key: `chat-media/${path}` });
    }
    if (method === 'DELETE') { const paths: string[] = JSON.parse(String(init!.body)).prefixes; return Response.json(paths.filter(path => objects.delete(path)).map(name => ({ name }))); }
    const object = objects.get(path); assert.ok(object); return new Response(object.bytes, { headers: { 'content-type': object.mime } });
  };
  let chat!: ChatContextValue, share!: ReturnType<typeof useShareInbox>;
  function Probe() { const c = useChat(), s = useShareInbox(); useLayoutEffect(() => { chat = c; share = s; }); return null; }
  let root: ReturnType<typeof createRoot> | null = null, navigationKey = 0;
  const render = () => flushSync(() => root!.render(el(ClubContext.Provider,
    { value: { data, me, mode: 'live', isDemo: false } as ClubContextValue }, el(LiveHomeSafeLifetime.Provider, { value: lifetime }, el(ChatProvider, null, el(Probe, { key: navigationKey }))))));
  const mount = () => { root = createRoot(container()); render(); };
  const unmount = () => { if (root) { flushSync(() => root!.unmount()); root = null; } };
  const seed = async (owner = a, caption = 'Private saved upload') => {
    const scope = createGalleryUploadNamespace(project, owner), source = await disk.source(`private-${owner}`), fileId = randomUUID(), batchId = randomUUID();
    const file = await local.files.prepare(scope, batchId, { id: fileId, label: 'Photo 1', media: source }, guard);
    const plan = createGalleryUploadPlan({ namespace: scope, batchId, draftId: randomUUID(), requestId: randomUUID(), createdAt: '2026-12-03T00:00:00.000Z',
      rideId: null, caption, websiteOk: true, consent: true, requireRecentAlbum: false, files: [file] });
    return local.journal.seal(plan, guard);
  };
  return { a, b, disk, local, namespace, lifetime, objects, receipts, calls, ordinaryCalls, seed, mount, unmount, render,
    chat: () => chat, share: () => share, runtime: galleryUploadRuntime,
    navigate() { navigationKey++; render(); },
    signIn(owner: string | null) { flushSync(() => { authOwner = owner; me = members.find(m => m.id === owner) ?? null; lifetime.session(owner); lifetime.publishDirectory(members, owner); }); render(); },
    sameOwnerCycle() { flushSync(() => { lifetime.session(null); lifetime.session(a); }); render(); },
    eligibility(approval: Member['approval'], nextStatus = status) {
      members[0] = { ...members[0], approval, status: nextStatus }; me = members[0];
      flushSync(() => lifetime.publishDirectory(members, a)); render();
    },
    pause(value = true) { pauseStorage = value; }, loseReceipt(value = true) { failPublish = value; }, denyRecovery(value = true) { deniedValidation = value; },
    serverEligibility(patch: Record<string, unknown>) { serverMembership = { ...serverMembership, ...patch }; },
    beforeFetch(callback?: typeof beforeFetch) { beforeFetch = callback; }, beforeSession(callback?: typeof beforeSession) { beforeSession = callback; },
    async close() { beforeSession = undefined; beforeFetch = undefined; disk.fault(); unmount(); await tick(); globalThis.fetch = oldFetch; },
  };
}

export function demoProviderFixture() {
  live = false; let club!: ClubContextValue, chat!: ChatContextValue;
  function Probe() { const c = useClub(), h = useChat(); useLayoutEffect(() => { club = c; chat = h; }); return null; }
  const root = createRoot(container());
  flushSync(() => root.render(el(LostPropertyHubProvider, null, el(LendingHubProvider, null, el(DemoClubProvider, null, el(ChatProvider, null, el(Probe)))))));
  return { chat: () => chat, signIn: (owner: string) => flushSync(() => club.signInAs(owner)), close: () => { flushSync(() => root.unmount()); live = true; } };
}
