import assert from 'node:assert/strict';
import { createRideJobsDemo } from './rideJobsDemo';
import { readMyRideJobsDemo } from './myRideJobsDemo';
import type { ClubData,Member } from '../domain/types';
import type { ParityCase } from './parityFixture.testkit';
const at='2026-12-03T00:00:00.000Z';
const jobId=(n:number)=>`7d000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
export async function myRideJobsParityAnswer(c:ParityCase,data:ClubData,_today:string):Promise<string|null>{
 const store=createRideJobsDemo(()=>at);const ride=String(c.ride??'future-west');const manager={me:data.members.find(m=>m.id==='chair')!,data};
 const input={description:'Bring cups',assigneeId:String(c.seedAssignee??'spanner'),dueOn:null,state:'open' as const};
 for(let n=1;n<=3;n++){
  store.save(manager,ride,jobId(n),0,input);
  if(c.reassignTo)store.save(manager,ride,jobId(n),1,{...input,assigneeId:String(c.reassignTo)});
  else if(c.seedDone)store.complete(manager,ride,jobId(n),1);
  else if(c.cancelledJob)store.save(manager,ride,jobId(n),1,{...input,state:'cancelled'});
 }
 const changed={...data,members:data.members.map(m=>({...m,...(m.id===c.as&&c.actorApproval?{approval:c.actorApproval as Member['approval']}:{}),...(m.id===c.as&&c.actorStatus?{status:c.actorStatus as Member['status']}:{})})),
  rides:data.rides.filter(r=>!c.rideMissing||r.id!==ride).map(r=>r.id===ride&&c.cancelledRide?{...r,cancelledAt:at}:r)};
 const ctx={data:changed,me:changed.members.find(m=>m.id===c.as)??null};
 const cursor=c.page2||c.cursorForeign?{ownerId:c.cursorForeign?'foreign':String(c.as),createdAt:at,id:jobId(2)}:null;
 try{
  const page=readMyRideJobsDemo(store,ctx,{cursor,limit:Number(c.limit??20)});
  assert.equal(page.items.length,Number(c.expectedCount??3));
  if(c.more!==undefined)assert.equal(page.nextCursor!==null,c.more);
  if(c.cancelledRide)assert.ok(page.items.every(j=>j.rideCancelledAt!==null));
  return null;
 }catch(e){return (e as Error).message;}
}
type SqlContext={id:(kind:string,key:string)=>string;q:(value:unknown)=>string};
export function myRideJobsCaseSetup(c:ParityCase,{id,q}:SqlContext):string[]{
 const ride=String(c.ride??'future-west');const statements:string[]=[];
 for(let n=1;n<=3;n++)statements.push(`insert into private.ride_jobs(id,ride_id,description,assignee_id,state,version,created_at,completed_at) values('${jobId(n)}',${id('r',ride)},'Bring cups',${id('m',String(c.reassignTo??c.seedAssignee??'spanner'))},'${c.seedDone?'done':c.cancelledJob?'cancelled':'open'}',1,'${at}',${c.seedDone?'now()':'null'});`);
 if(c.actorApproval&&c.as)statements.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.actorStatus&&c.as)statements.push(`update public.members set status=${q(c.actorStatus)} where id=${id('m',c.as)};`);
 if(c.cancelledRide)statements.push(`update public.rides set cancelled_at=now() where id=${id('r',ride)};`);
 if(c.rideMissing)statements.push(`delete from public.rides where id=${id('r',ride)};`);
 return statements;
}
export function myRideJobsCaseCall(c:ParityCase,{id,q}:SqlContext):string{return `pg_temp.my_ride_jobs_case(${q(JSON.stringify(c))}::jsonb,${c.as?id('m',c.as):'null'})`;}
export const myRideJobsParityFunctions=`
create function pg_temp.my_ride_jobs_case(c jsonb,p_owner uuid) returns void language plpgsql as $$
declare page jsonb;cur jsonb;begin
 if coalesce((c->>'page2')::boolean,false) or coalesce((c->>'cursorForeign')::boolean,false) then
  cur:=jsonb_build_object('ownerId',case when coalesce((c->>'cursorForeign')::boolean,false) then md5('foreign')::uuid else p_owner end,'createdAt','${at}','id','${jobId(2)}');
 end if;
 page:=public.my_ride_jobs_page(cur,coalesce((c->>'limit')::integer,20));
 assert jsonb_array_length(page->'items')=coalesce((c->>'expectedCount')::integer,3),'Current assignments differ';
 if c?'more' then assert (page->'nextCursor'<>'null'::jsonb)=(c->>'more')::boolean,'Page continuation differs';end if;
 if coalesce((c->>'cancelledRide')::boolean,false) then assert not exists(select 1 from jsonb_array_elements(page->'items')j where j->'rideCancelledAt'='null'::jsonb),'Cancellation was hidden';end if;
end$$;
grant execute on function pg_temp.my_ride_jobs_case(jsonb,uuid) to authenticated;
`;
