import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub,who } from '../domain/planning.testkit';
import { createRideJobsDemo } from './rideJobsDemo';
import { myRideJobsPage } from '../domain/myRideJobs';
import { readMyRideJobsDemo } from './myRideJobsDemo';
const data=planningClub();const manager={me:who(data,'sec'),data};const reader={me:who(data,'rider'),data};
test('reader projects the real ride-job store and sees reassignment/completion without another write source',()=>{
 const store=createRideJobsDemo();const id='77000000-0000-0000-0000-000000000001';
 const input={description:'Bring cups',assigneeId:'rider',dueOn:'2026-12-10',state:'open' as const};
 store.save(manager,'r-west',id,0,input);
 assert.equal(myRideJobsPage(reader,store.assigned(reader),{}).items[0].description,'Bring cups');
 store.save(manager,'r-west',id,1,{...input,assigneeId:'tg'});assert.deepEqual(myRideJobsPage(reader,store.assigned(reader),{}).items,[]);
 store.save(manager,'r-west',id,2,input);store.complete(reader,'r-west',id,3);assert.deepEqual(myRideJobsPage(reader,store.assigned(reader),{}).items,[]);
});
test('actual demo read adapter refuses stale viewer authority with the live RPC message',()=>{
 const store=createRideJobsDemo();const suspended={...reader,data:{...data,members:data.members.map(m=>m.id===reader.me.id?{...m,approval:'suspended' as const}:m)}};
 assert.throws(()=>readMyRideJobsDemo(store,suspended,{}),{message:'Your ride jobs are unavailable. Refresh your club records and try again.'});
});
