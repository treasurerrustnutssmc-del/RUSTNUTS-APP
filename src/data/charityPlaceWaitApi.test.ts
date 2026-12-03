import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createCharityPlaceWaitApi } from './charityPlaceWaitApi';

test('current proofs require exact own and targeted manager RPC DTOs and bindings', async () => {
  const ride = randomUUID(), target = randomUUID(), actor = randomUUID();
  const calls: unknown[] = [];
  let data: unknown = { wait: null, booking: null }, error: null | { message: string; code: string } = null;
  const api = createCharityPlaceWaitApi(async (_id, name, args) => {
    calls.push([name, args]);
    return { data, error };
  });
  assert.deepEqual(await api.mine(actor, ride), data);
  data = { items: [], confirmed: [], nextCursor: null, nextConfirmedCursor: null, check: { state: 'absent' } };
  assert.deepEqual(await api.queue(actor, ride, null, null, target), data);
  assert.deepEqual(calls, [['my_charity_place_wait', { p_ride: ride }], ['charity_place_wait_queue', { p_ride: ride, p_cursor: null, p_confirmed_cursor: null, p_check: target }]]);
  await assert.rejects(api.queue(actor, ride, null, null, null));
  data = { wait: null, booking: null, roster: [] };
  await assert.rejects(api.mine(actor, ride));
  error = { code: '42501', message: 'permission denied' };
  await assert.rejects(api.mine(actor, ride), /unavailable/);
  error = null;
  const op = randomUUID();
  data = { requestId: target, operationId: randomUUID(), outcome: 'promoted' };
  await assert.rejects(api.decide(actor, ride, 'promote', target, 1, op));
});
