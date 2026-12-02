import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createHomeSafeController } from './homeSafeState';
import { createHomeSafeAuthority, createHomeSafeLiveApi, homeSafeTransport } from './homeSafeLive';

const url = 'https://synthetic.invalid';
const key = 'sb_publishable_synthetic';
const owner = 'aaaaaaaa-1111-4111-8111-111111111111';
const other = 'bbbbbbbb-1111-4111-8111-111111111111';
const requestId = 'cccccccc-1111-4111-8111-111111111111';
const target = 'dddddddd-1111-4111-8111-111111111111';
const declaredAt = '2026-12-03T01:02:03.456Z';
const intent = { requestId, recipientIds: [target], declaredAt };
const raw = {
  request_id: requestId, declared_at: declaredAt, recorded_at: declaredAt, total: 1,
  items: [{
    recipient_id: target, conversation_id: 'eeeeeeee-1111-4111-8111-111111111111',
    message_id: 'ffffffff-1111-4111-8111-111111111111', outcome: 'saved',
  }],
};
const response = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
const session = (id = owner, access_token = 'token-a') => ({ data: { session: { user: { id }, access_token } }, error: null });
const accountChanged = { kind: 'account_changed' };
const authKey = 'sb-test-auth-token';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

async function fixture() {
  const values = new Map<string, string>();
  const storage = createGuardedAuthStorage({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  }, authKey);
  const writeSession = (id: string, token: string) => storage.storage.setItem(authKey, JSON.stringify(session(id, token).data.session));
  await writeSession(owner, 'token-a');
  const authority = createHomeSafeAuthority();
  authority.update(owner, true, 'live');
  authority.session(owner);
  let getSession = async (): Promise<{ data: { session: ReturnType<typeof session>['data']['session'] | null }; error: unknown }> => session();
  let serve = async (): Promise<Response> => response(raw);
  const calls: { path: string; token: string | null; body: unknown }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname, token: new Headers(init?.headers).get('Authorization'),
      body: JSON.parse(String(init?.body)),
    });
    return serve();
  };
  const api = createHomeSafeLiveApi({
    url, key, storage, scope: authority.scope, auth: { getSession: () => getSession() }, fetcher,
  });
  return {
    api, authority, storage, writeSession, calls, fetcher,
    sessionReader: (read: typeof getSession) => { getSession = read; },
    respondWith: (reply: typeof serve) => { serve = reply; },
  };
}

function controllerFor(h: Awaited<ReturnType<typeof fixture>>) {
  const controller = createHomeSafeController({
    requestId: () => requestId, now: () => declaredAt,
    sendHomeSafe: h.api.sendHomeSafe, checkHomeSafe: h.api.checkHomeSafe,
    capture: () => h.api.capture(),
  });
  controller.update(owner, true, 'live');
  controller.session(owner);
  return controller;
}

const sqlRefusal = () => new Response(JSON.stringify({
  code: 'P0001', message: 'Only approved members can do that.', details: null, hint: null,
}), { status: 400, headers: { 'content-type': 'application/json' } });

test('controller captures storage at Send before its first microtask', async () => {
  const h = await fixture();
  const controller = controllerFor(h);
  h.sessionReader(async () => session(owner, 'token-a2'));
  let reentrant: Promise<void> | undefined;
  const unsubscribe = controller.subscribe(() => {
    if (controller.getSnapshot().phase !== 'sending') return;
    reentrant = controller.begin([target]);
  });
  const sending = controller.begin([target]);
  assert.equal(reentrant, sending);
  unsubscribe();
  const toOther = h.writeSession(other, 'token-b');
  const backToOwner = h.writeSession(owner, 'token-a2');
  await Promise.all([sending, toOther, backToOwner]);
  assert.deepEqual(h.calls, []);
  assert.equal(controller.getSnapshot().phase, 'draft');
  assert.equal(controller.getSnapshot().intent, null);
  await controller.retry();
  assert.deepEqual(h.calls, []);
});

test('controller carries the tap guard through a deferred live capability handoff', async () => {
  const h = await fixture();
  const sendEntered = deferred<void>();
  const checkEntered = deferred<void>();
  const releasePorts = deferred<void>();
  const controller = createHomeSafeController({
    requestId: () => requestId, now: () => declaredAt, capture: () => h.api.capture(),
    async sendHomeSafe(intent, current) {
      sendEntered.resolve();
      await releasePorts.promise;
      return h.api.sendHomeSafe(intent, current);
    },
    async checkHomeSafe(id, current) {
      checkEntered.resolve();
      await releasePorts.promise;
      return h.api.checkHomeSafe(id, current);
    },
  });
  controller.update(owner, true, 'live');
  controller.session(owner);
  const send = controller.begin([target]);
  const check = controller.check();
  await Promise.all([sendEntered.promise, checkEntered.promise]);
  await h.writeSession(other, 'token-b');
  await h.writeSession(owner, 'token-a2');
  h.sessionReader(async () => session(owner, 'token-a2'));
  releasePorts.resolve();
  await Promise.all([send, check]);
  assert.deepEqual(h.calls, []);
  assert.equal(controller.getSnapshot().phase, 'draft');
  assert.equal(controller.getSnapshot().receipt, null);
});

