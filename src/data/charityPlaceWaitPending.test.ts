import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createCharityPlaceWaitPending } from './charityPlaceWaitPending';
import type { CharityWaitDecision, CharityWaitIntent, ManagerResult, OwnResult } from '../domain/charityPlaceWait';

const ride = randomUUID(), request = randomUUID(), actor = randomUUID(), yes = () => true;
const row = { id: request, version: 1 as const, mode: 'new' as const, state: 'waiting' as const, reason: null, places: 1, job: null, joinedAt: new Date().toISOString() };
const occurrence = { startsAt: new Date().toISOString(), endsAt: null, allDay: false, location: null, cause: 'Kids' };
const data = { mode: 'new' as const, contextToken: 'a'.repeat(64), occurrence, helperJob: null };
const party = { riding: true, pillion: false, guests: 0, guestNames: '', notes: '', job: null };
for (const kind of ['join', 'withdraw', 'promote'] as const) test(kind + ' retries an unknown exact command across remount; after ack only an independent read is retried', async () => {
  let allowed = true, generation = 1, session = 1, readsFail = false;
  const commands: unknown[] = [];
  const send = (body: unknown[]) => {
    commands.push(structuredClone(body));
    if (commands.length === 1) throw new Error('lost reply');
  };
  const api = {
    context: async () => ({ context: data }),
    mine: async (): Promise<OwnResult> => {
      if (readsFail) throw Error('network');
      return { wait: row, booking: null };
    },
    queue: async (_actor: string, _ride: string, _w: unknown, _c: unknown, check: string | null = null): Promise<ManagerResult> => {
      if (readsFail) throw Error('network');
      return { items: [{ request: row, label: 'Rider', source: 'member', canPromote: true }], confirmed: [], nextConfirmedCursor: null, nextCursor: null, check: { state: check ? 'absent' : 'notRequested' } };
    },
    join: async (_id: string, r: string, k: string, i: CharityWaitIntent<'member'>) => {
      send([r, k, i]);
      return { requestId: k };
    },
    decide: async (_id: string, r: string, k: 'promote' | 'withdraw', req: string, v: 1 | 2, o: string): Promise<CharityWaitDecision> => {
      send([r, k, req, v, o]);
      return { requestId: req, operationId: o, outcome: k === 'promote' ? 'promoted' : 'withdrawn' };
    },
  };
  const ctrl = createCharityPlaceWaitPending(api, { session: () => session, source: () => generation, actor: () => actor, allowed: () => allowed, newId: randomUUID });
  let focus = true;
  let result;
  if (kind === 'join') {
    const prep = await ctrl.beginWait(ride, 'new', () => focus);
    assert.equal(prep.status, 'ready');
    if (prep.status !== 'ready') return;
    result = await ctrl.submitWait(ride, prep.view.handle, party, true, () => focus);
  } else if (kind === 'withdraw') {
    const own = await ctrl.mine(ride, () => focus);
    assert.ok(own.status === 'ready' && own.view.wait?.state === 'waiting');
    result = await ctrl.withdrawWait(ride, own.view.wait.selection, () => focus);
  } else {
    const q = await ctrl.queue(ride, null, null, () => focus);
    assert.ok(q.status === 'ready');
    result = await ctrl.promoteWait(ride, q.view.items[0].request.selection, () => focus);
  }
  assert.equal(result.status, 'unknown');
  focus = false;
  generation++;
  const pending = ctrl.pendingActions(ride)[0];
  assert.deepEqual(Object.keys(pending).sort(), ['handle', 'kind', 'phase']);
  assert.equal(pending.phase, 'unknown');
  readsFail = true;
  const ack = await ctrl.retryPending(ride, pending.handle, yes);
  assert.equal(ack.status, 'receiptOnly');
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[0], commands[1]);
  assert.equal(ctrl.pendingActions(ride)[0].phase, 'check-current');
  allowed = true;
  readsFail = false;
  const checked = await ctrl.retryPending(ride, pending.handle, yes);
  assert.equal(checked.status, 'checked');
  assert.equal(commands.length, 2);
  assert.deepEqual(ctrl.pendingActions(ride), []);
  session++;
  assert.deepEqual(ctrl.pendingActions(ride), []);
});

