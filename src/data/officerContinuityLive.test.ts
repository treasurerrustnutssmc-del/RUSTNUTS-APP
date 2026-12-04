import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import test from 'node:test';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createLiveHomeSafeLifetime } from './homeSafeLifetime';
import { createLiveOfficerContinuityReader, type OfficerContinuityLiveOptions } from './officerContinuityLive';
import { sameContinuityEvidence } from './officerContinuitySource';
import type { Member } from '../domain/types';

const url = 'https://synthetic.invalid';
const storageKey = 'officer-test-auth';
const uid = (n: number) => '00000000-0000-4000-a000-' + n.toString(16).padStart(12, '0');
const actor = uid(1), owner = uid(2), west = uid(3), north = uid(4);
const oldSession = uid(5), signedIn = uid(6);
const folder = { chapterId: west, role: 'secretary' } as const;
const noGuard = () => {};
const digest = async (value: string) => createHash('sha256').update(value).digest('base64');
const token = (sessionId: string, serial = 1, sub = actor) => [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub, session_id: sessionId, iat: serial })).toString('base64url'),
  'c2ln',
].join('.');
const session = (access_token: string, id = actor) => ({
  access_token, user: { id }, refresh_token: 'synthetic-refresh', expires_at: 4102444800, expires_in: 3600, token_type: 'bearer',
});
const sector = (id: string) => ({ id, name: id === west ? 'West' : 'North' });
const position = (number: number, extra: Record<string, unknown> = {}) => ({
  id: uid(number), member_id: actor, chapter_id: west, role: 'secretary', started_on: '2026-01-01',
  ended_on: null, acting_until: null, covers: null, ...extra,
});
const paperwork = (number: number) => ({
  id: uid(number), chapter_id: west, role: 'secretary', name: 'Paper.pdf', added_at: '2026-12-04T02:00:00+00:00',
});
const action = (number: number) => ({
  id: uid(number), chapter_id: west, meeting_id: null, title: 'Action', owner_id: owner, due_on: null, done_on: null,
});
type Call = { name: string; query: URLSearchParams; headers: Headers };
type Finish = (call: Call, calls: Call[]) => Response | undefined | Promise<Response | undefined>;

function json(data: unknown, count?: number, offset = 0) {
  const headers = new Headers({ 'content-type': 'application/json' });
  const size = Array.isArray(data) ? data.length : 0;
  if (count !== undefined) {
    headers.set('content-range', size === 0 ? '*/' + count : offset + '-' + (offset + size - 1) + '/' + count);
  }
  const status = count !== undefined && size > 0 && size < count ? 206 : 200;
  return new Response(JSON.stringify(data), { headers, status });
}

