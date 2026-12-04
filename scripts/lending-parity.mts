// Test-only setup and assertions through public lending RPCs under the current caller.
import type {LendingParityCase} from '../src/data/lendingParity.testkit';
type Ports={id:(kind:string,key:string)=>string;q:(value:unknown)=>string;today:string};
export function lendingCaseSetup(c:LendingParityCase,{id,q,today}:Ports):string[]{
 if(String(c.action).startsWith('lendingDate'))return lendingDateCaseSetup(c,{id,q,today});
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

function lendingDateCaseSetup(c:LendingParityCase,{id,q,today}:Ports):string[]{
 const owner=id('m','spanner'),borrower=id('m','gravel'),other=id('m','torque');
 const request=(key:string)=>id('ld',key);
 const setting=(key:string)=>`current_setting('parity.lending_date_${key}')::uuid`;
 const save=(key:string,value:string)=>`select set_config('parity.lending_date_${key}',${value},true);`;
 const who=(member:string)=>`select pg_temp.lending_date_actor(${member});`;
 const day=`${q(today)}::date`;
 const item=setting('item'),loan=setting('loan'),old=setting('old');
 const rows=[
  'set local plpgsql.check_asserts = on;',
  'set local client_min_messages = notice;',
  `delete from public.member_blocks where blocker_id in(${owner},${borrower},${other}) and blocked_id in(${owner},${borrower},${other});`,
  `select set_config('parity.lending_date_owner',${owner}::text,true);`,
  `select set_config('parity.lending_date_borrower',${borrower}::text,true);`,
  `select set_config('parity.lending_date_other',${other}::text,true);`,
  "select set_config('parity.lending_date_loan','',true);",
  'set local role authenticated;',
 ];
 const chapter=c.audience==='club'?"null":"(select id from public.chapters where slug='west')";
 const create=(key:string,title:string,audience=chapter)=>save(key,
  `pg_temp.lending_result(public.create_lending_item(${request(key)},jsonb_build_object(
   'category','tools','title',${q(title)},'description','One wrench and case.','area','Sunshine',
   'audienceChapterId',${audience},'state','listed')))->>'itemId'`);
 const dateRequest=(target:string,key:string)=>save(key,
  `pg_temp.lending_result(public.request_lending_dates(${request(key)},${target},
   pg_temp.lending_date_body(${day}+2,${day}+4,1,${day})))->>'reservationId'`);
 const age=Number(c.age??0);
 const ordinaryDue=typeof c.ordinaryDue==='number'?c.ordinaryDue:null;
 const ordinaryShift=Math.max(age,-(ordinaryDue??0));
 const action=(as:string,op:string,revision:number,target:string,input="'{}'::jsonb",dated=false)=>{
  rows.push(who(as),`select pg_temp.lending_result(public.${dated?'act_on_lending_dates':'act_on_lending_loan'}(
   ${request(op)},${target},${revision},${q(op)},${input}));`);
 };
 rows.push(who(owner),create('item','Torque wrench'));
 if(ordinaryDue!==null){
  rows.push(who(other),save('old',`pg_temp.lending_result(public.request_lending_loan(${request('ordinary')},${item},
   jsonb_build_object('dueOn',(${day}+${ordinaryDue+ordinaryShift})::text,'expectedItemRevision',1)))->>'loanId'`));
  action(owner,'accept',1,old);
  action(other,'acknowledge',2,old);
  action(owner,'handover',3,old);
 }
 if(c.dated){
  rows.push(who(borrower),dateRequest(item,'loan'));
  if(c.dated==='held'||c.dated==='agreed'){
   action(owner,'accept_dates',1,loan,`jsonb_build_object('expectedDay',${day},'conditionNote','Owner condition')`,true);
  }
  if(c.dated==='agreed')action(borrower,'agree_dates',2,loan,`jsonb_build_object('expectedDay',${day})`,true);
 }
 if(c.page){
  rows.push(who(owner),create('middle_item','Drill'),create('new_item','Socket'));
  if(c.action==='lendingDateSearch'){
   rows.push(who(borrower),create('self_item','Own gear'),
    who(id('m','crank')),create('north_item','Other chapter',"(select id from public.chapters where slug='north')"));
  }else{
   rows.push(create('excluded_item','Withdrawn gear'),who(borrower),dateRequest(setting('middle_item'),'middle_loan'),
    dateRequest(setting('new_item'),'new_loan'),dateRequest(setting('excluded_item'),'excluded_loan'));
   action(borrower,'withdraw_dates',1,setting('excluded_loan'),"'{}'::jsonb",true);
  }
 }
 // Only synthetic row chronology changes. The public RPCs, clock and receipts remain real.
 rows.push('reset role;');
 if(age){
  const interval=`interval '${age} days'`;
  rows.push(`update public.lending_loans set pickup_on=pickup_on-${age},due_on=due_on-${age},
   created_at=created_at-${interval},updated_at=updated_at-${interval},
   accepted_at=accepted_at-${interval},acknowledged_at=acknowledged_at-${interval} where id=${loan};`);
 }
 if(ordinaryDue!==null && ordinaryShift){
  const interval=`interval '${ordinaryShift} days'`;
  rows.push(`update public.lending_loans set due_on=due_on-${ordinaryShift},
   created_at=created_at-${interval},updated_at=updated_at-${interval},
   accepted_at=accepted_at-${interval},acknowledged_at=acknowledged_at-${interval},
   handed_over_at=handed_over_at-${interval} where id=${old};`);
 }
 if(c.page){
  const search=c.action==='lendingDateSearch';
  const table=search?'lending_items':'lending_loans';
  const oldest=search?item:loan;
  const middle=setting(search?'middle_item':'middle_loan'),newest=setting(search?'new_item':'new_loan');
  rows.push(`update public.${table} set created_at=now()-interval '2 days' where id=${oldest};`,
   `update public.${table} set created_at=now()-interval '1 day' where id in(${middle},${newest});`);
 }
 if(c.eraseOwner)rows.push(`delete from auth.users where id=${owner};`);
 if(c.receipt || c.block || c.reported){
  rows.push('set local role authenticated;');
  if(c.receipt){
   action(owner,'confirm_return',4,old);
   rows.push(`select pg_temp.lending_date_check(public.lending_item(${item})->>'state'='paused','Receipt did not pause item');`);
  }
  if(c.block)rows.push(who(c.block==='owner'?owner:borrower),
   `select public.set_block(${c.block==='owner'?borrower:owner},true);`);
  if(c.reported)rows.push(who(id('m',c.as!)),`select public.report_content('lending_item',${item},'Catalogue issue');`);
  rows.push('reset role;');
 }
 return rows;
}

export const lendingParityFunctions=String.raw`
create function pg_temp.lending_result(r jsonb) returns jsonb language plpgsql as $$ begin
 if r ? 'refused' then raise exception '%',r->>'refused';end if;return r;
end $$;
grant execute on function pg_temp.lending_result(jsonb) to authenticated;
create function pg_temp.lending_case(c jsonb,request uuid,today date) returns void language plpgsql as $$
declare i uuid;l uuid;refusal text;
 result jsonb;first_result jsonb;replay jsonb;body jsonb;rev integer;op text;
begin
 if c->>'action' like 'lendingDate%' then
  if c->>'action' in ('lendingDateRequest','lendingDateAction') then
   begin
    refusal:=pg_temp.lending_date_case(c,request,today);
   exception when others then
    raise exception 'Dated mutation parity received an unexpected exception [%]: %',sqlstate,sqlerrm;
   end;
   -- The shared runner compares exception text after all raw reply checks finish.
   if refusal is not null then raise exception '%',refusal;end if;
  else
   perform pg_temp.lending_date_case(c,request,today);
  end if;
  return;
 end if;
 i:=current_setting('parity.lending_item')::uuid;
 l:=nullif(current_setting('parity.lending_loan'),'')::uuid;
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

create function pg_temp.lending_date_actor(member_id uuid) returns void language plpgsql as $$
begin
 assert current_user='authenticated','Dated parity must call public RPCs as authenticated';
 perform set_config('request.jwt.claim.sub',member_id::text,true);
end $$;
create function pg_temp.lending_date_check(ok boolean,problem text) returns void language plpgsql as $$
begin
 assert ok,problem;
end $$;
create function pg_temp.lending_date_body(p date,d date,r integer,today date) returns jsonb language sql as $$
 select jsonb_build_object('pickupOn',p,'dueOn',d,'expectedItemRevision',r,'expectedDay',today)
$$;
create function pg_temp.lending_date_legacy_hidden(i uuid,l uuid) returns void language plpgsql as $$
begin
 assert public.lending_loan(l) is null,'Dated reservation leaked through ordinary detail';
 assert not exists(select from jsonb_array_elements(public.my_loans_page(null,i)->'items') as old_row
  where old_row->>'id'=l::text),'Dated reservation leaked through ordinary page';
end $$;
create function pg_temp.lending_date_assert_refusal(c jsonb,raw_result jsonb) returns void language plpgsql as $$
declare expected jsonb:=jsonb_build_object('refused',c->>'refusal');
begin
 if c->>'tag'='final' then expected:=expected||'{"final":true}';end if;
 raise notice 'DATED PARITY % raw reply %',c->>'name',raw_result;
 assert raw_result=expected,format('Unexpected raw refusal reply. Expected %s, received %s',expected,raw_result);
end $$;
create function pg_temp.lending_date_page_envelope(page jsonb,expects_cursor boolean default false) returns void language plpgsql as $$
declare keys text[]:=array['items','nextCursor'];
begin
 assert jsonb_typeof(page)='object' and page ?& keys and page-keys='{}' and jsonb_typeof(page->'items')='array',
  'Unexpected dated page envelope';
 if expects_cursor then
  assert jsonb_typeof(page->'nextCursor')='string' and page->>'nextCursor'<>'','Missing dated page continuation';
 else
  assert page->'nextCursor'='null','Unexpected cursor on a terminal dated page';
 end if;
end $$;
create function pg_temp.lending_date_page_check(first_page jsonb,next_page jsonb,oldest uuid,a uuid,b uuid) returns void language plpgsql as $$
declare last_row jsonb:=first_page->'items'->1;
begin
 assert jsonb_array_length(first_page->'items')=2;
 assert first_page->'items'->0->>'id'=greatest(a,b)::text and last_row->>'id'=least(a,b)::text,
  'First page did not order equal timestamps by descending ID';
 assert first_page->'items'->0->'createdAt'=last_row->'createdAt','Page fixture lost its timestamp tie';
 assert (first_page->>'nextCursor')::jsonb=jsonb_build_object('id',last_row->'id','createdAt',last_row->'createdAt'),
  'Cursor did not name the last displayed row';
 assert jsonb_array_length(next_page->'items')=1 and next_page->'items'->0->>'id'=oldest::text,
  'Page continuation skipped or leaked a row';
end $$;

create function pg_temp.lending_date_case(c jsonb,request uuid,today date) returns text language plpgsql as $$
declare
 i uuid:=current_setting('parity.lending_date_item')::uuid;
 l uuid:=nullif(current_setting('parity.lending_date_loan'),'')::uuid;
 actor uuid:=auth.uid();owner uuid:=current_setting('parity.lending_date_owner')::uuid;
 borrower uuid:=current_setting('parity.lending_date_borrower')::uuid;
 other_member uuid:=current_setting('parity.lending_date_other')::uuid;
 age integer:=coalesce((c->>'age')::integer,0);
 pickup date:=today+coalesce((c->'window'->>0)::integer,2);
 due date:=today+coalesce((c->'window'->>1)::integer,4);
 allowed boolean:=(c->>'allowed')::boolean;
 retry boolean:=coalesce((c->>'retry')::boolean,false);
 paged boolean:=coalesce((c->>'page')::boolean,false);
 receipt boolean:=coalesce((c->>'receipt')::boolean,false);
 r jsonb;body jsonb;before_record jsonb;after_record jsonb;replay jsonb;
 first_page jsonb;next_page jsonb;each_row jsonb;ordinary jsonb;
 op text;rev integer;scope text;role_name text;fresh_key uuid;
 card_keys text[]:=array['id','title','category','area','revision','createdAt'];
begin
 assert current_user='authenticated','Dated parity must call public RPCs as authenticated';
 case c->>'action'
 when 'lendingDateSearch' then
  first_page:=public.lending_date_items_page(pickup::text,due::text,case when not paged then i end,null,case when paged then 2 end);
  perform pg_temp.lending_date_page_envelope(first_page,paged);
  if paged then
   next_page:=public.lending_date_items_page(pickup::text,due::text,null,first_page->>'nextCursor',2);
   perform pg_temp.lending_date_page_envelope(next_page);
   perform pg_temp.lending_date_page_check(first_page,next_page,i,
    current_setting('parity.lending_date_middle_item')::uuid,current_setting('parity.lending_date_new_item')::uuid);
  end if;
  assert jsonb_array_length((first_page->'items')||coalesce(next_page->'items','[]'))=(c->>'rows')::integer;
  for each_row in select jsonb_array_elements((first_page->'items')||coalesce(next_page->'items','[]')) loop
   assert each_row ?& card_keys and each_row-card_keys='{}','Search disclosed fields outside the public card';
   assert paged or each_row->>'id'=i::text,'Exact search matched another item';
  end loop;
 when 'lendingDateRequest' then
  body:=pg_temp.lending_date_body(pickup,due,case when receipt then 2 else 1 end,today);
  r:=public.request_lending_dates(request,i,body);
  if not allowed then
   perform pg_temp.lending_date_assert_refusal(c,r);
   if retry and c->>'tag'='final' then
    replay:=public.request_lending_dates(request,i,body);
    raise notice 'DATED PARITY exact refused retry raw reply %',replay;
    assert replay='{"removed":true}';
    assert public.request_lending_dates(request,i,pg_temp.lending_date_body(today+2,today+4,1,today))='{"removed":true}';
   end if;
   if retry and c->>'tag'='unfenced' then
    if c->>'block'='owner' then
     perform pg_temp.lending_date_actor(owner);
     perform public.set_block(borrower,false);
    end if;
    if receipt then
     perform pg_temp.lending_date_actor(owner);
     assert pg_temp.lending_result(public.set_lending_item_state(md5('lending-date-relist')::uuid,i,2,'{"state":"listed"}'))->>'state'='listed';
    end if;
    perform pg_temp.lending_date_actor(actor);
    replay:=public.request_lending_dates(request,i,pg_temp.lending_date_body(today+2,today+4,case when receipt then 3 else 1 end,today));
    assert replay->>'state'='date_requested' and replay->>'revision'='1','Unfenced key could not submit corrected request';
   end if;
   return r->>'refused';
  end if;
  l:=(r->>'reservationId')::uuid;
  assert l is not null and r=jsonb_build_object('reservationId',l,'itemId',i,'revision',1,'state','date_requested');
  if retry then assert public.request_lending_dates(request,i,body)=r,'Exact request replay changed its receipt';end if;
  after_record:=public.lending_reservation(l);
  assert after_record->>'kind'='reservation' and after_record->>'pickupOn'=pickup::text and after_record->>'dueOn'=due::text;
  perform pg_temp.lending_date_legacy_hidden(i,l);
  perform pg_temp.lending_date_actor(other_member);
  first_page:=public.my_lending_reservations_page('current');
  perform pg_temp.lending_date_page_envelope(first_page);
  assert public.lending_reservation(l) is null and first_page->'items'='[]';
 when 'lendingDateAction' then
  op:=c->>'dateAction';
  if op='legacy_request' then
   assert (public.lending_item(i)->>'available')::boolean,'Future hold hid gear from the immediate catalogue today';
   r:=public.request_lending_loan(request,i,jsonb_build_object('dueOn',due,'expectedItemRevision',1));
   perform pg_temp.lending_date_assert_refusal(c,r);
   return r->>'refused';
  end if;
  before_record:=public.lending_reservation(l);
  assert before_record->>'kind'='reservation';
  rev:=(before_record->>'revision')::integer;
  body:=jsonb_build_object('expectedDay',today);
  if op='accept_dates' then body:=body||'{"conditionNote":"Owner condition"}';end if;
  r:=public.act_on_lending_dates(request,l,rev,op,body);
  if not allowed then
   perform pg_temp.lending_date_assert_refusal(c,r);
   if retry then
    replay:=public.act_on_lending_dates(request,l,rev,op,body);
    raise notice 'DATED PARITY exact refused retry raw reply %',replay;
    assert replay='{"removed":true}';
   end if;
   assert public.lending_reservation(l)=before_record,'Refusal changed the reservation';
   return r->>'refused';
  end if;
  assert r=jsonb_build_object('reservationId',l,'itemId',i,'revision',rev+1,'state',c->>'state');
  if retry then
   assert public.act_on_lending_dates(request,l,rev,op,body)=r,'Exact action replay changed its receipt';
  end if;
  if coalesce((c->>'rollover')::boolean,false) then
   -- On SQL the real clock stays fixed during this test. The new key carries yesterday,
   -- while the exact replay above retains the original successful payload and revision.
   fresh_key:=md5('lending-date-unseen')::uuid;
   body:=body||jsonb_build_object('expectedDay',today-1);
   replay:=public.act_on_lending_dates(fresh_key,l,rev,op,body);
   raise notice 'DATED PARITY stale first submission raw reply %',replay;
   assert replay='{"refused":"The Melbourne date changed. Refresh and review this action.","final":true}';
   assert public.act_on_lending_dates(fresh_key,l,rev,op,body)='{"removed":true}';
  end if;
  after_record:=public.lending_reservation(l);
  if c->>'state'='out' then
   assert after_record=jsonb_build_object('kind','loan','loanId',l,'pickupOn',today-age+2,'dueOn',today-age+4);
   ordinary:=public.lending_loan(l);
   assert ordinary->>'state'='out' and ordinary->>'revision'=(rev+1)::text and not ordinary ? 'pickupOn'
    and ordinary->>'acceptedCondition'='Owner condition' and ordinary->'acknowledgedAt'=before_record->'acknowledgedAt';
   assert exists(select from jsonb_array_elements(public.my_loans_page('current',i)->'items') as old_row where old_row->>'id'=l::text);
   first_page:=public.my_lending_reservations_page('current');
   perform pg_temp.lending_date_page_envelope(first_page);
   assert not exists(select from jsonb_array_elements(first_page->'items') as date_row where date_row->>'id'=l::text);
  else
   assert after_record->>'kind'='reservation' and after_record->>'state'=c->>'state'
    and after_record->>'revision'=(rev+1)::text and after_record->>'acceptedCondition'='Owner condition';
   if op='agree_dates' then assert after_record->'acknowledgedAt'<>'null';end if;
   perform pg_temp.lending_date_legacy_hidden(i,l);
  end if;
 when 'lendingDateRead' then
  if paged then
   first_page:=public.my_lending_reservations_page('current',null,2);
   perform pg_temp.lending_date_page_envelope(first_page,true);
   next_page:=public.my_lending_reservations_page('current',first_page->>'nextCursor',2);
   perform pg_temp.lending_date_page_envelope(next_page);
   perform pg_temp.lending_date_page_check(first_page,next_page,l,
    current_setting('parity.lending_date_middle_loan')::uuid,current_setting('parity.lending_date_new_loan')::uuid);
   assert jsonb_array_length((first_page->'items')||(next_page->'items'))=(c->>'rows')::integer;
   for each_row in select jsonb_array_elements((first_page->'items')||(next_page->'items')) loop
    assert each_row->>'kind'='reservation' and each_row->>'role'='owner';
   end loop;
   return null;
  end if;
  after_record:=public.lending_reservation(l);
  if coalesce((c->>'missing')::boolean,false) then
   first_page:=public.my_lending_reservations_page('current');
   perform pg_temp.lending_date_page_envelope(first_page);
   assert after_record is null and first_page->'items'='[]';
  else
   role_name:=case when actor=owner then 'owner' else 'borrower' end;
   assert after_record->>'kind'='reservation' and after_record->>'role'=role_name
    and after_record->>'visibility'=c->>'visibility' and after_record->>'timing'=c->>'timing'
    and after_record->'actions'=c->'actions' and after_record->>'pickupOn'=(today-age+2)::text
    and after_record->>'dueOn'=(today-age+4)::text;
   scope:=case when coalesce((c->>'eraseOwner')::boolean,false) then 'history' else 'current' end;
   first_page:=public.my_lending_reservations_page(scope);
   perform pg_temp.lending_date_page_envelope(first_page);
   assert first_page->'items'=jsonb_build_array(after_record);
   perform pg_temp.lending_date_legacy_hidden(i,l);
   if c->>'visibility'='settlement' then
    assert after_record->'terms'='null' and after_record->'counterparty'='null'
     and after_record->>'acceptedCondition'='' and after_record->>'itemTitle'='Item no longer listed';
   else
    assert after_record->'terms'->>'title'='Torque wrench' and after_record->>'acceptedCondition'='Owner condition'
     and after_record->'counterparty'->>'id'=(case when actor=owner then borrower else owner end)::text;
   end if;
   if scope='history' then
    assert after_record->>'state'='cancelled' and after_record->>'endedReason'='Account no longer available';
   end if;
  end if;
 else raise exception 'Unknown dated lending parity action: %',c->>'action';
 end case;
 return null;
end $$;
grant execute on function pg_temp.lending_date_actor(uuid),pg_temp.lending_date_check(boolean,text),
 pg_temp.lending_date_body(date,date,integer,date),pg_temp.lending_date_legacy_hidden(uuid,uuid),
 pg_temp.lending_date_assert_refusal(jsonb,jsonb),pg_temp.lending_date_page_envelope(jsonb,boolean),
 pg_temp.lending_date_page_check(jsonb,jsonb,uuid,uuid,uuid),
 pg_temp.lending_date_case(jsonb,uuid,date) to authenticated;
`;
