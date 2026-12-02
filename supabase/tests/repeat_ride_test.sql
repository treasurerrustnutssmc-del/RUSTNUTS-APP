-- E02: bounded historical sources, atomic reuse and retry receipts. Fictional fixtures only.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('13000000-0000-0000-0000-000000000001','repeat-west@example.com',now()),
 ('13000000-0000-0000-0000-000000000002','repeat-north@example.com',now()),
 ('13000000-0000-0000-0000-000000000003','repeat-member@example.com',now()),
 ('13000000-0000-0000-0000-000000000004','repeat-pending@example.com',now());
insert into public.members(id,chapter_id,full_name,status,approval)
 select id::uuid,(select id from public.chapters where slug='west'),name,'full',approval::public.approval_state
 from (values
 ('13000000-0000-0000-0000-000000000001','Repeat West','approved'),
 ('13000000-0000-0000-0000-000000000002','Repeat North','approved'),
 ('13000000-0000-0000-0000-000000000003','Repeat Member','approved'),
 ('13000000-0000-0000-0000-000000000004','Repeat Pending','pending')) v(id,name,approval);
insert into public.positions(member_id,chapter_id,role,started_on)
 select id::uuid,(select id from public.chapters where slug=chapter),'ride_committee','2025-01-01'
 from (values ('13000000-0000-0000-0000-000000000001','west'),('13000000-0000-0000-0000-000000000002','north'))v(id,chapter);
insert into public.rides(id,source,title,starts_at,ends_at,all_day,location,notes,category,website,cancelled_at,labels,guests_welcome)
 values ('13000000-0000-0000-0000-000000000011','feed','Old coast ride',now()-interval '30 days',null,false,'Old servo','Old notes','west',true,now(),array['west','club']::public.ride_category[],true),
 ('13000000-0000-0000-0000-000000000012','app','North source',now()-interval '40 days',null,false,null,null,'north',false,null,null,false);
insert into public.routes(id,name,chapter_id,gpx,distance_m,line,stops,bounds)
 values ('13000000-0000-0000-0000-000000000021','Coast route',null,'<gpx><trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="1" lon="1"/></trkseg></trk></gpx>',80000,'[[0,0],[1,1]]','[]','{"minLat":0,"minLng":0,"maxLat":1,"maxLng":1}');
insert into public.ride_routes(ride_id,route_id,set_by) values ('13000000-0000-0000-0000-000000000011','13000000-0000-0000-0000-000000000021','13000000-0000-0000-0000-000000000001');
insert into public.ride_plans(ride_id,stops,updated_by,updated_at) values ('13000000-0000-0000-0000-000000000011','[{"kind":"fuel","name":"Old servo","km":40,"time":"09:30"}]','13000000-0000-0000-0000-000000000001','2026-11-01T00:00:00Z');
insert into public.rsvps(ride_id,member_id,answer) values ('13000000-0000-0000-0000-000000000011','13000000-0000-0000-0000-000000000003','going');
insert into public.ride_briefings(ride_id,hazards,notes) values ('13000000-0000-0000-0000-000000000011',array['Old road closure'],'Old briefing');
insert into public.ride_legs(ride_id,trip_id,leg_no) values ('13000000-0000-0000-0000-000000000011','13000000-0000-0000-0000-000000000099',1);

create function pg_temp.as_user(who uuid, stmt text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
 perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true);
 if who is null then set local role anon; else set local role authenticated; end if;
 begin execute stmt into result;
 exception when others then
   reset role; perform set_config('request.jwt.claim.sub','',true);
   return jsonb_build_object('error',sqlerrm);
 end;
 reset role; perform set_config('request.jwt.claim.sub','',true);
 return result;
end $$;
create function pg_temp.repeat_sql(request uuid, source uuid, route uuid default null, copy_stops boolean default false, seen timestamptz default null, title text default 'New coast ride', cat public.ride_category default 'west', site boolean default false) returns text language sql as $$
 select format('select to_jsonb(public.repeat_ride(%L::uuid,%L::uuid,%L,%L::timestamptz,null,false,%L::public.ride_category,%L,%L,%L,null,false,%L::uuid,%L::timestamptz,%L))',
 request,source,title,now()+interval '14 days',cat,'New servo','New notes',site,route,seen,copy_stops);
