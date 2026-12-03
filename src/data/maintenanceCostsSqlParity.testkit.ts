import type {ParityCase} from './parityFixture.testkit';
type Ports={id:(kind:string,key:string)=>string;q:(v:unknown)=>string;today:string;ownerApproval:string};
export function maintenanceCostsCaseSetup(c:ParityCase,{id,q,today,ownerApproval}:Ports){
 const owner=String(c.owner??'spanner'),bike=id('cost-bike','parity'),book=id('cost-book','parity'),entry=id('cost-entry','parity');
 const rows=[`update public.members set approval='approved' where id=${id('m',owner)};`,`select set_config('request.jwt.claim.sub',${id('m',owner)}::text,true);`,
 `insert into public.bikes(id,member_id,make,model) values(${bike},${id('m',owner)},'Synthetic','Cost bike');`,
 `insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model) values(${book},${id('m',owner)},${bike},'Synthetic','Cost bike');`,
 `insert into public.bike_maintenance_entries(id,book_id,performed_on,kind,summary) values(${entry},${book},${q(today)},'service','Oil');`];
 if(c.seedCost)rows.push(`select public.set_bike_maintenance_cost(${book},${entry},1,${id('cost-request','seed')},'100');`);
 if(c.archived)rows.push(`delete from public.bikes where id=${bike};`);
 rows.push(`update public.members set approval=${q(ownerApproval)} where id=${id('m',owner)};`);
 if(c.actorApproval&&c.as)rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.accountDeleted)rows.push(`delete from auth.users where id=${id('m',owner)};`);return rows;
}
export const maintenanceCostsParityFunctions=String.raw`
create function pg_temp.maintenance_cost_case(c jsonb,b uuid,e uuid,request uuid) returns void language plpgsql as $$
declare r jsonb;again jsonb;amount jsonb;revision int:=coalesce((c->>'expectedRevision')::int,case when coalesce((c->>'seedCost')::boolean,false) then 2 else 1 end);begin
 if c->>'action'='maintenanceCostRead' then
  r:=public.bike_maintenance_costs(b);assert r->'items'->0->'amount_cents'=case when coalesce((c->>'seedCost')::boolean,false) then '100'::jsonb else 'null'::jsonb end,'Cost mismatch';return;
 end if;
 amount:=case when c->>'action'='maintenanceCostClear' then 'null'::jsonb else coalesce(c->'amountCents','0'::jsonb) end;
 r:=public.set_bike_maintenance_cost(b,e,revision,request,amount);
 if c->>'action'='maintenanceCostRetry' then
  if coalesce((c->>'erasedResult')::boolean,false) then perform public.remove_bike_maintenance_entry(e,(r->>'revision')::int);end if;
  again:=public.set_bike_maintenance_cost(b,e,revision,request,case when coalesce((c->>'changedPayload')::boolean,false) then '5'::jsonb else amount end);
  if coalesce((c->>'erasedResult')::boolean,false) then assert again->>'outcome'='removed','Deleted retry recreated';else assert again=r,'Retry mismatch';end if;
 else assert public.bike_maintenance_costs(b)->'items'->0->'amount_cents'=amount,'Amount mismatch';end if;
end$$;
grant execute on function pg_temp.maintenance_cost_case(jsonb,uuid,uuid,uuid) to authenticated;
`;
