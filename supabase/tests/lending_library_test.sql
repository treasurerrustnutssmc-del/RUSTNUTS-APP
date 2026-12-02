\set ON_ERROR_STOP 1
begin;
create function pg_temp.ll_id(k text) returns uuid language sql immutable as $$ select md5('lending-library:'||k)::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.ll_id(k),'lending-'||k||'@example.invalid',now()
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
create function pg_temp.ll_out(item uuid,who text default 'borrower',owner text default 'owner') returns uuid language plpgsql as $$ declare l uuid;begin
 l:=pg_temp.ll_request(item,who);perform pg_temp.ll_action(owner,l,1,'accept','{"conditionNote":"Owner condition"}');
 perform pg_temp.ll_action(who,l,2,'acknowledge');perform pg_temp.ll_action(owner,l,3,'handover');return l;end $$;

do $$ declare i uuid; l uuid; r jsonb; k uuid:=pg_temp.ll_id('create'); before_messages bigint;who text;begin
 select count(*) into before_messages from public.messages;
 r:=pg_temp.ll_as('owner',format('select public.create_lending_item(%L,%L)',k,pg_temp.ll_input()));i:=(r->>'itemId')::uuid;
 assert i is not null and r->>'state'='listed';
 assert pg_temp.ll_as('owner',format('select public.create_lending_item(%L,%L)',k,pg_temp.ll_input()))=r,'exact creation receipt';
 assert pg_temp.ll_try('owner',format('select public.create_lending_item(%L,%L)',k,pg_temp.ll_input()||'{"title":"Other"}'))<>'ok','changed receipt payload';
 foreach who in array array['family','pending'] loop
  assert pg_temp.ll_try(who,format('select public.create_lending_item(%L,%L)',gen_random_uuid(),pg_temp.ll_input()))='Only approved members can do that.';
 end loop;
 assert pg_temp.ll_as('north',format('select public.lending_item(%L)',i)) is null;
 assert pg_temp.ll_as('other',format('select public.lending_item(%L)',i))->>'available'='true';
 assert not(pg_temp.ll_as('other',format('select public.lending_item(%L)',i)) ?| array['borrowerId','dueOn','acceptedCondition','requestCount']);
 assert pg_temp.ll_try('owner',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',(private.club_date()+7)::text,'expectedItemRevision',1)))='You cannot borrow your own item.';
 assert pg_temp.ll_try('borrower',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn','2027-02-29','expectedItemRevision',1)))='Choose today or a future real date.';
 assert pg_temp.ll_try('borrower',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',(private.club_date()-1)::text,'expectedItemRevision',1)))='Choose today or a future real date.';
 r:=pg_temp.ll_as('borrower',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,'{"dueOn":"9999-12-31","expectedItemRevision":1}'));l:=(r->>'loanId')::uuid;
 assert l is not null,'no fixed future borrowing horizon';
 assert pg_temp.ll_as('other',format('select public.lending_item(%L)',i))->>'available'='true','request is not reservation';
 assert pg_temp.ll_action('borrower',l,1,'accept') ? 'refused';
 assert pg_temp.ll_action('owner',l,1,'accept','{"conditionNote":"Owner condition"}')->>'state'='reserved';
 assert pg_temp.ll_as('other',format('select public.lending_item(%L)',i))->>'available'='false';
 assert pg_temp.ll_action('owner',l,2,'handover') ? 'refused','acceptance is not handover';
 assert pg_temp.ll_action('owner',l,2,'acknowledge') ? 'refused','owner cannot acknowledge for borrower';
 assert pg_temp.ll_action('borrower',l,2,'acknowledge')->>'revision'='3';
 assert pg_temp.ll_action('owner',l,3,'handover')->>'state'='out';
 assert pg_temp.ll_action('borrower',l,4,'cancel') ? 'refused','cancel cannot undo actual custody';
 assert pg_temp.ll_action('borrower',l,4,'claim_return','{"conditionNote":"Borrower return"}')->>'state'='return_claimed';
 assert pg_temp.ll_as('other',format('select public.lending_item(%L)',i))->>'available'='false','claim does not free item';
 assert pg_temp.ll_action('owner',l,5,'confirm_return','{"conditionNote":"Owner receipt"}')->>'state'='returned';
 assert pg_temp.ll_as('owner',format('select public.lending_item(%L)',i))->>'state'='paused';
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l))->>'receiptCondition'='Owner receipt';
 assert (select count(*) from public.messages)=before_messages,'no automatic messages';
 assert not has_table_privilege('authenticated','public.lending_items','SELECT');
 assert not has_table_privilege('authenticated','public.lending_loans','INSERT');
 assert not has_function_privilege('anon','public.lending_item(uuid)','EXECUTE');
 assert not exists(select 1 from private.lending_receipts where payload_hash is not null and length(payload_hash)<>32);
