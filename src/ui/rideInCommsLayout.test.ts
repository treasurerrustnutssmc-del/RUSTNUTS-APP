import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rideInCommsLayout } from './rideInCommsLayout';

test('three 90px rows clear ride controls on a short portrait phone', () => {
  const panel = rideInCommsLayout(640, 90, 3, 0, 8);
  assert.equal(panel.reserved, 278);
  assert.equal(panel.scrollHeight, null);
});

test('an unusually long stack can scroll within its reserved space', () => {
  const panel = rideInCommsLayout(390, 90, 7, 16, 8);
  assert.ok(panel.scrollHeight !== null && panel.scrollHeight > 90);
  assert.equal(panel.scrollHeight + 24, panel.reserved);
  assert.ok(panel.reserved <= 195);
});

test('an ordinary stack uses only the height it actually needs', () => {
  assert.deepEqual(rideInCommsLayout(844, 90, 2, 10, 8), { reserved: 198, scrollHeight: null });
});
