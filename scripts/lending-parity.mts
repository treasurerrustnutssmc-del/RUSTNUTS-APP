// Test-only setup and assertions through public lending RPCs under the current caller.
import type {ParityCase} from '../src/data/parityFixture.testkit';
type Ports={id:(kind:string,key:string)=>string;q:(value:unknown)=>string;today:string};
export function lendingCaseSetup(c:ParityCase,{id,q,today}:Ports):string[]{
 const owner=id('m','spanner'),borrower=id('m','gravel');
 const item="current_setting('parity.lending_item')::uuid",loan="current_setting('parity.lending_loan')::uuid";
 const rows=[`delete from public.member_blocks where (blocker_id=${owner} and blocked_id=${borrower}) or (blocker_id=${borrower} and blocked_id=${owner});`,
  `select set_config('parity.lending_loan','',true);`,
  `select set_config('request.jwt.claim.sub',${owner}::text,true);`,
  `select set_config('parity.lending_item',pg_temp.lending_result(public.create_lending_item(${id('lp','create')},jsonb_build_object('category','tools','title','Torque wrench','description','One wrench and case.','area','Sunshine','audienceChapterId',${c.audience==='club'?'null':"(select id from public.chapters where slug='west')"},'state','listed')))->>'itemId',true);`];
 const seedState=String(c.seedState??(['lendingReadLoan','lendingAction'].includes(String(c.action))?'requested':''));
 const act=(who:string,action:string,revision:number,input="'{}'::jsonb")=>{
  rows.push(`select set_config('request.jwt.claim.sub',${who}::text,true);`,
   `select pg_temp.lending_result(public.act_on_lending_loan(${id('lp',action)},${loan},${revision},${q(action)},${input}));`);
 };
 if(seedState){
  rows.push(`select set_config('request.jwt.claim.sub',${borrower}::text,true);`,
   `select set_config('parity.lending_loan',pg_temp.lending_result(public.request_lending_loan(${id('lp','request')},${item},jsonb_build_object('dueOn',(${q(today)}::date+7)::text,'expectedItemRevision',1)))->>'loanId',true);`);
  if(seedState!=='requested')act(owner,'accept',1,`'${JSON.stringify({conditionNote:'Owner condition'})}'::jsonb`);
  if(['out','return_claimed','returned'].includes(seedState)){act(borrower,'acknowledge',2);act(owner,'handover',3);}
  if(seedState==='return_claimed')act(borrower,'claim_return',4);
  if(seedState==='returned')act(owner,'confirm_return',4);
 }
 if(c.actorApproval&&c.as)rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.block)rows.push(`insert into public.member_blocks(blocker_id,blocked_id) values(${c.block==='owner'?owner:borrower},${c.block==='owner'?borrower:owner}) on conflict do nothing;`);
 if(c.eraseOwner)rows.push(`delete from auth.users where id=${owner};`);
 return rows;
}
export const lendingParityFunctions=String.raw`
create function pg_temp.lending_result(r jsonb) returns jsonb language plpgsql as $$ begin
 if r ? 'refused' then raise exception '%',r->>'refused';end if;return r;
end $$;
grant execute on function pg_temp.lending_result(jsonb) to authenticated;
create function pg_temp.lending_case(c jsonb,request uuid,today date) returns void language plpgsql as $$
declare i uuid:=current_setting('parity.lending_item')::uuid;l uuid:=nullif(current_setting('parity.lending_loan'),'')::uuid;
 result jsonb;first_result jsonb;replay jsonb;body jsonb;rev integer;op text;
begin
 case c->>'action'
 when 'lendingReadItem' then
  result:=public.lending_item(i);if result is null then raise exception 'This item or loan is unavailable.';end if;
  assert (result->>'available')::boolean,'Catalogue availability differs';
  assert not(result ?| array['borrowerId','acceptedCondition']),'Catalogue leaked private loan fields';
 when 'lendingReadLoan' then
  result:=public.lending_loan(l);if result is null then raise exception 'This item or loan is unavailable.';end if;
  if coalesce((c->>'settlement')::boolean,false) then
   assert result->>'visibility'='settlement' and result->'counterparty'='null'::jsonb and result->'terms'='null'::jsonb and result->>'acceptedCondition'='','Settlement leaked former access';
  elsif c->>'seedState'='reserved' then assert result->>'acceptedCondition'='Owner condition','Accepted terms missing';end if;
  if coalesce((c->>'eraseOwner')::boolean,false) then assert result->>'state'='out' and result->>'itemTitle'='Item no longer listed','Erasure fabricated return or retained identity';end if;
 when 'lendingRequest' then
  result:=pg_temp.lending_result(public.request_lending_loan(request,i,jsonb_build_object('dueOn',coalesce(c->>'dueOn',(today+coalesce((c->>'dueDays')::integer,7))::text),'expectedItemRevision',1)));
  assert result->>'state'='requested' and (public.lending_item(i)->>'available')::boolean,'Request incorrectly reserved the item';
 when 'lendingAction' then
  result:=public.lending_loan(l);rev:=coalesce((c->>'expectedRevision')::integer,(result->>'revision')::integer,1);op:=c->>'loanAction';
  body:=case when coalesce(c->>'note','')<>'' then jsonb_build_object('conditionNote',c->>'note') else '{}'::jsonb end;
  first_result:=pg_temp.lending_result(public.act_on_lending_loan(request,l,rev,op,body));
  if op='claim_return' then assert first_result->>'state'='return_claimed' and not(public.lending_item(i)->>'available')::boolean,'Return claim freed item';end if;
  if op='confirm_return' then assert first_result->>'state'='returned' and public.lending_item(i)->>'state'='paused','Confirmed return did not pause item';end if;
  if coalesce((c->>'retry')::boolean,false) then
   if coalesce((c->>'changedPayload')::boolean,false) then body:=jsonb_build_object('conditionNote','Changed');end if;
   replay:=pg_temp.lending_result(public.act_on_lending_loan(request,l,rev,op,body));assert replay=first_result,'Exact retry changed receipt';
   if op='remove_my_history' then assert replay='{"removed":true}'::jsonb and public.lending_loan(l) is null,'Erased history resurrected';
   else assert public.lending_loan(l)->>'revision'=first_result->>'revision','Exact retry changed state twice';end if;
  end if;
 else raise exception 'Unknown lending parity action';
 end case;
end $$;
grant execute on function pg_temp.lending_case(jsonb,uuid,date) to authenticated;
`;
