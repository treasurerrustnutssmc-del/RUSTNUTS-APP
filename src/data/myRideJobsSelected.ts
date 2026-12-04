import { isApprovedMember } from '../domain/access';
import { MY_RIDE_JOBS_ACCOUNT } from '../domain/myRideJobs';
import { RIDE_JOBS_DENIED, type RideJobsContext } from '../domain/rideJobs';
import type { Ride } from '../domain/types';
import { toRide, type RideJson } from './chat/liveChat';
import { myRideJobsRpc, myRideJobsTransport } from './myRideJobsLive';
import type { RideJobsClient, RideJobsFunctions } from './rideJobsApi';

type OwnerDb=Parameters<typeof myRideJobsRpc>[0];
type SelectedDb=Omit<OwnerDb,'transport'> & {transport(token:string,current:()=>boolean):ReturnType<typeof myRideJobsTransport>};
const changed=()=>new Error(MY_RIDE_JOBS_ACCOUNT);
const denied=()=>new Error(RIDE_JOBS_DENIED);
const unavailable=()=>new Error('Couldn’t load this ride. Connect and refresh.');
async function selectedAwait<T>(request:PromiseLike<T>,current:()=>boolean):Promise<T>{
 let result:T;try{result=await request;}catch{if(!current())throw changed();throw unavailable();}
 if(!current())throw changed();return result;
}
export const MY_RIDE_JOBS_SELECTED_COLUMNS='id,title,starts_at,ends_at,all_day,location,notes,category,cancelled_at,source,website,labels,guests_welcome';

/** The route supplies only an ID. The selected ride is a fresh, RLS-authorized row. */
export async function readMyRideJobsSelectedRide(db:SelectedDb,ownerId:string,rideId:string,current:()=>boolean):Promise<Ride|null>{
 if(!current())throw changed();
 const session=await selectedAwait(db.auth.getSession(),current);
 if(!current()||session.error||session.data.session?.user.id!==ownerId||!session.data.session.access_token)throw changed();
 const {data,error}=await selectedAwait(db.transport(session.data.session.access_token,current)
  .from('rides').select(MY_RIDE_JOBS_SELECTED_COLUMNS).eq('id',rideId).limit(1).maybeSingle(),current);
 if(!current())throw changed();
 if(error)throw unavailable();
 if(data===null)return null;
 if(data.id!==rideId||typeof data.title!=='string'||typeof data.starts_at!=='string'||typeof data.all_day!=='boolean'
  ||!['north','west','club','supported','non_nuts'].includes(data.category))throw denied();
 try{return toRide(data as RideJson);}catch{throw denied();}
}

/** Reuse the existing checklist API, but never let a delayed operation adopt another account. */
export function myRideJobsSelectedClient(db:OwnerDb,ownerId:string,current:()=>boolean):RideJobsClient{
 return {rpc:async<N extends keyof RideJobsFunctions>(name:N,args:RideJobsFunctions[N]['Args'])=>{
  const response=await myRideJobsRpc(db,ownerId,current,name,args);
  return response as {data:RideJobsFunctions[N]['Returns']|null;error:{code?:string;message?:string}|null};
 }};
}

/** This context lives only in the checklist; it never changes the calendar or global roster. */
export function myRideJobsSelectedContext(ctx:RideJobsContext,rideId:string,ride:Ride|null):RideJobsContext{
 const current=ctx.data.members.find(member=>member.id===ctx.me?.id);
 if(!isApprovedMember(ctx.me)||!current||!isApprovedMember(current)||!ride||ride.id!==rideId)throw denied();
 return {me:current,data:{...ctx.data,rides:[{...ride}]}};
}

type SelectedState={phase:'loading'|'ready'|'error';context:RideJobsContext|null;error:string|null};
/** Loading and invalidation both mask private facts before the next asynchronous boundary. */
export function createMyRideJobsSelectedRead(){
 let generation=0;let state:SelectedState={phase:'loading',context:null,error:null};const listeners=new Set<()=>void>();
 const publish=(next:SelectedState)=>{state=next;listeners.forEach(fn=>fn());};
 return {snapshot:()=>state,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  invalidate(){generation++;publish({phase:'loading',context:null,error:null});},
  async load(loader:()=>Promise<RideJobsContext>){
   const token=++generation;publish({phase:'loading',context:null,error:null});
   try{const context=await loader();if(token===generation)publish({phase:'ready',context,error:null});}
   catch(error){if(token===generation)publish({phase:'error',context:null,error:error instanceof Error?error.message:RIDE_JOBS_DENIED});}
  },
 };
}