async function fixture(override?: Finish, extra: Partial<OfficerContinuityLiveOptions> = {}) {
  const calls: Call[] = [];
  const values = new Map<string, string>();
  const storage = createGuardedAuthStorage({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  }, storageKey);
  await storage.storage.setItem(storageKey, JSON.stringify(session(token(signedIn))));
  const lifetime = createLiveHomeSafeLifetime(storage.sessionIdentity);
  const disconnect = lifetime.connectSessionIdentity();
  lifetime.update({ id: actor, approval: 'approved', status: 'full' } as Member, actor);
  lifetime.session(actor);
  const replace = (credential: string, id = actor) => storage.storage.setItem(storageKey, JSON.stringify(session(credential, id)));
  // The SDK's actual getSession reads the guarded storage. Auth networking has no role in these synthetic tests.
  const sdk = createClient(url, 'synthetic-public-key', {
    auth: { storageKey, storage: storage.storage, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
    global: { fetch: async () => { throw new Error('Unexpected auth network'); } },
  });
  const fetcher: typeof fetch = async (input, init) => {
    const target = new URL(String(input));
    const name = target.pathname.replace('/rest/v1/', '');
    const call = { name, query: target.searchParams, headers: new Headers(init?.headers) };
    calls.push(call);
    const result = await override?.(call, calls);
    if (result) return result;
    if (name === 'members') {
      const requested = (call.query.get('id') ?? '').slice(4, -1).split(',').sort();
      return call.query.get('select') === 'id,chapter_id,approval,status'
        ? json([{ id: actor, chapter_id: west, approval: 'approved', status: 'full' }], 1)
        : json(requested.map(id => ({ id, full_name: 'Test Member', road_name: null })), requested.length);
    }
    if (name === 'chapters') return json([sector(call.query.get('id')?.slice(3) ?? '')], 1);
    if (name === 'positions') return json([position(10)], 1);
    if (name === 'board_files') return json([{ ...paperwork(11), chapter_id: call.query.get('chapter_id') === 'is.null' ? null : call.query.get('chapter_id')?.slice(3), role: call.query.get('role') === 'is.null' ? null : call.query.get('role')?.slice(3) }], 1);
    if (name === 'rpc/club_business') return json({ action_items: [action(12)], votes: [{ ballots: 'private' }] });
    throw new Error('Unexpected data endpoint');
  };
  const options: OfficerContinuityLiveOptions = {
    url, key: 'synthetic-public-key', storage: () => storage,
    auth: () => sdk.auth, ownerId: () => actor, lifetime, fetcher, digest, now: () => '2026-12-04T02:00:00Z', ...extra,
  };
  return { calls, storage, replace, lifetime, disconnect, reader: createLiveOfficerContinuityReader(options), options };
}

test('installed SDK uses the refreshed same-session bearer and existing counted source grants', async () => {
  const f = await fixture();
  const fresh = token(signedIn, 2);
  await f.replace(fresh);
  const result = await f.reader.read(folder, noGuard);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'checked');
  assert.equal(result.actions.kind, 'checked');
  assert.equal(result.actions.rows[0]?.ownerName, 'Test');
  for (const call of f.calls) assert.equal(call.headers.get('authorization') === 'Bearer ' + fresh, true);
  const file = f.calls.find(call => call.name === 'board_files')!;
  assert.equal(file.query.get('select'), 'id,chapter_id,role,name,added_at');
  assert.equal(file.query.get('chapter_id'), 'eq.' + west);
  assert.equal(file.query.get('role'), 'eq.secretary');
  assert.equal(file.query.get('order'), 'id.asc');
  assert.equal(file.query.get('limit'), '200');
  assert.equal(file.headers.get('prefer')?.includes('count=exact'), true);
  assert.deepEqual([...new Set(f.calls.map(call => call.name))].sort(), ['board_files', 'chapters', 'members', 'positions', 'rpc/club_business']);
});

test('missing, malformed, wrong member and old same-member SDK sessions dispatch no data request', async () => {
  for (const invalid of [null, session('malformed'), session(token(oldSession)), session(token(signedIn), owner), session(token(signedIn, 1, owner))]) {
    const f = await fixture(undefined, { auth: () => ({ getSession: async () => ({ data: { session: invalid }, error: null }) }) });
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'unconfirmed');
    assert.deepEqual(Object.keys(result), ['kind']);
    assert.equal(f.calls.length, 0);
  }
});

test('late stale getSession resolution cannot read through an identity replacement or a fresh reader', async () => {
  let resolve!: () => void, entered!: () => void;
  const pause = new Promise<void>(done => { resolve = done; });
  const started = new Promise<void>(done => { entered = done; });
  const auth = { getSession: async () => { entered(); await pause; return { data: { session: session(token(signedIn)) }, error: null }; } };
  const f = await fixture(undefined, { auth: () => auth });
  const pending = f.reader.read(folder, noGuard);
  await started;
  await f.replace(token(oldSession));
  const fresh = createLiveOfficerContinuityReader(f.options);
  resolve();
  assert.deepEqual(await pending, { kind: 'retired' });
  assert.deepEqual(await fresh.read(folder, noGuard), { kind: 'unconfirmed' });
  assert.equal(f.calls.length, 0);
});

