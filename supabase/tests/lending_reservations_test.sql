\set ON_ERROR_STOP 1
begin;
create function pg_temp.ll_id(k text) returns uuid language sql immutable as $$ select md5('dated-lending:'||k)::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.ll_id(k),'dated-lending-'||k||'@example.invalid',now()
from unnest(array['owner','borrower','other','board','north','family','pending','erased_owner','erased_borrower']) k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.ll_id(k),(select id from public.chapters where slug=case when k in ('north','board') then 'north' else 'west' end),
 'Synthetic '||k,case when k='family' then 'family' else 'full' end::public.member_status,
 case when k='pending' then 'pending' else 'approved' end::public.approval_state,current_date
from unnest(array['owner','borrower','other','board','north','family','pending','erased_owner','erased_borrower']) k;
insert into public.positions(member_id,chapter_id,role,started_on) values(pg_temp.ll_id('board'),(select id from public.chapters where slug='north'),'president',current_date);
create function pg_temp.ll_as(who text,stmt text) returns jsonb language plpgsql as $$ declare r jsonb;begin
 perform set_config('request.jwt.claim.sub',pg_temp.ll_id(who)::text,true);set local role authenticated;
 execute stmt into r;reset role;perform set_config('request.jwt.claim.sub','',true);return r;end $$;
create function pg_temp.ll_try(who text,stmt text) returns text language plpgsql as $$ declare r jsonb;begin r:=pg_temp.ll_as(who,stmt);return coalesce(r->>'refused','ok');exception when others then return sqlerrm;end $$;
create function pg_temp.ll_input() returns jsonb language sql as $$ select jsonb_build_object('category','tools','title','Torque wrench','description','One wrench and case.','area','Sunshine','audienceChapterId',(select id from public.chapters where slug='west'),'state','listed') $$;
create function pg_temp.ll_new(k text,who text default 'owner') returns uuid language plpgsql as $$ begin
 return (pg_temp.ll_as(who,format('select public.create_lending_item(%L,%L)',pg_temp.ll_id(k),pg_temp.ll_input()))->>'itemId')::uuid;end $$;
create function pg_temp.ll_request(item uuid,who text default 'borrower',k text default null) returns uuid language plpgsql as $$ begin
 return (pg_temp.ll_as(who,format('select public.request_lending_loan(%L,%L,%L)',coalesce(pg_temp.ll_id(k),gen_random_uuid()),item,
 jsonb_build_object('dueOn',(private.club_date()+7)::text,'expectedItemRevision',1)))->>'loanId')::uuid;end $$;
create function pg_temp.ll_action(who text,loan uuid,rev integer,action text,body jsonb default '{}',key uuid default gen_random_uuid()) returns jsonb language plpgsql as $$ begin
 return pg_temp.ll_as(who,format('select public.act_on_lending_loan(%L,%L,%s,%L,%L)',key,loan,rev,action,body));end $$;

\if :{?upgrade_migration}
-- In a dedicated predecessor clone, commit real old receipts before applying the migration.
create temp table previous_lending_baseline as select
 pg_temp.ll_new('upgrade-create') item, null::uuid loan, null::jsonb loan_view, null::jsonb receipts, null::jsonb indexes, null::jsonb acl;
update previous_lending_baseline set loan=pg_temp.ll_request(item,'borrower','upgrade-request');
do $$ declare b previous_lending_baseline;begin select * into b from previous_lending_baseline;
 assert pg_temp.ll_action('owner',b.loan,1,'accept','{"conditionNote":"Legacy"}',pg_temp.ll_id('upgrade-action'))->>'state'='reserved';
end $$;
update previous_lending_baseline set loan_view=pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',loan)),
 receipts=(select jsonb_agg(to_jsonb(r) order by r.request_id) from private.lending_receipts r where r.item_id=previous_lending_baseline.item),
 indexes=(select jsonb_object_agg(indexname,indexdef) from pg_indexes where tablename='lending_loans'),
 acl=(select jsonb_object_agg(relname,jsonb_build_array(relrowsecurity,relacl)) from pg_class where relname in('lending_items','lending_loans','lending_receipts'));
commit;
\i :upgrade_migration
begin;
do $$ declare b previous_lending_baseline;r jsonb; begin select * into b from previous_lending_baseline;
 assert pg_temp.ll_new('upgrade-create')=b.item and pg_temp.ll_request(b.item,'borrower','upgrade-request')=b.loan;
 r:=pg_temp.ll_action('owner',b.loan,1,'accept','{"conditionNote":"Legacy"}',pg_temp.ll_id('upgrade-action'));
 assert r=jsonb_build_object('loanId',b.loan,'itemId',b.item,'revision',2,'state','reserved');
 assert (select pickup_on is null from public.lending_loans where id=b.loan);
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',b.loan))=b.loan_view;
 assert b.receipts=(select jsonb_agg(to_jsonb(j) order by j.request_id) from private.lending_receipts j where j.item_id=b.item);
 assert (select jsonb_object_agg(indexname,indexdef) from pg_indexes where tablename='lending_loans') @> b.indexes;
 assert b.acl=(select jsonb_object_agg(relname,jsonb_build_array(relrowsecurity,relacl)) from pg_class where relname in('lending_items','lending_loans','lending_receipts'));
