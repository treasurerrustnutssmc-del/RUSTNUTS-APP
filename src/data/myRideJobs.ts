import { MY_RIDE_JOBS_ACCOUNT,type MyRideJobsQuery } from '../domain/myRideJobs';
import type { RideJobsContext } from '../domain/rideJobs';
import { listMyRideJobRowsDemo } from './rideJobs';
import { loadMyRideJobsPage } from './myRideJobsApi';
import { readMyRideJobsDemo } from './myRideJobsDemo';
import { myRideJobsRpc,myRideJobsTransport } from './myRideJobsLive';
import { supabase } from './supabase';
import { SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL } from './config';
import { demoSession } from './reviewMode';
export async function loadMyRideJobs(isDemo:boolean,ctx:RideJobsContext,query:MyRideJobsQuery,current:()=>boolean){
 if(!current()||!ctx.me)throw new Error(MY_RIDE_JOBS_ACCOUNT);
 if(isDemo){const result=readMyRideJobsDemo({assigned:listMyRideJobRowsDemo},ctx,query,demoSession.now());if(!current())throw new Error(MY_RIDE_JOBS_ACCOUNT);return result;}
 const ownerId=ctx.me.id;
 return loadMyRideJobsPage((name,args)=>myRideJobsRpc({auth:supabase().auth,transport:(token,valid)=>myRideJobsTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},ownerId,current,name,args),ownerId,query);
}