test('erasure retires inside a board page or name await and the listener sees the transition', async () => {
  for (const table of ['board_files', 'members']) {
    let advance!: () => void, started!: () => void;
    const pause = new Promise<void>(resolve => { advance = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    const f = await fixture(async call => {
      if (call.name === table && (table !== 'members' || call.query.get('select')?.includes('full_name'))) {
        started();
        await pause;
      }
    });
    let retired = 0;
    const unsubscribe = f.reader.subscribe(() => { retired++; });
    const pending = f.reader.read(folder, noGuard);
    await entered;
    f.storage.markErased(actor);
    advance();
    assert.deepEqual(await pending, { kind: 'retired' });
    assert.ok(retired > 0);
    const at = f.calls.length;
    await f.reader.read(folder, noGuard);
    assert.equal(f.calls.length, at);
    unsubscribe();
  }
});

test('actor ABA inside a fetch retires the read even with the original session restored', async () => {
  let change!: () => Promise<void>;
  const f = await fixture(async call => { if (call.name === 'board_files') await change(); });
  change = async () => {
    await f.replace(token(oldSession, 1, owner), owner);
    await f.replace(token(signedIn));
  };
  assert.deepEqual(await f.reader.read(folder, noGuard), { kind: 'retired' });
});

test('real empty arrays are checked and null envelopes remain unavailable', async () => {
  for (const empty of [true, false]) {
    const f = await fixture(call => {
      if (call.name === 'board_files') return json(empty ? [] : null, 0);
      if (call.name === 'rpc/club_business') return json(empty ? { action_items: [] } : null);
    });
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, empty ? 'checked' : 'unavailable');
    assert.equal(result.actions.kind, empty ? 'checked' : 'unavailable');
    if (result.files.kind === 'checked') assert.deepEqual(result.files.rows, []);
    if (result.actions.kind === 'checked') assert.deepEqual(result.actions.rows, []);
  }
});

test('malformed or duplicated rows and unfiltered action overflow do not certify a scope', async () => {
  const outOfScope = Array.from({ length: 10001 }, (_, i) => ({ ...action(i + 100), chapter_id: north }));
  for (const bad of [null, [action(12), action(12)], [{ ...action(12), owner_id: null }], [{ ...action(12), due_on: '2026-02-30' }], outOfScope]) {
    const f = await fixture(call => call.name === 'rpc/club_business' ? json({ action_items: bad }) : undefined);
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, 'checked');
    assert.equal(result.actions.kind, 'unavailable');
  }
});

test('counted pages reject overflow, partial pages, late duplicates and changing counts', async () => {
  const page = Array.from({ length: 200 }, (_, i) => paperwork(i + 100));
  for (const mode of ['overflow', 'short', 'gap', 'duplicate', 'changed', 'malformed'] as const) {
    const f = await fixture(call => {
      if (call.name !== 'board_files') return;
      if (mode === 'overflow') return json(page, 10001);
      if (mode === 'short') return json(page.slice(0, 1), 200);
      if (mode === 'malformed') return json([{ ...paperwork(400), id: 'bad' }], 1);
      if (call.query.get('offset') === '0') return json(page, 201);
      if (mode === 'gap') return json([], 201);
      if (mode === 'duplicate') return json(page.slice(-1), 201, 200);
      return json([paperwork(400)], 202, 200);
    });
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, 'unavailable');
    assert.equal(result.actions.kind, 'checked');
  }
});