test('controller cannot retry an unresolved request after its tap guard expires', async () => {
  const h = await fixture();
  const controller = controllerFor(h);
  h.respondWith(async () => new Response(null, { status: 503 }));
  await controller.begin([target]);
  assert.equal(controller.getSnapshot().phase, 'unconfirmed');
  h.sessionReader(async () => session(owner, 'token-a2'));
  await h.writeSession(other, 'token-b');
  await h.writeSession(owner, 'token-a2');
  await controller.retry();
  await controller.check();
  assert.equal(h.calls.length, 1);
  assert.equal(controller.getSnapshot().phase, 'draft');
  assert.equal(controller.getSnapshot().intent, null);
});

test('controller can exact retry after a same-owner storage refresh', async () => {
  const h = await fixture();
  const controller = controllerFor(h);
  h.respondWith(async () => new Response(null, { status: 503 }));
  await controller.begin([target]);
  await h.writeSession(owner, 'token-a2');
  h.sessionReader(async () => session(owner, 'token-a2'));
  h.authority.session(owner);
  controller.session(owner);
  h.respondWith(async () => response(raw));
  await controller.retry();
  assert.equal(controller.getSnapshot().phase, 'confirmed');
  assert.deepEqual(h.calls.map(call => call.token), ['Bearer token-a', 'Bearer token-a2']);
  assert.deepEqual(h.calls.map(call => call.body), [h.calls[0].body, h.calls[0].body]);
});

test('controller visibly clears a first audited SQL eligibility refusal', async () => {
  const h = await fixture();
  const controller = controllerFor(h);
  h.respondWith(async () => sqlRefusal());
  await controller.begin([target]);
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.phase, 'refused');
  assert.equal(snapshot.intent, null);
  assert.deepEqual(snapshot.error, { kind: 'account_changed', message: 'Only approved members can do that.' });
  await controller.retry();
  assert.equal(h.calls.length, 1);
});

test('controller keeps prior uncertainty when exact retry receives the same SQL refusal', async () => {
  const h = await fixture();
  const controller = controllerFor(h);
  h.respondWith(async () => new Response(null, { status: 503 }));
  await controller.begin([target]);
  const pending = controller.getSnapshot().intent;
  h.respondWith(async () => sqlRefusal());
  await controller.retry();
  assert.equal(controller.getSnapshot().phase, 'unconfirmed');
  assert.equal(controller.getSnapshot().intent, pending);
  assert.equal(controller.getSnapshot().error?.message, 'Not confirmed yet.');
});

test('controller preserves unresolved intent after local preflight or postresponse auth failure', async () => {
  const preflight = await fixture();
  const preflightController = controllerFor(preflight);
  preflight.sessionReader(async () => ({ ...session(), error: new Error('storage read failed') }));
  await preflightController.begin([target]);
  assert.equal(preflightController.getSnapshot().phase, 'unconfirmed');
  assert.equal(preflightController.getSnapshot().intent?.requestId, requestId);
  assert.deepEqual(preflight.calls, []);

  const postresponse = await fixture();
  const postresponseController = controllerFor(postresponse);
  postresponse.respondWith(async () => {
    postresponse.storage.markErased(owner);
    return sqlRefusal();
  });
  await postresponseController.begin([target]);
  assert.equal(postresponseController.getSnapshot().phase, 'unconfirmed');
  assert.equal(postresponseController.getSnapshot().intent?.requestId, requestId);
  assert.deepEqual(postresponseController.getSnapshot().error, { kind: 'account_changed', message: 'Your account or access changed.' });
  assert.equal(postresponse.calls.length, 1);
});

test('preflight gates the initiating owner, usable session and access for both operations', async () => {
  const h = await fixture();
  for (const read of [
    async () => session(other),
    async () => session(owner, ''),
    async () => ({ data: { session: null }, error: null }),
    async () => ({ ...session(), error: new Error('storage read failed') }),
    async () => { throw new Error('storage read failed'); },
  ]) {
    h.sessionReader(read);
    await assert.rejects(h.api.sendHomeSafe(intent), accountChanged);
    await assert.rejects(h.api.checkHomeSafe(requestId), accountChanged);
  }
  h.sessionReader(async () => session());
  h.authority.update(owner, false, 'live');
  await assert.rejects(h.api.sendHomeSafe(intent), accountChanged);
  assert.deepEqual(h.calls, []);
});

