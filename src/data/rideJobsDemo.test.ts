import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who } from '../domain/planning.testkit';
import { createRideJobsDemo } from './rideJobsDemo';

const data=planningClub();
const ctx=(id='sec',d=data)=>({me:who(d,id),data:d});
const id='76000000-0000-0000-0000-000000000001';
const input={description:'Bring cups',assigneeId:'rider',dueOn:'2026-12-05',state:'open' as const};
test('my assigned jobs use current owner, open state and existing ride access',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 store.save(ctx(),'r-west','76000000-0000-0000-0000-000000000002',0,{...input,assigneeId:'tg'});
 const rows=store.assigned(ctx('rider'));assert.equal(rows.length,1);rows[0].description='external';assert.equal(store.assigned(ctx('rider'))[0].description,'Bring cups');
 assert.equal(store.assigned(ctx('sec')).length,0);
 const noRides={...data,rides:[]};assert.deepEqual(store.assigned(ctx('rider',noRides)),[]);
 const denied={...data,members:data.members.map(m=>m.id==='rider'?{...m,approval:'suspended' as const}:m)};assert.throws(()=>store.assigned(ctx('rider',denied)));
 store.complete(ctx('rider'),'r-west',id,1);assert.equal(store.assigned(ctx('rider')).length,0);
});
test('demo saves an optional job and returns copies scoped to its ride',()=>{
 const store=createRideJobsDemo();
 store.save(ctx(),'r-west',id,0,input);
 const jobs=store.list(ctx('rider'),'r-west'); assert.equal(jobs[0].description,'Bring cups');
 jobs[0].description='changed outside'; assert.equal(store.list(ctx(),'r-west')[0].description,'Bring cups');
 assert.deepEqual(store.list(ctx(),'r-club'),[]);
 assert.throws(()=>store.list(ctx('applicant'),'r-west'));
 assert.throws(()=>store.save(ctx('rc'),'r-west',id,1,input));
});
test('demo prevents duplicate creation and stale concurrent overwrites',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 assert.throws(()=>store.save(ctx(),'r-west',id,0,input),/changed/);
 store.save(ctx(),'r-west',id,1,{...input,description:'Newer'});
 assert.throws(()=>store.save(ctx(),'r-west',id,1,{...input,description:'Stale'}),/changed/);
 assert.equal(store.list(ctx(),'r-west')[0].description,'Newer');
 assert.throws(()=>store.save(ctx(),'r-club',id,2,input));
});
test('completion records actual actor and clears evidence on reopen or cancellation',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 store.complete(ctx('rider'),'r-west',id,1);
 let saved=store.list(ctx(),'r-west')[0];assert.equal(saved.completedBy,'rider');assert.ok(saved.completedAt);
 assert.throws(()=>store.complete(ctx('rider'),'r-west',id,2));
 store.save(ctx(),'r-west',id,2,input);saved=store.list(ctx(),'r-west')[0];assert.equal(saved.completedBy,null);assert.equal(saved.completedAt,null);
 store.save(ctx(),'r-west',id,3,{...input,state:'cancelled'});assert.equal(store.list(ctx(),'r-west')[0].completedAt,null);
});
test('current assignment and membership/management are checked on every action',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 store.save(ctx(),'r-west',id,1,{...input,assigneeId:'tg'});
 assert.throws(()=>store.complete(ctx('rider'),'r-west',id,2));
 const suspended={...data,members:data.members.map(m=>m.id==='tg'?{...m,approval:'suspended' as const}:m)};
 assert.throws(()=>store.complete(ctx('tg',suspended),'r-west',id,2));
 assert.throws(()=>store.save(ctx('sec',suspended),'r-west',id,2,{...input,assigneeId:'tg'}));
 assert.throws(()=>store.save(ctx('sec',{...data,positions:[]}),'r-west',id,2,input));
});
test('a completed job must reopen before its completed facts can change',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);store.complete(ctx('rider'),'r-west',id,1);
 assert.throws(()=>store.save(ctx(),'r-west',id,2,{...input,description:'Different work',state:'done'}),/Reopen/);
 store.save(ctx(),'r-west',id,2,{...input,description:'Different work',state:'open'});
 const saved=store.list(ctx(),'r-west')[0];assert.equal(saved.state,'open');assert.equal(saved.completedBy,null);
});
for(const unavailable of [{approval:'suspended' as const},{status:'family' as const}])test(`manager can cancel with unchanged historical assignee after ${Object.keys(unavailable)[0]} changes`,()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 const changed={...data,members:data.members.map(m=>m.id==='rider'?{...m,...unavailable}:m)};
 store.save(ctx('sec',changed),'r-west',id,1,{...input,state:'cancelled'});
 const job=store.list(ctx('sec',changed),'r-west')[0];assert.equal(job.state,'cancelled');assert.equal(job.assigneeId,'rider');assert.equal(job.completedAt,null);
 assert.throws(()=>store.save(ctx('sec',changed),'r-west',id,1,{...input,state:'cancelled'}),/changed/);
 assert.throws(()=>store.save(ctx('sec',changed),'r-west',id,2,input),/current approved member/);
 store.save(ctx('sec',changed),'r-west',id,2,{...input,assigneeId:null});
 assert.equal(store.list(ctx('sec',changed),'r-west')[0].state,'open');
});
test('cancellation cannot assign a different unavailable member, create an inactive assignment, or bypass management',()=>{
 const store=createRideJobsDemo();store.save(ctx(),'r-west',id,0,input);
 const changed={...data,members:data.members.map(m=>['rider','tg'].includes(m.id)?{...m,approval:'suspended' as const}:m)};
 assert.throws(()=>store.save(ctx('sec',changed),'r-west',id,1,{...input,assigneeId:'tg',state:'cancelled'}),/current approved member/);
 assert.throws(()=>store.save(ctx('sec',changed),'r-west','76000000-0000-0000-0000-000000000002',0,{...input,state:'cancelled'}),/current approved member/);
 assert.throws(()=>store.save(ctx('sec',{...changed,positions:[]}),'r-west',id,1,{...input,state:'cancelled'}),/managers/);
});