test('act expiry leaves permanently authorised paperwork available with zero scope RPCs through Melbourne rollover', async () => {
  for (const clock of ['2026-12-04T12:59:59Z', '2026-12-04T13:00:00Z']) {
    let reading = clock, positionReads = 0;
    const f = await fixture(call => {
      if (call.name !== 'positions') return;
      if (++positionReads === 2) reading = '2026-12-04T13:00:01Z';
      return json([
        position(10, { role: 'president' }),
        position(11, { role: 'president', member_id: owner, acting_until: '2026-12-04', covers: uid(10) }),
      ], 2);
    }, { now: () => reading });
    const result = await f.reader.read({ chapterId: north, role: 'secretary' }, noGuard);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, 'checked');
    assert.deepEqual(result.actions, { kind: 'unavailable', reason: 'authority' });
    assert.equal(f.calls.some(call => call.name === 'rpc/club_business'), false);
  }
});

test('day-dependent folder authority and a stable non-board denial both make zero source calls', async () => {
  for (const active of [true, false]) {
    const f = await fixture(call => call.name === 'positions'
      ? json([position(10, active ? { acting_until: '2026-12-04' } : { role: 'tail_gunner' })], 1)
      : undefined);
    assert.deepEqual(await f.reader.read(folder, noGuard), { kind: active ? 'unconfirmed' : 'denied' });
    assert.equal(f.calls.some(call => ['rpc/club_business', 'board_files'].includes(call.name)), false);
  }
});

test('10,000 rows are accepted for a counted table and the full unfiltered actions array', async () => {
  const files = Array.from({ length: 10000 }, (_, i) => paperwork(i + 100));
  const actions = Array.from({ length: 10000 }, (_, i) => ({ ...action(i + 100), chapter_id: north }));
  const f = await fixture(call => {
    if (call.name === 'board_files') {
      const offset = Number(call.query.get('offset'));
      return json(files.slice(offset, offset + 200), files.length, offset);
    }
    if (call.name === 'rpc/club_business') return json({ action_items: actions });
  });
  const result = await f.reader.read(folder, noGuard);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'checked');
  assert.equal(result.files.rows.length, 10000);
  assert.equal(result.actions.kind, 'checked');
  assert.deepEqual(result.actions.rows, []);
  assert.equal(f.calls.filter(call => call.name === 'board_files').length, 100);
});

test('session replacement during a request retires the result even when the old request fails', async () => {
  let replace!: () => Promise<void>;
  const f = await fixture(async call => {
    if (call.name !== 'board_files') return;
    await replace();
    throw new Error('Synthetic transport failure');
  });
  replace = () => f.replace(token(oldSession));
  const result = await f.reader.read(folder, noGuard);
  assert.equal(result.kind, 'retired');
  assert.deepEqual(Object.keys(result), ['kind']);
});

test('untrusted identity, chapter and raw positions fail closed before a source call', async () => {
  const faults: Record<string, Response> = {
    members: json([{ id: owner, chapter_id: west, approval: 'approved', status: 'full' }], 1),
    chapters: json([sector(north)], 1),
    positions: json([position(10, { acting_until: 'yesterday' })], 1),
  };
  for (const [endpoint, response] of Object.entries(faults)) {
    const f = await fixture(call => call.name === endpoint ? response.clone() : undefined);
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'unconfirmed');
    assert.equal(f.calls.some(call => ['board_files', 'rpc/club_business'].includes(call.name)), false);
  }
});

test('malformed raw Content-Range is unavailable before SDK count coercion', async () => {
  const f = await fixture(call => {
    if (call.name !== 'board_files') return;
    const payload = json([paperwork(15)], 1);
    payload.headers.set('Content-Range', '0-0/1malformed');
    return payload;
  });
  const result = await f.reader.read(folder, noGuard);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'unavailable');
  assert.equal(result.actions.kind, 'checked');
});

