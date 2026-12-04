import { isApprovedMember } from './access';
import { isRealIsoDate } from './dates';
import { canReadRideJobs,type RideJob,type RideJobsContext } from './rideJobs';
export const MY_RIDE_JOBS_DENIED='Your ride jobs are unavailable. Refresh your club records and try again.';
export const MY_RIDE_JOBS_CURSOR='This page is no longer valid. Return to the first page.';
export const MY_RIDE_JOBS_LIMIT='Choose a page size between 1 and 50.';
export const MY_RIDE_JOBS_ACCOUNT='Your account changed. Reopen My ride jobs.';
export interface MyRideJob {id:string;rideId:string;description:string;dueOn:string|null;rideTitle:string;rideStartsAt:string;rideAllDay:boolean;rideCancelledAt:string|null}
export interface MyRideJobsCursor {ownerId:string;createdAt:string;id:string}
export interface MyRideJobsQuery {cursor?:MyRideJobsCursor|null;limit?:number}
export interface MyRideJobsPage {items:MyRideJob[];nextCursor:MyRideJobsCursor|null}
export const myRideJobUuid=(value:unknown):value is string=>typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);
export function myRideJobsCursor(value:unknown,ownerId:string):MyRideJobsCursor|null {
 if(value===null||value===undefined)return null;
 const c=value as Partial<MyRideJobsCursor>;
 if(!c||typeof c!=='object'||c.ownerId!==ownerId||!myRideJobUuid(c.id)||typeof c.createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(c.createdAt)||!isRealIsoDate(c.createdAt.slice(0,10))||!Number.isFinite(Date.parse(c.createdAt)))throw new Error(MY_RIDE_JOBS_CURSOR);
 return {ownerId,id:c.id,createdAt:c.createdAt};
}
export function myRideJobsPage(ctx:RideJobsContext,jobs:readonly RideJob[],query:MyRideJobsQuery={}):MyRideJobsPage {
 const me=ctx.data.members.find(m=>m.id===ctx.me?.id);
 if(!isApprovedMember(ctx.me)||!me||!isApprovedMember(me))throw new Error(MY_RIDE_JOBS_DENIED);
 const limit=query.limit??20;if(!Number.isInteger(limit)||limit<1||limit>50)throw new Error(MY_RIDE_JOBS_LIMIT);
 const cursor=myRideJobsCursor(query.cursor,me.id);const rides=new Map(ctx.data.rides.map(r=>[r.id,r]));
 const after=(j:RideJob)=>!cursor||Date.parse(j.createdAt)>Date.parse(cursor.createdAt)||Date.parse(j.createdAt)===Date.parse(cursor.createdAt)&&j.id>cursor.id;
 const selected=jobs.filter(j=>j.assigneeId===me.id&&j.state==='open'&&canReadRideJobs(me,rides.get(j.rideId))&&after(j))
  .sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||(a.id<b.id?-1:a.id>b.id?1:0)).slice(0,limit+1);
 const rows=selected.slice(0,limit);const last=rows.at(-1);
 return {items:rows.map(j=>{const ride=rides.get(j.rideId)!;return {id:j.id,rideId:j.rideId,description:j.description,dueOn:j.dueOn,rideTitle:ride.title,rideStartsAt:ride.startsAt,rideAllDay:ride.allDay,rideCancelledAt:ride.cancelledAt};}),
  nextCursor:selected.length>limit&&last?{ownerId:me.id,createdAt:last.createdAt,id:last.id}:null};
}
