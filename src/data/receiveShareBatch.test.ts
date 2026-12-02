import assert from 'node:assert/strict';
import test from 'node:test';
import { createShareInbox, shareOwnerKey, type IncomingBatch } from '../domain/shareInbox';
import { receiveShareBatch } from './receiveShareBatch';

test('native deliveries reserve earliest active/pending before slow preparation; third reports overflow', async () => {
  const inbox = createShareInbox(); const owner = shareOwnerKey('a', false); const finishes = new Map<string, (batch: IncomingBatch) => void>(); const opened: string[] = [];
  const io = { inbox, owner, ownerId: 'a', guard: () => {}, opened: (id: string) => opened.push(id),
    prepare: (items: { value: string }[]) => new Promise<IncomingBatch>(resolve => { finishes.set(items[0].value, resolve); }) };
  const tasks = ['one', 'two', 'three'].map(value => receiveShareBatch([{ kind: 'text', value, uri: null, mimeType: null, size: null }], io));
  assert.equal(inbox.snapshot(owner).active?.batch.text, 'one'); assert.equal(inbox.snapshot(owner).pending?.text, 'two'); assert.equal(inbox.snapshot(owner).overflow, true);
  assert.deepEqual([...finishes.keys()], ['one', 'two'], 'no third preparation or silent replacement');
  const firstId = inbox.snapshot(owner).active!.batch.id;
  finishes.get('two')!({ id: 'prepared-two', ownerId: 'a', text: 'two', files: [], notes: [] });
  finishes.get('one')!({ id: 'prepared-one', ownerId: 'a', text: 'one', files: [], notes: [] });
  await Promise.all(tasks);
  assert.equal(inbox.snapshot(owner).active?.batch.id, firstId); assert.equal(inbox.snapshot(owner).active?.batch.preparing, false);
  assert.equal(inbox.snapshot(owner).pending?.text, 'two'); assert.deepEqual(opened, [firstId]);
});
