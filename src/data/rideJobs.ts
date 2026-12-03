import type { RideJobInput, RideJobsContext } from '../domain/rideJobs';
import { demoSession } from './reviewMode';
import { createRideJobsDemo } from './rideJobsDemo';
import { loadRideJobs, saveRideJob, completeRideJob } from './rideJobsApi';
import { supabase } from './supabase';

const stores=new WeakMap<Date,ReturnType<typeof createRideJobsDemo>>();
function demoStore(){const session=demoSession.now();let store=stores.get(session);if(!store){store=createRideJobsDemo();stores.set(session,store);}return store;}
export function listMyRideJobRowsDemo(ctx:RideJobsContext){return demoStore().assigned(ctx);}
export async function listRideJobs(isDemo:boolean,ctx:RideJobsContext,rideId:string){return isDemo?demoStore().list(ctx,rideId):loadRideJobs(supabase(),rideId);}
export async function writeRideJob(isDemo:boolean,ctx:RideJobsContext,rideId:string,id:string,version:number,input:RideJobInput){
 if(isDemo){demoStore().save(ctx,rideId,id,version,input);return id;}return saveRideJob(supabase(),rideId,id,version,input);
}
export async function finishRideJob(isDemo:boolean,ctx:RideJobsContext,rideId:string,id:string,version:number){
 if(isDemo){demoStore().complete(ctx,rideId,id,version);return id;}return completeRideJob(supabase(),rideId,id,version);
}
