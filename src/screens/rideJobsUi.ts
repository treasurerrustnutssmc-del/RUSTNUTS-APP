import { rideJobInputProblem, RIDE_JOBS_ASSIGNEE, type RideJob, type RideJobInput } from '../domain/rideJobs';
import type { ClubData } from '../domain/types';

/** Reopening must ask for a valid assignment; never silently discard a historical assignee. */
export function rideJobReopenPlan(job:RideJob,data:ClubData):{kind:'edit'|'save';input:RideJobInput}{
 const input:RideJobInput={description:job.description,assigneeId:job.assigneeId,dueOn:job.dueOn,state:'open'};
 return {kind:rideJobInputProblem(input,data)===RIDE_JOBS_ASSIGNEE?'edit':'save',input};
}

export type RideJobsRead={phase:'loading'|'ready'|'saving'|'error';jobs:RideJob[];error:string|null};
/** Generation invalidation prevents account, focus and foreground changes from restoring private data. */
export function createRideJobsRead(){
 let generation=0;let state:RideJobsRead={phase:'loading',jobs:[],error:null};const listeners=new Set<()=>void>();
 const publish=(next:RideJobsRead)=>{state=next;listeners.forEach(f=>f());};
 const fail=(error:unknown)=>publish({phase:'error',jobs:[],error:error instanceof Error?error.message:'Couldn’t load ride jobs. Connect and refresh.'});
 return {
  snapshot:()=>state,
  subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},
  invalidate:()=>{generation++;publish({phase:'loading',jobs:[],error:null});},
  load:async(loader:()=>Promise<RideJob[]>)=>{
   const current=++generation;publish({phase:'loading',jobs:[],error:null});
   try{const jobs=await loader();if(current===generation)publish({phase:'ready',jobs,error:null});}catch(error){if(current===generation)fail(error);}
  },
  mutate:async(write:()=>Promise<unknown>,loader:()=>Promise<RideJob[]>)=>{
   if(state.phase!=='ready')return;
   const current=++generation;publish({phase:'saving',jobs:[],error:null});
   try{await write();if(current!==generation)return;const jobs=await loader();if(current===generation)publish({phase:'ready',jobs,error:null});}catch(error){if(current===generation)fail(error);}
  },
 };
}
