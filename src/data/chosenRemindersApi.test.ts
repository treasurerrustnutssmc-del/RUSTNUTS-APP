import assert from 'node:assert/strict';
import test from 'node:test';
import { createChosenRemindersApi } from './chosenRemindersApi';
import {createLiveSessionIdentity} from './liveSessionIdentity';
const tokenFor = (id:string) => 'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({session_id:id})).toString('base64url')+'.eA';
const epoch = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const snap = { memberId: 'owner', consentEpoch: epoch, revision: 4, service: true, borrowed: false, delivery: 'held', tap: 'direct' };
const command = { category: 'service', enabled: true, expectedEpoch: epoch, expectedRevision: 3 } as const;
function fixture(raw: unknown, status = 200) {
  let current = true;
  let boundary = '';
  const calls: unknown[] = [];
  const sessionIdentity = createLiveSessionIdentity();
  sessionIdentity.observe('owner',epoch);
  const api = createChosenRemindersApi({
    url: 'https://fixture.invalid', key: 'key', memberId: 'owner', guard: () => { if (!current) throw Error('retired'); },
    auth: { getSession: async () => { if (boundary === 'session') current = false;
      return { data: { session: { user: { id: 'owner' }, access_token: tokenFor(boundary === 'stale-token' ? 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' : epoch) } }, error: null }; } },
    storage: { capture: () => () => {}, sessionIdentity, assertBearer: h => assert.ok(h.get('authorization')?.startsWith('Bearer ey')) },
    fetcher: async (url, options) => {
      calls.push([url, JSON.parse(String(options?.body))]);
      if (boundary === 'response') current = false;
      return { status, json: async () => { if (boundary === 'body') current = false; return raw; } } as Response;
    },
  });
  return { api, calls, changeAt: (at: string) => { boundary = at; } };
}
test('read and write validate the endpoint, owner and complete snapshot, including same-value conflict', async () => {
  const f = fixture({ outcome: 'conflict', snapshot: snap });
  assert.deepEqual(await f.api.set(command), { outcome: 'conflict', snapshot: snap });
  assert.deepEqual(f.calls, [['https://fixture.invalid/rest/v1/rpc/set_chosen_reminder', {
    p_category: 'service', p_enabled: true, p_expected_epoch: epoch, p_expected_revision: 3,
  }]]);
  assert.deepEqual(await fixture({ outcome: 'saved', snapshot: snap }).api.set(command), { outcome: 'saved', snapshot: snap });
  for (const raw of [snap, { outcome: 'unknown', snapshot: snap }, { outcome: 'saved', snapshot: { ...snap, service: false } },
    { outcome: 'saved', snapshot: { ...snap, revision: 6 } }, { outcome: 'conflict', snapshot: { ...snap, revision: 3 } },
    { outcome: 'conflict', snapshot: { ...snap, revision: 2 } }]) await assert.rejects(fixture(raw).api.set(command));
  for (const raw of [{ ...snap, memberId: 'other' }, { ...snap, consentEpoch: epoch+'\n' }, { ...snap, revision: -1 },
    { ...snap, revision: 1.5 }, { ...snap, borrowed: 0 }, { ...snap, tap: 'accepted' }, { ...snap, delivery: 'sent' },
    { ...snap, other: 1 }]) await assert.rejects(fixture(raw).api.read(null));
  assert.deepEqual(await fixture(snap).api.read(null), snap);
  await assert.rejects(fixture(snap, 202).api.read(null));
  await assert.rejects(fixture(snap).api.read(epoch));
  assert.equal((await fixture({...snap,tap:'accepted'}).api.read(epoch)).tap, 'accepted');
  await assert.rejects(fixture({code:'PGRST202'},404).api.read(null), /update|available/i);
});
test('an SDK bearer from another session of the same account cannot dispatch',async()=>{
  const f=fixture(snap);f.changeAt('stale-token');await assert.rejects(f.api.read(null));assert.equal(f.calls.length,0);
});
test('the source must still be current after every await', async () => {
  for (const boundary of ['session', 'response', 'body']) {
    const f = fixture(snap); f.changeAt(boundary);
    await assert.rejects(f.api.read(null), /retired/);
    assert.equal(f.calls.length, boundary === 'session' ? 0 : 1);
  }
});
