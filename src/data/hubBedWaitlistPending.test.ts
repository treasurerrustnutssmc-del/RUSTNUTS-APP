import assert from 'node:assert/strict';
import test from 'node:test';
import type { HubBedWaitlistCommand } from '../domain/hubBedWaitlist';
import { createHubBedWaitlistPending } from './hubBedWaitlistPending';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const join = (): Extract<HubBedWaitlistCommand, { kind: 'join' }> => ({ kind: 'join', rideId: 'r-4',
  intent: { requestId: id(1), expectedEvent: id(2), expectedRegistration: null, pillion: true, shareWith: '', notes: 'Original', consent: true } });
test('one join per ride retains exact immutable input until matching settlement or session end', () => {
  let current = true;
  const journal = createHubBedWaitlistPending(() => current), draft = join(); journal.remember(draft);
  draft.intent.notes = 'Changed';
  assert.deepEqual(journal.get('r-4', 'join'), join());
  const returned = journal.get('r-4', 'join')!; assert.ok(returned.kind === 'join');
  assert.throws(() => journal.remember(draft), { code: 'conflict' });
  assert.throws(() => journal.remember({ ...draft, intent: { ...draft.intent, requestId: id(3) } }), { code: 'conflict' });
  journal.settle(draft); assert.deepEqual(journal.get('r-4', 'join'), join());
  journal.remember(join()); journal.settle(join()); assert.equal(journal.get('r-4', 'join'), null);
  journal.remember(join()); current = false; assert.equal(journal.get('r-4', 'join'), null);
  assert.throws(() => journal.remember(join()), { code: 'account_changed' });
});
test('manager operations for different targets and action kinds settle independently', () => {
  const journal = createHubBedWaitlistPending(() => true);
  const cmd = (n: number, kind: 'withdraw' | 'promote' = 'promote'): HubBedWaitlistCommand =>
    ({ rideId: 'r-4', kind, action: { operationId: id(n + 10), requestId: id(n), expectedVersion: 1 } });
  journal.remember(cmd(1)); journal.remember(cmd(2)); journal.remember(cmd(2, 'withdraw'));
  assert.deepEqual(journal.get('r-4', 'promote'), cmd(1));
  journal.settle(cmd(1)); assert.deepEqual(journal.get('r-4', 'promote'), cmd(2));
  journal.remember(cmd(1));
  journal.settle(cmd(2));
  assert.deepEqual(journal.get('r-4', 'promote', id(1)), cmd(1));
  assert.equal(journal.get('r-4', 'promote', id(2)), null);
  assert.deepEqual(journal.get('r-4', 'withdraw', id(2)), cmd(2, 'withdraw'));
  journal.clear(); assert.equal(journal.get('r-4', 'promote', id(1)), null);
});