test('an incorrect position interval in the actual SDK response prevents source dispatch', async () => {
  const rows = [position(10), ...Array.from({ length: 200 }, (_, i) => position(i + 100, { role: 'tail_gunner' }))];
  for (const { wrongRange, wrongPage } of [
    { wrongRange: '200-200/1', wrongPage: 0 },
    { wrongRange: '*/1', wrongPage: 0 },
    { wrongRange: '199-199/201', wrongPage: 200 },
    { wrongRange: '200-201/201', wrongPage: 200 },
  ]) {
    const f = await fixture(call => {
      if (call.name !== 'positions') return;
      const offset = Number(call.query.get('offset'));
      const data = wrongPage === 0 ? [position(10)] : rows;
      const result = json(data.slice(offset, offset + 200), data.length, offset);
      if (offset === wrongPage) result.headers.set('Content-Range', wrongRange);
      return result;
    });
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'unconfirmed', wrongRange);
    assert.equal(f.calls.some(call => ['board_files', 'rpc/club_business'].includes(call.name)), false);
  }
});

test('a wrong later paperwork interval loses paperwork and preserves independently checked actions', async () => {
  const files = Array.from({ length: 201 }, (_, i) => paperwork(i + 100));
  let broken = true;
  const f = await fixture(call => {
    if (call.name !== 'board_files') return;
    const offset = Number(call.query.get('offset'));
    const result = json(files.slice(offset, offset + 200), files.length, offset);
    if (broken && offset === 200) result.headers.set('Content-Range', '199-199/201');
    return result;
  });
  const result = await f.reader.read(folder, noGuard);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'unavailable');
  assert.equal(result.actions.kind, 'checked');
  broken = false;
  const full = await f.reader.read(folder, noGuard);
  assert.equal(full.kind, 'allowed');
  assert.equal(full.files.kind, 'checked');
  assert.equal(full.files.rows.length, 201);
  assert.equal(sameContinuityEvidence(full, full), true);
});

test('SQL-impossible position field combinations never qualify the reader', async () => {
  for (const fields of [
    { covers: uid(90), acting_until: null },
    { started_on: '2026-12-05', acting_until: '2026-12-04' },
    { role: 'nec_secretary', chapter_id: null, acting_until: '2026-12-04' },
    { started_on: '2026-12-05', ended_on: '2026-12-04' },
  ]) {
    const f = await fixture(call => call.name === 'positions' ? json([position(10, fields)], 1) : undefined);
    const result = await f.reader.read(folder, noGuard);
    assert.equal(result.kind, 'unconfirmed');
    assert.equal(f.calls.some(call => ['board_files', 'rpc/club_business'].includes(call.name)), false);
  }
});

test('an invariant West Treasurer preview cannot certify the covered viewer through Melbourne midnight', async () => {
  let clock = '2026-12-04T12:59:59Z', endedOn: string | null = null;
  const f = await fixture(call => {
    if (call.name !== 'positions') return;
    return json([
      position(10, { role: 'president' }),
      position(11, { role: 'president', member_id: owner, acting_until: '2026-12-04', covers: uid(10), ended_on: endedOn }),
      position(12, { role: 'treasurer', member_id: uid(7) }),
      position(13, { role: 'vice_president', member_id: owner }),
    ], 4);
  }, { now: () => clock });
  const target = { chapterId: west, role: 'treasurer' } as const;
  const before = await f.reader.read(target, noGuard);
  clock = '2026-12-04T13:00:01Z';
  const after = await f.reader.read(target, noGuard);
  for (const result of [before, after]) {
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, 'checked');
    assert.equal(result.actions.kind, 'checked');
    assert.equal(result.duties.kind, 'checked');
  }
  assert.equal(sameContinuityEvidence(before, after), false);
  endedOn = '2026-12-05';
  const fresh = await f.reader.read(target, noGuard);
  const rechecked = await f.reader.read(target, noGuard);
  assert.equal(sameContinuityEvidence(fresh, rechecked), true);
});