end $$;
\echo PASS in-place legacy committed create/request/accept replay, fingerprints, JSON, ACL/RLS and indexes
\endif
do $$ begin
 assert to_regprocedure('public.request_lending_dates(uuid,uuid,jsonb)') is not null,
   'Dated requests need their dedicated authenticated public RPC';
end $$;
create function pg_temp.dr_request(i uuid,p date,d date,who text default 'borrower',k uuid default gen_random_uuid(),rev int default 1,day date default private.club_date())
returns jsonb language sql as $$select pg_temp.ll_as(who,format('select public.request_lending_dates(%L,%L,%L)',k,i,
 jsonb_build_object('pickupOn',p,'dueOn',d,'expectedDay',day,'expectedItemRevision',rev)))$$;
create function pg_temp.dr_action(who text,l uuid,rev int,op text,body jsonb default null,k uuid default gen_random_uuid())
returns jsonb language sql as $$select pg_temp.ll_as(who,format('select public.act_on_lending_dates(%L,%L,%s,%L,%L)',k,l,rev,op,
 coalesce(body,case when op in('accept_dates','agree_dates','handover_dates') then jsonb_build_object('expectedDay',private.club_date()) else '{}'::jsonb end)))$$;
create function pg_temp.dr_get(who text,l uuid) returns jsonb language sql as $$select pg_temp.ll_as(who,format('select public.lending_reservation(%L)',l))$$;
create function pg_temp.dr_search(who text,p date,d date,i uuid default null,c text default null,n integer default 30)
returns jsonb language sql as $$select pg_temp.ll_as(who,format('select public.lending_date_items_page(%L,%L,%L,%L,%L)',p,d,i,c,n))$$;
create function pg_temp.dr_page(who text,scope text,c text default null,n int default 30)
returns jsonb language sql as $$select pg_temp.ll_as(who,format('select public.my_lending_reservations_page(%L,%L,%L)',scope,c,n))$$;

\echo Dated public lifecycle, exact receipts, legacy boundaries and physical custody
do $$ declare i uuid:=pg_temp.ll_new('dates'); k uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); l uuid; d date:=private.club_date();
 r jsonb; v jsonb; t jsonb; old_keys text[];prior uuid;before_agreement timestamptz;begin
 r:=pg_temp.dr_request(i,d+2,d+5,'borrower',k); l:=(r->>'reservationId')::uuid;
 assert r=jsonb_build_object('reservationId',l,'itemId',i,'revision',1,'state','date_requested');
 assert pg_temp.dr_get('other',l) is null and pg_temp.dr_get('board',l) is null;
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l)) is null;
 assert pg_temp.ll_action('borrower',l,99,'withdraw')='{"refused":"This item or loan is unavailable."}';
 assert pg_temp.ll_try('borrower',format('select public.request_lending_dates(%L,%L,''{}'')',k,i))='This request key was used for a different action.';
 assert pg_temp.dr_request(i,d+6,d+7)->'final'='true';
 assert jsonb_array_length(pg_temp.dr_search('borrower',d+2,d+3,i)->'items')=1;
 r:=pg_temp.dr_action('owner',l,1,'accept_dates',jsonb_build_object('conditionNote','Original condition','expectedDay',d),a);
 assert r->>'state'='date_held';assert pg_temp.dr_action('borrower',l,2,'agree_dates')->>'revision'='3';
 assert pg_temp.dr_action('owner',l,3,'handover_dates')->'final'='true';
 assert jsonb_array_length(pg_temp.dr_search('other',d+5,d+6,i)->'items')=0;
 assert jsonb_array_length(pg_temp.dr_search('other',d+6,d+6,i)->'items')=1;
 assert pg_temp.ll_as('other',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',d+2,'expectedItemRevision',1)))->>'refused'='This item has a collection reserved within those dates.';
 assert pg_temp.ll_as('owner',format('select public.update_lending_item(%L,%L,1,%L)',gen_random_uuid(),i,pg_temp.ll_input()))
   ='{"refused":"Close the planned collection before changing the item’s details."}', 'Date-only hold must name the planned collection';
 prior:=pg_temp.ll_request(i,'other');assert prior is null;
 -- Simulate the passage of days on a disposable row: the API never accepts a backdated request.
 update public.lending_loans set pickup_on=d-1 where id=l;
 select terms,acknowledged_at into t,before_agreement from public.lending_loans where id=l;
 assert pg_temp.dr_get('owner',l)->>'timing'='after_planned_pickup';
 assert pg_temp.dr_action('owner',l,3,'handover_dates',jsonb_build_object('expectedDay',d-1))->'final'='true';
 assert pg_temp.dr_get('owner',l)->>'state'='date_held';
 assert pg_temp.dr_action('owner',l,3,'handover_dates')->>'state'='out';
 assert pg_temp.ll_as('owner',format('select public.update_lending_item(%L,%L,1,%L)',gen_random_uuid(),i,pg_temp.ll_input()))
   ='{"refused":"Settle the current loan before changing the item’s description."}', 'Physical custody must name the current loan';
 assert exists(select from public.lending_loans where id=l and state='out' and pickup_on=d-1 and due_on=d+5 and terms=t and accepted_condition='Original condition'
   and acknowledged_at=before_agreement and handed_over_at=updated_at and private.club_date(handed_over_at)=d);
 assert pg_temp.dr_get('borrower',l)=jsonb_build_object('kind','loan','loanId',l,'pickupOn',d-1,'dueOn',d+5);
 assert pg_temp.dr_get('other',l) is null and pg_temp.ll_as('other',format('select public.lending_loan(%L)',l)) is null;
 assert pg_temp.dr_request(i,d+2,d+5,'borrower',k)->>'state'='date_requested';
 assert pg_temp.dr_action('owner',l,1,'accept_dates',jsonb_build_object('conditionNote','Original condition','expectedDay',d),a)=r;
 assert pg_temp.dr_action('owner',l,4,'cancel_dates')='{"refused":"This item or loan is unavailable."}';
 v:=pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l));
 old_keys:=array['id','itemId','revision','state','dueOn','role','visibility','itemTitle','counterparty','terms','acceptedCondition','returnCondition',
 'receiptCondition','acknowledgedAt','handedOverAt','returnClaimedAt','returnedAt','endedAt','endedReason','createdAt','updatedAt','timing','actions'];
 assert v->>'state'='out' and v ?& old_keys and (select count(*) from jsonb_object_keys(v))=cardinality(old_keys);
 assert pg_temp.ll_action('borrower',l,4,'claim_return')->>'state'='return_claimed';
 assert pg_temp.ll_action('owner',l,5,'confirm_return')->>'state'='returned';
 assert pg_temp.ll_action('borrower',l,6,'remove_my_history')='{"removed":true}' and pg_temp.dr_get('borrower',l) is null;
 assert pg_temp.ll_action('owner',l,7,'remove_my_history')='{"removed":true}';
 assert pg_temp.dr_request(i,d+2,d+5,'borrower',k)='{"removed":true}';
 assert pg_temp.dr_action('owner',l,1,'accept_dates','{}',a)='{"removed":true}';
