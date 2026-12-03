\set ON_ERROR_STOP 1
begin;
create function pg_temp.mrj_id(k text) returns uuid language sql immutable as $$select md5('my-ride-jobs:'||k)::uuid$$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.mrj_id(k),k||'@myridejobs.example',now() from unnest(array['owner','other','family','pending'])k;
insert into public.members(id,chapter_id,full_name,status,approval) select pg_temp.mrj_id(k),(select id from public.chapters where slug='west'),k,
case when k='family' then 'family' else 'full' end::public.member_status,case when k='pending' then 'pending' else 'approved' end::public.approval_state from unnest(array['owner','other','family','pending'])k;
insert into public.rides(id,source,title,starts_at,all_day,category,cancelled_at) values(pg_temp.mrj_id('ride'),'app','Cancelled test ride',now()+interval '1 day',false,'west',now());
insert into private.ride_jobs(id,ride_id,description,assignee_id,state,version,created_at) select ('78000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,pg_temp.mrj_id('ride'),'Job '||n,pg_temp.mrj_id('owner'),'open',1,'2026-12-03T00:00:00Z' from generate_series(1,55)n;
insert into private.ride_jobs(id,ride_id,description,assignee_id,state,version,created_at) values(pg_temp.mrj_id('other job'),pg_temp.mrj_id('ride'),'Not yours',pg_temp.mrj_id('other'),'open',1,now());
create function pg_temp.mrj_as(who text,stmt text) returns jsonb language plpgsql as $$declare result jsonb;begin
 perform set_config('request.jwt.claim.sub',case when who is null then '' else pg_temp.mrj_id(who)::text end,true);set local role authenticated;execute stmt into result;reset role;perform set_config('request.jwt.claim.sub','',true);return result;end$$;
create function pg_temp.mrj_try(who text,stmt text) returns text language plpgsql as $$begin perform pg_temp.mrj_as(who,stmt);return 'ok';exception when others then return sqlerrm;end$$;
do $$declare first_page jsonb;second_page jsonb;cur jsonb;who text;begin
 first_page:=pg_temp.mrj_as('owner','select public.my_ride_jobs_page(null,50)');
 assert jsonb_array_length(first_page->'items')=50 and first_page->'nextCursor'<>'null'::jsonb;
 assert first_page->'items'->0->>'id'='78000000-0000-0000-0000-000000000001';
 assert first_page->'items'->0->>'rideCancelledAt' is not null;
 assert not(first_page->'items'->0?'assigneeId') and not(first_page->'items'->0?'createdBy');
 cur:=first_page->'nextCursor';assert cur->>'id'='78000000-0000-0000-0000-000000000050';
 second_page:=pg_temp.mrj_as('owner',format('select public.my_ride_jobs_page(%L,50)',cur));
 assert jsonb_array_length(second_page->'items')=5 and second_page->'nextCursor'='null'::jsonb;
 assert second_page->'items'->0->>'id'='78000000-0000-0000-0000-000000000051';
 assert jsonb_array_length(pg_temp.mrj_as('owner','select public.my_ride_jobs_page()')->'items')=20;
 assert jsonb_array_length(pg_temp.mrj_as('other','select public.my_ride_jobs_page()')->'items')=1;
 assert pg_temp.mrj_try('other',format('select public.my_ride_jobs_page(%L,50)',cur))='This page is no longer valid. Return to the first page.';
 foreach who in array array['family','pending',null] loop assert pg_temp.mrj_try(who,'select public.my_ride_jobs_page()')='Your ride jobs are unavailable. Refresh your club records and try again.';end loop;
 assert pg_temp.mrj_try('owner','select public.my_ride_jobs_page(null,0)')='Choose a page size between 1 and 50.';
 assert pg_temp.mrj_try('owner','select public.my_ride_jobs_page(null,51)')='Choose a page size between 1 and 50.';
 assert pg_temp.mrj_try('owner','select public.my_ride_jobs_page(''{}'',20)')='This page is no longer valid. Return to the first page.';
 assert pg_temp.mrj_try('owner',format('select public.my_ride_jobs_page(%L,20)',cur||'{"createdAt":"2026-12-03T00:00:00"}'::jsonb))='This page is no longer valid. Return to the first page.';
 assert pg_temp.mrj_try('owner',format('select public.my_ride_jobs_page(%L,20)',cur||'{"createdAt":"2026-02-30T00:00:00Z"}'::jsonb))='This page is no longer valid. Return to the first page.';
 update private.ride_jobs set assignee_id=pg_temp.mrj_id('other') where id='78000000-0000-0000-0000-000000000051';
 assert jsonb_array_length(pg_temp.mrj_as('owner',format('select public.my_ride_jobs_page(%L,50)',cur))->'items')=4;
 update private.ride_jobs set state='done',completed_at=now() where id='78000000-0000-0000-0000-000000000052';
 update private.ride_jobs set state='cancelled' where id='78000000-0000-0000-0000-000000000053';
 assert jsonb_array_length(pg_temp.mrj_as('owner',format('select public.my_ride_jobs_page(%L,50)',cur))->'items')=2;
 update public.members set approval='suspended' where id=pg_temp.mrj_id('owner');
 assert pg_temp.mrj_try('owner',format('select public.my_ride_jobs_page(%L,50)',cur))='Your ride jobs are unavailable. Refresh your club records and try again.';
 update public.members set approval='approved' where id=pg_temp.mrj_id('owner');
 update public.rides set cancelled_at=null where id=pg_temp.mrj_id('ride');
 assert pg_temp.mrj_as('owner','select public.my_ride_jobs_page(null,1)')->'items'->0->'rideCancelledAt'='null'::jsonb;
 delete from public.rides where id=pg_temp.mrj_id('ride');
 assert pg_temp.mrj_as('owner','select public.my_ride_jobs_page()')->'items'='[]'::jsonb;
 -- Regression: the personal feed may point to a finished ride absent from ride_calendar.
 -- The checklist resolves only that ride through existing SELECT RLS and completes through
 -- the original RPC. Cancellation does not remove legitimate follow-up work.
 insert into public.rides(id,source,title,starts_at,ends_at,all_day,category,cancelled_at)
 values(pg_temp.mrj_id('past ride'),'app','Past cancelled follow-up',now()-interval '2 days',now()-interval '1 day',false,'west',now()-interval '3 days');
 insert into private.ride_jobs(id,ride_id,description,assignee_id,state,version)
 values(pg_temp.mrj_id('past job'),pg_temp.mrj_id('past ride'),'Return borrowed gear',pg_temp.mrj_id('owner'),'open',1);
 first_page:=pg_temp.mrj_as('owner','select public.my_ride_jobs_page()');
 assert first_page->'items'->0->>'rideId'=pg_temp.mrj_id('past ride')::text;
 assert not exists(select 1 from jsonb_array_elements(pg_temp.mrj_as('owner','select public.ride_calendar()')->'rides')r where r->>'id'=pg_temp.mrj_id('past ride')::text);
 first_page:=pg_temp.mrj_as('owner',format('select to_jsonb(r) from public.rides r where id=%L limit 1',pg_temp.mrj_id('past ride')));
 assert first_page->>'title'='Past cancelled follow-up' and first_page->>'cancelled_at' is not null;
 assert jsonb_array_length(pg_temp.mrj_as('owner',format('select public.list_ride_jobs(%L)',pg_temp.mrj_id('past ride'))))=1;
 assert pg_temp.mrj_try('other',format('select to_jsonb(public.complete_ride_job(%L,%L,1))',pg_temp.mrj_id('past ride'),pg_temp.mrj_id('past job')))='Only the current assignee or a ride manager can complete an open job.';
 assert pg_temp.mrj_as('owner',format('select to_jsonb(public.complete_ride_job(%L,%L,1))',pg_temp.mrj_id('past ride'),pg_temp.mrj_id('past job')))=to_jsonb(pg_temp.mrj_id('past job'));
 assert pg_temp.mrj_as('owner','select public.my_ride_jobs_page()')->'items'='[]'::jsonb;
 assert pg_temp.mrj_as('owner',format('select public.list_ride_jobs(%L)',pg_temp.mrj_id('past ride')))->0->>'state'='done';
 foreach who in array array['family','pending',null] loop
  assert pg_temp.mrj_as(who,format('select to_jsonb(r) from public.rides r where id=%L limit 1',pg_temp.mrj_id('past ride'))) is null;
 end loop;
 update public.members set approval='suspended' where id=pg_temp.mrj_id('owner');
 assert pg_temp.mrj_as('owner',format('select to_jsonb(r) from public.rides r where id=%L limit 1',pg_temp.mrj_id('past ride'))) is null;
 assert pg_temp.mrj_try('owner',format('select public.list_ride_jobs(%L)',pg_temp.mrj_id('past ride')))='These ride jobs are unavailable.';
 update public.members set approval='approved' where id=pg_temp.mrj_id('owner');
 delete from public.rides where id=pg_temp.mrj_id('past ride');
 assert pg_temp.mrj_as('owner',format('select to_jsonb(r) from public.rides r where id=%L limit 1',pg_temp.mrj_id('past ride'))) is null;
 update public.members set account_deleted_on=current_date where id=pg_temp.mrj_id('owner');
 assert pg_temp.mrj_try('owner','select public.my_ride_jobs_page()')='Your ride jobs are unavailable. Refresh your club records and try again.';
 update auth.users set is_anonymous=true where id=pg_temp.mrj_id('other');
 assert pg_temp.mrj_try('other','select public.my_ride_jobs_page()')='Your ride jobs are unavailable. Refresh your club records and try again.';
 delete from auth.users where id=pg_temp.mrj_id('other');
 assert pg_temp.mrj_try('other','select public.my_ride_jobs_page()')='Your ride jobs are unavailable. Refresh your club records and try again.';
 assert not has_table_privilege('authenticated','private.ride_jobs','SELECT');
 assert not has_function_privilege('anon','public.my_ride_jobs_page(jsonb,integer)','EXECUTE');
end$$;
rollback;
\echo 'My ride jobs: current own assignments, page boundaries, cursor and access checks pass'
