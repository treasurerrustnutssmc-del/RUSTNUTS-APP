import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveSessionIdentity, liveSessionIdFromAccessToken } from './liveSessionIdentity';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const header = part({ alg: 'HS256', typ: 'JWT' });
const token = (claims: unknown) => [header, part(claims), 'eA'].join('.');

test('a non-string SDK access token has no session identity', () => {
  for (const value of [{ unexpected: true }, 42, true, [], null, undefined]) {
    assert.equal(liveSessionIdFromAccessToken(value), null);
  }
});

test('only a compact JWT with a UUID session claim supplies session continuity', () => {
  assert.equal(liveSessionIdFromAccessToken(token({ session_id: first, name: 'José 🏍' })), first);
  for (const invalid of ['', 'opaque', token({}), token({ session_id: 7 }), token({ session_id: 'S1' }),
    token({ session_id: first + ' ' }), token(null), token([]), token({ session_id: first }) + '.extra',
    ['!', part({ session_id: first }), 'eA'].join('.'), [part(null), part({ session_id: first }), 'eA'].join('.'),
    [header, '%%%%', 'eA'].join('.'), [header, part({ session_id: first }), ''].join('.')]) {
    assert.equal(liveSessionIdFromAccessToken(invalid), null);
  }
});

test('refresh preserves a capture, while actor or session ABA and sign-out retire it permanently', () => {
  const identity = createLiveSessionIdentity();
  assert.equal(identity.capture('a')(), false);
  identity.observe('a', first);
  const initial = identity.capture('a'), revision = identity.revision();
  identity.observe('a', first);
  assert.equal(identity.revision(), revision);
  assert.ok(initial());
  assert.equal(identity.matches('a', second), false);
  assert.equal(identity.capture('b')(), false);
  for (const [awayOwner, awaySession] of [['b', first], ['a', second], [null, null]] as const) {
    const before = identity.capture('a');
    identity.observe(awayOwner, awaySession);
    identity.observe('a', first);
    assert.equal(before(), false);
    assert.ok(identity.capture('a')());
  }
  assert.equal(initial(), false);
});

test('invalid observations fail closed and a failed observer cannot hide transitions from another', () => {
  const identity = createLiveSessionIdentity();
  let seen = 0;
  identity.subscribe(() => { throw new Error('consumer failed'); });
  const off = identity.subscribe(() => { seen++; });
  identity.observe('a', first);
  const valid = identity.capture('a');
  identity.observe('a', 'malformed');
  assert.equal(seen, 2);
  assert.equal(valid(), false);
  assert.equal(identity.capture('a')(), false);
  assert.equal(identity.matches('a', null), false);
  off();
  identity.observe('a', second);
  assert.equal(seen, 2);
});
