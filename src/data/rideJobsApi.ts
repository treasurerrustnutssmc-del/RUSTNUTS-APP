import { RIDE_JOBS_DENIED, RIDE_JOBS_MANAGER, RIDE_JOBS_STALE, RIDE_JOBS_INPUT, RIDE_JOBS_ASSIGNEE, RIDE_JOBS_DATE, RIDE_JOBS_COMPLETE, RIDE_JOBS_REOPEN, type RideJob, type RideJobInput } from '../domain/rideJobs';

export type RideJobsFunctions = {
 list_ride_jobs:{Args:{p_ride:string};Returns:RideJob[]};
 save_ride_job:{Args:{p_ride:string;p_job:string;p_expected_version:number;p_description:string;p_assignee:string|null;p_due_on:string|null;p_state:string};Returns:string};
 complete_ride_job:{Args:{p_ride:string;p_job:string;p_expected_version:number};Returns:string};
};
type Result<T>={data:T|null;error:{code?:string;message?:string}|null};
export interface RideJobsClient {rpc<N extends keyof RideJobsFunctions>(name:N,args:RideJobsFunctions[N]['Args']):PromiseLike<Result<RideJobsFunctions[N]['Returns']>>}
const allowed=new Set([RIDE_JOBS_DENIED,RIDE_JOBS_MANAGER,RIDE_JOBS_STALE,RIDE_JOBS_INPUT,RIDE_JOBS_ASSIGNEE,RIDE_JOBS_DATE,RIDE_JOBS_COMPLETE,RIDE_JOBS_REOPEN,'Choose Open, Done or Cancelled.']);
async function result<T>(request:PromiseLike<Result<T>>,reading:boolean):Promise<T>{
 let response:Result<T>;
 try{response=await request;}catch{throw new Error(reading?'Couldn’t load ride jobs. Connect and refresh.':'Couldn’t confirm the save. Refresh the list before trying again.');}
 const {data,error}=response;
 if(error?.code==='PGRST202')throw new Error('Ride jobs isn’t available yet.');
 if(error?.code==='40001')throw new Error(RIDE_JOBS_STALE);
 if(error && allowed.has(error.message??''))throw new Error(error.message);
 if(error || data===null)throw new Error(reading?'Couldn’t load ride jobs. Connect and refresh.':'Couldn’t confirm the save. Refresh the list before trying again.');
 return data;
}
export function loadRideJobs(client:RideJobsClient,rideId:string):Promise<RideJob[]>{return result(client.rpc('list_ride_jobs',{p_ride:rideId}),true);}
export function saveRideJob(client:RideJobsClient,rideId:string,jobId:string,version:number,input:RideJobInput):Promise<string>{return result(client.rpc('save_ride_job',{p_ride:rideId,p_job:jobId,p_expected_version:version,p_description:input.description.trim(),p_assignee:input.assigneeId,p_due_on:input.dueOn,p_state:input.state}),false);}
export function completeRideJob(client:RideJobsClient,rideId:string,jobId:string,version:number):Promise<string>{return result(client.rpc('complete_ride_job',{p_ride:rideId,p_job:jobId,p_expected_version:version}),false);}
