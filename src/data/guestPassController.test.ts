import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createGuestPassController } from './guestPassController';
import { createGuestPassVault, newGuestPassCredential, type GuestPassStorage } from './guestPassCredentials';
import { createGuestEventPassApi } from './guestEventPassApi';
import { indexedGuestPassStorage } from './guestPassIndex';
import type { CharityWaitMode } from '../domain/charityPlaceWait';
const crypto = { randomBytes: async (n: number) => new Uint8Array(randomBytes(n)), sha256: async (text: string) => createHash('sha256').update(text).digest('hex') };
const rideId = '00000000-0000-4000-8000-000000000001';
const input = { name: 'Name', email: 'mail@example.invalid', phone: '', riding: true, pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
test('failed device write sends no booking and retry keeps original credential', async () => {
  const secrets: string[] = []; let fail = true; let calls = 0;
  const vault = createGuestPassVault({ read: async () => null, remove: async () => {}, write: async (_key, value) => { secrets.push(value); if (fail) throw new Error('device full'); } });
  const controller = createGuestPassController(vault, crypto, { book: async c => { calls++; return { rideId, reference: c.requestId, expiresAt: '2030-01-01T00:00:00Z' }; } });
  await assert.rejects(controller.reserve(rideId, input, true), /saved on this device/);
  assert.equal(calls, 0); fail = false;
  await controller.reserve(rideId, input, true);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(secrets[0]).token, JSON.parse(secrets[1]).token);
});
test('lost network reply retries identical token/request and refuses changing form', async () => {
  const tokens: string[] = []; let fail = true;
  const controller = createGuestPassController(createGuestPassVault(), crypto, { book: async c => {
    tokens.push(c.token + c.requestId); if (fail) throw new Error('network'); return { rideId, reference: c.requestId, expiresAt: '2030-01-01T00:00:00Z' };
  } });
  await assert.rejects(controller.reserve(rideId, input, false));
  await assert.rejects(controller.reserve(rideId, { ...input, pillion: true }, false), /original booking/);
  fail = false; await controller.reserve(rideId, input, false);
  assert.equal(tokens[0], tokens[1]);
});

const reference = '00000000-0000-4000-8000-000000000010';
const newerId = '00000000-0000-4000-8000-000000000011';
const receipt = { rideId, reference, expiresAt: '2030-02-01T00:00:00Z' };
const occurrence = { startsAt: '2030-01-12T00:00:00Z', endsAt: null, allDay: false, location: null, cause: 'Hospital' };
const contextToken = 'b'.repeat(64);
const open = () => true;
const waiting = { id: newerId, mode: 'new', state: 'waiting', version: 1, reason: null, job: null, places: 1, joinedAt: occurrence.startsAt };
const initialState = { kind: 'waitingPass', receipt, eventStatus: 'on', wait: waiting };
const removed = { kind: 'booking', pass: { ...receipt, booking: { status: 'removed', riding: false, pillion: false,
  guests: 0, job: null, partySize: 0 }, eventStatus: 'unavailable', event: null, meetup: null, meetups: [] },
  wait: { ...waiting, state: 'promoted', version: 2, places: null } };