$$;

do $$
declare
 wes uuid := '13000000-0000-0000-0000-000000000001';
 nort uuid := '13000000-0000-0000-0000-000000000002';
 mem uuid := '13000000-0000-0000-0000-000000000003';
 pending uuid := '13000000-0000-0000-0000-000000000004';
 source_id uuid := '13000000-0000-0000-0000-000000000011';
 route uuid := '13000000-0000-0000-0000-000000000021';
 request uuid := '13000000-0000-0000-0000-000000000031';
 saved uuid; result jsonb; before jsonb; count_before int;
begin
 result := pg_temp.as_user(wes,format('select public.repeat_ride_source(%L::uuid)',source_id));
 assert result ? 'ride', 'a manager can load the historical source';
 assert result->'ride'->>'source' = 'feed', 'feed source_id remains identified';
 assert result->'route'->>'name' = 'Coast route', 'safe route summary';
 assert not (result ? 'rsvps') and not (result ? 'crew') and not (result->'ride' ? 'created_by'), 'no private historical event records';
 assert pg_temp.as_user(nort,format('select public.repeat_ride_source(%L::uuid)',source_id))->>'error' = 'Only that chapter’s board or ride committee can run its rides.', 'other chapter source_id denied';
 assert pg_temp.as_user(mem,format('select public.repeat_ride_source(%L::uuid)',source_id))->>'error' = 'Only the board, ride committee or NEC can make and change rides.', 'ordinary member denied';
 assert pg_temp.as_user(pending,format('select public.repeat_ride_source(%L::uuid)',source_id))->>'error' = 'Only approved members can do that.', 'pending denied';
 assert pg_temp.as_user(null,format('select public.repeat_ride_source(%L::uuid)',source_id))->>'error' like 'permission denied%', 'anonymous source_id denied';
 assert jsonb_array_length(pg_temp.as_user(wes,'select public.repeatable_rides(null,null)')) = 1, 'historical list filters current authority';
 select to_jsonb(r) into before from public.rides r where id=source_id;
 select count(*) into count_before from public.rides;
 result := pg_temp.as_user(wes,pg_temp.repeat_sql(request,source_id,route,true,'2026-10-01'));
 assert result->>'error' = 'The source stops have changed. Open the ride again, or leave the stops out.', 'stale plan refuses: '||result;
 assert (select count(*) from public.rides)=count_before, 'failed copy leaves no ride';
 assert (select count(*) from private.repeat_ride_receipts)=0, 'failed copy leaves no receipt';
 result := pg_temp.as_user(wes,pg_temp.repeat_sql(request,source_id,route,true,'2026-11-01'));
 assert not (result ? 'error'), 'valid atomic create: '||result;
 saved := (result#>>'{}')::uuid;
 assert (select source='app' and cancelled_at is null and not website and title='New coast ride' from public.rides where id=saved), 'fresh uncancelled private app ride';
 assert (select route_id=route from public.ride_routes where ride_id=saved), 'selected route attached';
 assert (select stops='[{"kind":"fuel","name":"Old servo","km":40,"time":null}]'::jsonb from public.ride_plans where ride_id=saved), 'stop time reset';
 assert (select to_jsonb(r)=before from public.rides r where id=source_id), 'source_id unchanged';
 assert not exists(select 1 from public.rsvps where ride_id=saved), 'no RSVP copied';
 assert not exists(select 1 from public.ride_crew where ride_id=saved), 'no crew copied';
 assert not exists(select 1 from public.ride_briefings where ride_id=saved), 'no briefing copied';
 assert not exists(select 1 from public.ride_legs where ride_id=saved), 'no trip copied';
 assert pg_temp.as_user(wes,pg_temp.repeat_sql(request,source_id,route,true,'2026-11-01'))=to_jsonb(saved), 'exact retry returns original';
 assert (select count(*) from public.rides)=count_before+1, 'retry creates no duplicate';
 assert pg_temp.as_user(wes,pg_temp.repeat_sql(request,source_id,route,true,'2026-11-01','Different title'))->>'error' = 'That creation request has already been used. Check the saved ride before starting again.', 'mismatched retry refuses';
 update public.routes set archived_at=now() where id=route;
 result := pg_temp.as_user(wes,pg_temp.repeat_sql('13000000-0000-0000-0000-000000000032',source_id,route));
 assert result->>'error' = 'That route has been archived.', 'archived route refused';
 assert (select count(*) from public.rides)=count_before+1, 'route failure rolls back created ride';
 result := pg_temp.as_user(wes,pg_temp.repeat_sql('13000000-0000-0000-0000-000000000032',source_id,null,true,'2026-11-01'));
 assert not (result ? 'error'), 'stops can copy without route';
 assert pg_temp.as_user(null,pg_temp.repeat_sql(request,source_id))->>'error' like 'permission denied%', 'anonymous create denied';
 assert pg_temp.as_user(wes,pg_temp.repeat_sql('13000000-0000-0000-0000-000000000033',source_id,null,false,null,'Moved chapter','north'))->>'error' = 'Only that chapter’s board or ride committee can run its rides.', 'destination authority checked';
 update public.positions set ended_on=current_date where member_id=wes;
 assert pg_temp.as_user(wes,pg_temp.repeat_sql(request,source_id,route,true,'2026-11-01'))->>'error' = 'Only the board, ride committee or NEC can make and change rides.', 'retry still checks current role';
end $$;

-- Tied start dates page by id without repeats; private receipts are not a general read API.
insert into public.rides(source,title,starts_at,category)
 select 'app','Paging ride '||n,now()-interval '200 days','west' from generate_series(1,35)n;
do $$
declare first_page jsonb; next_page jsonb; cursor jsonb; ids int;
begin
 first_page := pg_temp.as_user('13000000-0000-0000-0000-000000000002','select public.repeatable_rides(null,null)');
 assert jsonb_array_length(first_page)=1, 'North manager sees no West history';
 update public.positions set ended_on=null where member_id='13000000-0000-0000-0000-000000000001';
 first_page := pg_temp.as_user('13000000-0000-0000-0000-000000000001','select public.repeatable_rides(null,null)');
 assert jsonb_array_length(first_page)=30, 'page capped at 30';
 cursor := first_page->29;
 next_page := pg_temp.as_user('13000000-0000-0000-0000-000000000001',format('select public.repeatable_rides(%L::timestamptz,%L::uuid)',cursor->>'startsAt',cursor->>'id'));
 assert jsonb_array_length(next_page)=6, 'last page contains remaining source plus history';
 select count(distinct x->>'id') into ids from jsonb_array_elements(first_page||next_page)x;
 assert ids=36, 'no tied-date duplicates';
 assert pg_temp.as_user('13000000-0000-0000-0000-000000000001','select to_jsonb(count(*)) from private.repeat_ride_receipts')->>'error' like 'permission denied%', 'receipt table inaccessible';
end $$;

-- Reusing another member's request id cannot read or claim their receipt.
insert into public.rides(id,source,title,starts_at,category)
 values ('13000000-0000-0000-0000-000000000013','app','Whole club source',now()-interval '30 days','club');
do $$
declare first_id jsonb; second_id jsonb; stmt text;
begin
 stmt := pg_temp.repeat_sql('13000000-0000-0000-0000-000000000039','13000000-0000-0000-0000-000000000013',null,false,null,'Whole club again','club');
 first_id := pg_temp.as_user('13000000-0000-0000-0000-000000000001',stmt);
 second_id := pg_temp.as_user('13000000-0000-0000-0000-000000000002',stmt);
 assert jsonb_typeof(first_id)='string' and jsonb_typeof(second_id)='string' and first_id<>second_id, 'receipts are per member';
 assert pg_temp.as_user('13000000-0000-0000-0000-000000000001',stmt)=first_id, 'original member keeps original receipt';
end $$;
rollback;
\echo 'Repeat ride: source, permissions, reset, paging, atomic rollback and exact retry passed'
