import assert from 'node:assert/strict';
import { test } from 'node:test';
import { club } from '../domain/stage4.testkit';
import { createDemoGuestPassSource } from './demoGuestPassSource';

test('authoritative demo source publishes each committed snapshot before notifying listeners', () => {
  const initial = club(), next = { ...initial, websiteSignups: [] };
  const source = createDemoGuestPassSource(initial);
  const observed: unknown[] = [];
  const stop = source.subscribe(() => observed.push(source.read()));
  source.publish(initial); assert.deepEqual(observed, []);
  source.publish(next); source.publish(initial);
  assert.deepEqual(observed, [next, initial]);
  stop(); source.publish(next); assert.deepEqual(observed, [next, initial]);
});

test('an observer failure cannot skip other lifecycle observers or roll back the committed source', () => {
  const initial = club(), next = { ...initial, websiteSignups: [] };
  const source = createDemoGuestPassSource(initial);
  const firstError = new Error('first observer failed'), secondError = new Error('second observer failed');
  const observed: unknown[] = [];
  source.subscribe(() => { throw firstError; });
  source.subscribe(() => { observed.push(source.read()); });
  source.subscribe(() => { throw secondError; });
  assert.throws(() => source.publish(next), error => error === firstError);
  assert.strictEqual(source.read(), next); assert.deepEqual(observed, [next]);
});