end $$;

do $$ declare i uuid:=pg_temp.ll_new('privacy');l uuid;r jsonb;begin
 l:=pg_temp.ll_out(i);
 assert pg_temp.ll_as('board',format('select public.lending_loan(%L)',l)) is null,'board is not participant';
 assert pg_temp.ll_action('board',l,999,'confirm_return')->>'refused'='This item or loan is unavailable.','revision errors cannot reveal another loan';
 insert into public.member_blocks values(pg_temp.ll_id('borrower'),pg_temp.ll_id('owner'),now());
 r:=pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l));
 assert r->>'visibility'='settlement' and r->'counterparty'='null'::jsonb and r->>'acceptedCondition'='' and r->'terms'='null'::jsonb;
 assert pg_temp.ll_as('borrower',format('select public.lending_item(%L)',i)) is null;
 assert pg_temp.ll_action('borrower',l,4,'claim_return','{"conditionNote":"Returned"}')->>'state'='return_claimed';
 r:=pg_temp.ll_as('owner',format('select public.lending_loan(%L)',l));assert r->>'returnCondition'='' and r->>'acceptedCondition'='Owner condition';
 delete from public.member_blocks where blocker_id=pg_temp.ll_id('borrower');
 insert into public.member_blocks values(pg_temp.ll_id('owner'),pg_temp.ll_id('borrower'),now());
 assert pg_temp.ll_as('borrower',format('select public.lending_item(%L)',i)) is null;
 delete from public.member_blocks where blocker_id=pg_temp.ll_id('owner');
 update public.members set status='family' where id=pg_temp.ll_id('borrower');
 assert pg_temp.ll_try('borrower',format('select public.lending_loan(%L)',l))='Only approved members can do that.';
 assert pg_temp.ll_action('owner',l,5,'confirm_return')->>'state'='returned','eligible owner can settle without ineligible borrower';
 update public.members set status='full' where id=pg_temp.ll_id('borrower');
end $$;

do $$ declare i uuid:=pg_temp.ll_new('history');l uuid;request uuid:=pg_temp.ll_id('history-request');r jsonb;begin
 l:=pg_temp.ll_request(i,'borrower','history-request');perform pg_temp.ll_action('owner',l,1,'decline');
 assert pg_temp.ll_action('borrower',l,2,'remove_my_history')='{"removed":true}'::jsonb;
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l)) is null;
 assert pg_temp.ll_as('owner',format('select public.lending_loan(%L)',l)) is not null;
 assert exists(select 1 from private.lending_receipts where actor_id=pg_temp.ll_id('borrower') and request_id=request and removed and payload_hash is null and item_id is null and loan_id is null and result is null);
 r:=pg_temp.ll_as('borrower',format('select public.request_lending_loan(%L,%L,''{}'')',request,i));assert r='{"removed":true}'::jsonb,'consumed request never recreates';
 perform pg_temp.ll_action('owner',l,3,'remove_my_history');assert not exists(select 1 from public.lending_loans where id=l);
 assert not exists(select 1 from private.lending_receipts where loan_id=l);
end $$;

do $$ declare i uuid:=pg_temp.ll_new('erase-borrower');l uuid;begin
 l:=pg_temp.ll_out(i,'erased_borrower');delete from auth.users where id=pg_temp.ll_id('erased_borrower');
 assert exists(select 1 from public.lending_loans where id=l and state='out' and borrower_id is null and return_condition='' and accepted_condition='Owner condition');
 assert pg_temp.ll_as('owner',format('select public.lending_item(%L)',i))->>'available'='false';
 assert pg_temp.ll_as('owner',format('select public.lending_loan(%L)',l))->'counterparty'='null'::jsonb;
 assert not exists(select 1 from private.lending_receipts where actor_id=pg_temp.ll_id('erased_borrower'));
 perform pg_temp.ll_action('owner',l,5,'confirm_return');assert pg_temp.ll_as('owner',format('select public.lending_item(%L)',i))->>'state'='paused';
 i:=pg_temp.ll_new('erase-owner','erased_owner');l:=pg_temp.ll_out(i,'borrower','erased_owner');delete from auth.users where id=pg_temp.ll_id('erased_owner');
 assert exists(select 1 from public.lending_items where id=i and owner_id is null and state='archived' and description='' and area='');
 assert exists(select 1 from public.lending_loans where id=l and state='out' and owner_id is null and accepted_condition='' and terms is null);
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l))->>'itemTitle'='Item no longer listed';
 perform pg_temp.ll_action('borrower',l,5,'remove_my_history');assert not exists(select 1 from public.lending_items where id=i);assert not exists(select 1 from public.lending_loans where id=l);