function deferred<T>() {
  let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
type Body = { ride: string; token: string; mode?: string; request?: string; operation?: string; version?: number;
  signup?: typeof input;
  intent?: { mode: string; occurrence: typeof occurrence; contextToken: string; party: object; consent: true } };
function fixture(storage?: GuestPassStorage) {
  const calls: { path: string; body: Body }[] = [];
  const server = { state: initialState as unknown,
    respond: undefined as ((path: string, body: Body) => Promise<Response | undefined>) | undefined, lifetime: 'guest-A' };
  const vault = createGuestPassVault(storage);
  const api = createGuestEventPassApi('', async (url, init) => {
    const path = String(url).split('/').pop()!;
    const body: Body = JSON.parse(init!.body as string); calls.push({ path, body });
    const injected = await server.respond?.(path, body);
    if (injected) return injected;
    const fields = path === 'wait-context' ? { context: { mode: body.mode, occurrence, contextToken, helperJob: body.mode === 'helper' ? 'Marshal' : null } } :
      path === 'state-v2' ? { state: server.state } : path === 'wait-withdraw' ?
      { decision: { requestId: body.request, operationId: body.operation, outcome: 'withdrawn' } } : { receipt };
    return Response.json({ ok: true, ...fields });
  });
  const service = createGuestPassController(vault, crypto, api, () => server.lifetime);
  const prepare = async (mode: CharityWaitMode = 'new', focus = open) => {
    const read = await service.beginWait(rideId, mode, focus); assert.equal(read.status, 'ready');
    return read.view;
  };
  return { calls, vault, service, server, prepare };
}
for (const remember of [false, true]) test('definite no-write frees a provisional pass, remember=' + remember, async () => {
  const records = new Map<string, string>();
  const port = { read: async (k: string) => records.get(k) ?? null, write: async (k: string, v: string) => { records.set(k,v); },
    remove: async (k: string) => { records.delete(k); } };
  const index = indexedGuestPassStorage(port);
  const f = fixture(index.storage);
  f.server.respond = async path => path === 'book' ? Response.json({ ok: false,
    error: 'That email is already on the list for this ride. To change it, email the club.' }, { status: 400 }) : undefined;
  await assert.rejects(f.service.reserve(rideId, input, remember), /already on the list/);
  assert.equal(f.service.ordinaryBookingPending(rideId), false);
  assert.deepEqual(f.service.known(), []);
  assert.equal(await f.service.credential(rideId), null);
  assert.deepEqual(await index.list(), []);
  const restored = fixture(index.storage);
  assert.equal(await restored.service.credential(rideId), null);
  const prep = await restored.prepare();
  restored.service.discardWaitPreparation(rideId, prep.handle);
  f.server.respond = undefined;
  await f.service.reserve(rideId, { ...input, email: 'corrected@example.invalid' }, remember);
  assert.equal(f.calls[1].body.signup?.email, 'corrected@example.invalid');
  assert.notEqual(f.calls[1].body.token, f.calls[0].body.token);
  assert.notEqual(f.calls[1].body.request, f.calls[0].body.request);
});
test('unavailable on a first booking releases its fresh credential, while an uncertain earlier delivery keeps pass history', async () => {
  for (const previous of [false, true]) {
    const f = fixture();
    if (previous) {
      f.server.respond = async () => { throw Error('lost delivery'); };
      await assert.rejects(f.service.reserve(rideId, input, false));
    }
    f.server.respond = async () => Response.json({ ok: false, error: 'This event pass is unavailable.' }, { status: 400 });
    await assert.rejects(f.service.reserve(rideId, input, false), /unavailable/);
    assert.equal(f.service.known().includes(rideId), previous);
  }
});
test('a late refusal keeps a newer device receipt for the same ride', async () => {
  const rows = new Map<string, string>();
  const port = { read: async (k: string) => rows.get(k) ?? null,
    write: async (k: string, v: string) => { rows.set(k, v); }, remove: async (k: string) => { rows.delete(k); } };
  const first = fixture(port), entered = deferred<void>(), reply = deferred<Response>();
  first.server.respond = async () => { entered.resolve(); return reply.promise; };
  const booking = first.service.reserve(rideId, input, true);
  await entered.promise;
  const newer = await newGuestPassCredential(rideId, input, crypto);
  await createGuestPassVault(port).save({ ...newer, ...receipt }, true);
  reply.resolve(Response.json({ ok: false, error: 'The ride’s full.' }, { status: 400 }));
  await assert.rejects(booking, /full/);
  assert.deepEqual(await fixture(port).service.credential(rideId), { ...newer, ...receipt });
});
for (const read of ['legacy', 'v2', 'acknowledgement']) test('ordinary refusal preserves a proven remembered booking from ' + read, async () => {
  const rows = new Map<string, string>();
  const port = { read: async (k: string) => rows.get(k) ?? null,
    write: async (k: string, v: string) => { rows.set(k, v); }, remove: async (k: string) => { rows.delete(k); } };
  const f = fixture(port);
  if (read === 'acknowledgement') await f.service.reserve(rideId, input, true);
  else {
    f.server.respond = async () => { throw Error('unknown'); };
    await assert.rejects(f.service.reserve(rideId, input, true));
  }
  const restored = fixture(port);
  const credential = await restored.service.credential(rideId);
  assert.ok(credential);
  if (read === 'legacy') restored.service.observeOrdinaryBooking(credential, receipt);
  if (read === 'v2') { restored.server.state = removed; assert.equal((await restored.service.stateV2(rideId, open)).status, 'ready'); }
  restored.server.respond = async () => Response.json({ ok: false, error: 'The ride’s full.' }, { status: 400 });
  await assert.rejects(restored.service.reserve(rideId, input, false), /full/);
  assert.deepEqual(await restored.service.proof(rideId), { rideId, token: credential.token });
  assert.equal((await fixture(port).service.credential(rideId))?.token, credential.token);
});
test('ordinary retry freezes its input before awaits and overlapping taps dispatch once', async () => {
  const f = fixture();
  f.server.respond = async path => { if (path === 'book') throw Error('reply lost'); };
  const submitted = { ...input };
  const first = f.service.reserve(rideId, submitted, false);
  submitted.name = 'Edited during preparation';
  await assert.rejects(first);
  assert.equal(f.service.ordinaryBookingPending(rideId), true);
  assert.equal(f.calls[0].body.signup?.name, input.name);
  const entered = deferred<void>(), release = deferred<void>();
  f.server.respond = async path => { if (path === 'book') { entered.resolve(); await release.promise; } };
  const checked = f.service.retryOrdinaryBooking(rideId, open);
  await entered.promise;
  await assert.rejects(f.service.retryOrdinaryBooking(rideId, open));
  release.resolve();
  await checked;
  assert.deepEqual(f.calls.map(call => call.body), [f.calls[0].body, f.calls[0].body]);
  assert.equal(f.service.ordinaryBookingPending(rideId), false);
});
test('ordinary retry rejects stale focus, and a current booked observation retires its exact action', async () => {
  const f = fixture();
  f.server.respond = async path => { if (path === 'book') throw Error('reply lost'); };
  await assert.rejects(f.service.reserve(rideId, input, false));
  await assert.rejects(f.service.retryOrdinaryBooking(rideId, () => false));
  assert.equal(f.calls.length, 1);
  f.server.state = { kind: 'booking', pass: removed.pass, wait: null };
  const confirmed = await f.service.stateV2(rideId, open);
  assert.equal(confirmed.status, 'ready');
  assert.equal(f.service.ordinaryBookingPending(rideId), false);
  await assert.rejects(f.service.retryOrdinaryBooking(rideId, open));
  assert.deepEqual(f.calls.map(call => call.path), ['book', 'state-v2']);
});
test('ordinary retry checks focus again after asynchronous preparation and retains the exact unsent attempt', async () => {
  let delayed = false, focused = true, fail = true;
  const entered = deferred<void>(), release = deferred<void>();
  const attempts: string[] = [];
  const service = createGuestPassController(createGuestPassVault(), { ...crypto, sha256: async value => {
    if (delayed) { entered.resolve(); await release.promise; }
    return crypto.sha256(value);
  } }, { book: async credential => {
    attempts.push(credential.requestId);
    if (fail) throw Error('reply lost');
    return receipt;
  } });
  await assert.rejects(service.reserve(rideId, input, false));
  delayed = true;
  const stale = service.retryOrdinaryBooking(rideId, () => focused);
  await entered.promise;
  focused = false; release.resolve();
  await assert.rejects(stale, /current event pass/);
  assert.equal(attempts.length, 1);
  assert.equal(service.ordinaryBookingPending(rideId), true);
  fail = false; delayed = false;
  await service.retryOrdinaryBooking(rideId, open);
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
});
test('an independent ordinary booking read recognises the original proof for a seeded demo ride ID', async () => {
  const ride = 'r-demo-charity';
  const service = createGuestPassController(createGuestPassVault(), crypto, { book: async () => { throw Error('reply lost'); } });
  await assert.rejects(service.reserve(ride, input, false));
  const proof = await service.credential(ride);
  assert.ok(proof);
  service.observeOrdinaryBooking(proof, { ...receipt, rideId: 'r-different-ride' });
  assert.equal(service.ordinaryBookingPending(ride), true);
  service.observeOrdinaryBooking(proof, { ...receipt, rideId: ride });
  assert.equal(service.ordinaryBookingPending(ride), false);
});
test('ordinary retry retires on definite refusal, forgetting and replacement lifetime', async () => {
  for (const boundary of ['refused', 'forgotten', 'replaced']) {
    const f = fixture();
    f.server.respond = async path => { if (path === 'book') throw Error('reply lost'); };
    await assert.rejects(f.service.reserve(rideId, input, false));
    assert.equal(f.service.ordinaryBookingPending(rideId), true);
    if (boundary === 'forgotten') await f.service.forget(rideId);
    else if (boundary === 'replaced') f.server.lifetime = 'guest-B';
    else {
      f.server.respond = async path => path === 'book' ?
        Response.json({ ok: false, error: 'This event pass is unavailable.' }, { status: 400 }) : undefined;
      await assert.rejects(f.service.retryOrdinaryBooking(rideId, open), /event pass is unavailable/);
    }
    assert.equal(f.service.ordinaryBookingPending(rideId), false);
    await assert.rejects(f.service.retryOrdinaryBooking(rideId, open));
    assert.equal(f.calls.length, boundary === 'refused' ? 2 : 1);
  }
});
test('a preparation binds a separate handle, fresh capability, original occurrence and unchecked consent', async () => {
  const { prepare, calls, service } = fixture();
  const form = await prepare();
  assert.deepEqual(Object.keys(form).sort(), ['handle','helperJob','mode','occurrence']);
  assert.deepEqual(service.pendingActions(rideId), []);
  assert.equal((await service.submitWait(rideId, form.handle, input, false, false, open)).status, 'refused');
  assert.equal(calls.length, 1);
  service.discardWaitPreparation(rideId, form.handle);
  assert.equal((await service.submitWait(rideId, form.handle, input, true, false, open)).status, 'refused');
  const next = await prepare();
  assert.notEqual(calls[0].body.token, calls[1].body.token);
  next.occurrence.cause = 'Changed outside controller';
  const result = await service.submitWait(rideId, next.handle, input, true, false, open);
  assert.equal(result.status, 'checked'); assert.equal(result.outcome, 'joined');
  assert.deepEqual(calls.map(c => c.path), ['wait-context','wait-context','wait','state-v2']);
  assert.match(calls[2].body.request!, /^[0-9a-f-]{36}$/);
  assert.notEqual(next.handle, calls[2].body.request);
  assert.equal(calls[1].body.token, calls[2].body.token);
  assert.deepEqual(calls[2].body.intent, { mode: 'new', occurrence, contextToken, party: input, consent: true });
  assert.equal(result.current.kind, 'waitingPass'); assert.equal(result.current.wait.state, 'waiting');
  assert.ok(!JSON.stringify(result).includes(newerId)); assert.ok(!JSON.stringify(result).includes(contextToken));
  assert.match(result.current.wait.selection, /\S/);
});

test('lost new join reattaches only by opaque handle; a later check repeats only the acknowledged current read', async () => {
  const { prepare, calls, service, server } = fixture();
  let focused = true;
  const form = await prepare('new', () => focused);
  const confirmed = { ...input };
  server.respond = async path => { if (path === 'wait') { focused = false; throw new Error('connection lost'); } };
  assert.equal((await service.submitWait(rideId, form.handle, confirmed, true, false, () => focused)).status, 'superseded');
  confirmed.name = 'Edited after send';
  const [action] = service.pendingActions(rideId);
  assert.deepEqual(action, { handle: form.handle, kind: 'join', phase: 'unknown' });
  service.discardWaitPreparation(rideId, action.handle);
  assert.deepEqual(service.pendingActions('other'), []);
  assert.equal((await service.beginWait(rideId, 'new', open)).status, 'unavailable');
  await assert.rejects(service.reserve(rideId, input, false)); assert.equal(await service.proof(rideId), null);
  server.respond = async path => { if (path === 'state-v2') throw new Error('response lost'); };
  assert.deepEqual(await service.retryPending(rideId, action.handle, open), { status: 'receiptOnly', outcome: 'joined', reason: 'failed' });
  assert.deepEqual(calls.filter(c => c.path === 'wait').map(c => c.body), [calls[1].body, calls[1].body]);
  assert.deepEqual(service.pendingActions(rideId), [{ ...action, phase: 'check-current' }]);
  server.respond = undefined; server.state = removed;
  const result = await service.retryPending(rideId, action.handle, open);
  assert.equal(result.status, 'checked'); assert.equal(result.current.kind, 'booking');
  assert.equal(result.current.pass.booking.status, 'removed');
  assert.equal(calls.filter(c => c.path === 'wait').length, 2);
  assert.deepEqual(service.pendingActions(rideId), []);
});

test('a lost helper join and withdrawal retain the original booked proof and authoritative selection across remount', async () => {
  const records = new Map<string, string>();
  const { prepare, calls, service, server, vault } = fixture({ read: async k => records.get(k) ?? null,
    write: async (k, v) => { records.set(k, v); }, remove: async k => { records.delete(k); } });
  const booked = { ...await newGuestPassCredential(rideId, input, crypto), ...receipt };
  await vault.save(booked, true);
  const original = [...records];
  const form = await prepare('helper');
  const party = { riding: true as const, pillion: false, guests: 1 };
  server.respond = async path => { if (path === 'wait') throw new Error('lost'); };
  assert.equal((await service.submitWait(rideId, form.handle, party, true, false, open)).status, 'unknown');
  party.guests = 5;
  server.respond = undefined;
  server.state = { ...removed, pass: { ...removed.pass, booking: { status: 'reserved', riding: false, pillion: false,
    guests: 0, job: 'Marshal', partySize: 1 } }, wait: { ...waiting, mode: 'helper', job: 'Marshal' } };
  const [join] = service.pendingActions(rideId);
  const joined = await service.retryPending(rideId, join.handle, open);
  assert.equal(joined.status, 'checked'); assert.equal(joined.current.kind, 'booking');
  assert.ok(joined.current.wait?.state === 'waiting');
  assert.notEqual(calls[1].body.request, booked.requestId); assert.equal(calls[1].body.token, booked.token);
  assert.deepEqual(calls[1], calls[2]); assert.deepEqual([...records], original);
  assert.deepEqual(await service.credential(rideId), booked);
  server.respond = async path => { if (path === 'wait-withdraw') throw new Error('lost'); };
  assert.equal((await service.withdrawWait(rideId, joined.current.wait.selection, open)).status, 'unknown');
  const [withdrawal] = service.pendingActions(rideId);
  assert.deepEqual(Object.keys(withdrawal).sort(), ['handle','kind','phase']);
  assert.equal(withdrawal.kind, 'withdraw');
  server.state = { ...removed, pass: joined.current.pass, wait: { ...waiting, id: reference, mode: 'helper', job: 'Marshal' } };
  assert.equal((await service.stateV2(rideId, open)).status, 'ready');
  server.respond = undefined;
  const checked = await service.retryPending(rideId, withdrawal.handle, open);
  assert.equal(checked.status, 'checked'); assert.equal(checked.outcome, 'withdrawn');
  assert.equal(checked.current.wait?.state, 'waiting');
  const withdrawals = calls.filter(c => c.path === 'wait-withdraw');
  assert.equal(withdrawals.length, 2); assert.deepEqual(withdrawals[0], withdrawals[1]);
  assert.equal(withdrawals[1].body.request, newerId);
  assert.notEqual(withdrawals[1].body.operation, withdrawal.handle); assert.equal(withdrawals[1].body.version, 1);
});

test('a restored unacknowledged ordinary pass can prove its real helper booking and request riding with the same token', async () => {
  const records = new Map<string, string>();
  const storage = { read: async (key: string) => records.get(key) ?? null,
    write: async (key: string, value: string) => { records.set(key, value); }, remove: async (key: string) => { records.delete(key); } };
  const first = fixture(storage), helper = { ...input, riding: false, job: 'Marshal' };
  first.server.respond = async path => { if (path === 'book') throw new Error('ordinary reply lost'); };
  await assert.rejects(first.service.reserve(rideId, helper, true));
  const original = first.calls[0].body;
  const saved = [...records];
  assert.equal(JSON.parse(saved[0][1]).reference, undefined);
  const booked = { ...removed, pass: { ...removed.pass, booking: { status: 'reserved', riding: false, pillion: false,
    guests: 0, job: 'Marshal', partySize: 1 } }, wait: null };
  const restored = fixture(storage); restored.server.state = booked;
  assert.equal((await restored.service.beginWait(rideId, 'new', open)).status, 'unavailable');
  assert.deepEqual(restored.calls, []);
  const read = await restored.service.stateV2(rideId, open);
  assert.equal(read.status, 'ready'); assert.equal(read.view.kind, 'booking');
  assert.equal(read.view.pass.booking.job, 'Marshal');
  assert.deepEqual(await restored.service.proof(rideId), { rideId, token: original.token });
  // A separate consumer can obtain an authoritative helper context without having read state first.
  const direct = fixture(storage); direct.server.state = booked;
  const form = await direct.prepare('helper');
  assert.equal(form.helperJob, 'Marshal');
  const result = await direct.service.submitWait(rideId, form.handle, { riding: true, pillion: false, guests: 0 }, true, false, open);
  assert.equal(result.status, 'checked');
  assert.ok([...restored.calls, ...direct.calls].every(c => c.body.token === original.token));
  assert.notEqual(direct.calls.find(c => c.path === 'wait')!.body.request, original.request);
  assert.deepEqual([...records], saved);
});

test('the current refresh clears a recovered helper at its exact expiry while an older read remains superseded', async t => {
  const expiry = Date.parse(receipt.expiresAt);
  let now = expiry - 1;
  t.mock.method(Date, 'now', () => now);
  const original = await newGuestPassCredential(rideId, { ...input, riding: false, job: 'Marshal' }, crypto);
  const booked = { ...removed, pass: { ...removed.pass, booking: { status: 'reserved', riding: false,
    pillion: false, guests: 0, job: 'Marshal', partySize: 1 } }, wait: null };
  for (const duringProofRead of [false, true]) {
    now = expiry - 1;
    const f = fixture({ read: async key => key === 'guest-event-pass-v1.' + rideId ? JSON.stringify(original) : null,
      write: async () => {}, remove: async () => {} });
    f.server.state = booked;
    const initial = await f.service.stateV2(rideId, open);
    assert.equal(initial.status, 'ready'); assert.equal(initial.view.kind, 'booking');
    assert.equal(initial.view.pass.booking.job, 'Marshal');
    const started = deferred<void>(), reply = deferred<Response>();
    f.server.respond = async () => { started.resolve(); return reply.promise; };
    const older = f.service.stateV2(rideId, open);
    await started.promise;
    if (!duringProofRead) now = expiry;
    const refresh = f.service.stateV2(rideId, open);
    now = expiry;
    assert.deepEqual(await refresh, { status: 'unavailable' });
    reply.resolve(Response.json({ ok: true, state: booked }));
    assert.deepEqual(await older, { status: 'superseded' });
    assert.equal(await f.service.proof(rideId), null);
    assert.deepEqual(f.calls.map(c => c.path), ['state-v2','state-v2']);
  }
});

test('null and unavailable private reads of an unconfirmed ordinary attempt preserve its exact booking retry', async () => {
  for (const rejection of [false, true]) {
    const f = fixture();
    f.server.respond = async path => { if (path === 'book') throw new Error('reply lost'); };
    await assert.rejects(f.service.reserve(rideId, input, false));
    const original = f.calls[0].body;
    f.server.state = null;
    f.server.respond = async path => {
      if (path === 'wait-context') return Response.json({ ok: true, context: null });
      if (path === 'state-v2' && rejection) return Response.json({ error: 'This event pass is unavailable.' }, { status: 400 });
    };
    assert.deepEqual(await f.service.stateV2(rideId, open), { status: 'unavailable' });
    assert.deepEqual(await f.service.beginWait(rideId, 'helper', open), { status: 'unavailable' });
    assert.deepEqual(await f.service.beginWait(rideId, 'new', open), { status: 'unavailable' });
    assert.equal(await f.service.proof(rideId), null);
    await assert.rejects(f.service.reserve(rideId, { ...input, name: 'Changed' }, false), /original booking/);
    const retried = await f.service.reserve(rideId, input, false);
    assert.deepEqual(retried.receipt, receipt);
    assert.deepEqual(f.calls.map(c => c.path), ['book','state-v2','wait-context','book']);
    assert.deepEqual(f.calls.at(-1)?.body, original);
  }
});

test('an old held booking cannot lock out its replacement or release the replacement’s write guard', async () => {
  const f = fixture(), enteredA = deferred<void>(), releaseA = deferred<Response>();
  const enteredB = deferred<void>(), releaseB = deferred<Response>();
  f.server.respond = async path => { if (path === 'book') { enteredA.resolve(); return releaseA.promise; } };
  const old = f.service.reserve(rideId, input, false);
  await enteredA.promise; f.server.lifetime = 'guest-B';
  const form = await f.prepare(); f.service.discardWaitPreparation(rideId, form.handle);
  await f.service.forget(rideId);
  f.server.respond = async path => { if (path === 'book') { enteredB.resolve(); return releaseB.promise; } };
  const current = f.service.reserve(rideId, input, false);
  await enteredB.promise;
  const oldFailure = assert.rejects(old, /unavailable/i);
  releaseA.resolve(Response.json({ ok: true, receipt })); await oldFailure;
  await assert.rejects(f.service.reserve(rideId, input, false), /being checked/);
  await assert.rejects(f.service.forget(rideId), /request to finish/);
  assert.deepEqual(await f.service.beginWait(rideId, 'new', open), { status: 'unavailable' });
  releaseB.resolve(Response.json({ ok: true, receipt })); assert.deepEqual((await current).receipt, receipt);
  const bookings = f.calls.filter(c => c.path === 'book');
  assert.equal(bookings.length, 2); assert.notEqual(bookings[0].body.token, bookings[1].body.token);
  assert.equal((await f.service.credential(rideId))?.token, bookings[1].body.token);
});

test('definite stale first delivery retires consent and command; unknown book cannot become a wait', async () => {
  const { prepare, calls, server, service } = fixture();
  const form = await prepare();
  const message = 'Your request has changed. Refresh to check it.';
  server.respond = async path => path === 'wait' ? Response.json({ error: message }, { status: 400 }) : undefined;
  assert.deepEqual(await service.submitWait(rideId, form.handle, input, true, false, open), { status: 'refused', message });
  assert.deepEqual(service.pendingActions(rideId), []);
  assert.equal((await service.submitWait(rideId, form.handle, input, true, false, open)).status, 'refused');
  const next = await prepare();
  assert.equal((await service.submitWait(rideId, next.handle, input, false, false, open)).status, 'refused');
  server.respond = undefined;
  await service.submitWait(rideId, next.handle, input, true, false, open);
  const commands = calls.filter(c => c.path === 'wait');
  assert.notEqual(commands[0].body.request, commands[1].body.request); assert.notEqual(commands[0].body.token, commands[1].body.token);
  const booking = fixture();
  booking.server.respond = async () => { throw new Error('lost book'); };
  await assert.rejects(booking.service.reserve(rideId, input, false));
  assert.equal((await booking.service.beginWait(rideId, 'new', open)).status, 'unavailable');
  booking.server.respond = async path => path === 'book' ? Response.json({ error: 'The ride’s full.' }, { status: 400 }) : undefined;
  await assert.rejects(booking.service.reserve(rideId, input, false), /full/);
  await booking.prepare();
});

test('concurrent taps send once; forgotten or replaced lifetimes cannot install or persist an old acknowledgement', async () => {
  for (const retire of ['forget', 'identity', 'teardown']) {
    const records = new Map<string, string>();
    const { prepare, calls, server, service } = fixture({ read: async k => records.get(k) ?? null,
      write: async (k, v) => { records.set(k, v); }, remove: async k => { records.delete(k); } });
    const entered = deferred<void>(), answer = deferred<Response>();
    server.respond = async path => { if (path === 'wait') { entered.resolve(); return answer.promise; } };
    const form = await prepare();
    const first = service.submitWait(rideId, form.handle, input, true, true, open);
    await entered.promise;
    assert.equal(service.pendingActions(rideId)[0].phase, 'sending');
    const second = await service.retryPending(rideId, form.handle, open);
    assert.notEqual(second.status, 'checked');
    if (retire === 'forget') await service.forget(rideId);
    else if (retire === 'identity') server.lifetime = 'guest-B';
    else service.retireWaitLifetime();
    answer.resolve(Response.json({ ok: true, receipt }));
    assert.deepEqual(await first, { status: 'superseded' });
    assert.deepEqual(service.pendingActions(rideId), []); assert.equal(records.size, 0);
    assert.deepEqual(calls.map(c => c.path), ['wait-context', 'wait']);
  }
});

test('unavailable current after acknowledgement retires recovery and suppresses booking; denied storage preserves the outcome', async () => {
  const gone = fixture(); const form = await gone.prepare(); gone.server.state = null;
  const unavailable = await gone.service.submitWait(rideId, form.handle, input, true, false, open);
  assert.equal(unavailable.status, 'refused'); assert.match(unavailable.message, /unavailable/i);
  assert.deepEqual(gone.service.pendingActions(rideId), []);
  assert.equal(await gone.service.proof(rideId), null);
  await assert.rejects(gone.service.reserve(rideId, input, false));
  assert.equal((await gone.service.beginWait(rideId, 'new', open)).status, 'unavailable');
  const locked = fixture({ read: async () => null, write: async () => { throw new Error('locked'); }, remove: async () => {} });
  const prepared = await locked.prepare();
  const saved = await locked.service.submitWait(rideId, prepared.handle, input, true, true, open);
  assert.equal(saved.status, 'checked'); assert.match(saved.storageWarning!, /sav/i);
  assert.equal((await locked.service.stateV2(rideId, open)).status, 'ready');
  assert.equal(await locked.service.credential(rideId), null);
  assert.equal((await locked.service.proof(rideId))?.token, locked.calls[0].body.token);
});

test('an expired restored wait is unavailable until explicit local forget; a valid remembered pass restores no command', async () => {
  const records = new Map<string, string>();
  const storage = { read: async (k: string) => records.get(k) ?? null,
    write: async (k: string, v: string) => { records.set(k, v); }, remove: async (k: string) => { records.delete(k); } };
  const old = fixture(storage); const form = await old.prepare();
  assert.equal((await old.service.submitWait(rideId, form.handle, input, true, true, open)).status, 'checked');
  const restored = fixture(storage);
  assert.equal(await restored.service.credential(rideId), null);
  assert.deepEqual(restored.service.pendingActions(rideId), []);
  assert.equal((await restored.service.stateV2(rideId, open)).status, 'ready');
  assert.equal((await restored.service.retryPending(rideId, form.handle, open)).status, 'refused');
  const key = 'guest-event-pass-v2.' + rideId;
  records.set(key, JSON.stringify({ ...JSON.parse(records.get(key)!), expiresAt: '2000-01-01T00:00:00Z' }));
  const elapsed = fixture(storage);
  assert.deepEqual(await elapsed.service.stateV2(rideId, open), { status: 'unavailable' });
  assert.ok(elapsed.service.known().includes(rideId));
  await assert.rejects(elapsed.service.reserve(rideId, input, false));
  assert.equal((await elapsed.service.beginWait(rideId, 'new', open)).status, 'unavailable');
  assert.deepEqual(elapsed.calls, []);
  await elapsed.service.forget(rideId);
  await elapsed.prepare();
});

test('replacement during a native append cannot restore its in-flight pass to the replacement scope', async () => {
  const saved = deferred<void>(), release = deferred<void>();
  const records = new Map<string, string>();
  const f = fixture({ read: async k => records.get(k) ?? null,
    write: async (k, v) => { records.set(k, v); saved.resolve(); await release.promise; },
    remove: async k => { records.delete(k); } });
  const form = await f.prepare();
  const sent = f.service.submitWait(rideId, form.handle, input, true, true, open);
  await saved.promise; f.server.lifetime = 'guest-B';
  const check = f.service.stateV2(rideId, open);
  // Give the replacement its own chance to read while the obsolete device append is unresolved.
  await new Promise<void>(resolve => setImmediate(resolve));
  release.resolve();
  assert.deepEqual(await sent, { status: 'superseded' });
  assert.deepEqual(await check, { status: 'unavailable' });
  assert.deepEqual([...records], []);
  assert.equal(await f.service.proof(rideId), null);
});

test('a newer failed state read clears prior selection and an older reply cannot republish it', async () => {
  const f = fixture(); const form = await f.prepare();
  const joined = await f.service.submitWait(rideId, form.handle, input, true, false, open);
  assert.equal(joined.status, 'checked'); assert.ok(joined.current.wait?.state === 'waiting');
  const selected = joined.current.wait.selection;
  const started = deferred<void>(), release = deferred<Response>();
  f.server.respond = async path => { if (path === 'state-v2') { started.resolve(); return release.promise; } };
  const old = f.service.stateV2(rideId, open); await started.promise;
  f.server.respond = async () => Response.json({ ok: true, state: {} });
  assert.deepEqual(await f.service.stateV2(rideId, open), { status: 'failed' });
  release.resolve(Response.json({ ok: true, state: initialState }));
  assert.deepEqual(await old, { status: 'superseded' });
  assert.equal((await f.service.withdrawWait(rideId, selected, open)).status, 'refused');
  assert.equal(f.calls.filter(c => c.path === 'wait-withdraw').length, 0);
});

test('recognized rate refusal retires the attempt, server errors preserve exact replay, and explicit revocation retires proof', async () => {
  const f = fixture(); const form = await f.prepare();
  const message = 'Too many sign-ups just now. Try again later, or email the club.';
  f.server.respond = async () => Response.json({ error: message }, { status: 503 });
  assert.deepEqual(await f.service.submitWait(rideId, form.handle, input, true, false, open), { status: 'unknown' });
  f.server.respond = async () => Response.json({ error: message }, { status: 429 });
  assert.deepEqual(await f.service.retryPending(rideId, form.handle, open), { status: 'refused', message });
  assert.deepEqual(f.service.pendingActions(rideId), []);
  const h = fixture(); await h.vault.save({ ...await newGuestPassCredential(rideId, input, crypto), ...receipt }, false);
  h.server.respond = async () => Response.json({ error: 'This event pass is unavailable.' }, { status: 400 });
  assert.deepEqual(await h.service.beginWait(rideId, 'helper', open), { status: 'unavailable' });
  assert.equal(await h.service.proof(rideId), null);
});

test('an invalid pillion selection cannot silently become a different confirmed party', async () => {
  const f = fixture(), form = await f.prepare();
  const bad = { ...input, riding: false, pillion: true, guests: 1, job: 'Marshal' };
  assert.equal((await f.service.submitWait(rideId, form.handle, bad, true, false, open)).status, 'refused');
  assert.deepEqual(f.calls.map(c => c.path), ['wait-context']);
});

test('an unmounted provider and a new controller over the same native port serialize retirement and restoration', async () => {
  const written = deferred<void>(), release = deferred<void>(), records = new Map<string, string>();
  const native: GuestPassStorage = { read: async key => records.get(key) ?? null, remove: async key => { records.delete(key); },
    write: async (key, value) => { records.set(key, value); if (key.startsWith('guest-event-pass-v2.')) {
      written.resolve(); await release.promise;
    } } };
  const first = fixture(indexedGuestPassStorage(native).storage), form = await first.prepare();
  const old = first.service.submitWait(rideId, form.handle, input, true, true, open);
  await written.promise; first.service.retireWaitLifetime();
  const second = fixture(indexedGuestPassStorage(native).storage);
  const restoring = second.service.stateV2(rideId, open);
  await new Promise<void>(resolve => setImmediate(resolve)); release.resolve();
  assert.deepEqual(await old, { status: 'superseded' });
  assert.deepEqual(await restoring, { status: 'unavailable' });
  assert.equal(await second.service.proof(rideId), null);
  assert.deepEqual(await indexedGuestPassStorage(native).list(), []);
});

test('a receipt and fresh state on the same ride still must belong to the original pass', async () => {
  const f = fixture(); await f.vault.save({ ...await newGuestPassCredential(rideId, input, crypto), ...receipt }, false);
  const helper = await f.prepare('helper');
  f.server.respond = async path => path === 'wait' ? Response.json({ ok: true, receipt: { ...receipt, reference: newerId } }) : undefined;
  const joined = await f.service.submitWait(rideId, helper.handle, { riding: true, pillion: false, guests: 1 }, true, false, open);
  assert.equal(joined.status, 'unknown'); assert.deepEqual(f.service.pendingActions(rideId)[0].phase, 'unknown');
  f.server.respond = undefined;
  f.server.state = { ...removed, pass: { ...removed.pass, reference: newerId } };
  assert.deepEqual(await f.service.retryPending(rideId, helper.handle, open), { status: 'receiptOnly', outcome: 'joined', reason: 'failed' });
  assert.equal(await f.service.proof(rideId), null);
  f.server.state = removed;
  const current = await f.service.retryPending(rideId, helper.handle, open);
  assert.equal(current.status, 'checked');
  assert.equal(f.calls.filter(c => c.path === 'wait').length, 2);
});

test('focus loss during the current read retains only the acknowledgement; a remount checks without resubmission', async () => {
  const f = fixture(); let focus = true;
  const form = await f.prepare('new', () => focus);
  const entered = deferred<void>(), release = deferred<Response>();
  f.server.respond = async path => { if (path === 'state-v2') { entered.resolve(); return release.promise; } };
  const sending = f.service.submitWait(rideId, form.handle, input, true, false, () => focus);
  await entered.promise; focus = false; release.resolve(Response.json({ ok: true, state: initialState }));
  assert.deepEqual(await sending, { status: 'superseded' });
  const [entry] = f.service.pendingActions(rideId);
  assert.deepEqual(entry, { handle: form.handle, kind: 'join', phase: 'check-current' });
  f.server.respond = undefined; f.server.state = null;
  assert.equal((await f.service.retryPending(rideId, entry.handle, open)).status, 'refused');
  assert.deepEqual(f.service.pendingActions(rideId), []);
  assert.deepEqual(f.calls.map(c => c.path), ['wait-context','wait','state-v2','state-v2']);
});

test('an uncertain native append after retirement cannot leave an orphan capability', async () => {
  const entered = deferred<void>(), release = deferred<void>(), records = new Map<string, string>();
  const native: GuestPassStorage = { read: async key => records.get(key) ?? null, remove: async key => { records.delete(key); },
    write: async (key, value) => {
      records.set(key, value);
      if (key.startsWith('guest-event-pass-v2.')) { entered.resolve(); await release.promise; throw new Error('native reply lost'); }
    } };
  const first = fixture(indexedGuestPassStorage(native).storage), form = await first.prepare();
  const old = first.service.submitWait(rideId, form.handle, input, true, true, open);
  await entered.promise; first.service.retireWaitLifetime(); release.resolve();
  assert.deepEqual(await old, { status: 'superseded' });
  assert.equal(records.has('guest-event-pass-v2.' + rideId), false);
  assert.deepEqual(await indexedGuestPassStorage(native).list(), []);
});
