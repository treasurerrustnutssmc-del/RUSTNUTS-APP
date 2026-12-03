import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who } from '../domain/planning.testkit';
import { loadAfterRideSnapshot } from './afterRideSource';

const data=planningClub();const ctx={me:who(data,'rider'),data};const rideId=data.rides[0].id;
test('failed jobs hide the whole snapshot, while a confirmed empty list is empty',async()=>{
  const base={context:async()=>ctx,list:async()=>[]};
  assert.deepEqual((await loadAfterRideSnapshot(base,ctx,rideId,'2026-11-09',()=>true)).jobs,[]);
  await assert.rejects(loadAfterRideSnapshot({...base,list:async()=>{throw new Error('private diagnostic');}},ctx,rideId,'2026-11-09',()=>true),{message:'After-ride details couldn’t be refreshed. Connect and try again.'});
});
test('unavailable ride never fetches jobs and invalidation during jobs cannot return a snapshot',async()=>{
  let called=false;
  await assert.rejects(loadAfterRideSnapshot({context:async()=>ctx,list:async()=>{called=true;return[];}},ctx,rideId,'2026-11-08',()=>true));assert.equal(called,false);
  let current=true;
  await assert.rejects(loadAfterRideSnapshot({context:async()=>ctx,list:async()=>{current=false;throw new Error('offline');}},ctx,rideId,'2026-11-09',()=>current));
});
