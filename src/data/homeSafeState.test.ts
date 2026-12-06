import assert from 'node:assert/strict';
import test from 'node:test';
import { HomeSafeError, type HomeSafeIntent, type HomeSafeReceipt } from '../domain/homeSafe';
import { NotAllowedError } from './clubContext';
import { createHomeSafeController } from './homeSafeState';

const time = '2026-12-03T01:02:03.456Z';
const nextTime = '2026-12-03T01:03:03.456Z';
const keys = [
  'aaaaaaaa-1111-4111-8111-111111111111',
  'bbbbbbbb-2222-4222-8222-222222222222',
];
const recipientIds = ['alpha', 'beta'];
const lost = () => new Error('Private transport detail');
const changed = () => new HomeSafeError('Review the recipients.', 'changed');
const accountChanged = () => new HomeSafeError('Your account or access changed.', 'account_changed');

function receipt(intent: HomeSafeIntent): HomeSafeReceipt {
  return {
    requestId: intent.requestId, declaredAt: intent.declaredAt, recordedAt: nextTime, total: intent.recipientIds.length,
    items: intent.recipientIds.map(id => ({ recipientId: id, conversationId: 'chat-' + id, messageId: 'message-' + id, outcome: 'saved' })),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

test('refreshing a redacted receipt cannot reveal a different destination', async () => {
  const f = fixture();
  const unavailable = { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' as const };
  f.sendWith(async intent => ({ ...receipt(intent), items: [unavailable] }));
  await f.state.begin(['alpha']);
  const saved = f.state.getSnapshot().receipt!;
  f.checkWith(async () => receipt({ ...f.sends[0], recipientIds: ['beta'] }));
  assert.equal(await f.state.readConfirmed(saved, () => true), null);
});

function fixture() {
  let issued = 0;
  let clocks = 0;
  let send = async (intent: HomeSafeIntent): Promise<HomeSafeReceipt> => receipt(intent);
  let check = async (_key: string): Promise<HomeSafeReceipt | null> => null;
  const sends: HomeSafeIntent[] = [];
  const checks: string[] = [];
  const state = createHomeSafeController({
    capture: () => () => true,
    requestId: () => keys[issued++],
    now: () => clocks++ === 0 ? time : nextTime,
    sendHomeSafe(intent) { sends.push(intent); return send(intent); },
    checkHomeSafe(key) { checks.push(key); return check(key); },
  });
  state.update('member-a', true, 'live');
  state.session('member-a');
  return {
    state, sends, checks, issued: () => issued, clocks: () => clocks,
    sendWith: (next: typeof send) => { send = next; },
    checkWith: (next: typeof check) => { check = next; },
  };
}

test('confirmed reads preserve historical facts and reject a different source or stale view', async () => {
  const h = fixture();
  await h.state.begin(recipientIds);
  const saved = h.state.getSnapshot().receipt!;
  const redacted: HomeSafeReceipt = { ...saved, items: [
    { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' }, saved.items[1],
  ] };
  h.checkWith(async () => redacted);
  const projection = await h.state.readConfirmed(saved, () => true);
  assert.ok(projection && h.state.ownsProjection(projection));
  assert.equal(h.state.ownsProjection({ ...projection }), false);
  assert.deepEqual(projection.receipt, redacted);
  assert.equal(h.state.getSnapshot().receipt, saved);
  assert.equal(await h.state.readConfirmed({ ...saved }, () => true), null);

  for (const wrong of [{ ...redacted, recordedAt: time }, { ...redacted, items: [redacted.items[0],
    { ...redacted.items[1], conversationId: 'replacement' }] }]) {
    h.checkWith(async () => wrong);
    assert.equal(await h.state.readConfirmed(saved, () => true), null);
  }

  let viewCurrent = true;
  const late = deferred<HomeSafeReceipt>();
  h.checkWith(() => late.promise);
  const read = h.state.readConfirmed(saved, () => viewCurrent);
  viewCurrent = false;
  late.resolve(redacted);
  assert.equal(await read, null);
  assert.equal(h.sends.length, 1);
  assert.ok(h.checks.every(key => key === saved.requestId));
  h.state.invalidate();
  assert.equal(h.state.ownsProjection(projection), false);
});

test('only Send allocates an immutable time and audience; explicit retry coalesces the exact tuple', async () => {
  const h = fixture();
  const initialReply = deferred<HomeSafeReceipt>();
  h.sendWith(() => initialReply.promise);
  const selected = ['beta', 'alpha'];
  const first = h.state.begin(selected);
  assert.equal(h.state.begin(['gamma']), first);
  selected[0] = 'mutated';
  const intent = h.state.getSnapshot().intent;
  assert.deepEqual(intent, { requestId: keys[0], recipientIds, declaredAt: time });
  assert.ok(Object.isFrozen(intent) && Object.isFrozen(intent?.recipientIds));
  initialReply.resolve(null as never); // a malformed successful response from a capability
  await first;
  assert.equal(h.state.getSnapshot().phase, 'unconfirmed');
  assert.equal(h.state.getSnapshot().intent, intent);
  await h.state.begin(['gamma']);
  assert.equal(h.issued(), 1);
  assert.equal(h.clocks(), 1);
  assert.equal(h.sends.length, 1);

  const retryReply = deferred<HomeSafeReceipt>();
  h.sendWith(() => retryReply.promise);
  const retry = h.state.retry();
  assert.equal(h.state.retry(), retry);
  retryReply.resolve(receipt(h.sends[0]));
  await retry;
  assert.equal(h.sends.length, 2);
  assert.equal(h.sends[0], h.sends[1]);
  assert.equal(h.issued(), 1);
  assert.equal(h.clocks(), 1);
  assert.equal(h.state.getSnapshot().phase, 'confirmed');
  assert.equal(h.state.getSnapshot().intent, null);
  await h.state.retry();
  assert.equal(h.sends.length, 2);
});

test('missing-key retry and read allocate no request or time', async () => {
  const h = fixture();
  await h.state.check();
  await h.state.retry();
  assert.equal(h.issued(), 0);
  assert.equal(h.clocks(), 0);
  assert.deepEqual(h.sends, []);
  assert.deepEqual(h.checks, []);
});

test('an explicit Send with an invalid selection cannot call either capability', async () => {
  for (const ids of [[], ['alpha', 'alpha']]) {
    const h = fixture();
    await h.state.begin(ids);
    assert.equal(h.state.getSnapshot().phase, 'refused');
    assert.equal(h.state.getSnapshot().error?.kind, 'invalid');
    assert.equal(h.state.getSnapshot().intent, null);
    assert.deepEqual(h.sends, []);
    assert.deepEqual(h.checks, []);
  }
});

test('a definitive first-send refusal clears the attempt and leaves a visible explanation', async () => {
  for (const failure of [changed(), new NotAllowedError('That’s a private chat.')]) {
    const h = fixture();
    h.sendWith(async () => { throw failure; });
    await h.state.begin(recipientIds);
    const snapshot = h.state.getSnapshot();
    assert.equal(snapshot.phase, 'refused');
    assert.equal(snapshot.intent, null);
    assert.equal(snapshot.error?.message, failure.message);
    await h.state.retry();
    assert.equal(h.sends.length, 1);
    h.sendWith(async intent => receipt(intent));
    await h.state.begin(['gamma']);
    assert.deepEqual(h.sends[1], { requestId: keys[1], recipientIds: ['gamma'], declaredAt: nextTime });
    assert.equal(h.state.getSnapshot().phase, 'confirmed');
  }
});

test('no-write refusal after a lost response cannot unlock a fresh request', async () => {
  const h = fixture();
  h.sendWith(async () => { throw lost(); });
  await h.state.begin(recipientIds);
  const intent = h.state.getSnapshot().intent;
  h.sendWith(async () => { throw changed(); });
  await h.state.retry();
  assert.equal(h.state.getSnapshot().phase, 'unconfirmed');
  assert.equal(h.state.getSnapshot().intent, intent);
  assert.equal(h.state.getSnapshot().error?.message, 'Not confirmed yet.');
  await h.state.begin(['gamma']);
  assert.equal(h.issued(), 1);
  assert.equal(h.sends[0], h.sends[1]);
});

test('an auth preflight error or failed read retains the unresolved tuple', async () => {
  const h = fixture();
  h.sendWith(async () => { throw accountChanged(); });
  await h.state.begin(recipientIds);
  const intent = h.state.getSnapshot().intent;
  assert.equal(h.state.getSnapshot().phase, 'unconfirmed');
  assert.equal(h.state.getSnapshot().error?.kind, 'account_changed');
  h.checkWith(async () => { throw changed(); });
  await h.state.check();
  assert.equal(h.state.getSnapshot().intent, intent);
  assert.equal(h.state.getSnapshot().phase, 'unconfirmed');
  assert.equal(h.sends.length, 1);
  assert.deepEqual(h.checks, [keys[0]]);
});

test('an unexpected receipt never confirms an unresolved request', async () => {
  for (const altered of [
    (row: HomeSafeReceipt) => ({ ...row, requestId: keys[1] }),
    (row: HomeSafeReceipt) => ({ ...row, declaredAt: nextTime }),
    (row: HomeSafeReceipt) => ({ ...row, total: 1 }),
    (row: HomeSafeReceipt) => ({ ...row, items: [] }),
    (row: HomeSafeReceipt) => ({ ...row, items: [{ ...row.items[0], recipientId: 'other' }, row.items[1]] }),
    (row: HomeSafeReceipt) => ({ ...row, recordedAt: 'invalid' }),
    (row: HomeSafeReceipt) => ({ ...row, items: [{ ...row.items[0], outcome: 'unavailable' as const }, row.items[1]] }),
  ]) {
    const h = fixture();
    h.sendWith(async intent => altered(receipt(intent)));
    await h.state.begin(recipientIds);
    h.checkWith(async () => altered(receipt(h.sends[0])));
    await h.state.check();
    const snapshot = h.state.getSnapshot();
    assert.equal(snapshot.phase, 'unconfirmed');
    assert.equal(snapshot.intent?.requestId, keys[0]);
    assert.equal(snapshot.receipt, null);
    assert.equal(snapshot.error?.message, 'Not confirmed yet.');
  }
});

test('an unavailable receipt can confirm the original total without exposing references', async () => {
  const h = fixture();
  h.sendWith(async () => { throw lost(); });
  await h.state.begin(recipientIds);
  h.checkWith(async () => ({
    ...receipt(h.sends[0]),
    items: [
      { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' },
      { recipientId: 'beta', conversationId: 'chat-beta', messageId: null, outcome: 'removed' },
    ],
  }));
  await h.state.check();
  const snapshot = h.state.getSnapshot();
  assert.equal(snapshot.phase, 'confirmed');
  assert.equal(snapshot.intent, null);
  assert.equal(snapshot.receipt?.total, 2);
  assert.deepEqual(snapshot.receipt?.items, [
    { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' },
    { recipientId: 'beta', conversationId: 'chat-beta', messageId: null, outcome: 'removed' },
  ]);
});

test('a missing Check keeps the original tuple while an earlier send may still arrive', async () => {
  const h = fixture();
  const reply = deferred<HomeSafeReceipt>();
  h.sendWith(() => reply.promise);
  const sending = h.state.begin(recipientIds);
  const checking = h.state.check();
  assert.equal(h.state.check(), checking);
  await checking;
  assert.equal(h.state.getSnapshot().intent?.requestId, keys[0]);
  assert.equal(h.state.getSnapshot().error?.message, 'Not confirmed yet.');
  assert.deepEqual(h.checks, [keys[0]]);
  assert.equal(h.sends.length, 1);
  reply.resolve(receipt(h.sends[0]));
  await sending;
  assert.equal(h.state.getSnapshot().phase, 'confirmed');
});

test('a delayed null or failure cannot regress a confirmed send', async () => {
  for (const lateError of [false, true]) {
    const h = fixture();
    const sendReply = deferred<HomeSafeReceipt>();
    const checkReply = deferred<HomeSafeReceipt | null>();
    h.sendWith(() => sendReply.promise);
    h.checkWith(async () => {
      const row = await checkReply.promise;
      if (lateError) throw lost();
      return row;
    });
    const sending = h.state.begin(recipientIds);
    const checking = h.state.check();
    await Promise.resolve();
    sendReply.resolve(receipt(h.sends[0]));
    await sending;
    const confirmed = h.state.getSnapshot();
    checkReply.resolve(null);
    await checking;
    assert.equal(confirmed.phase, 'confirmed');
    assert.equal(h.state.getSnapshot(), confirmed);
  }
});

test('a successful check cannot regress when the earlier send loses its response', async () => {
  const h = fixture();
  const reply = deferred<void>();
  h.sendWith(async () => { await reply.promise; throw lost(); });
  h.checkWith(async () => receipt(h.sends[0]));
  const send = h.state.begin(recipientIds);
  await h.state.check();
  const confirmed = h.state.getSnapshot();
  reply.resolve();
  await send;
  assert.equal(confirmed.phase, 'confirmed');
  assert.equal(h.state.getSnapshot(), confirmed);
});

test('screen remount and source removal keep recovery while only explicit retry sends', async () => {
  const h = fixture();
  h.sendWith(async () => { throw lost(); });
  let notifications = 0;
  const oldScreen = h.state.subscribe(() => { notifications++; });
  await h.state.begin(recipientIds);
  oldScreen();
  const previousNotifications = notifications;
  const captured = h.state.getSnapshot().intent;
  // A new screen needs only this provider, with or without an originating ride.
  for (let foregroundCount = 0; foregroundCount < 3; foregroundCount++) {
    h.state.update('member-a', true, 'live');
    h.state.session('member-a');
    assert.equal(h.state.getSnapshot().intent, captured);
  }
  assert.equal(h.sends.length, 1);
  h.checkWith(async () => receipt(h.sends[0]));
  await h.state.check();
  assert.equal(h.state.getSnapshot().phase, 'confirmed');
  assert.equal(notifications, previousNotifications);
  assert.equal(h.sends.length, 1);
});

test('account lifetime boundaries clear private state and suppress a late success', async () => {
  for (const invalidate of [
    (h: ReturnType<typeof fixture>) => { h.state.session('member-b'); h.state.session('member-a'); },
    (h: ReturnType<typeof fixture>) => { h.state.session(null); h.state.session('member-a'); },
    (h: ReturnType<typeof fixture>) => { h.state.update('member-a', false, 'live'); h.state.update('member-a', true, 'live'); },
    (h: ReturnType<typeof fixture>) => { h.state.update('member-a', true, 'demo'); h.state.update('member-a', true, 'live'); },
    (h: ReturnType<typeof fixture>) => { h.state.invalidate(); },
  ]) {
    const h = fixture();
    const reply = deferred<HomeSafeReceipt>();
    h.sendWith(() => reply.promise);
    const current = h.state.capture();
    const send = h.state.begin(recipientIds);
    await Promise.resolve();
    invalidate(h);
    assert.equal(current(), false);
    assert.equal(h.state.getSnapshot().phase, 'draft');
    assert.equal(h.state.getSnapshot().intent, null);
    const next = h.state.getSnapshot();
    reply.resolve(receipt(h.sends[0]));
    await send;
    assert.equal(h.state.getSnapshot(), next);
    assert.equal(h.state.getSnapshot().receipt, null);
    await h.state.retry();
    assert.equal(h.sends.length, 1);
  }
});
