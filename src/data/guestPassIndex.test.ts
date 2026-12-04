import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexedGuestPassStorage } from './guestPassIndex';
test('remembered pass index contains only event IDs, survives concurrent saves and supports withdrawal discovery', async () => {
  const records = new Map<string, string>();
  const original = { read: async (key: string) => records.get(key) ?? null, write: async (key: string, value: string) => { records.set(key, value); }, remove: async (key: string) => { records.delete(key); } };
  const first = indexedGuestPassStorage(original);
  await Promise.all(['r-1', 'r-2'].map(id => first.storage.write('guest-event-pass-v1.' + id, '{"token":"private"}')));
  assert.deepEqual((await indexedGuestPassStorage(original).list()).sort(), ['r-1','r-2']);
  assert.equal(records.get('guest-event-pass-index-v1')!.includes('private'), false);
  await first.storage.remove('guest-event-pass-v1.r-1');
  assert.deepEqual(await first.list(), ['r-2']);
});

test('waiting receipts use an independent discoverable index and a failed index write leaves no orphan secret', async () => {
  const records = new Map<string, string>(); let deny = false;
  const index = indexedGuestPassStorage({ read: async k => records.get(k) ?? null,
    write: async (k, v) => { if (deny && k === 'guest-event-pass-index-v2') throw new Error('locked'); records.set(k, v); },
    remove: async k => { records.delete(k); } });
  await index.storage.write('guest-event-pass-v1.r-1', 'booking');
  await index.storage.write('guest-event-pass-v2.r-2', 'waiting');
  assert.deepEqual(JSON.parse(records.get('guest-event-pass-index-v1')!), ['r-1']);
  assert.deepEqual(JSON.parse(records.get('guest-event-pass-index-v2')!), ['r-2']);
  assert.deepEqual((await index.list()).sort(), ['r-1', 'r-2']);
  deny = true;
  await assert.rejects(index.storage.write('guest-event-pass-v2.r-3', 'private'));
  assert.equal(records.has('guest-event-pass-v2.r-3'), false);
  deny = false;
  await index.storage.remove('guest-event-pass-v2.r-2');
  assert.deepEqual(await index.list(), ['r-1']);
});