test('live RPCs pin captured Authorization and accept same-owner refresh', async () => {
  const h = await fixture();
  const checked = deferred<ReturnType<typeof session>>();
  h.sessionReader(() => checked.promise);
  const result = h.api.sendHomeSafe(intent);
  h.authority.update(owner, true, 'live'); // new profile object, same scope
  h.authority.session(owner); // same-owner SIGNED_IN or TOKEN_REFRESHED
  await h.writeSession(owner, 'token-a-refreshed');
  checked.resolve(session());
  assert.equal((await result).requestId, requestId);
  h.sessionReader(async () => session(owner, 'token-a-refreshed'));
  h.respondWith(async () => response(null));
  assert.equal(await h.api.checkHomeSafe(requestId), null);
  assert.deepEqual(h.calls, [
    { path: '/rest/v1/rpc/send_home_safe', token: 'Bearer token-a',
      body: { p_request: requestId, p_recipients: [target], p_declared_at: declaredAt } },
    { path: '/rest/v1/rpc/home_safe_receipt', token: 'Bearer token-a-refreshed', body: { p_request: requestId } },
  ]);
});

test('A→B→A during preflight invalidates even a matching session response', async () => {
  const h = await fixture();
  const checked = deferred<ReturnType<typeof session>>();
  h.sessionReader(() => checked.promise);
  const result = h.api.sendHomeSafe(intent);
  h.authority.session(other);
  h.authority.session(owner);
  checked.resolve(session());
  await assert.rejects(result, accountChanged);
  assert.deepEqual(h.calls, []);
});

test('installed SDK awaits its captured token before the final dispatch guard', async () => {
  const h = await fixture();
  const scope = h.authority.scope();
  const sdk = homeSafeTransport(url, key, 'token-a', () => {
    if (!scope.current()) throw new Error('Stale operation.');
  }, h.fetcher);
  const pending = sdk.rpc('send_home_safe', {}).setHeader('Authorization', 'Bearer token-a').then(result => result);
  // PostgREST called fetchWithAuth synchronously; its own token await has not finished.
  queueMicrotask(() => {
    h.authority.session(other);
    h.authority.session(owner);
  });
  assert.notEqual((await pending).error, null);
  assert.deepEqual(h.calls, []);
});

test('storage epoch detects A→B→A before UI receives auth events', async () => {
  const h = await fixture();
  const checked = deferred<ReturnType<typeof session>>();
  h.sessionReader(() => checked.promise);
  const result = h.api.sendHomeSafe(intent);
  await h.writeSession(other, 'token-b');
  await h.writeSession(owner, 'token-a2');
  checked.resolve(session());
  await assert.rejects(result, accountChanged);
  assert.deepEqual(h.calls, []);
});

test('the live API rechecks a storage transition after its preflight guard', async () => {
  const h = await fixture();
  let firstCheck = true;
  const api = createHomeSafeLiveApi({
    url, key, scope: h.authority.scope, fetcher: h.fetcher, auth: { getSession: async () => session() },
    storage: {
      assertBearer: h.storage.assertBearer,
      capture() {
        const current = h.storage.capture();
        return () => {
          current();
          if (!firstCheck) return;
          firstCheck = false;
          // Let the awaited PostgREST builder start before changing the shared storage actor.
          queueMicrotask(() => queueMicrotask(() => {
            void h.writeSession(other, 'token-b');
            void h.writeSession(owner, 'token-a2');
          }));
        };
      },
    },
  });
  await assert.rejects(api.sendHomeSafe(intent), accountChanged);
  assert.deepEqual(h.calls, []);
});

test('a known erased bearer is denied at final fetch', async () => {
  const h = await fixture();
  const sdk = homeSafeTransport(url, key, 'token-a', headers => h.storage.assertBearer(headers), h.fetcher);
  const pending = sdk.rpc('send_home_safe', {}).setHeader('Authorization', 'Bearer token-a').then(result => result);
  queueMicrotask(() => h.storage.markErased(owner));
  assert.notEqual((await pending).error, null);
  assert.deepEqual(h.calls, []);
  await assert.rejects(h.api.sendHomeSafe(intent), accountChanged);
});

test('a late successful response cannot cross sign-out, access loss or demo/live change', async () => {
  for (const change of [
    (h: Awaited<ReturnType<typeof fixture>>) => { h.authority.session(null); h.authority.session(owner); },
    (h: Awaited<ReturnType<typeof fixture>>) => { h.authority.update(owner, false, 'live'); h.authority.update(owner, true, 'live'); },
    (h: Awaited<ReturnType<typeof fixture>>) => { h.authority.update(owner, true, 'demo'); h.authority.update(owner, true, 'live'); },
    (h: Awaited<ReturnType<typeof fixture>>) => h.storage.markErased(owner),
  ]) {
    const h = await fixture();
    const reply = deferred<Response>();
    const dispatched = deferred<void>();
    h.respondWith(() => { dispatched.resolve(); return reply.promise; });
    const result = h.api.sendHomeSafe(intent);
    await dispatched.promise;
    change(h);
    reply.resolve(response(raw));
    await assert.rejects(result, accountChanged);
    assert.equal(h.calls.length, 1);
  }
});

test('a failed transport never retries a send automatically', async () => {
  const h = await fixture();
  h.respondWith(async () => new Response('Service unavailable', { status: 503 }));
  await assert.rejects(h.api.sendHomeSafe(intent), { kind: 'uncertain' });
  assert.equal(h.calls.length, 1);
});
