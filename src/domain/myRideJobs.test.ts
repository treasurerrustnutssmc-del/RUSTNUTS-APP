import assert from 'node:assert/strict';
import test from 'node:test';
import { myRideJobsPage,type MyRideJobsQuery } from './myRideJobs';
import { planningClub,who } from './planning.testkit';
import type { RideJob } from './rideJobs';
const data=planningClub();const me=who(data,'rider');
const job=(n:number,patch:Partial<RideJob>={}):RideJob=>({id:`76000000-0000-0000-0000-${String(n).padStart(12,'0')}`,rideId:'r-west',description:`Job ${n}`,assigneeId:'rider',dueOn:null,state:'open',version:1,createdAt:'2026-12-03T00:00:00.000Z',updatedAt:'2026-12-03T00:00:00.000Z',createdBy:'sec',updatedBy:'sec',completedAt:null,completedBy:null,...patch});
test('own open ride jobs have stable tie pagination with explicit continuation and minimal projection',()=>{
 const jobs=[job(3),job(1),job(2),job(4,{assigneeId:'tg'}),job(5,{state:'cancelled'}),job(6,{rideId:'missing'})];
 const page=myRideJobsPage({me,data},jobs,{limit:2});assert.deepEqual(page.items.map(j=>j.id),[job(1).id,job(2).id]);assert.ok(page.nextCursor);
 assert.equal('createdBy' in page.items[0],false);assert.equal('assigneeId' in page.items[0],false);
 const next=myRideJobsPage({me,data},jobs,{limit:2,cursor:page.nextCursor});assert.deepEqual(next.items.map(j=>j.id),[job(3).id]);assert.equal(next.nextCursor,null);
 assert.deepEqual(myRideJobsPage({me,data},jobs,{limit:50}).items.map(j=>j.id),[job(1).id,job(2).id,job(3).id]);
});
test('each page reads current assignment/state/ride and keeps cancellation truthful',()=>{
 const cancelled={...data,rides:data.rides.map(r=>r.id==='r-west'?{...r,cancelledAt:'2026-12-02T00:00:00Z'}:r)};
 const first=myRideJobsPage({me,data:cancelled},[job(1),job(2)],{limit:1});assert.equal(first.items[0].rideCancelledAt,'2026-12-02T00:00:00Z');
 assert.deepEqual(myRideJobsPage({me,data},[job(1),job(2,{assigneeId:'tg'})],{limit:1,cursor:first.nextCursor}).items,[]);
 assert.deepEqual(myRideJobsPage({me,data},[job(1,{state:'done'})],{}).items,[]);
 assert.deepEqual(myRideJobsPage({me,data:{...data,rides:[]}},[job(1)],{}).items,[]);
});
test('current roster authority and owner-bound valid cursor required',()=>{
 const jobs=[job(1),job(2)];const first=myRideJobsPage({me,data},jobs,{limit:1});
 for(const viewer of [null,{...me,status:'family' as const},{...me,approval:'suspended' as const}])assert.throws(()=>myRideJobsPage({me:viewer,data},jobs,{}),/unavailable/);
 assert.throws(()=>myRideJobsPage({me,data:{...data,members:data.members.filter(m=>m.id!==me.id)}},jobs,{}),/unavailable/);
 assert.throws(()=>myRideJobsPage({me,data:{...data,members:data.members.map(m=>m.id===me.id?{...m,approval:'suspended' as const}:m)}},jobs,{}),/unavailable/);
 for(const query of [{limit:0},{limit:51},{limit:1.5},{cursor:{...first.nextCursor,ownerId:'tg'}},{cursor:{...first.nextCursor,createdAt:'bad'}},{cursor:{...first.nextCursor,createdAt:'2026-02-30T00:00:00Z'}},{cursor:{...first.nextCursor,createdAt:'2026-12-03T00:00:00'}},{cursor:{...first.nextCursor,id:'invalid'}}])assert.throws(()=>myRideJobsPage({me,data},jobs,query as MyRideJobsQuery),/page|between/);
});
