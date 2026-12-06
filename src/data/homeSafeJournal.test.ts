import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createHomeSafeJournal } from './homeSafeJournal';
import { createHomeSafeController } from './homeSafeState';
import type { HomeSafeIntent } from '../domain/homeSafe';
import { createLiveSessionIdentity } from './liveSessionIdentity';
import { HOME_SAFE_EXPIRED } from '../domain/homeSafe';
import { HomeSafeRpcRefusal } from './chat/homeSafeApi';

const owner = 'aaaaaaaa-1111-4111-8111-111111111111';
const recipient = 'bbbbbbbb-1111-4111-8111-111111111111';
const key = 'cccccccc-1111-4111-8111-111111111111';
const otherKey = 'dddddddd-1111-4111-8111-111111111111';
const start = '2026-12-06T01:00:00.000Z';
const intent: HomeSafeIntent = { requestId: key, recipientIds: [recipient], roomKinds: ['club'], declaredAt: start };
function fixture() {
  const disk = new Map<string, string>();
  const storage = {
    async read(k: string) { return disk.get(k) ?? null; },
    async write(k: string, value: string) { disk.set(k, value); },
    async remove(k: string) { disk.delete(k); },
  };
  let clock = Date.parse(start);
  const journal = createHomeSafeJournal(storage, 'fixture');
  const bind = (id = owner, session = 'session-one') => journal.bind(id, session);
  const sends: HomeSafeIntent[] = [];
  const checks: string[] = [];
  let failure: Error = new Error('Unconfirmed transport');
  function mount() {
    const state = createHomeSafeController({ journal: bind(), now: () => new Date(clock).toISOString(), requestId: () => key,
      capture: () => () => true, async checkHomeSafe(k) { checks.push(k); return null; },
      async sendHomeSafe(request) {
        assert.equal(disk.size, 1);
        sends.push(request);
        throw failure;
      } });
    state.update(owner, true, 'live');
    return state;
  }
  return { bind, mount, sends, checks, disk, storage, failWith(error: Error) { failure = error; },
    advance(hours: number) { clock += hours * 3600000; } };
}

test('a native restart reads the exact request without checking or sending, even after the freshness window', async () => {
  const f = fixture();
  const first = f.mount();
  await first.begin([recipient], ['club']);
  assert.deepEqual(f.sends, []);
  await first.recover();
  await first.begin([recipient], ['club']);
  first.invalidate();
  f.advance(1);
  const second = f.mount();
  await second.recover();
  assert.equal(second.getSnapshot().phase, 'unconfirmed');
  assert.deepEqual(second.getSnapshot().intent, intent);
  assert.deepEqual(f.sends, [intent]);
  assert.deepEqual(f.checks, []);
  await second.check();
  await second.retry();
  assert.deepEqual(f.checks, [key]);
  assert.deepEqual(f.sends, [intent, intent]);
});

test('journal serializes competing reservations, scopes deletion and ignores clock jumps', async () => {
  const f = fixture();
  const first = f.bind();
  const rival = { ...intent, requestId: otherKey };
  const [a, b] = await Promise.all([first.reserve(intent), f.bind().reserve(rival)]);
  assert.deepEqual(a, { created: true, intent });
  assert.deepEqual(b, { created: false, intent });
  assert.deepEqual(await f.bind(recipient).load(), null);
  await first.clear(otherKey);
  assert.deepEqual(await first.load(), intent);
  const replacement = f.bind(owner, 'new-login');
  assert.deepEqual(await replacement.load(), null);
  await replacement.reserve(rival);
  await first.forgetSession();
  assert.deepEqual(await replacement.load(), rival);
  f.advance(25);
  assert.deepEqual(await replacement.load(), rival);
});

test('only an exact server expiry on explicit retry allows discarding an unresolved request', async () => {
  const f = fixture();
  const state = f.mount();
  await state.recover();
  await state.begin([recipient], ['club']);
  await state.check();
  assert.equal(state.getSnapshot().canDiscard, false);
  await state.discard();
  assert.equal(f.disk.size, 1);
  f.advance(25);
  await state.check();
  assert.equal(state.getSnapshot().canDiscard, false);
  f.failWith(new Error(HOME_SAFE_EXPIRED));
  await state.retry();
  assert.equal(state.getSnapshot().canDiscard, false);
  f.failWith(new HomeSafeRpcRefusal(HOME_SAFE_EXPIRED, 'invalid'));
  await state.retry();
  assert.equal(state.getSnapshot().canDiscard, true);
  await state.discard();
  assert.equal(f.disk.size, 0);
  assert.equal(state.getSnapshot().phase, 'draft');
  assert.deepEqual(f.sends, [intent, intent, intent]);
});

