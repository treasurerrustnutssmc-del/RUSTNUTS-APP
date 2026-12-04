\set ON_ERROR_STOP 1
begin;
create function pg_temp.ip_id(k text) returns uuid language sql immutable as $$ select md5('informal-plan:'||k)::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.ip_id(k),'plan-'||k||'@example.com',now() from unnest(array['owner','reader','north','family','pending','board']) k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.ip_id(k),(select id from public.chapters where slug=case when k in ('north','board') then 'north' else 'west' end),
 'Synthetic '||k,case when k='family' then 'family' else 'full' end::public.member_status,
 case when k='pending' then 'pending' else 'approved' end::public.approval_state,current_date from unnest(array['owner','reader','north','family','pending','board']) k;
insert into public.positions(member_id,chapter_id,role,started_on) values(pg_temp.ip_id('board'),(select id from public.chapters where slug='north'),'president',current_date);
create function pg_temp.ip_as(who text,stmt text) returns jsonb language plpgsql as $$ declare r jsonb; begin
 perform set_config('request.jwt.claim.sub',pg_temp.ip_id(who)::text,true); set local role authenticated;
 execute stmt into r; reset role; perform set_config('request.jwt.claim.sub','',true); return r; end $$;
create function pg_temp.ip_try(who text,stmt text) returns text language plpgsql as $$ begin perform pg_temp.ip_as(who,stmt); return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.ip_input() returns jsonb language sql as $$ select jsonb_build_object('title','Coffee at noon','details','Drop in.','place','Town cafe',
 'starts_at',now()+interval '1 hour','ends_at',now()+interval '3 hours','audience_chapter_id',(select id from public.chapters where slug='west')) $$;
do $$ declare p uuid; r jsonb; who text; before_messages bigint; begin
 select count(*) into before_messages from public.messages;
 p:=(pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('request'),pg_temp.ip_input()))#>>'{}')::uuid;
 assert (pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('request'),pg_temp.ip_input()))#>>'{}')::uuid=p;
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('request'),pg_temp.ip_input()||'{"title":"Other"}'))='That request was used for a different catch-up. Start a new catch-up.';
 foreach who in array array['north','family','pending'] loop
  assert pg_temp.ip_as(who,format('select public.informal_plan(%L)',p)) is null;
  assert jsonb_array_length(pg_temp.ip_as(who,'select public.informal_plans_page()')->'items')=0;
 end loop;
 foreach who in array array['family','pending'] loop
  assert pg_temp.ip_try(who,format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('denied'),pg_temp.ip_input()))='Only approved members can do that.';
 end loop;
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('bounds'),pg_temp.ip_input()||jsonb_build_object('ends_at',now())))='Choose an end after the start and after now.';
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('audience'),pg_temp.ip_input()||jsonb_build_object('audience_chapter_id',(select id from public.chapters where slug='north'))))='Choose your chapter or the whole club.';
 assert pg_temp.ip_try('reader',format('select to_jsonb(public.cancel_informal_plan(%L,1))',p))='Only the member who posted it can do that.';
 assert pg_temp.ip_try('board',format('select to_jsonb(public.cancel_informal_plan(%L,1))',p))='Only the member who posted it can do that.';
 perform pg_temp.ip_as('reader',format('select to_jsonb(public.answer_informal_plan(%L,1,''in''))',p));
 r:=pg_temp.ip_as('owner',format('select public.informal_plan(%L)',p));
 assert (r->'counts'->>'in')::int=1 and jsonb_array_length(r->'respondents')=1;
 assert jsonb_array_length(pg_temp.ip_as('reader',format('select public.informal_plan(%L)',p))->'respondents')=0;
 perform pg_temp.ip_as('reader',format('select to_jsonb(public.answer_informal_plan(%L,1,null))',p));
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.edit_informal_plan(%L,1,%L))',p,pg_temp.ip_input()||'{"place":"Other cafe"}'))='Someone has answered. Cancel this catch-up and make a new one to change the time or place.';
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.edit_informal_plan(%L,1,%L))',p,pg_temp.ip_input()||'{"audience_chapter_id":null}'))='A catch-up’s audience cannot change.';
 perform pg_temp.ip_as('owner',format('select to_jsonb(public.edit_informal_plan(%L,1,%L))',p,pg_temp.ip_input()||'{"details":"Changed words"}'));
 assert pg_temp.ip_try('reader',format('select to_jsonb(public.answer_informal_plan(%L,1,''in''))',p))='This catch-up changed. Refresh before trying again.';
 perform pg_temp.ip_as('reader',format('select to_jsonb(public.answer_informal_plan(%L,2,''in''))',p));
 insert into public.member_blocks values(pg_temp.ip_id('reader'),pg_temp.ip_id('owner'),now());
 assert pg_temp.ip_as('reader',format('select public.informal_plan(%L)',p)) is null;
 assert (pg_temp.ip_as('owner',format('select public.informal_plan(%L)',p))->'counts'->>'in')::int=0;
 delete from public.member_blocks where blocker_id=pg_temp.ip_id('reader');
 insert into public.member_blocks values(pg_temp.ip_id('owner'),pg_temp.ip_id('reader'),now());
 assert pg_temp.ip_as('reader',format('select public.informal_plan(%L)',p)) is null;
 delete from public.member_blocks where blocker_id=pg_temp.ip_id('owner');
 update public.members set chapter_id=(select id from public.chapters where slug='north') where id=pg_temp.ip_id('reader');
 assert (pg_temp.ip_as('owner',format('select public.informal_plan(%L)',p))->'counts'->>'in')::int=0;
 update public.members set chapter_id=(select id from public.chapters where slug='west') where id=pg_temp.ip_id('reader');
 perform pg_temp.ip_as('owner',format('select to_jsonb(public.cancel_informal_plan(%L,2))',p));
 perform pg_temp.ip_as('owner',format('select to_jsonb(public.cancel_informal_plan(%L,2))',p));
 assert pg_temp.ip_try('reader',format('select to_jsonb(public.answer_informal_plan(%L,3,''maybe''))',p))='This catch-up was cancelled.';
 assert jsonb_array_length(pg_temp.ip_as('owner','select public.informal_plans_page(''mine'')')->'items')=1;
 assert (select count(*) from public.messages)=before_messages;
 assert not has_table_privilege('authenticated','public.informal_plans','SELECT');
 assert not has_table_privilege('authenticated','public.informal_plan_answers','INSERT');
 assert not has_function_privilege('anon','public.informal_plan(uuid)','EXECUTE');
