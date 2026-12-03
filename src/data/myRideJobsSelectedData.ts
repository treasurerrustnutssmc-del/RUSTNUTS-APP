import { MY_RIDE_JOBS_ACCOUNT } from '../domain/myRideJobs';
import type { RideJobInput, RideJobsContext } from '../domain/rideJobs';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { myRideJobsTransport } from './myRideJobsLive';
import { myRideJobsDemoContext } from './myRideJobsDemoContext';
import { demoSession } from './reviewMode';
import { myRideJobsSelectedClient, myRideJobsSelectedContext, readMyRideJobsSelectedRide } from './myRideJobsSelected';
import { completeRideJob, loadRideJobs, saveRideJob } from './rideJobsApi';
import { finishRideJob, listRideJobs, writeRideJob } from './rideJobs';
import { supabase } from './supabase';

/** One selected checklist session. Every operation stays with its initiating owner. */
export function createMyRideJobsSelectedSource(isDemo:boolean,ownerId:string,rideId:string,capture:()=>()=>boolean){
 const check=(ctx:RideJobsContext,current:()=>boolean)=>{if(!current()||ctx.me?.id!==ownerId)throw new Error(MY_RIDE_JOBS_ACCOUNT);};
 const db=()=>({auth:supabase().auth,transport:(token:string,valid:()=>boolean)=>myRideJobsTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)});
 const client=(current:()=>boolean)=>myRideJobsSelectedClient(db(),ownerId,current);
 return {
  async context(ctx:RideJobsContext){
   const current=capture();check(ctx,current);
   const source=isDemo?myRideJobsDemoContext(ctx,demoSession.now()):ctx;
   const ride=isDemo?source.data.rides.find(r=>r.id===rideId)??null:await readMyRideJobsSelectedRide(db(),ownerId,rideId,current);
   check(ctx,current);return myRideJobsSelectedContext(source,rideId,ride);
  },
  async list(ctx:RideJobsContext){const current=capture();check(ctx,current);const result=await(isDemo?listRideJobs(true,ctx,rideId):loadRideJobs(client(current),rideId));check(ctx,current);return result;},
  async save(ctx:RideJobsContext,id:string,version:number,input:RideJobInput){const current=capture();check(ctx,current);const result=await(isDemo?writeRideJob(true,ctx,rideId,id,version,input):saveRideJob(client(current),rideId,id,version,input));check(ctx,current);return result;},
  async complete(ctx:RideJobsContext,id:string,version:number){const current=capture();check(ctx,current);const result=await(isDemo?finishRideJob(true,ctx,rideId,id,version):completeRideJob(client(current),rideId,id,version));check(ctx,current);return result;},
 };
}
