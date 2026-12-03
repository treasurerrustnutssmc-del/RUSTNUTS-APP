// Shared demo/database cases execute the real store and RPCs.
import { createRideJobsDemo } from './rideJobsDemo';
import type { ClubData, Member } from '../domain/types';
import type { RideJobInput } from '../domain/rideJobs';
import type { ParityCase } from './parityFixture.testkit';
const JOB='7b000000-0000-0000-0000-000000000001';
export async function rideJobsParityAnswer(c:ParityCase,data:ClubData,_today:string):Promise<string|null>{
 const store=createRideJobsDemo();const ride=String(c.ride??'future-west');
 const seed:RideJobInput={description:'Bring cups',assigneeId:String(c.seedAssignee??'spanner'),dueOn:null,state:'open'};
 const seedCtx={me:data.members.find(m=>m.id==='chair')!,data};
 if(c.action!=='rideJobsCreate'){
  store.save(seedCtx,ride,JOB,0,seed);
  if(c.seedDone)store.complete(seedCtx,ride,JOB,1);
 }
 const changedAssignee=String(c.unavailableMember??c.seedAssignee??'spanner');
 const changed={...data,members:data.members.map(m=>({...m,
  ...(m.id===c.as&&c.actorApproval?{approval:c.actorApproval as Member['approval']}:{}),
  ...(m.id===c.as&&c.actorStatus?{status:c.actorStatus as Member['status']}:{}),
  ...(m.id===changedAssignee&&c.assigneeApproval?{approval:c.assigneeApproval as Member['approval']}:{}),
  ...(m.id===changedAssignee&&c.assigneeStatus?{status:c.assigneeStatus as Member['status']}:{})
 })),positions:c.managerLost?data.positions.filter(p=>p.memberId!==c.as):data.positions};
 const ctx={data:changed,me:changed.members.find(m=>m.id===c.as)??null};
 const target=String(c.targetRide??ride);const version=Number(c.expectedVersion??(c.action==='rideJobsCreate'?0:c.seedDone?2:1));
 try{
  if(c.action==='rideJobsRead')store.list(ctx,target);
  else if(c.action==='rideJobsComplete')store.complete(ctx,target,JOB,version);
  else store.save(ctx,target,JOB,version,{description:String(c.description??'Bring cups'),assigneeId:c.assignee===null?null:String(c.assignee??'spanner'),dueOn:c.dueOn?String(c.dueOn):null,state:(c.state??'open') as RideJobInput['state']});
  return null;
 }catch(error){return (error as Error).message;}
}
type SqlContext={id:(kind:string,key:string)=>string;q:(value:unknown)=>string};
export function rideJobsCaseSetup(c:ParityCase,{id,q}:SqlContext):string[]{
 const statements:string[]=[];const ride=String(c.ride??'future-west');
 if(c.action!=='rideJobsCreate')statements.push(`insert into private.ride_jobs(id,ride_id,description,assignee_id,state,version,created_by,updated_by,completed_by,completed_at) values('${JOB}',${id('r',ride)},'Bring cups',${id('m',String(c.seedAssignee??'spanner'))},'${c.seedDone?'done':'open'}',${c.seedDone?2:1},${id('m','chair')},${id('m','chair')},${c.seedDone?id('m','chair'):'null'},${c.seedDone?'now()':'null'});`);
 if(c.actorApproval&&c.as)statements.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.actorStatus&&c.as)statements.push(`update public.members set status=${q(c.actorStatus)} where id=${id('m',c.as)};`);
 const changedAssignee=String(c.unavailableMember??c.seedAssignee??'spanner');
 if(c.assigneeApproval)statements.push(`update public.members set approval=${q(c.assigneeApproval)} where id=${id('m',changedAssignee)};`);
 if(c.assigneeStatus)statements.push(`update public.members set status=${q(c.assigneeStatus)} where id=${id('m',changedAssignee)};`);
 if(c.managerLost&&c.as)statements.push(`update public.positions set ended_on=current_date where member_id=${id('m',c.as)};`);
 return statements;
}
export function rideJobsCaseCall(c:ParityCase,{id,q}:SqlContext):string{
 const ride=id('r',String(c.targetRide??c.ride??'future-west'));const version=Number(c.expectedVersion??(c.action==='rideJobsCreate'?0:c.seedDone?2:1));
 if(c.action==='rideJobsRead')return `public.list_ride_jobs(${ride})`;
 if(c.action==='rideJobsComplete')return `public.complete_ride_job(${ride},'${JOB}',${version})`;
 return `public.save_ride_job(${ride},'${JOB}',${version},${q(c.description??'Bring cups')},${c.assignee===null?'null':id('m',String(c.assignee??'spanner'))},${c.dueOn?q(c.dueOn):'null'},${q(c.state??'open')})`;
}