test('a matching receipt clears durable recovery and old unresolved requests stay checkable', async () => {
  const f = fixture();
  await f.bind().reserve(intent);
  const state = createHomeSafeController({
    journal: f.bind(), capture: () => () => true, now: () => start, requestId: () => otherKey,
    async sendHomeSafe() { throw new Error('No automatic send'); },
    async checkHomeSafe() { return { version: 2, requestId: key, declaredAt: start, recordedAt: start, total: 2,
      items: [
        { recipientId: recipient, conversationId: 'chat', messageId: 'dm', outcome: 'saved' },
        { recipientId: null, roomKind: 'club', conversationId: 'club-chat', messageId: 'room', outcome: 'saved' },
      ] }; },
  });
  state.update(owner, true, 'live');
  await state.recover();
  await state.check();
  assert.equal(state.getSnapshot().phase, 'confirmed');
  assert.equal(await f.bind().load(), null);
  await f.bind().reserve(intent);
  f.advance(25);
  const late = f.mount();
  await late.recover();
  assert.equal(late.getSnapshot().phase, 'unconfirmed');
  assert.equal(f.disk.size, 1);
  assert.deepEqual(f.sends, []);
});

test('corruption offers explicit removal of only the observed unreadable record', async () => {
  const f = fixture();
  await f.bind().reserve(intent);
  const diskKey = [...f.disk.keys()][0];
  f.disk.set(diskKey, '{corrupt');
  const state = f.mount();
  await state.recover();
  assert.equal(state.getSnapshot().phase, 'recovery_error');
  assert.equal(state.getSnapshot().canDiscard, true);
  assert.match(state.getSnapshot().error!.message, /Check your chats/);
  f.disk.set(diskKey, JSON.stringify({ session: 'session-one', intent }));
  await state.discard();
  assert.deepEqual(state.getSnapshot().intent, intent);
  f.disk.set(diskKey, 'bad');
  const next = f.mount();
  await next.recover();
  await next.discard();
  assert.equal(next.getSnapshot().phase, 'draft');
  assert.equal(f.disk.size, 0);
  assert.deepEqual(f.sends, []);
});

test('an unreadable journal and a failed pre-dispatch write block a new send', async () => {
  const f = fixture();
  const state = f.mount();
  f.storage.read = async () => { throw new Error('Phone locked'); };
  await state.recover();
  assert.equal(state.getSnapshot().phase, 'recovery_error');
  await state.begin([recipient]);
  assert.deepEqual(f.sends, []);
  f.storage.read = async () => null;
  await state.recover();
  f.storage.write = async () => { throw new Error('Phone locked'); };
  await state.begin([recipient]);
  assert.equal(state.getSnapshot().phase, 'recovery_error');
  assert.deepEqual(f.sends, []);
});

test('the phone adapter erases a signed-out login after an in-flight secure write and the web adapter has no journal', async () => {
  const require = createRequire(import.meta.url);
  const identity = createLiveSessionIdentity();
  identity.observe(owner, key);
  const f = fixture();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const write = f.storage.write;
  f.storage.write = async (k, value) => { entered.resolve(); await finish.promise; await write(k, value); };
  function replace(path: string, exports: unknown) {
    const id = require.resolve(path);
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
  }
  replace('./guestPassPlatform', { guestPassStorage: f.storage });
  replace('./config', { SUPABASE_URL: 'https://fictional.invalid' });
  replace('./supabase', { accountAuthStorage: () => ({ sessionIdentity: identity }) });
  const native: typeof import('./homeSafeJournalPlatform.native') = require('./homeSafeJournalPlatform.native');
  const binding = native.bindHomeSafeJournal(owner);
  const stop = binding.watch();
  try {
    const writing = binding.reserve({ ...intent, declaredAt: new Date().toISOString() });
    await entered.promise;
    identity.observe(null, null);
    identity.observe(owner, otherKey);
    finish.resolve();
    await assert.rejects(writing, /session changed/);
    const sameOwnerNewLogin = native.bindHomeSafeJournal(owner);
    assert.equal(await sameOwnerNewLogin.load(), null);
    assert.equal(f.disk.size, 0);
    assert.equal(require('./homeSafeJournalPlatform').bindHomeSafeJournal(owner), undefined);
  } finally { stop(); }
});