end $$;

\echo Collection boundaries, late approval/agreement, role and source before fencing
do $$ declare d date:=private.club_date(); i uuid;l uuid;r jsonb;k uuid; shift int;begin
 foreach shift in array array[0,1,2,3] loop
  i:=pg_temp.ll_new('boundary-'||shift);
  l:=(pg_temp.dr_request(i,d+1,d+3)->>'reservationId')::uuid;
  -- Model an old pending request on the first, middle, last and first expired day.
  update public.lending_loans set pickup_on=d-shift,due_on=d+2-shift where id=l;
  r:=pg_temp.dr_action('owner',l,1,'accept_dates');
  if shift=3 then assert r='{"final":true,"refused":"The collection window has ended. Close this arrangement to request new dates."}';continue;end if;
  assert r->>'state'='date_held' and pg_temp.dr_action('borrower',l,2,'agree_dates')->>'revision'='3';
  assert pg_temp.dr_action('owner',l,3,'handover_dates')->>'state'='out';
  assert exists(select from public.lending_loans where id=l and pickup_on=d-shift and due_on=d+2-shift and private.club_date(accepted_at)=d
    and private.club_date(acknowledged_at)=d and private.club_date(handed_over_at)=d);
 end loop;
 i:=pg_temp.ll_new('access');l:=(pg_temp.dr_request(i,d+2,d+6)->>'reservationId')::uuid;k:=gen_random_uuid();
 foreach shift in array array[0,1] loop
  insert into public.member_blocks values(pg_temp.ll_id(case when shift=0 then 'owner' else 'borrower' end),
    pg_temp.ll_id(case when shift=1 then 'owner' else 'borrower' end),now());
  assert pg_temp.dr_action('owner',l,95,'accept_dates',jsonb_build_object('expectedDay',d-1),k)='{"refused":"This item or loan is unavailable."}';
  assert pg_temp.dr_get('borrower',l)->>'visibility'='settlement' and pg_temp.dr_get('borrower',l)->'pickupBlocked'='false';
  delete from public.member_blocks where blocker_id in(pg_temp.ll_id('owner'),pg_temp.ll_id('borrower'));
 end loop;
 assert pg_temp.dr_action('board',l,99,'accept_dates',jsonb_build_object('expectedDay',d-1),k)='{"refused":"This item or loan is unavailable."}';
 assert pg_temp.dr_action('borrower',l,99,'accept_dates',jsonb_build_object('expectedDay',d-1),k)='{"refused":"This item or loan is unavailable."}';
 assert pg_temp.dr_action('owner',gen_random_uuid(),99,'accept_dates',jsonb_build_object('expectedDay',d-1),k)='{"refused":"This item or loan is unavailable."}';
 update public.members set chapter_id=(select id from public.chapters where slug='north') where id=pg_temp.ll_id('borrower');
 assert pg_temp.dr_get('owner',l)->>'visibility'='settlement' and pg_temp.dr_action('owner',l,99,'accept_dates',null,k)='{"refused":"This item or loan is unavailable."}';
 update public.members set chapter_id=(select id from public.chapters where slug='west') where id=pg_temp.ll_id('borrower');
 assert pg_temp.ll_try('family',format('select public.lending_reservation(%L)',l))='Only approved members can do that.';
 assert not exists(select from private.lending_receipts where request_id=k);
 assert pg_temp.dr_action('owner',l,1,'accept_dates',jsonb_build_object('conditionNote','Private original','expectedDay',d),k)->>'state'='date_held';
 assert pg_temp.dr_action('borrower',l,2,'agree_dates')->>'revision'='3';
 update public.lending_loans set pickup_on=d-3,due_on=d-1 where id=l;
 assert pg_temp.dr_get('borrower',l)->>'timing'='window_ended';
 assert pg_temp.dr_action('owner',l,3,'handover_dates')='{"final":true,"refused":"The collection window has ended. Close this arrangement to request new dates."}';
 assert pg_temp.dr_action('owner',l,3,'cancel_dates')->>'state'='cancelled';
 assert pg_temp.ll_action('owner',l,4,'remove_my_history')='{"refused":"This item or loan is unavailable."}';
 assert pg_temp.dr_action('owner',l,4,'remove_date_history')='{"removed":true}';
 assert pg_temp.dr_action('borrower',l,5,'remove_date_history')='{"removed":true}';