end $$;
do $$ declare p uuid; r uuid; base jsonb:=pg_temp.ip_input(); begin
 p:=(pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('expire'),base))#>>'{}')::uuid;
 update public.informal_plans set starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' where id=p;
 assert pg_temp.ip_try('reader',format('select to_jsonb(public.answer_informal_plan(%L,1,''in''))',p))='This catch-up has ended.';
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.edit_informal_plan(%L,1,%L))',p,base))='This catch-up has ended.';
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.cancel_informal_plan(%L,1))',p))='This catch-up has ended.';
 assert (pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('expire'),base))#>>'{}')::uuid=p;
 p:=(pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('report'),base))#>>'{}')::uuid;
 assert pg_temp.ip_try('north',format('select to_jsonb(public.report_content(''informal_plan'',%L,''guess''))',p))='That catch-up is unavailable.';
 r:=(pg_temp.ip_as('reader',format('select to_jsonb(public.report_content(''informal_plan'',%L,''Not on''))',p))#>>'{}')::uuid;
 assert pg_temp.ip_as('reader',format('select public.informal_plan(%L)',p)) is null;
 assert pg_temp.ip_try('reader',format('select to_jsonb(public.answer_informal_plan(%L,1,''in''))',p))='That catch-up is unavailable.';
 perform pg_temp.ip_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',r));
 assert pg_temp.ip_as('reader',format('select public.informal_plan(%L)',p)) is null;
 assert pg_temp.ip_as('owner',format('select public.informal_plan(%L)',p))->>'taken_down_at' is not null;
 assert (pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('report'),base))#>>'{}')::uuid=p;
 update public.members set approval='suspended' where id=pg_temp.ip_id('owner');
 assert pg_temp.ip_try('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('report'),base))='Only approved members can do that.';
 update public.members set approval='approved' where id=pg_temp.ip_id('owner');
 assert (pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('report'),base))#>>'{}')::uuid=p;
 perform set_config('TimeZone','America/Los_Angeles',true);
 assert (pg_temp.ip_as('owner',format('select to_jsonb(public.create_informal_plan(%L,%L))',pg_temp.ip_id('report'),base))#>>'{}')::uuid=p, 'receipt compares instants, not session timezone';
 perform set_config('TimeZone','UTC',true);
 assert not (pg_temp.ip_as('owner',format('select public.informal_plan(%L)',p)) ? 'original_input');
 assert not has_function_privilege('authenticated','private.can_read_informal_plan(uuid,boolean)','EXECUTE');
 -- DST offsets are stored as instants; a fixed local-hour assumption cannot erase the spring gap.
 assert extract(epoch from ('2026-10-04 03:30 Australia/Melbourne'::timestamptz-'2026-10-04 01:30 Australia/Melbourne'::timestamptz))=3600;
end $$;
rollback;
