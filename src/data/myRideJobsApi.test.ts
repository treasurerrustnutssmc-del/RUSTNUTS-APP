import assert from 'node:assert/strict';import test from 'node:test';
import { myRideJobsPageFromJson,loadMyRideJobsPage } from './myRideJobsApi';
const id='77000000-0000-0000-0000-000000000001';const row={id,rideId:id,description:'Cups',dueOn:null,rideTitle:'Sunday ride',rideStartsAt:'2026-12-03T00:00:00Z',rideAllDay:false,rideCancelledAt:null};
test('strict page projection rejects malformed rows/cursors and never copies private extras',()=>{
 const result=myRideJobsPageFromJson({items:[{...row,email:'secret'}],nextCursor:null},'owner');assert.equal('email' in result.items[0],false);
 for(const patch of [{description:''},{dueOn:'2026-02-30'},{rideStartsAt:'bad'},{rideAllDay:'no'},{rideCancelledAt:'bad'},{id:'bad'}])assert.throws(()=>myRideJobsPageFromJson({items:[{...row,...patch}],nextCursor:null},'owner'),/could not be read/);
 assert.throws(()=>myRideJobsPageFromJson({items:[row,row],nextCursor:null},'owner'),/could not be read/);
 assert.throws(()=>myRideJobsPageFromJson({items:[row],nextCursor:{ownerId:'other',id,createdAt:'2026-12-03T00:00:00Z'}},'owner',1),/page/);
 assert.throws(()=>myRideJobsPageFromJson({items:[],nextCursor:{ownerId:'owner',id,createdAt:'2026-12-03T00:00:00Z'}},'owner',1),/could not be read/);
});
test('actual RPC sends an owner cursor and bounded limit; errors return actionable safe text',async()=>{
 const calls:unknown[]=[];const rpc=async(name:string,args:unknown)=>{calls.push([name,args]);return {data:{items:[row],nextCursor:null},error:null};};
 await loadMyRideJobsPage(rpc,'owner',{limit:1});assert.deepEqual(calls,[['my_ride_jobs_page',{p_cursor:null,p_limit:1}]]);
 await assert.rejects(loadMyRideJobsPage(async()=>({data:null,error:{message:'internal SQL secret'}}),'owner',{}),/Connect and refresh/);
});
