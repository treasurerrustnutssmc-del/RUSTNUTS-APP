import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement as el, useLayoutEffect, type ReactNode } from 'react';
import type { PickedMedia } from '../domain/chat';
import type { Member, Position } from '../domain/types';
import { createAppMode } from './appMode';
import { ClubContext, useClub, type ClubContextValue } from './clubContext';
import { buildDemoData } from './demoData';
import type { FeedbackRow } from './feedbackData';
import { friendlyError } from './friendlyError';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createDemoHomeSafeLifetime, createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';

const req = createRequire(import.meta.url);
type TestRoot = { render(node: ReactNode): void; unmount(): void };
const { createRoot } = req('react-dom/client') as { createRoot(element: EventTarget): TestRoot };
const { flushSync } = req('react-dom') as { flushSync<T>(run: () => T): T };
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml',
});
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win });

function substitute(name: string, exports: unknown) {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
}

const storageKey = 'feedback-test-auth';
const empty = { getItem: () => null, setItem() {}, removeItem() {} };
const mode = createAppMode({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, true);
const now = new Date();
const seed = buildDemoData(now);
const actorA = { ...seed.members.find(member => member.id === 'm-crank')!, id: 'actor-a' };
const actorB = { ...seed.members.find(member => member.id === 'm-kerry')!, id: 'actor-b' };
const sessionA = '00000000-0000-4000-8000-000000000001';
const sessionB = '00000000-0000-4000-8000-000000000002';
const replacementSession = '00000000-0000-4000-8000-000000000003';
const receipt = '00000000-0000-4000-8000-000000000004';
const draft = { kind: 'idea', body: '  A better list  ', whereInApp: '  Rides  ' };
const photo: PickedMedia = {
  uri: 'synthetic:photo', kind: 'photo', width: 10, height: 20, durationMs: null, fileSize: 3, mimeType: 'image/jpeg',
};
const file = { bytes: new Uint8Array([8, 4, 2]).buffer, contentType: 'image/jpeg', width: 10, height: 20 };
const changed = /account changed/i;
const unconfirmed = 'We couldn’t confirm whether it was sent. Check Your feedback before sending again.';

function credential(owner: string, sessionId?: string, iat = 1) {
  const payload = Buffer.from(JSON.stringify({ sub: owner, session_id: sessionId, iat })).toString('base64url');
  return { user: { id: owner }, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.eA` };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

type RequestRecord = { name: string; method: string; bearer: string | null; body: unknown; upsert: string | null; contentType: string | null };
type Reply = (request: RequestRecord) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refusal = { code: 'P0001', message: 'That screenshot didn’t upload. Try again.', details: null, hint: null };
const row = (owner: Member, body: string): FeedbackRow => ({
  id: receipt, member_id: owner.id, member_name: owner.fullName, member_email: null, kind: 'idea', body, where_in_app: null,
  screenshot_path: null, app_version: '1.2.3', build: 'embedded', device: 'web', status: 'new', reply: null, replied_at: null,
  created_at: now.toISOString(),
});

function ordinaryReply(request: RequestRecord) {
  if (request.name.startsWith('feedback-media/')) return json({ Key: request.name, Id: receipt });
  if (request.name === 'feedback-media' && request.method === 'DELETE') return json([]);
  if (request.name === 'send_app_feedback') return json(receipt);
  if (request.name === 'list_app_feedback') return json([]);
  throw new Error(`Unexpected request ${request.method} ${request.name}`);
}

let storage: ReturnType<typeof createGuardedAuthStorage>;
let sdkSession: ReturnType<typeof credential>;
let sessionGate: Promise<void> | undefined;
let photoGate: Promise<void> | undefined;
let photoStarted: (() => void) | undefined;
let authLookups: number;
let liveStorageCalls: number;
let photoCalls: number;
let reply: Reply;
let requests: RequestRecord[];

substitute('expo-constants', { __esModule: true, default: { expoConfig: { version: '1.2.3' } } });
substitute('expo-updates', { updateId: null, isEmbeddedLaunch: true });
substitute('react-native', { Platform: { OS: 'web' } });
substitute('./reviewMode', { appMode: mode, liveDataOn: mode.liveDataOn, demoSession: { now: () => now } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local-only' });
substitute('./chat/media', { prepareUpload: async () => {
  photoCalls++;
  photoStarted?.();
  await photoGate;
  return { file, poster: null };
} });
substitute('./supabase', {
  accountAuthStorage: () => { liveStorageCalls++; assert.ok(mode.liveDataOn()); return storage; },
  friendlyError,
  supabase: () => {
    assert.ok(mode.liveDataOn());
    return {
      auth: { getSession: async () => {
        authLookups++;
        const session = sdkSession;
        await sessionGate;
        return { data: { session }, error: null };
      } },
      // The original shared RPC route can exercise the baseline without reaching a real service.
      rpc: async (name: string, body?: unknown) => {
        const request = { name, method: 'POST', bearer: null, body, upsert: null, contentType: null };
        requests.push(request);
        const response = await reply(request);
        const payload = await response.json();
        return { data: response.ok ? payload : null, error: response.ok ? null : payload };
      },
      storage: { from: (bucket: string) => ({
        upload: async (path: string, body: ArrayBuffer, { upsert, contentType }: { upsert: boolean; contentType: string }) => {
          const request = { name: `${bucket}/${path}`, method: 'POST', bearer: null, body, upsert: String(upsert), contentType };
          requests.push(request);
          await reply(request);
          return { error: null };
        },
        remove: async () => { requests.push({ name: bucket, method: 'DELETE', bearer: null, body: null, upsert: null, contentType: null }); },
      }) },
    };
  },
});
const feedback: typeof import('./feedback') = req('./feedback');

async function mount(t: TestContext, { demo = false, keeper = false, owner }: { demo?: boolean; keeper?: boolean; owner?: Member } = {}) {
  if (demo) await mode.startReview(); else await mode.endReview();
  await mode.load();
  storage = createGuardedAuthStorage(empty, storageKey);
  sessionGate = photoGate = undefined;
  photoStarted = undefined;
  authLookups = liveStorageCalls = photoCalls = 0;
  reply = ordinaryReply;
  requests = [];
  let me = owner ?? (demo ? actorB : actorA);
  let members = [actorA, actorB];
  const seats: Position[] = [{ id: 'seat', memberId: actorA.id, chapterId: null, role: 'nec_chair', startedOn: '2025-01-01', endedOn: null }];
  let positions = keeper ? seats : [];
  const live = createLiveHomeSafeLifetime(storage.sessionIdentity);
  const disconnect = live.connectSessionIdentity();
  const demoLifetime = createDemoHomeSafeLifetime(me, members);
  const liveSession = (actor: Member, sessionId: string, revision = 1) => {
    sdkSession = credential(actor.id, sessionId, revision);
    const writing = storage.storage.setItem(storageKey, JSON.stringify(sdkSession));
    live.session(actor.id);
    live.publishDirectory(members, actor.id);
    return writing;
  };
  if (!demo) await liveSession(me, sessionA);

  const beforeFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    const request = {
      name: decodeURIComponent(path.replace(/^.*\/(?:rpc|object)\//, '')),
      method: init?.method ?? 'GET', bearer: headers.get('Authorization'), body,
      upsert: headers.get('x-upsert'), contentType: headers.get('Content-Type'),
    };
    requests.push(request);
    return reply(request);
  };
  const root = createRoot(container());
  t.after(() => {
    flushSync(() => root.unmount());
    disconnect();
    globalThis.fetch = beforeFetch;
  });

  let value!: ReturnType<typeof feedback.useFeedback>;
  let firstFrame!: ReturnType<typeof feedback.useFeedback>;
  function Probe() {
    const next = feedback.useFeedback();
    useLayoutEffect(() => { value = next; firstFrame ??= next; });
    return null;
  }
  function withClub(child: ReactNode) {
    const club = { me, isDemo: demo, data: { ...seed, members, positions } } as ClubContextValue;
    return el(ClubContext.Provider, { value: club },
      demo ? el(DemoHomeSafeLifetime.Provider, { value: demoLifetime }, child) : el(LiveHomeSafeLifetime.Provider, { value: live }, child));
  }
  function render(show = true) {
    firstFrame = undefined!;
    flushSync(() => root.render(withClub(show ? el(Probe) : null)));
    return firstFrame;
  }
  const settle = async () => { await new Promise<void>(resolve => setImmediate(resolve)); render(); };
  render();
  await settle();
  requests.length = 0;
  authLookups = 0;
  return {
    view: () => value, liveSession, render, settle,
    screen() {
      const { fixture } = req('../screens/feedbackRequests.testkit.cjs');
      const screen = fixture({ withClub, useClub, useFeedback: feedback.useFeedback });
      t.after(() => screen.dispose());
      return screen;
    },
    show(actor: Member) { me = actor; return render(); },
    select(actor: Member) { demoLifetime.select(actor.id); me = actor; render(); },
    suspend() {
      me = { ...me, approval: 'suspended' };
      members = members.map(member => member.id === me.id ? me : member);
      if (demo) demoLifetime.updateMembers(members); else live.publishDirectory(members, me.id);
    },
    seat(held: boolean) { positions = held ? seats : []; return render(); },
  };
}

const sendNames = () => requests.filter(request => request.name !== 'list_app_feedback').map(request => request.name);

for (const screenshot of [null, photo]) test(`a confirmed ${screenshot ? 'photo' : 'text'} send uses one session and the existing RPC payload`, async t => {
  const h = await mount(t);
  const token = sdkSession.access_token;
  await h.view().send(draft, screenshot);
  await h.settle();
  assert.equal(authLookups, 1);
  const [send, list] = requests.slice(screenshot ? 1 : 0);
  const upload = screenshot ? requests[0] : null;
  const path = upload?.name.slice('feedback-media/'.length) ?? null;
  assert.deepEqual(requests.map(request => request.name), [...(upload ? [upload.name] : []), 'send_app_feedback', 'list_app_feedback']);
  assert.equal(send.method, 'POST');
  assert.deepEqual(send.body, {
    p_kind: 'idea', p_body: 'A better list', p_where: 'Rides', p_screenshot_path: path,
    p_app_version: '1.2.3', p_build: 'embedded', p_device: 'web',
  });
  assert.equal(send.bearer, `Bearer ${token}`);
  assert.equal(list.name, 'list_app_feedback');
  assert.equal(list.bearer, `Bearer ${token}`);
  if (upload) {
    assert.match(upload.name, /^feedback-media\/actor-a\/[\da-f]{32}\.jpg$/);
    assert.equal(upload.method, 'POST');
    assert.deepEqual(upload.body, file.bytes);
    assert.equal(upload.contentType, 'image/jpeg');
    assert.equal(upload.upsert, 'false');
    assert.equal(upload.bearer, `Bearer ${token}`);
  }
});

for (const boundary of ['A to B to A', 'same member with replacement session']) test(`${boundary} during getSession retires the initiating sender`, async t => {
  const h = await mount(t);
  const old = h.view();
  const gate = deferred<void>();
  sessionGate = gate.promise;
  const result = assert.rejects(old.send(draft, null), changed);
  if (boundary === 'A to B to A') {
    void h.liveSession(actorB, sessionB);
    void h.liveSession(actorA, sessionA);
  } else void h.liveSession(actorA, replacementSession);
  const stillCurrent = old.formScope?.current();
  sessionGate = undefined;
  gate.resolve();
  await result;
  assert.equal(stillCurrent, false);
  await h.settle();
  assert.notEqual(h.view().formScope.key, old.formScope.key);
  await assert.rejects(old.send(draft, null), changed);
  assert.deepEqual(sendNames(), []);
});

for (const sid of [undefined, replacementSession]) test(`matching member with ${sid ? 'a mismatched' : 'no'} session claim cannot dispatch`, async t => {
  const h = await mount(t);
  sdkSession = credential(actorA.id, sid);
  await assert.rejects(h.view().send(draft, photo), changed);
  await assert.rejects(h.view().send(draft, null), changed);
  assert.deepEqual(requests, []);
  assert.equal(photoCalls, 0);
});

test('the same session can renew its token without replacing the mounted form', async t => {
  const h = await mount(t);
  const old = h.view();
  await h.liveSession(actorA, sessionA, 2);
  h.render();
  assert.equal(h.view().formScope.key, old.formScope.key);
  assert.equal(old.formScope.current(), true);
  await old.send(draft, null);
  assert.equal(requests[0].bearer, `Bearer ${sdkSession.access_token}`);
});

test('a form retired during photo preparation cannot upload', async t => {
  const h = await mount(t);
  const started = deferred<void>(), prepared = deferred<void>();
  photoStarted = started.resolve;
  photoGate = prepared.promise;
  let current = true;
  const result = assert.rejects(h.view().send(draft, photo, () => current), changed);
  await started.promise;
  current = false;
  prepared.resolve();
  await result;
  assert.deepEqual(requests, []);
});

test('approval loss while the upload completes stops submit and cleanup', async t => {
  const h = await mount(t);
  const started = deferred<void>(), uploaded = deferred<Response>();
  reply = request => {
    if (!request.name.startsWith('feedback-media/')) return ordinaryReply(request);
    started.resolve();
    return uploaded.promise;
  };
  const result = assert.rejects(h.view().send(draft, photo), changed);
  await started.promise;
  h.suspend();
  uploaded.resolve(json({ Key: requests[0].name, Id: receipt }));
  await result;
  assert.equal(sendNames().length, 1);
  assert.match(sendNames()[0], /^feedback-media\/actor-a\//);
});

test('the actual SDK fetch boundary checks immediately before a text dispatch', async t => {
  const h = await mount(t);
  const prior = Headers.prototype.get;
  let reached = false;
  Headers.prototype.get = function (name: string) {
    const value = prior.call(this, name);
    // The pinned client has populated these request headers after its async access-token step.
    if (!reached && name.toLowerCase() === 'authorization' && value && this.has('apikey')) {
      reached = true;
      void h.liveSession(actorA, replacementSession);
    }
    return value;
  };
  try {
    await assert.rejects(h.view().send(draft, null), changed);
    assert.equal(reached, true);
    assert.deepEqual(sendNames(), []);
  } finally {
    Headers.prototype.get = prior;
  }
});

for (const result of ['confirmed', 'refused']) test(`a dispatched ${result} report cannot publish, refresh or clean up in the next scope`, async t => {
  const h = await mount(t);
  const entered = deferred<void>(), response = deferred<Response>();
  reply = request => {
    if (request.name === 'send_app_feedback') { entered.resolve(); return response.promise; }
    return request.name === 'list_app_feedback' ? json([row(actorB, 'Replacement member history')]) : ordinaryReply(request);
  };
  const old = h.view();
  const sending = assert.rejects(old.send(draft, photo), changed);
  await entered.promise;
  await h.liveSession(actorB, sessionB);
  h.show(actorB);
  await h.settle();
  const before = requests.slice();
  response.resolve(result === 'confirmed' ? json(receipt) : json(refusal, 400));
  await sending;
  await old.refresh();
  assert.deepEqual(requests, before);
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Replacement member history']);
});

test('a definite RPC refusal deletes its orphan with the initiating bearer and preserves the refusal cause', async t => {
  const h = await mount(t);
  const token = sdkSession.access_token;
  reply = request => request.name === 'send_app_feedback' ? json(refusal, 400) : ordinaryReply(request);
  await assert.rejects(h.view().send(draft, photo), { message: refusal.message, cause: refusal });
  const [upload, send, remove] = requests;
  assert.deepEqual(requests.map(request => request.name), [upload.name, 'send_app_feedback', 'feedback-media']);
  assert.equal(remove.method, 'DELETE');
  assert.deepEqual(remove.body, { prefixes: [upload.name.slice('feedback-media/'.length)] });
  assert.deepEqual([upload.bearer, send.bearer, remove.bearer], Array(3).fill(`Bearer ${token}`));
  assert.equal(authLookups, 1);
});

for (const outcome of ['network loss', 'upstream failure', 'empty receipt', 'invalid receipt']) test(`a dispatched ${outcome} is ambiguous and leaves its photo alone`, async t => {
  const h = await mount(t);
  reply = request => {
    if (request.name !== 'send_app_feedback') return ordinaryReply(request);
    if (outcome === 'network loss') throw new TypeError('Lost the response');
    if (outcome === 'upstream failure') return json({ message: 'Bad gateway' }, 502);
    return json(outcome === 'empty receipt' ? null : { id: receipt });
  };
  assert.equal(feedback.FEEDBACK_SEND_UNCONFIRMED, unconfirmed);
  await assert.rejects(h.view().send(draft, photo), { message: unconfirmed });
  assert.deepEqual(requests.map(request => request.name), [requests[0].name, 'send_app_feedback']);
  assert.match(requests[0].name, /^feedback-media\//);
});

test('a failed history request after a UUID receipt remains a history-only error', async t => {
  const h = await mount(t);
  reply = request => request.name === 'list_app_feedback'
    ? json({ code: 'PGRST202', message: 'Could not find the function' }, 404)
    : ordinaryReply(request);
  await h.view().send(draft, null);
  await h.settle();
  assert.equal(h.view().loadError, feedback.NOT_ON_YET);
  reply = ordinaryReply;
  await h.view().refresh();
  await h.settle();
  assert.equal(h.view().loadError, null);
  assert.deepEqual(requests.map(request => request.name), ['send_app_feedback', 'list_app_feedback', 'list_app_feedback']);
});

for (const retire of [false, true]) test(`an accepted form releases Send during a held history read and ${retire ? 'suppresses it after remount' : 'publishes it while mounted'}`, async t => {
  const h = await mount(t);
  const screen = h.screen();
  screen.radio('Other').onPress();
  await screen.tick();
  screen.field('What would you like to tell us?').onChangeText('Sent once');
  await screen.tick();
  const started = deferred<void>(), response = deferred<Response>();
  reply = request => {
    if (request.name !== 'list_app_feedback') return ordinaryReply(request);
    started.resolve();
    return response.promise;
  };
  const submitted = screen.button('Send feedback').onPress();
  await started.promise;
  await screen.tick();
  try {
    assert.equal(screen.button('Send feedback').accessibilityState.busy, false, 'UUID receipt releases Send');
    assert.ok(screen.textNodes().includes('Sent to the app team. You can check the status and any reply in Your feedback.'));
    assert.equal(screen.field('Your feedback').value, '');
    if (retire) { screen.render(null); screen.render('form'); }
    screen.field('Your feedback').onChangeText('Another draft');
  } finally {
    response.resolve(json([row(actorA, 'Accepted history')]));
    await submitted;
    await screen.tick();
  }
  await h.settle();
  assert.equal(screen.field('Your feedback').value, 'Another draft');
  assert.equal(screen.textNodes().includes('Accepted history'), !retire);
  assert.deepEqual(h.view().feedback.map(report => report.body), retire ? [] : ['Accepted history']);
  assert.deepEqual(requests.map(request => request.name), ['send_app_feedback', 'list_app_feedback']);
});

for (const keeper of [false, true]) test(`healthy ${keeper ? 'keeper' : 'personal'} history refreshes later remote changes in the same account`, async t => {
  const h = await mount(t, { keeper, owner: keeper ? actorA : actorB });
  const existing = row(actorB, 'A Family report');
  if (!keeper) {
    reply = () => json([existing]);
    await h.view().refresh();
    await h.settle();
    requests.length = 0;
  }
  const screen = h.screen();
  screen.render(keeper ? 'board' : 'form');
  assert.ok(h.view().ready);
  assert.equal(screen.textNodes().includes(existing.body), !keeper);
  const report = { ...existing, status: 'done', reply: 'Latest app team reply' };
  reply = request => request.name === 'list_app_feedback' ? json([report]) : ordinaryReply(request);
  const refresh = screen.button('Refresh feedback');
  assert.ok(refresh?.onPress, 'healthy history has a read action');
  await refresh.onPress();
  await screen.tick();
  assert.ok(screen.textNodes().includes(report.body));
  assert.ok(screen.textNodes().includes(report.reply));
  assert.ok(screen.textNodes().includes('DONE'));
  assert.deepEqual(requests.map(request => request.name), ['list_app_feedback']);
});

test('a replacement account session retires a background read after the UUID already resolved Send', async t => {
  const h = await mount(t);
  const entered = deferred<void>(), original = deferred<Response>(), replacement = deferred<Response>();
  let listCalls = 0;
  reply = request => {
    if (request.name !== 'list_app_feedback') return ordinaryReply(request);
    if (++listCalls === 1) { entered.resolve(); return original.promise; }
    return replacement.promise;
  };
  let accepted = false;
  const sending = h.view().send(draft, null).then(() => { accepted = true; });
  await entered.promise;
  await h.settle();
  assert.equal(accepted, true);
  await sending;
  await h.liveSession(actorA, replacementSession);
  h.render();
  original.resolve(json([row(actorA, 'Prior session response')]));
  await h.settle();
  assert.deepEqual(h.view().feedback, []);
  assert.equal(h.view().ready, false);
  replacement.resolve(json([row(actorA, 'Current session response')]));
  await h.settle();
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Current session response']);
  assert.deepEqual(requests.map(request => request.name), ['send_app_feedback', 'list_app_feedback', 'list_app_feedback']);
});

for (const lateReply of ['rows', 'error'] as const) test(`unmounting retires retained refresh and in-flight ${lateReply} before a same-session remount`, async t => {
  const h = await mount(t);
  reply = () => json([row(actorA, 'Current history')]);
  await h.view().refresh();
  await h.settle();
  const old = h.view();
  const entered = deferred<void>(), late = deferred<Response>();
  reply = () => { entered.resolve(); return late.promise; };
  const inFlight = old.refresh();
  await entered.promise;
  h.render(false);
  h.render();

  late.resolve(lateReply === 'rows' ? json([row(actorA, 'Previous reader history')]) : json(refusal, 400));
  await inFlight;
  await h.settle();
  const afterLate = h.view();
  const before = requests.length;
  reply = () => json([row(actorA, 'Replacement reader history')]);
  await old.refresh();
  const afterRetained = requests.length;
  await h.view().refresh();
  await h.settle();

  assert.deepEqual(afterLate.feedback.map(report => report.body), ['Current history']);
  assert.equal(afterLate.loadError, null);
  assert.equal(afterRetained, before);
  assert.equal(requests.length, before + 1);
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Replacement reader history']);
});

test('a replacement reader loads history when the unmounted reader owned the unresolved initial load', async t => {
  const h = await mount(t);
  await h.liveSession(actorB, sessionB);
  const entered = deferred<void>(), late = deferred<Response>();
  reply = () => { entered.resolve(); return late.promise; };
  h.show(actorB);
  await entered.promise;

  h.render(false);
  reply = () => json([row(actorB, 'Replacement initial history')]);
  h.render();
  await h.settle();
  const replacement = h.view();
  late.resolve(json([row(actorB, 'Unmounted initial history')]));
  await h.settle();

  assert.equal(replacement.ready, true);
  assert.deepEqual(replacement.feedback.map(report => report.body), ['Replacement initial history']);
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Replacement initial history']);
});

test('a suspended live member has settled empty history and cannot dispatch or publish a refresh', async t => {
  const h = await mount(t);
  reply = () => json([row(actorA, 'Approved history')]);
  await h.view().refresh();
  await h.settle();
  const old = h.view();
  const entered = deferred<void>(), late = deferred<Response>();
  reply = () => { entered.resolve(); return late.promise; };
  const inFlight = old.refresh();
  await entered.promise;
  const before = requests.length;

  h.suspend();
  reply = () => json([row(actorA, 'Suspended history')]);
  const firstFrame = h.render();
  await h.view().refresh();
  await old.refresh();
  late.resolve(json([row(actorA, 'Stale approved history')]));
  await inFlight;
  await h.settle();

  assert.equal(requests.length, before);
  for (const view of [firstFrame, h.view()]) {
    assert.equal(view.formScope.current(), false);
    assert.equal(view.ready, true);
    assert.deepEqual(view.feedback, []);
    assert.equal(view.loadError, null);
  }
});

for (const initialFirst of [true, false]) test(`an eligible initial load settles when a retired send refresh finishes ${initialFirst ? 'later' : 'earlier'}`, async t => {
  const h = await mount(t);
  await h.liveSession(actorB, sessionB);
  const initialEntered = deferred<void>(), sendEntered = deferred<void>();
  const initial = deferred<Response>(), sendRefresh = deferred<Response>();
  let listCalls = 0;
  reply = request => {
    if (request.name !== 'list_app_feedback') return ordinaryReply(request);
    if (++listCalls === 1) { initialEntered.resolve(); return initial.promise; }
    sendEntered.resolve();
    return sendRefresh.promise;
  };
  h.show(actorB);
  await initialEntered.promise;
  let current = true;
  const sending = h.view().send(draft, null, () => current);
  await sendEntered.promise;
  current = false;

  if (initialFirst) {
    initial.resolve(json([row(actorB, 'Current reader history')]));
    await h.settle();
  }
  sendRefresh.resolve(json([row(actorB, 'Retired form history')]));
  await sending;
  if (!initialFirst) initial.resolve(json([row(actorB, 'Current reader history')]));
  await h.settle();

  assert.equal(h.view().ready, true);
  assert.equal(h.view().loadError, null);
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Current reader history']);
});

test('an earlier history response cannot replace the newer published result in the same reader', async t => {
  const h = await mount(t);
  const entered = deferred<void>(), late = deferred<Response>();
  reply = () => { entered.resolve(); return late.promise; };
  const earlier = h.view().refresh();
  await entered.promise;
  reply = () => json([row(actorA, 'Newer history')]);
  await h.view().refresh();
  late.resolve(json([row(actorA, 'Earlier history')]));
  await earlier;
  await h.settle();
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Newer history']);
});

test('an approved live Family member can send through their own session', async t => {
  const h = await mount(t, { owner: actorB });
  assert.equal(h.view().formScope.current(), true);
  await h.view().send(draft, null);
  assert.equal(requests[0].name, 'send_app_feedback');
  assert.equal(requests[0].bearer, `Bearer ${credential(actorB.id, sessionA).access_token}`);
});

test('a member or privilege change masks the previous list immediately and suppresses obsolete replies and errors', async t => {
  const h = await mount(t, { keeper: true });
  const privateKeeperRow = { ...row(actorA, 'Previous keeper history'), member_email: 'private@example.invalid' };
  reply = () => json([privateKeeperRow]);
  await h.view().refresh();
  await h.settle();
  assert.equal(h.view().feedback[0].memberEmail, 'private@example.invalid');
  const late = deferred<Response>(), started = deferred<void>();
  reply = () => { started.resolve(); return late.promise; };
  const stale = h.view().refresh();
  await started.promise;
  reply = () => json([row(actorA, 'Current member history')]);
  assert.deepEqual(h.seat(false).feedback, []);
  await h.settle();
  late.resolve(json(refusal, 400));
  await stale;
  assert.equal(h.view().loadError, null);
  assert.deepEqual(h.view().feedback.map(report => report.body), ['Current member history']);
  await h.liveSession(actorB, sessionB);
  reply = () => json([row(actorB, 'New actor history')]);
  assert.deepEqual(h.show(actorB).feedback, []);
  await h.settle();
  assert.deepEqual(h.view().feedback.map(report => report.body), ['New actor history']);
});

test('a demo Family sender saves locally and a retained persona callback cannot send after returning', async t => {
  const h = await mount(t, { demo: true });
  const old = h.view();
  await old.send(draft, photo);
  await h.settle();
  assert.equal(h.view().feedback.find(report => report.body === 'A better list')?.screenshotPath, null);
  h.select(actorA);
  assert.equal(h.view().feedback.some(report => report.body === 'A better list'), false);
  h.select(actorB);
  assert.equal(old.formScope.current(), false);
  await assert.rejects(old.send({ ...draft, body: 'Stale draft' }, null), changed);
  assert.equal(h.view().feedback.filter(report => report.body === 'A better list').length, 1);
  assert.deepEqual(requests, []);
  assert.equal(photoCalls, 0);
  assert.equal(liveStorageCalls, 0);
});

test('live to review to live permanently retires the old sender and reader', async t => {
  const h = await mount(t);
  const old = h.view();
  void mode.startReview();
  void mode.endReview();
  assert.equal(old.formScope.current(), false);
  await h.settle();
  const before = requests.slice();
  await assert.rejects(old.send(draft, null), changed);
  await old.refresh();
  assert.deepEqual(requests, before);
  assert.notEqual(h.view().formScope.key, old.formScope.key);
});
