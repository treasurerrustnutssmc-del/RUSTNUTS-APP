import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRideJobs, saveRideJob, completeRideJob, type RideJobsClient } from './rideJobsApi';

test('live adapter sends exact scoped RPC arguments with explicit nulls and expected version',async()=>{
 const calls:unknown[]=[];const client={rpc:async(name:string,args:unknown)=>{calls.push([name,args]);return {data:name==='list_ride_jobs'?[]:'job',error:null};}} as RideJobsClient;
 await loadRideJobs(client,'ride');await saveRideJob(client,'ride','job',0,{description:' Cups ',assigneeId:null,dueOn:null,state:'open'});await completeRideJob(client,'ride','job',2);
 assert.deepEqual(calls,[['list_ride_jobs',{p_ride:'ride'}],['save_ride_job',{p_ride:'ride',p_job:'job',p_expected_version:0,p_description:'Cups',p_assignee:null,p_due_on:null,p_state:'open'}],['complete_ride_job',{p_ride:'ride',p_job:'job',p_expected_version:2}]]);
});
test('live adapter never presents unknown database diagnostics or an unconfirmed write as success',async()=>{
 const raw={rpc:async()=>({data:null,error:{code:'XX000',message:'private secret SQL'}})} as RideJobsClient;
 await assert.rejects(()=>loadRideJobs(raw,'r'),/Couldn’t load/);
 await assert.rejects(()=>completeRideJob(raw,'r','j',1),/Couldn’t confirm/);
 const absent={rpc:async()=>({data:null,error:{code:'PGRST202'}})} as RideJobsClient;
 await assert.rejects(()=>loadRideJobs(absent,'r'),/isn’t available yet/);
 const empty={rpc:async()=>({data:null,error:null})} as RideJobsClient;
 await assert.rejects(()=>completeRideJob(empty,'r','j',1),/Couldn’t confirm/);
 const stale={rpc:async()=>({data:null,error:{code:'40001'}})} as RideJobsClient;
 await assert.rejects(()=>completeRideJob(stale,'r','j',1),/This job changed/);
});
