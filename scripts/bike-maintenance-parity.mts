// Shared parity SQL adapters only. Assertions exercise public RPCs under the case's actor.
import { addDays } from '../src/domain/dates';
import type { ParityCase } from '../src/data/parityFixture.testkit';

type Ports = { id:(kind:string,key:string)=>string; q:(value:unknown)=>string; today:string; ownerApproval:string };
export function maintenanceCaseSetup(c:ParityCase,{id,q,today,ownerApproval}:Ports):string[] {
  const owner=String(c.owner??'spanner'), bike=id('maintenance-bike','parity'), book=id('maintenance-book','parity');
  const sql=[
    `update public.members set approval='approved' where id=${id('m',owner)};`,
    `select set_config('request.jwt.claim.sub',${id('m',owner)}::text,true);`,
    `insert into public.bikes(id,member_id,make,model,year,nickname) values(${bike},${id('m',owner)},'Honda','CB750',1978,'Test bike');`,
    `insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model,year,nickname) values(${book},${id('m',owner)},${bike},'Honda','CB750',1978,'Test bike');`,
    `select set_config('parity.maintenance_task','',true);`,
  ];
  if(c.reading!==undefined)sql.push(`select public.set_bike_maintenance_reading(${book},1,jsonb_build_object('odometer_km',${Number(c.reading)},'observed_on',${q(today)},'correction',false));`);
  if(c.seedWork)sql.push(`select public.record_bike_maintenance(${book},${id('maintenance-request','seed-work')},jsonb_build_object('performed_on',${q(today)},'kind','service','summary','Oil changed','odometer_km',null,'parts','','notes',''));`);
  if(c.action==='maintenanceSummary'||c.action==='maintenanceComplete') {
    const due=c.dueDays===undefined?(c.action==='maintenanceComplete'?today:null):addDays(today,Number(c.dueDays));
    sql.push(`select set_config('parity.maintenance_task',public.create_bike_maintenance_task(${book},${id('maintenance-request','seed-task')},jsonb_build_object('title','Check tyres','due_on',${due===null?'null':q(due)},'due_km',${c.dueKm===undefined?'null':Number(c.dueKm)}))->>'task_id',true);`);
  }
  if(c.archived)sql.push(`update public.bikes set nickname='Final bike label' where id=${bike}; delete from public.bikes where id=${bike};`);
  sql.push(`update public.members set approval=${q(ownerApproval)} where id=${id('m',owner)};`);
  if(c.actorApproval&&c.as)sql.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
  if(c.accountDeleted)sql.push(`delete from auth.users where id=${id('m',owner)};`);
  return sql;
}

export const maintenanceParityFunctions=String.raw`
create function pg_temp.maintenance_case(c jsonb,b uuid,bike uuid,request uuid,today date) returns void language plpgsql as $$
declare result jsonb; first_receipt jsonb; second_receipt jsonb; current_book jsonb; work jsonb; rev integer;
begin
 work:=jsonb_build_object('performed_on',coalesce(c->>'performedOn',(today+coalesce((c->>'performedDays')::integer,0))::text),
   'kind','service','summary','Oil changed','odometer_km',c->'workKm','parts','','notes','');
 case c->>'action'
 when 'maintenanceOpen' then perform public.open_bike_maintenance(bike);
 when 'maintenanceRead' then
   result:=public.bike_maintenance_book(b);
   if result is null then raise exception 'This service history is unavailable.';end if;
   if coalesce((c->>'archived')::boolean,false) then
     assert result->>'nickname'='Final bike label' and result->>'archived_at' is not null and result->>'bike_id' is null,'Archive label/reference mismatch';
   end if;
 when 'maintenanceWork' then
   perform public.record_bike_maintenance(b,request,work);
   assert public.bike_maintenance_book(b)->'odometer_km'=coalesce(c->'reading','null'::jsonb),'Historical work changed current odometer';
 when 'maintenanceTask' then
   perform public.create_bike_maintenance_task(b,request,jsonb_build_object('title','Check tyres','due_on',null,'due_km',null));
 when 'maintenanceSummary' then
   result:=public.bike_maintenance_book(b)->'task_summary';
   assert result=jsonb_build_object('open',1,'due',(c->>'expectedDue')::integer,'reading_needed',(c->>'expectedMissing')::integer),'Task summary differs from expected due/unknown counts';
 when 'maintenanceReading' then
   current_book:=public.bike_maintenance_book(b);
   perform public.set_bike_maintenance_reading(b,(current_book->>'revision')::integer,jsonb_build_object('odometer_km',c->'newReading','observed_on',today,'correction',coalesce((c->>'correction')::boolean,false)));
 when 'maintenanceErase' then
   current_book:=public.bike_maintenance_book(b);rev:=coalesce((c->>'expectedRevision')::integer,(current_book->>'revision')::integer);
   perform public.erase_bike_maintenance(b,rev);assert public.bike_maintenance_book(b) is null,'Erased book remained readable';
 when 'maintenanceComplete' then
   perform public.record_bike_maintenance(b,request,work,nullif(current_setting('parity.maintenance_task'),'')::uuid,coalesce((c->>'expectedRevision')::integer,1));
 when 'maintenanceRetry' then
   first_receipt:=public.record_bike_maintenance(b,request,work);
   if coalesce((c->>'erasedResult')::boolean,false) then perform public.remove_bike_maintenance_entry((first_receipt->>'entry_id')::uuid,1);end if;
   if coalesce((c->>'changedPayload')::boolean,false) then work:=work||jsonb_build_object('summary','Changed work');end if;
   second_receipt:=public.record_bike_maintenance(b,request,work);
   if coalesce((c->>'erasedResult')::boolean,false) then
     assert second_receipt->>'outcome'='removed' and second_receipt->>'entry_id' is null,'Erased retry resurrected receipt';
     assert jsonb_array_length(public.bike_maintenance_entries(b)->'items')=0,'Erased retry recreated work';
   else
     assert second_receipt=first_receipt,'Exact retry returned a different receipt';
     assert jsonb_array_length(public.bike_maintenance_entries(b)->'items')=1,'Exact retry duplicated work';
   end if;
 else raise exception 'Unknown maintenance parity action';
 end case;
end $$;
grant execute on function pg_temp.maintenance_case(jsonb,uuid,uuid,uuid,date) to authenticated;
`;
