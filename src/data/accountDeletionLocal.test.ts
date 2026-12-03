import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteBoundAccount } from './accountDeletion';

function fixture() {
  const events: string[] = []; let current = true;
  const guard = () => { if (!current) throw Error('Account changed'); };
  let cleanupComplete = true;
  const io = { actor: 'a', guard, url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' }, access_token: 'token-a' } }, error: null }) },
    storage: { capture: () => guard, captureActor: async () => current ? guard : null,
      markErased: () => { events.push('erased'); }, trackCacheCleanup: async (_id: string, run: () => Promise<boolean>) => run(),
      trackAuthCleanup: async (_id: string, run: () => Promise<'cleared' | 'replaced' | 'pending'>) => run(),
      signOutErased: async () => { events.push('sign-out'); return 'cleared' as const; } },
    erase: () => {}, clearCache: async () => true, onCleared: () => {},
    localDeletion: { prepare: async (check: () => void) => { check(); events.push('prepared'); return {
      failed: async (outcome: 'refused' | 'uncertain') => { events.push(outcome); },
      confirmed: async () => { events.push('confirmed-cleanup'); return cleanupComplete; },
    }; } },
  };
  return { io, events, replace: () => { current = false; }, failCleanup: () => { cleanupComplete = false; } };
}
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

test('prepared local deletion is saved before RPC and only server success authorizes erasure', async () => {
  const f = fixture(); const result = await deleteBoundAccount({ ...f.io, fetcher: async () => { f.events.push('RPC'); return reply(null); } });
  assert.ok(f.events.indexOf('prepared') < f.events.indexOf('RPC'));
  assert.ok(f.events.indexOf('confirmed-cleanup') > f.events.indexOf('RPC'));
  assert.equal(result.confirmed, true);
});
test('a failed local intent barrier prevents account RPC dispatch', async () => {
  const f = fixture(); let calls = 0;
  await assert.rejects(deleteBoundAccount({ ...f.io, localDeletion: { prepare: async () => { throw Error('Readback failed'); } },
    fetcher: async () => { calls++; return reply(null); } }), /Readback failed/);
  assert.equal(calls, 0); assert.deepEqual(f.events, []);
});
test('a definite SQL refusal releases the intent without confirming cleanup', async () => {
  const f = fixture(); await assert.rejects(deleteBoundAccount({ ...f.io,
    fetcher: async () => reply({ code: 'P0001', message: 'Step down first' }, 400) }), /Step down first/);
  assert.deepEqual(f.events, ['prepared', 'refused']);
});
test('a lost reply retains an uncertain intent without erasure', async () => {
  const f = fixture(); await assert.rejects(deleteBoundAccount({ ...f.io, fetcher: async () => { throw Error('Connection lost'); } }), /Connection lost/);
  assert.deepEqual(f.events, ['prepared', 'uncertain']);
});
test('confirmation after replacement cleans only the captured local intent and never signs out B', async () => {
  const f = fixture(); const result = await deleteBoundAccount({ ...f.io, fetcher: async () => { f.replace(); return reply(null); } });
  assert.equal(result.cleanup, 'replaced'); assert.ok(f.events.includes('confirmed-cleanup')); assert.equal(f.events.includes('sign-out'), false);
});
test('local gallery cleanup failure is reported as pending after successful account deletion', async () => {
  const f = fixture(); f.failCleanup();
  assert.deepEqual(await deleteBoundAccount({ ...f.io, fetcher: async () => reply(null) }), { confirmed: true, cleanup: 'pending' });
  assert.ok(f.events.includes('erased')); assert.ok(f.events.includes('sign-out'));
});
for (const [status, body] of [[404, ''], [404, '[]'], [403, 'null'], [500, 'null']] as const)
  test(`raw HTTP ${status} ${JSON.stringify(body)} cannot authorize erasure when the SDK reports no error`, async () => {
    const f = fixture();
    await assert.rejects(deleteBoundAccount({ ...f.io, fetcher: async () => new Response(body, { status, headers: { 'content-type': 'application/json' } }) }), /not confirmed/);
    assert.deepEqual(f.events, ['prepared', 'uncertain']);
  });