test('a contradictory file range retires the retained SDK capture while duty lookup is pending', async () => {
  let broken = false;
  let atDuty!: () => void, finishDuty!: () => void;
  const entered = new Promise<void>(resolve => { atDuty = resolve; });
  const paused = new Promise<void>(resolve => { finishDuty = resolve; });
  const f = await fixture(async call => {
    if (!broken) return;
    if (call.name === 'board_files') {
      const answer = json([paperwork(11)], 1);
      answer.headers.set('Content-Range', '200-200/1');
      return answer;
    }
    if (call.name === 'members' && call.query.get('select')?.includes('full_name') && call.query.get('id')?.includes(actor)) {
      atDuty();
      await paused;
    }
  });
  let active = true;
  const guard = () => { if (!active) throw new Error('Focus changed'); };
  const retained = await f.reader.read(folder, guard);
  assert.equal(sameContinuityEvidence(retained, retained), true);
  broken = true;
  const incomplete = f.reader.read(folder, guard);
  await entered;
  try {
    assert.equal(sameContinuityEvidence(retained, retained), false);
    broken = false;
    const newCapture = await f.reader.read(folder, guard);
    assert.equal(sameContinuityEvidence(retained, newCapture), false);
    assert.equal(sameContinuityEvidence(newCapture, newCapture), true);
    active = false;
    assert.equal(sameContinuityEvidence(newCapture, newCapture), false);
  } finally { finishDuty(); }
  assert.equal((await incomplete).kind, 'retired');
});

test('an SDK action title change retires its capture before the owner response returns', async () => {
  let title = 'Action', delaying = false;
  let atOwner!: () => void, finishOwner!: () => void;
  const entered = new Promise<void>(resolve => { atOwner = resolve; });
  const paused = new Promise<void>(resolve => { finishOwner = resolve; });
  const f = await fixture(async call => {
    if (call.name === 'rpc/club_business') return json({ action_items: [{ ...action(12), title }] });
    if (delaying && call.name === 'members' && call.query.get('select')?.includes('full_name') && call.query.get('id')?.includes(owner)) {
      atOwner();
      await paused;
    }
  });
  let focused = true;
  const guard = () => { if (!focused) throw new Error('Focus ended'); };
  const before = await f.reader.read(folder, guard);
  assert.equal(sameContinuityEvidence(before, before), true);
  title = 'Revised';
  delaying = true;
  const pending = f.reader.read(folder, guard);
  await entered;
  try {
    assert.equal(sameContinuityEvidence(before, before), false);
    title = 'Action';
    delaying = false;
    const recovered = await f.reader.read(folder, guard);
    assert.equal(sameContinuityEvidence(before, recovered), false);
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
    focused = false;
    assert.equal(sameContinuityEvidence(recovered, recovered), false);
  } finally { finishOwner(); }
  assert.equal((await pending).kind, 'retired');
});

test('a first digest failure after supersession leaves the newer SDK capture current', async () => {
  let sawBoth!: () => void, failFirst!: () => void, endSecond!: () => void;
  const both = new Promise<void>(resolve => { sawBoth = resolve; });
  const first = new Promise<void>(resolve => { failFirst = resolve; });
  const second = new Promise<void>(resolve => { endSecond = resolve; });
  let pause = false, seen = 0;
  const f = await fixture(call => call.name === 'board_files' ? json([paperwork(20), paperwork(21)], 2) : undefined, {
    digest: async input => {
      const id = JSON.parse(input)[6];
      if (pause && (id === uid(20) || id === uid(21))) {
        if (++seen === 2) sawBoth();
        if (id === uid(20)) { await first; throw new Error('Late synthetic digest failure'); }
        await second;
      }
      return digest(input);
    },
  });
  const before = await f.reader.read(folder, noGuard);
  assert.equal(sameContinuityEvidence(before, before), true);
  pause = true;
  const pending = f.reader.read(folder, noGuard);
  await both;
  let recovered;
  try {
    pause = false;
    recovered = await f.reader.read(folder, noGuard);
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
    failFirst();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
  } finally {
    failFirst();
    endSecond();
  }
  assert.equal((await pending).kind, 'retired');
  assert.equal(sameContinuityEvidence(recovered, recovered), true);
});
