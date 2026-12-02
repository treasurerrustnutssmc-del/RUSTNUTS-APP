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