test('wait and confirmed pagination retain each list’s current start when the other list advances', async () => {
  const cursors: { wait: string | null; confirmed: string | null }[] = [];
  const secondWait = { joinedAt: row.joinedAt, id: randomUUID() }, secondRoster = { source: 'member' as const, id: randomUUID() };
  const ctrl = createCharityPlaceWaitPending({
    queue: async (_actor, _ride, w, c) => {
      cursors.push({ wait: w?.id ?? null, confirmed: c?.id ?? null });
      return { items: [], confirmed: [], nextCursor: w ? null : secondWait, nextConfirmedCursor: c ? null : secondRoster, check: { state: 'notRequested' } };
    },
    mine: async () => ({ wait: null, booking: null }), context: async () => ({ context: null }), join: async () => { throw Error(); }, decide: async () => { throw Error(); },
  }, { actor: () => actor, session: () => 1, source: () => 1, newId: randomUUID, allowed: () => true });
  const one = await ctrl.queue(ride, null, null, yes);
  assert.ok(one.status === 'ready');
  const w = one.view.nextCursor!;
  const two = await ctrl.queue(ride, w, null, yes);
  assert.ok(two.status === 'ready');
  const three = await ctrl.queue(ride, w, two.view.nextConfirmedCursor, yes);
  assert.ok(three.status === 'ready');
  assert.deepEqual(cursors.at(-1), { wait: secondWait.id, confirmed: secondRoster.id });
});
test('a promotion acknowledgment cannot disclose a roster when its original target has since been erased', async () => {
  const api = {
    mine: async () => ({ wait: null, booking: null }), context: async () => ({ context: null }), join: async () => ({ requestId: request }),
    decide: async (_actor: string, _ride: string, _kind: 'withdraw' | 'promote', req: string, _ver: 1 | 2, op: string) => ({ requestId: req, operationId: op, outcome: 'promoted' as const }),
    queue: async (_actor: string, _ride: string, _w: unknown, _c: unknown, check?: string | null): Promise<ManagerResult> => ({
      items: [{ request: row, label: 'Private roster', source: 'member', canPromote: true }], confirmed: [], nextCursor: null, nextConfirmedCursor: null, check: { state: check ? 'unavailable' : 'notRequested' },
    })
  };
  const ctrl = createCharityPlaceWaitPending(api, { actor: () => actor, session: () => 1, source: () => 1, newId: randomUUID, allowed: () => true });
  const q = await ctrl.queue(ride, null, null, yes);
  assert.ok(q.status === 'ready');
  assert.deepEqual(await ctrl.promoteWait(ride, q.view.items[0].request.selection, yes), { status: 'receiptOnly', outcome: 'promoted', reason: 'unavailable' });
  assert.deepEqual(ctrl.pendingActions(ride), []);
});

for (const change of ['focus', 'source', 'original focus'] as const) test('dispatch guard rechecks ' + change + ' on first delivery and retry', async () => {
  let active = true, originalFocus = true, source = 1, sent = 0, attempt = 0, loseReply = false, supersede = true;
  const api = {
    context: async () => ({ context: data }), mine: async () => ({ wait: null, booking: null }),
    queue: async () => { throw Error(); }, decide: async () => { throw Error(); },
    join: async (_id: string, _ride: string, key: string, _intent: CharityWaitIntent<'member'>, guard?: () => void) => {
      attempt++;
      await Promise.resolve();
      if (supersede) {
        if (change === 'source') source++;
        else if (change === 'original focus' && attempt === 1) originalFocus = false;
        else active = false;
      }
      guard?.();
      sent++;
      if (loseReply) throw Error('lost response');
      active = false; // accepted, then blurred before the acknowledgement arrives
      return { requestId: key };
    },
  };
  const ctrl = createCharityPlaceWaitPending(api, { session: () => 1, source: () => source, actor: () => actor, allowed: yes, newId: randomUUID });
  async function submit() {
    const prep = await ctrl.beginWait(ride, 'new', () => originalFocus);
    assert.ok(prep.status === 'ready');
    return ctrl.submitWait(ride, prep.view.handle, party, true, () => active);
  }
  assert.equal((await submit()).status, 'superseded');
  assert.equal(sent, 0);
  assert.deepEqual(ctrl.pendingActions(ride), []);
  active = originalFocus = true; supersede = false; loseReply = true;
  assert.equal((await submit()).status, 'unknown');
  const [pending] = ctrl.pendingActions(ride);
  supersede = true;
  assert.equal((await ctrl.retryPending(ride, pending.handle, () => active)).status, 'superseded');
  assert.equal(sent, 1); assert.equal(ctrl.pendingActions(ride)[0].phase, 'unknown');
  supersede = loseReply = false; active = true;
  assert.equal((await ctrl.retryPending(ride, pending.handle, () => active)).status, 'superseded');
  assert.equal(ctrl.pendingActions(ride)[0].phase, 'check-current');
  assert.equal((await ctrl.retryPending(ride, pending.handle, yes)).status, 'checked');
  assert.equal(sent, 2);
});