end $$;
\echo Missing and hidden dated targets have identical refusals and leave the key available
do $$ declare d date:=private.club_date();i uuid:=pg_temp.ll_new('hidden-payload');l uuid;missing uuid:=gen_random_uuid();
 k uuid:=gen_random_uuid();action_k uuid:=gen_random_uuid();body jsonb:='{"unexpected":true}';gone jsonb:='{"refused":"This item or loan is unavailable."}';r jsonb;begin
 l:=(pg_temp.dr_request(i,d+2,d+4)->>'reservationId')::uuid;
 assert pg_temp.ll_as('north',format('select public.request_lending_dates(%L,%L,%L)',k,missing,body))=gone;
 assert pg_temp.ll_as('north',format('select public.request_lending_dates(%L,%L,%L)',k,i,body))=gone,
   'An unreadable item has the same response as a missing item with identical malformed input';
 assert pg_temp.dr_action('north',missing,1,'accept_dates',body,action_k)=gone;
 assert pg_temp.dr_action('north',l,1,'accept_dates',body,action_k)=gone,
   'An unreadable reservation has the same response as a missing reservation with identical malformed input';
 assert not exists(select from private.lending_receipts where request_id in(k,action_k));
 update public.members set chapter_id=(select id from public.chapters where slug='west') where id=pg_temp.ll_id('north');
 r:=pg_temp.dr_request(i,d+6,d+7,'north',k);
 assert r->>'state'='date_requested';
 assert pg_temp.dr_action('north',(r->>'reservationId')::uuid,1,'withdraw_dates','{}',action_k)->>'state'='withdrawn';
 update public.members set chapter_id=(select id from public.chapters where slug='north') where id=pg_temp.ll_id('north');
end $$;
\echo Safe integral revisions, decimal JSON spelling and retry after malformed requests
do $$ declare d date:=private.club_date();i uuid:=pg_temp.ll_new('safe-revision');k uuid:=gen_random_uuid();
 body jsonb:=jsonb_build_object('pickupOn',d+1,'dueOn',d+2,'expectedDay',d);n jsonb;r jsonb;begin
 foreach n in array array['9007199254740992'::jsonb,'1.25'::jsonb,'0'::jsonb,'-1'::jsonb,'"1"'::jsonb,'null'::jsonb] loop
  r:=pg_temp.ll_as('borrower',format('select public.request_lending_dates(%L,%L,%L)',k,i,body||jsonb_build_object('expectedItemRevision',n)));
  assert r='{"refused":"Check this reservation action."}'::jsonb,'An invalid revision must be an unfenced input error';
  assert not exists(select from private.lending_receipts where actor_id=pg_temp.ll_id('borrower') and request_id=k);
 end loop;
 r:=pg_temp.ll_as('borrower',format('select public.request_lending_dates(%L,%L,%L)',k,i,body||'{"expectedItemRevision":1.0}'));
 assert r->>'state'='date_requested','The same unfenced key accepts the integer-valued JSON number 1.0';
 k:=gen_random_uuid();
 r:=pg_temp.ll_as('borrower',format('select public.request_lending_dates(%L,%L,%L)',k,i,body||'{"expectedItemRevision":9007199254740991}'));
 assert r='{"refused":"This record changed. Refresh it before trying again.","final":true}'::jsonb,'The greatest safe integer is a valid stale revision';
