import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetPendingReference, keepPendingReference, participationPending } from './rideParticipationPending';

test('restart recovery keeps opaque references only and separates shared-phone signers, events and environments', async () => {
  const rows = new Map<string,string>();
  const storage = {
    getAllKeys: async () => [...rows.keys()], getItem: async (key:string) => rows.get(key) ?? null,
    setItem: async (key:string,value:string) => { rows.set(key,value); }, removeItem: async (key:string) => { rows.delete(key); },
  };
  const first = { rideId:'ride-1', version:'event-version', requestId:'request-first' };
  const next = { ...first, requestId:'request-next' };
  await keepPendingReference(storage,'live',{...first, signerName:'PRIVATE NAME'} as typeof first);
  await keepPendingReference(storage,'live',next);
  await keepPendingReference(storage,'demo',{...first,rideId:'ride-2'});
  assert.deepEqual(await participationPending(storage,'live','ride-1'),[first,next]);
  assert.deepEqual(await participationPending(storage,'demo','ride-1'),[]);
  assert.deepEqual((await participationPending(storage,'demo')).map(row=>row.rideId),['ride-2']);
  assert.doesNotMatch(JSON.stringify([...rows]),/PRIVATE|signerName/);
  await forgetPendingReference(storage,'live',first);
  assert.deepEqual(await participationPending(storage,'live','ride-1'),[next]);
});
