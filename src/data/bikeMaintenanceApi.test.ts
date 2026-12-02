import assert from 'node:assert/strict';
import test from 'node:test';
import { createMaintenanceApi } from './bikeMaintenanceApi';
import {createMaintenanceSubmissions} from './bikeMaintenanceState';
const owner='d1800000-0000-4000-8000-000000000001';const id='d1800000-0000-4000-8000-000000000010';const request='d1800000-0000-4000-8000-000000000020';
const raw={id,owner_id:owner,bike_id:id,make:'Honda',model:'CB',year:2010,nickname:null,archived_at:null,odometer_km:0,odometer_on:'2026-01-01',revision:1,created_at:'2026-12-03T00:00:00+00:00',updated_at:'2026-12-03T00:00:00+00:00',task_summary:{open:0,due:0,reading_needed:0}};
test('definite completed/archive refusals release the create draft; transport and malformed responses retain it',async()=>{
 const input={performedOn:'2026-01-01',kind:'service' as const,summary:'Oil',odometerKm:null,parts:'',notes:''};
 for(const message of ['This task is already completed.','This bike was removed. You can read or delete its history.','This service history is unavailable.','Only approved owners can add or change service history.']){
  const state=createMaintenanceSubmissions();const api=createMaintenanceApi(async()=>({data:null,error:{message,code:'P0001'}}),owner);
  await assert.rejects(state.submit({kind:'work',bookId:id,input},()=>request,()=>true,key=>api.recordWork(id,key,input)));
  assert.equal(state.pending(id,'work'),null,message);
 }
 for(const response of [{data:null,error:{message:'Failed to fetch'}},{data:{bad:'receipt'},error:null}]){
  const state=createMaintenanceSubmissions();const api=createMaintenanceApi(async()=>response,owner);
  await assert.rejects(state.submit({kind:'work',bookId:id,input},()=>request,()=>true,key=>api.recordWork(id,key,input)));assert.ok(state.pending(id,'work'));
 }
});
test('live books have strict owner/id/date/revision/reading invariants',async()=>{
 const api=createMaintenanceApi(async()=>({data:[raw],error:null}),owner);assert.equal((await api.listBooks())[0].odometerKm,0);
 for(const patch of [{owner_id:request},{id:'bad'},{odometer_on:null},{revision:0},{year:1},{archived_at:'yesterday'},{task_summary:{open:0,due:-1,reading_needed:0}}])await assert.rejects(createMaintenanceApi(async()=>({data:[{...raw,...patch}],error:null}),owner).listBooks(),/could not be read/);
});
test('record maps exact fields and rejects a mismatched request receipt',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 const api=createMaintenanceApi(async(name:string,args:Record<string,unknown>)=>{calls.push({name,args});return{data:{request_id:request,outcome:'saved',entry_id:id,task_id:null},error:null};},owner);
 await api.recordWork(id,request,{performedOn:'2026-01-01',kind:'service',summary:' Oil ',odometerKm:null,parts:'',notes:''});
 assert.equal(calls[0].name,'record_bike_maintenance');assert.deepEqual(calls[0].args,{p_book:id,p_request:request,p_input:{performed_on:'2026-01-01',kind:'service',summary:'Oil',odometer_km:null,parts:'',notes:''},p_complete_task:null,p_task_revision:null});
 await assert.rejects(createMaintenanceApi(async()=>({data:{request_id:id,outcome:'saved',entry_id:id,task_id:null},error:null}),owner).createTask(id,request,{title:'Oil',dueOn:null,dueKm:1}),/could not be read/);
});
test('foreign book pages, invalid dates and malformed cursors fail closed',async()=>{
 const entry={id,book_id:request,performed_on:'2026-01-01',kind:'service',summary:'Oil',odometer_km:null,parts:'',notes:'',revision:1,created_at:raw.created_at,updated_at:raw.updated_at};
 for(const data of [{items:[entry],next_cursor:null},{items:[{...entry,book_id:id,performed_on:'2026-02-30'}],next_cursor:null},{items:[],next_cursor:'not-json'}])await assert.rejects(createMaintenanceApi(async()=>({data,error:null}),owner).entries(id),/could not be read/);
});
