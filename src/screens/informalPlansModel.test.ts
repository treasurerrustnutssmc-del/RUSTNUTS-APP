import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planInstant } from './informalPlansModel';
test('catch-up time entry uses Melbourne including DST and refuses the skipped spring hour', () => {
  assert.equal(planInstant('02/12/2026','12:00'),'2026-12-02T01:00:00.000Z');
  assert.equal(planInstant('02/07/2026','12:00'),'2026-07-02T02:00:00.000Z');
  assert.equal(planInstant('04/10/2026','02:30'),null);
  assert.equal(planInstant('31/02/2026','12:00'),null);
  assert.equal(planInstant('02/12/2026',''),null);
});