end $$;
\echo Reports, dismissal, moderation, account erasure and closure
do $$ declare d date:=private.club_date(); i uuid;l uuid;r uuid;v jsonb;who text;owner text;borrower text;k uuid;begin
 i:=pg_temp.ll_new('report-date');l:=(pg_temp.dr_request(i,d+1,d+3)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',l,1,'accept_dates',jsonb_build_object('expectedDay',d,'conditionNote','Secret original'))->>'state'='date_held';
 r:=(pg_temp.ll_as('borrower',format('select to_jsonb(public.report_content(''lending_item'',%L,''Catalogue issue''))',i))#>>'{}')::uuid;
 assert (select snapshot not like '%Secret original%' from public.content_reports where id=r);
 v:=pg_temp.dr_get('borrower',l);assert v->>'acceptedCondition'='' and v->'terms'='null' and v->'counterparty'='null' and v->>'itemTitle'='Item no longer listed';
 assert pg_temp.dr_action('borrower',l,99,'agree_dates')='{"refused":"This item or loan is unavailable."}';
 perform pg_temp.ll_as('board',format('select to_jsonb(public.resolve_content_report(%L,false))',r));
 assert pg_temp.dr_get('borrower',l)->'actions' ? 'agree_dates';
 r:=(pg_temp.ll_as('borrower',format('select to_jsonb(public.report_content(''lending_item'',%L,''Again''))',i))#>>'{}')::uuid;
 perform pg_temp.ll_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',r));
 assert pg_temp.dr_get('owner',l)->>'state'='cancelled' and pg_temp.dr_get('owner',l)->>'endedReason'='Item removed';
 foreach who in array array['erased_owner','erased_borrower'] loop
  owner:=case when who='erased_owner' then who else 'owner' end;borrower:=case when who='erased_borrower' then who else 'borrower' end;
  i:=pg_temp.ll_new('erase-'||who,owner);l:=(pg_temp.dr_request(i,d+2,d+3,borrower)->>'reservationId')::uuid;
  assert pg_temp.dr_action(owner,l,1,'accept_dates',jsonb_build_object('expectedDay',d,'conditionNote','Original'))->>'state'='date_held';
  k:=gen_random_uuid();
  if who=owner then assert pg_temp.dr_action(owner,l,2,'handover_dates',jsonb_build_object('expectedDay',d-1),k)->'final'='true';
  else assert pg_temp.dr_action(borrower,l,2,'agree_dates',jsonb_build_object('expectedDay',d-1),k)->'final'='true';end if;
  delete from auth.users where id=pg_temp.ll_id(who);
  assert not exists(select from private.lending_receipts where actor_id=pg_temp.ll_id(who));
  v:=pg_temp.dr_get(case when who=owner then borrower else owner end,l);
  assert v->>'endedReason'='Account no longer available' and v->>'state'='cancelled' and v->>'visibility'='settlement' and v->'terms'='null';
  assert v->>'acceptedCondition'=case when who=owner then '' else 'Original' end;
  assert pg_temp.dr_action(case when who=owner then borrower else owner end,l,3,'remove_date_history')='{"removed":true}';
  assert not exists(select from public.lending_loans where id=l);
 end loop;
end $$;

\echo Bounded filtering and descending equal-time keysets across 35 hidden and 105 visible rows
do $$ declare d date:=private.club_date(); n int; expected int; first_page jsonb;second_page jsonb;v jsonb;c text;
 search_ids uuid[];private_ids uuid[];actual uuid[];l uuid;i uuid;it uuid;bad text;begin
 insert into public.lending_items(id,owner_id,category,title,state,created_at)
 select pg_temp.ll_id('page-item-'||g),pg_temp.ll_id('owner'),'tools','Synthetic page '||g,
   case when g>105 then 'paused' else 'listed' end,case when g>105 then '2100-01-01'::timestamptz else '2099-01-01T00:00:00Z'::timestamptz end
 from generate_series(1,140) g;
 select array_agg(pg_temp.ll_id('page-item-'||g) order by pg_temp.ll_id('page-item-'||g) desc) into search_ids from generate_series(1,105) g;
 insert into public.lending_loans(id,item_id,owner_id,borrower_id,state,item_revision,pickup_on,due_on,borrower_visible,created_at)
 select pg_temp.ll_id('page-loan-'||g),pg_temp.ll_id('page-item-'||g),pg_temp.ll_id('owner'),pg_temp.ll_id('north'),
 'date_requested',1,d+2,d+5,g<=105,case when g>105 then '2100-01-01'::timestamptz else '2099-01-01T00:00:00Z'::timestamptz end from generate_series(1,140) g;
 select array_agg(pg_temp.ll_id('page-loan-'||g) order by pg_temp.ll_id('page-loan-'||g) desc) into private_ids from generate_series(1,105) g;
 foreach n in array array[null,0,-1,101] loop
   expected:=case when n is null then 30 when n<1 then 1 else 100 end;
   assert jsonb_array_length(pg_temp.dr_search('north',d+2,d+5,null,null,n)->'items')=expected;
   assert jsonb_array_length(pg_temp.dr_page('north','current',null,n)->'items')=expected;
 end loop;
 -- The frozen parser accepts offsets through 23:59, beyond PostgreSQL's named-zone parser range.
 c:=jsonb_build_object('id',search_ids[1],'createdAt','2099-01-01T18:00:00+18:00')::text;
 assert pg_temp.dr_search('north',d+2,d+5,null,c,1)->'items'->0->>'id'=search_ids[2]::text;
 first_page:=pg_temp.dr_search('north',d+2,d+5,null,null,60);v:=first_page->'items'->59;
 assert (first_page->>'nextCursor')::jsonb=jsonb_build_object('id',v->>'id','createdAt',v->>'createdAt');
 assert (select array_agg(key order by key) from jsonb_object_keys(v) key)=array['area','category','createdAt','id','revision','title'];
 second_page:=pg_temp.dr_search('north',d+2,d+5,null,first_page->>'nextCursor',45);
 select array_agg((value->>'id')::uuid order by ord) into actual from jsonb_array_elements((first_page->'items')||(second_page->'items')) with ordinality a(value,ord);
 assert actual=search_ids;
 first_page:=pg_temp.dr_page('north','current',null,60);second_page:=pg_temp.dr_page('north','current',first_page->>'nextCursor',60);
 select array_agg((value->>'id')::uuid order by ord) into actual from jsonb_array_elements((first_page->'items')||(second_page->'items')) with ordinality a(value,ord);
 assert actual=private_ids and second_page->'nextCursor'='null';
 i:=search_ids[1];
 assert jsonb_array_length(pg_temp.dr_search('north',d+2,d+5,i)->'items')=1;
 foreach bad in array array['','{}','null','{"id":"not-a-uuid","createdAt":"2026-12-04T01:02:03Z"}',
  jsonb_build_object('id',i,'createdAt','2026-02-31T01:02:03Z')::text,jsonb_build_object('id',i,'createdAt','tomorrow')::text,
  jsonb_build_object('id',replace(i::text,'-',''),'createdAt','2026-12-04T01:02:03Z')::text,
  jsonb_build_object('id',i,'createdAt','2026-12-04T01:02:03')::text] loop
   assert pg_temp.ll_try('north',format('select public.lending_date_items_page(%L,%L,%L,%L)',d+1,d+2,i,bad))='That page is no longer valid. Refresh the list.';
   assert pg_temp.ll_try('north',format('select public.my_lending_reservations_page(''current'',%L)',bad))='That page is no longer valid. Refresh the list.';
 end loop;
 foreach bad in array array['2026-02-31','2027-2-08','tomorrow','infinity','0000-01-01','2027-02-03 '] loop
   assert pg_temp.ll_try('north',format('select public.lending_date_items_page(%L,%L)',bad,d+3))='Choose real planned pickup and return-by dates.';
 end loop;
 it:=pg_temp.ll_new('legacy-private-page');l:=pg_temp.ll_request(it,'north'); -- West-only source prevents this borrower from requesting it.
 assert l is null;
 it:=pg_temp.ll_id('page-item-1');l:=pg_temp.ll_request(it,'north');
 assert l is not null;
 v:=pg_temp.ll_as('north','select public.my_loans_page(''current'',null,null,1)');
 assert v->'items'->0->>'id'=l::text;
 assert pg_temp.dr_get('north',l) is null;
end $$;

do $$ declare i uuid:=pg_temp.ll_new('blocked-hand'); d date:=private.club_date();l uuid;other_l uuid;begin
 other_l:=(pg_temp.ll_as('other',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',d,'expectedItemRevision',1)))->>'loanId')::uuid;
 assert pg_temp.ll_action('owner',other_l,1,'accept')->>'state'='reserved';
 l:=(pg_temp.dr_request(i,d+2,d+5)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',l,1,'accept_dates')->>'state'='date_held';
 update public.lending_loans set pickup_on=d-1 where id=l;
 assert pg_temp.ll_as('owner',format('select public.update_lending_item(%L,%L,1,%L)',gen_random_uuid(),i,pg_temp.ll_input()))
   ='{"refused":"Settle the current loan before changing the item’s description."}', 'Physical slot takes precedence over an additional date hold';
 assert pg_temp.dr_get('owner',l)->'pickupBlocked'='false';
 assert pg_temp.dr_action('borrower',l,2,'agree_dates')->>'revision'='3';
 assert pg_temp.dr_get('owner',l)->'pickupBlocked'='true' and pg_temp.dr_get('borrower',l)->'pickupBlocked'='true';
 assert pg_temp.dr_action('owner',l,3,'handover_dates')='{"final":true,"refused":"Collection can’t go ahead yet. The owner needs to check the item."}';
end $$;
\echo Storage checks, ACL, authorization-independent malformed input and generic P0001 rollback
do $$ declare i uuid:=pg_temp.ll_new('constraints');l uuid;d date:=private.club_date();k uuid:=gen_random_uuid();v jsonb; sig regprocedure;begin
 foreach sig in array array['public.request_lending_dates(uuid,uuid,jsonb)'::regprocedure,'public.act_on_lending_dates(uuid,uuid,integer,text,jsonb)'::regprocedure,
 'public.lending_reservation(uuid)'::regprocedure,'public.lending_date_items_page(text,text,uuid,text,integer)'::regprocedure,
 'public.my_lending_reservations_page(text,text,integer)'::regprocedure] loop
  assert has_function_privilege('authenticated',sig,'EXECUTE') and not has_function_privilege('anon',sig,'EXECUTE')
    and not has_function_privilege('service_role',sig,'EXECUTE');
 end loop;
 assert not exists(select from pg_proc p inner join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'lending_%'
   and (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('anon',p.oid,'EXECUTE')));
 assert not exists(select from pg_class where relname in('lending_items','lending_loans','lending_receipts') and
   (not relrowsecurity or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')));
 l:=(pg_temp.dr_request(i,d+2,d+5)->>'reservationId')::uuid;
 begin update public.lending_loans set pickup_on=null where id=l;raise exception 'Missing dated pickup check';exception when check_violation then null;end;
 begin update public.lending_loans set state='reserved' where id=l;raise exception 'Immediate reserved with pickup';exception when check_violation then null;end;
 begin update public.lending_loans set pickup_on='infinity' where id=l;raise exception 'Infinite pickup';exception when check_violation then null;end;
 begin update public.lending_loans set state='out' where id=l;raise exception 'Missing actual custody';exception when check_violation then null;end;
 begin update public.lending_loans set handed_over_at=now(),state='cancelled' where id=l;raise exception 'False pre-collection terminal';exception when check_violation then null;end;
 foreach v in array array['null'::jsonb,'[]'::jsonb,'{"expectedDay":"tomorrow"}'::jsonb,jsonb_build_object('expectedDay',d,'dueOn',d+9),
    jsonb_build_object('expectedDay',d,'conditionNote',42)] loop
  assert pg_temp.dr_action('owner',l,1,'accept_dates',v,k) ? 'refused' and not exists(select from private.lending_receipts where request_id=k);
 end loop;
end $$;
create function pg_temp.unexpected_lending_error() returns trigger language plpgsql as $$begin raise exception 'unexpected synthetic database error';end $$;
create trigger unexpected_lending_error before insert on public.lending_loans for each row execute function pg_temp.unexpected_lending_error();
do $$ declare i uuid:=pg_temp.ll_new('unexpected'); k uuid:=gen_random_uuid();d date:=private.club_date();begin
 assert pg_temp.dr_request(i,d+2,d+6,'borrower',k)='{"refused":"unexpected synthetic database error"}';
 assert not exists(select from private.lending_receipts where request_id=k);
end $$;
drop trigger unexpected_lending_error on public.lending_loans;

create function pg_temp.unclassified_reservation_error() returns trigger language plpgsql as $$
begin raise exception using errcode='LR001',message='Unknown writer failure',detail='unrecognised';end $$;
create trigger unexpected_reservation_error before insert on public.lending_loans for each row execute function pg_temp.unclassified_reservation_error();
do $$ declare i uuid:=pg_temp.ll_new('unclassified');k uuid:=gen_random_uuid();d date:=private.club_date();begin
 begin
  perform pg_temp.dr_request(i,d+2,d+6,'borrower',k);
  raise exception 'An unrecognised LR001 must propagate without consuming a key';
 exception when sqlstate 'LR001' then null;end;
 assert not exists(select from private.lending_receipts where request_id=k);
end $$;
drop trigger unexpected_reservation_error on public.lending_loans;


\echo Conditional future promises, early return, overdue immediate custody and no automatic rebooking
do $$ declare i uuid:=pg_temp.ll_new('overdue-immediate');d date:=private.club_date();l uuid;a uuid;b uuid;c uuid;r jsonb;begin
 l:=(pg_temp.ll_as('other',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',d+3,'expectedItemRevision',1)))->>'loanId')::uuid;
 assert pg_temp.ll_action('owner',l,1,'accept')->>'state'='reserved';
 assert pg_temp.dr_request(i,d+3,d+5)->'final'='true';
 a:=(pg_temp.dr_request(i,d+4,d+7)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',a,1,'accept_dates')->>'state'='date_held';
 b:=(pg_temp.dr_request(i,d+8,d+8)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',b,1,'accept_dates')->>'state'='date_held';
 -- Previously-accepted immediate reservation, now overdue, must protect all future dated holds.
 update public.lending_loans set due_on=d-1 where id=l;
 assert pg_temp.ll_action('other',l,2,'acknowledge')->>'refused'='This item has a later collection reserved. Cancel this reservation and make a fresh request.';
 assert pg_temp.dr_request(i,d+10,d+11)->'final'='true';
 assert pg_temp.dr_action('owner',a,2,'cancel_dates')->>'state'='cancelled';
 assert pg_temp.dr_action('borrower',b,2,'cancel_dates')->>'state'='cancelled';
 assert pg_temp.ll_action('other',l,2,'acknowledge')->>'revision'='3';
 assert pg_temp.ll_action('owner',l,3,'handover')->>'state'='out','legacy late handover still works without future holds';
 assert pg_temp.ll_action('owner',l,4,'confirm_return')->>'state'='returned';
 assert pg_temp.ll_as('owner',format('select public.set_lending_item_state(%L,%L,2,''{"state":"listed"}'')',gen_random_uuid(),i))->>'revision'='3';
 a:=(pg_temp.dr_request(i,d+2,d+8,'borrower',gen_random_uuid(),3)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',a,1,'accept_dates')->>'state'='date_held';
 assert pg_temp.dr_action('borrower',a,2,'agree_dates')->>'revision'='3';
 b:=(pg_temp.dr_request(i,d+9,d+11,'borrower',gen_random_uuid(),3)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',b,1,'accept_dates')->>'state'='date_held';
 -- Move this agreed collection to its first day, preserving the original future end.
 update public.lending_loans set pickup_on=d where id=a;
 assert pg_temp.ll_as('other',format('select public.lending_item(%L)',i))->'available'='false';
 assert not exists(select from jsonb_array_elements(pg_temp.ll_as('other','select public.lending_items_page(''available'',null,100)')->'items') j where j->>'id'=i::text);
 assert pg_temp.dr_action('owner',a,3,'handover_dates')->>'state'='out';
 assert pg_temp.ll_action('owner',a,4,'confirm_return')->>'state'='returned';
 assert pg_temp.ll_as('owner',format('select public.set_lending_item_state(%L,%L,4,''{"state":"listed"}'')',gen_random_uuid(),i))->>'revision'='5';
 assert jsonb_array_length(pg_temp.dr_search('other',d+2,d+8,i)->'items')=1;
 assert jsonb_array_length(pg_temp.dr_search('other',d+8,d+9,i)->'items')=0;
 c:=(pg_temp.dr_request(i,d+2,d+8,'other',gen_random_uuid(),5)->>'reservationId')::uuid;
 assert c is not null and c<>a and c<>b;
 assert pg_temp.dr_action('owner',c,1,'accept_dates')->>'state'='date_held';
end $$;

\echo Edits require fresh rows, officer and report privacy, missing-source settlement
do $$ declare i uuid:=pg_temp.ll_new('edits'); d date:=private.club_date(); l uuid;new_l uuid;r uuid;k uuid:=gen_random_uuid();v jsonb;begin
 l:=(pg_temp.dr_request(i,d+2,d+4)->>'reservationId')::uuid;
 assert pg_temp.dr_action('owner',l,1,'accept_dates',jsonb_build_object('expectedDay',d,'dueOn',d+7),k) ? 'refused';
 assert not exists(select from private.lending_receipts where request_id=k);
 assert pg_temp.ll_as('owner',format('select public.update_lending_item(%L,%L,1,%L)',gen_random_uuid(),i,pg_temp.ll_input()||'{"description":"Reviewed successor"}'))->>'revision'='2';
 assert pg_temp.dr_action('owner',l,1,'accept_dates')->'final'='true';
 assert pg_temp.dr_action('borrower',l,1,'withdraw_dates')->>'state'='withdrawn';
 new_l:=(pg_temp.dr_request(i,d+2,d+7,'borrower',gen_random_uuid(),2)->>'reservationId')::uuid;
 assert new_l is not null and new_l<>l;
 r:=(pg_temp.ll_as('other',format('select to_jsonb(public.report_content(''lending_item'',%L,''Third party''))',i))#>>'{}')::uuid;
 assert pg_temp.dr_action('owner',new_l,1,'accept_dates')->>'state'='date_held';
 v:=pg_temp.dr_get('borrower',new_l);assert v->'terms'->>'description'='Reviewed successor' and v->'acknowledgedAt'='null';
 assert pg_temp.dr_get('board',new_l) is null;
 assert pg_temp.ll_try('owner',format('select to_jsonb(public.report_content(''lending_item'',%L,''Self''))',i))='You cannot report your own item.';
 insert into public.member_blocks values(pg_temp.ll_id('owner'),pg_temp.ll_id('borrower'),now());
 assert pg_temp.dr_get('borrower',new_l)->'actions'='["cancel_dates"]';
 assert pg_temp.dr_action('borrower',new_l,2,'cancel_dates')->>'state'='cancelled';
 assert pg_temp.dr_action('borrower',new_l,3,'remove_date_history')='{"removed":true}';
 assert pg_temp.dr_get('owner',new_l) is not null and pg_temp.dr_get('borrower',new_l) is null;
 delete from public.member_blocks where blocker_id=pg_temp.ll_id('owner');
 assert pg_temp.dr_action('owner',new_l,4,'remove_date_history')='{"removed":true}';
end $$;

\echo Representative catalogue keyset and held-window index plans on 600 items and 2400 nonoverlapping holds
insert into public.lending_items(id,owner_id,title,category,state)
select pg_temp.ll_id('explain-'||n),pg_temp.ll_id('owner'),'Planner fixture','tools','listed' from generate_series(1,600) n;
insert into public.lending_loans(item_id,owner_id,borrower_id,state,item_revision,pickup_on,due_on,accepted_at,terms)
select pg_temp.ll_id('explain-'||n),pg_temp.ll_id('owner'),pg_temp.ll_id('borrower'),'date_held',1,private.club_date()+10*h,private.club_date()+10*h+1,now(),
 '{"title":"Planner fixture","description":"","category":"tools","area":""}' from generate_series(1,600) n cross join generate_series(1,4) h;
analyze public.lending_items;
analyze public.lending_loans;
select set_config('request.jwt.claim.sub',pg_temp.ll_id('other')::text,true);
explain (analyze,costs off,timing off,summary off)
 select id from public.lending_items where state='listed' and taken_down_at is null and owner_id<>auth.uid()
 and private.can_read_lending_item(id) and private.lending_conflict(id,private.club_date()+17,private.club_date()+18,private.club_date(),'promise') is null
 order by created_at desc,id desc limit 31;
explain (analyze,costs off,timing off,summary off)
 select 1 from public.lending_loans where item_id=pg_temp.ll_id('explain-300') and state='date_held'
 and pickup_on<=private.club_date()+11 and due_on>=private.club_date()+10 limit 1;
rollback;
\echo PASS lending reservation SQL