end $$;

do $$ declare i uuid:=pg_temp.ll_new('reported');l uuid;r uuid;begin
 l:=pg_temp.ll_request(i);perform pg_temp.ll_action('owner',l,1,'accept','{"conditionNote":"Never in report"}');
 r:=(pg_temp.ll_as('borrower',format('select to_jsonb(public.report_content(''lending_item'',%L,''Catalogue issue''))',i))#>>'{}')::uuid;
 assert r is not null;assert (select snapshot from public.content_reports where id=r) not like '%Never in report%';
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l))->>'acceptedCondition'='';
 assert pg_temp.ll_action('borrower',l,2,'acknowledge') ? 'refused';
 perform pg_temp.ll_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',r));
 assert exists(select 1 from public.lending_loans where id=l and state='cancelled');
 assert pg_temp.ll_as('board',format('select public.lending_loan(%L)',l)) is null;
end $$;

do $$ declare i uuid:=pg_temp.ll_new('validation');l uuid;r jsonb;before_count bigint;begin
 l:=pg_temp.ll_request(i);
 assert pg_temp.ll_try('borrower',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),i,jsonb_build_object('dueOn',(private.club_date()+7)::text,'expectedItemRevision',1)))='You already have an open request for this item.';
 r:=pg_temp.ll_as('owner',format('select public.update_lending_item(%L,%L,1,%L)',gen_random_uuid(),i,pg_temp.ll_input()||'{"description":"Edited before acceptance"}'));
 assert r->>'revision'='2';assert pg_temp.ll_action('owner',l,1,'accept')->>'refused'='This record changed. Refresh it before trying again.';
 assert pg_temp.ll_try('owner',format('select public.create_lending_item(%L,%L)',gen_random_uuid(),pg_temp.ll_input()||'{"borrowerId":"forged"}'))='Check the item details.';
 assert pg_temp.ll_action('borrower',l,1,'withdraw','{"conditionNote":"not allowed"}')->>'refused'='Check this loan action.';
 select count(*) into before_count from public.lending_items;
 assert pg_temp.ll_try('owner',format('select public.act_on_lending_loan(%L,%L,1,''create_item'',%L)',gen_random_uuid(),l,pg_temp.ll_input()))='Choose a loan action.';
 assert(select count(*) from public.lending_items)=before_count;
 assert pg_temp.ll_action('borrower',l,1,'withdraw')->>'state'='withdrawn';
 assert pg_temp.ll_as('owner','select public.lending_items_page(''mine'',null,1)')->>'nextCursor' is not null;
 assert jsonb_array_length(pg_temp.ll_as('owner','select public.lending_items_page(''mine'',null,1)')->'items')=1;
 assert pg_temp.ll_try('owner','select public.lending_items_page(''mine'',''bad cursor'',30)')='That page is no longer valid. Refresh the list.';
end $$;

do $$ declare i uuid:=pg_temp.ll_new('reported-out');l uuid;r uuid;begin
 l:=pg_temp.ll_out(i);
 r:=(pg_temp.ll_as('other',format('select to_jsonb(public.report_content(''lending_item'',%L,''Catalogue issue''))',i))#>>'{}')::uuid;
 perform pg_temp.ll_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',r));
 assert exists(select 1 from public.lending_loans where id=l and state='out'),'moderation never fabricates a return';
 assert pg_temp.ll_as('borrower',format('select public.lending_loan(%L)',l))->>'visibility'='settlement';
 update public.members set posting_rules_accepted_on=null where id=pg_temp.ll_id('owner');
 assert pg_temp.ll_action('owner',l,4,'confirm_return','{"conditionNote":"New note"}')->>'refused'='Agree to the club rules for chats and posts first.';
 assert pg_temp.ll_action('owner',l,4,'confirm_return')->>'state'='returned','settlement without authored text stays possible';
 assert pg_temp.ll_as('owner',format('select public.lending_item(%L)',i))->>'available'='false';
 update public.members set posting_rules_accepted_on=current_date where id=pg_temp.ll_id('owner');
end $$;
rollback;
