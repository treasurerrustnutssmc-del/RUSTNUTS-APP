import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuestPassReadGate } from './guestPassReadGate';
test('failed forget or join cannot restore an older state response', () => {
  const gate = createGuestPassReadGate();
  const old = gate.read()!;
  assert.equal(gate.beginMutation(), true);
  assert.equal(gate.read(), null, 'manual refresh cannot race mutation');
  assert.equal(gate.accept(old), false);
  gate.finishMutation();
  assert.equal(gate.accept(old), false, 'a failed deletion cannot resurrect the pre-forget response');
  const next = gate.read()!;
  assert.equal(gate.accept(next), true);
  gate.invalidate();
  assert.equal(gate.accept(next), false, 'blur invalidates pending response');
});
