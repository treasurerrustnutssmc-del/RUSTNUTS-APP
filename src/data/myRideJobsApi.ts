import { isRealIsoDate } from '../domain/dates';
import { MY_RIDE_JOBS_ACCOUNT,MY_RIDE_JOBS_CURSOR,MY_RIDE_JOBS_DENIED,MY_RIDE_JOBS_LIMIT,myRideJobsCursor,myRideJobUuid,type MyRideJob,type MyRideJobsPage,type MyRideJobsQuery } from '../domain/myRideJobs';
export type MyRideJobsResult={data:unknown;error:{message?:string;code?:string}|null};
export type MyRideJobsRpc=(name:string,args:Record<string,unknown>)=>Promise<MyRideJobsResult>;
export type MyRideJobsFunctions={my_ride_jobs_page:{Args:{p_cursor?:{ownerId:string;createdAt:string;id:string}|null;p_limit?:number};Returns:MyRideJobsPage}};
const unreadable=()=>new Error('Your ride jobs could not be read. Refresh and try again.');
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v));
export function myRideJobsPageFromJson(value:unknown,ownerId:string,limit=20):MyRideJobsPage {
 if(!value||typeof value!=='object')throw unreadable();const p=value as Record<string,unknown>;
 if(!Array.isArray(p.items)||p.items.length>limit||!Object.hasOwn(p,'nextCursor'))throw unreadable();
 const items=p.items.map((value):MyRideJob=>{
  if(!value||typeof value!=='object')throw unreadable();const r=value as Record<string,unknown>;
  if(!myRideJobUuid(r.id)||!myRideJobUuid(r.rideId)||typeof r.description!=='string'||![...r.description].length||[...r.description].length>300
   ||!(r.dueOn===null||typeof r.dueOn==='string'&&isRealIsoDate(r.dueOn))||typeof r.rideTitle!=='string'||!r.rideTitle||!instant(r.rideStartsAt)
   ||typeof r.rideAllDay!=='boolean'||!(r.rideCancelledAt===null||instant(r.rideCancelledAt)))throw unreadable();
  return {id:r.id,rideId:r.rideId,description:r.description,dueOn:r.dueOn,rideTitle:r.rideTitle,rideStartsAt:r.rideStartsAt,rideAllDay:r.rideAllDay,rideCancelledAt:r.rideCancelledAt};
 });
 if(new Set(items.map(j=>j.id)).size!==items.length)throw unreadable();
 const nextCursor=myRideJobsCursor(p.nextCursor,ownerId);
 if(nextCursor&&(items.length!==limit||items.at(-1)?.id!==nextCursor.id))throw unreadable();
 return {items,nextCursor};
}
export async function loadMyRideJobsPage(rpc:MyRideJobsRpc,ownerId:string,query:MyRideJobsQuery):Promise<MyRideJobsPage>{
 const cursor=myRideJobsCursor(query.cursor,ownerId);const limit=query.limit??20;
 if(!Number.isInteger(limit)||limit<1||limit>50)throw new Error(MY_RIDE_JOBS_LIMIT);
 const safe=new Set([MY_RIDE_JOBS_ACCOUNT,MY_RIDE_JOBS_CURSOR,MY_RIDE_JOBS_DENIED,MY_RIDE_JOBS_LIMIT]);
 try{const result=await rpc('my_ride_jobs_page',{p_cursor:cursor,p_limit:limit});if(result.error)throw new Error(result.error.message);return myRideJobsPageFromJson(result.data,ownerId,limit);}
 catch(e){if(e instanceof Error&&(safe.has(e.message)||e.message===unreadable().message))throw e;throw new Error('Couldn’t load your ride jobs. Connect and refresh.');}
}
