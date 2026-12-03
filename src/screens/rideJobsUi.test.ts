import assert from 'node:assert/strict';
import test from 'node:test';
import { createRideJobsRead } from './rideJobsUi';
import * as rideJobsUi from './rideJobsUi';
import { createRideJobsDemo } from '../data/rideJobsDemo';
import { rideJobsScopeKey } from '../domain/rideJobs';
import { planningClub, who } from '../domain/planning.testkit';

function deferred<T>(){let resolve!:(value:T)=>void;let reject!:(error:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
test('superseded reads cannot restore stale private data',async()=>{
 const store=createRideJobsRead();const old=deferred<never[]>();const newer=deferred<never[]>();
 const first=store.load(()=>old.promise);const second=store.load(()=>newer.promise);
 old.resolve([]);await first;assert.equal(store.snapshot().phase,'loading');
 newer.resolve([]);await second;assert.equal(store.snapshot().phase,'ready');
});
test('invalidating account/foreground access hides data and ignores a pending save',async()=>{
 const store=createRideJobsRead();await store.load(async()=>[]);const write=deferred<void>();let loaded=false;
 const pending=store.mutate(()=>write.promise,async()=>{loaded=true;return [];});
 assert.equal(store.snapshot().phase,'saving');store.invalidate();write.resolve();await pending;
 assert.equal(loaded,false);assert.equal(store.snapshot().phase,'loading');assert.deepEqual(store.snapshot().jobs,[]);
});
test('failed reads and uncertain saves hide previous facts until explicit reload',async()=>{
 const store=createRideJobsRead();await store.load(async()=>[]);
 await store.mutate(async()=>{throw new Error('Couldn’t confirm the save. Refresh the list.');},async()=>[]);
 assert.equal(store.snapshot().phase,'error');assert.match(store.snapshot().error!,/confirm/);
 await store.load(async()=>[]);assert.equal(store.snapshot().phase,'ready');
 await store.load(async()=>{throw new Error('Offline');});assert.equal(store.snapshot().phase,'error');assert.deepEqual(store.snapshot().jobs,[]);
});
test('scope changes for account, management, roster eligibility, mode and session',()=>{
 const data=planningClub();const ctx={data,me:who(data,'sec')};const scope=rideJobsScopeKey(ctx,'r-west',true,'one');
 for(const next of [rideJobsScopeKey({...ctx,me:who(data,'tre')},'r-west',true,'one'),rideJobsScopeKey({...ctx,data:{...data,positions:[]}},'r-west',true,'one'),rideJobsScopeKey({...ctx,data:{...data,members:data.members.filter(m=>m.id!=='rider')}},'r-west',true,'one'),rideJobsScopeKey(ctx,'r-west',false,'one'),rideJobsScopeKey(ctx,'r-west',true,'two')])assert.notEqual(next,scope);
 assert.equal(rideJobsScopeKey({...ctx,me:{...ctx.me,approval:'suspended'}},'r-west',true,'one'),null);
 assert.equal(rideJobsScopeKey(ctx,'missing',true,'one'),null);
});
test('reopening an unavailable assignee opens editing without changing the assignee implicitly',()=>{
 assert.equal(typeof rideJobsUi.rideJobReopenPlan,'function');
 const data=planningClub();const ctx={data,me:who(data,'sec')};const store=createRideJobsDemo();
 const id='76000000-0000-0000-0000-000000000009';store.save(ctx,'r-west',id,0,{description:'Cups',assigneeId:'rider',dueOn:null,state:'cancelled'});
 const job=store.list(ctx,'r-west')[0];
 for(const patch of [{approval:'suspended' as const},{status:'family' as const}]){
  const changed={...data,members:data.members.map(m=>m.id==='rider'?{...m,...patch}:m)};
  const plan=rideJobsUi.rideJobReopenPlan(job,changed);assert.equal(plan.kind,'edit');assert.equal(plan.input.assigneeId,'rider');assert.equal(plan.input.state,'open');
 }
 assert.equal(rideJobsUi.rideJobReopenPlan(job,data).kind,'save');
 assert.equal(rideJobsUi.rideJobReopenPlan({...job,assigneeId:null},data).kind,'save');
});
