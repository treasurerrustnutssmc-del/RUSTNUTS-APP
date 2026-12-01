import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPLIER_HEADER, handleShopSupplier } from '../../supabase/functions/_shared/shopSupplier';

const SECRET = 's3cret-value-for-the-test-1234567890';
const ID_A = 'a1b2c3d4-0000-4000-8000-000000000001';
const ID_B = 'a1b2c3d4-0000-4000-8000-000000000002';

/** A stand-in database: records what it was asked to move and answers with a count. */
function fakeDb(answer = 3) {
  const calls: (string[] | null)[] = [];
  return {
    calls,
    deps: {
      markSent: async (orders: string[] | null) => {
        calls.push(orders);
        return answer;
      },
    },
  };
}

test('Make calls with the secret and no list: every paid order moves', async () => {
  const db = fakeDb(3);
  const r = await handleShopSupplier({ header: SECRET, secret: SECRET, body: {} }, db.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { marked: 3 });
  assert.deepEqual(db.calls, [null]);
  const nulled = await handleShopSupplier({ header: SECRET, secret: SECRET, body: { orders: null } }, fakeDb(1).deps);
  assert.equal(nulled.status, 200, 'a null list means the same as none');
});

test('Make names the orders in Monday’s purchase order: only those are sent on', async () => {
  const db = fakeDb(2);
  const r = await handleShopSupplier({ header: SECRET, secret: SECRET, body: { orders: [ID_A, ID_B] } }, db.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { marked: 2 });
  assert.deepEqual(db.calls, [[ID_A, ID_B]]);
});

test('an empty list moves nothing and never reaches the database', async () => {
  // Make passing "no orders this week" must not be read as "everything".
  const db = fakeDb(9);
  const r = await handleShopSupplier({ header: SECRET, secret: SECRET, body: { orders: [] } }, db.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { marked: 0 });
  assert.deepEqual(db.calls, []);
});

test('no secret, the wrong secret or no secret set up: refused, and the database is never touched', async () => {
  for (const [header, secret] of [[null, SECRET], ['', SECRET], ['nope', SECRET], [SECRET + 'x', SECRET], [SECRET, undefined], [SECRET, '']] as const) {
    const db = fakeDb();
    const r = await handleShopSupplier({ header, secret, body: {} }, db.deps);
    assert.equal(r.status, 401, `header ${String(header)} against secret ${String(secret)}`);
    assert.deepEqual(db.calls, []);
  }
  assert.equal(SUPPLIER_HEADER, 'x-supplier-secret');
});

test('a bad list is refused before anything moves', async () => {
  for (const body of [null, 'orders', [ID_A], { orders: 'all' }, { orders: [ID_A, 'not-an-id'] }, { orders: [42] }, { orders: Array(201).fill(ID_A) }]) {
    const db = fakeDb();
    const r = await handleShopSupplier({ header: SECRET, secret: SECRET, body }, db.deps);
    assert.equal(r.status, 400, JSON.stringify(body)?.slice(0, 40));
    assert.deepEqual(db.calls, []);
  }
});

test('a database failure comes back as a 500 with its words, not a crash', async () => {
  const r = await handleShopSupplier({ header: SECRET, secret: SECRET, body: {} }, {
    markSent: async () => { throw new Error('connection reset'); },
  });
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { error: 'connection reset' });
});
