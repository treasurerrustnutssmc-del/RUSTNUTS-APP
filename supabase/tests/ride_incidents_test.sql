-- Synthetic club and authenticated RPC calls, isolated from the rest of the test database.
begin;
insert into auth.users(id) select ('13000000-0000-0000-0000-00000000000' || i)::uuid from generate_series(1,9) s(i);
insert into public.members(id, chapter_id, full_name, status, approval)
select u.id, c.id, 'Test ' || right(u.id::text,1), 'full', 'approved'
from auth.users u join public.chapters c on c.slug = 'west' where u.id::text like '13000000-%';
insert into public.rides(id, title, starts_at, category)
values ('14000000-0000-0000-0000-000000000001','Synthetic run', now(), 'west');
insert into public.positions(id, member_id, chapter_id, role, started_on)
select ('15000000-0000-0000-0000-00000000000' || v.i)::uuid, ('13000000-0000-0000-0000-00000000000' || v.i)::uuid, c.id,
 v.r::public.position_role, current_date - 2
from (values (1,'west','road_captain'),(2,'west','sergeant_at_arms'),(3,'north','vice_president'),(4,'west','secretary')) v(i,slug,r)
join public.chapters c on c.slug = v.slug;
insert into public.ride_crew(ride_id,member_id,role) values
 ('14000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000001','road_captain');

insert into public.positions(member_id,chapter_id,role)
values ('13000000-0000-0000-0000-000000000007',null,'nec_secretary');
insert into public.positions(id,member_id,chapter_id,role,started_on)
select '15000000-0000-0000-0000-000000000008','13000000-0000-0000-0000-000000000008',id,'president',private.club_date()-2
from public.chapters where slug='north';
insert into public.positions(member_id,chapter_id,role,started_on,acting_until,covers,acting_why)
select '13000000-0000-0000-0000-000000000009',id,'president',private.club_date(),private.club_date(),
 '15000000-0000-0000-0000-000000000008','Test absence' from public.chapters where slug='north';
create function pg_temp.incident_save(reason text, detail text default 'A bike stopped.') returns uuid language sql as $$
 select public.record_ride_incident('14000000-0000-0000-0000-000000000001','16000000-0000-0000-0000-000000000001',
 (now() at time zone 'Australia/Melbourne')::date,'About midday','Test regroup',detail,'The group stopped.','',reason);
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000001',true);
do $$ begin
 if jsonb_array_length(public.list_ride_incidents('14000000-0000-0000-0000-000000000001')) <> 0 then
  raise exception 'Opening an ordinary ride must create nothing'; end if;
end $$;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000002',true);
do $$ begin
 begin perform pg_temp.incident_save(''); raise exception 'Missing escalation accepted';
 exception when sqlstate '22023' then null; end;
 perform pg_temp.incident_save('Captain asked for help.');
 perform pg_temp.incident_save('Captain asked for help.');
 if jsonb_array_length(public.list_ride_incidents('14000000-0000-0000-0000-000000000001')) <> 1 then
  raise exception 'Reporter needs exactly one report after retry'; end if;
 begin perform pg_temp.incident_save('Captain asked for help.', 'Different facts'); raise exception 'Changed retry accepted';
 exception when sqlstate '22023' then null; end;
end $$;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000001',true);
do $$ begin
 if jsonb_array_length(public.list_ride_incidents('14000000-0000-0000-0000-000000000001')) <> 0 then
  raise exception 'An escalated incident might involve the captain'; end if;
 perform pg_temp.incident_save('', 'Captain observation.');
 if public.list_ride_incidents('14000000-0000-0000-0000-000000000001')->0->>'facts' is distinct from 'Captain observation.' then
  raise exception 'The attending captain cannot review the incident'; end if;
end $$;
do $$ declare i integer;
begin
 foreach i in array array[3,4,5,7,8] loop
  perform set_config('request.jwt.claim.sub','13000000-0000-0000-0000-00000000000' || i,true);
  begin perform public.list_ride_incidents('14000000-0000-0000-0000-000000000001'); raise exception 'Out-of-scope reader';
  exception when insufficient_privilege then null; end;
  begin perform pg_temp.incident_save('Reason'); raise exception 'Out-of-scope writer';
  exception when insufficient_privilege then null; end;
 end loop;
end $$;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000009',true);
do $$ begin
 if jsonb_array_length(public.list_ride_incidents('14000000-0000-0000-0000-000000000001')) <> 0 then
  raise exception 'An NEC escalation officer cannot browse others’ reports'; end if;
 perform pg_temp.incident_save('Escalated to NEC.');
end $$;
reset role;
insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,covers,acting_why)
select '15000000-0000-0000-0000-000000000006','13000000-0000-0000-0000-000000000006',c.id,'road_captain',
 private.club_date(),private.club_date(),'15000000-0000-0000-0000-000000000001','Test absence'
from public.chapters c where c.slug='west';
set local role authenticated;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000006',true);
do $$ begin
 if jsonb_array_length(public.list_ride_incidents('14000000-0000-0000-0000-000000000001')) <> 1 then
  raise exception 'In-scope stand-in needs this captain’s incident'; end if;
 begin perform 1 from private.ride_incidents; raise exception 'Direct table access leaked';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000001',true);
do $$ begin
 begin perform public.list_ride_incidents('14000000-0000-0000-0000-000000000001'); raise exception 'Covered holder still in charge';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.list_ride_incidents('14000000-0000-0000-0000-000000000001'); raise exception 'Public guest can open reports';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.rides set starts_at=(private.club_date()-1)::timestamp at time zone 'Australia/Melbourne'
 where id='14000000-0000-0000-0000-000000000001';
insert into public.rides(id,title,category,starts_at) values
 ('14000000-0000-0000-0000-000000000002','Earlier authorised run','west',now()-interval '75 days'),
 ('14000000-0000-0000-0000-000000000003','Other chapter run','north',now()-interval '2 days');
set local role authenticated;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000002',true);
do $$ declare history jsonb;
begin
 history:=public.earlier_incident_rides(null,null);
 if jsonb_array_length(history->'rides')<>1 or history->'rides'->0->>'id'<>'14000000-0000-0000-0000-000000000001'
   or history->>'earlier' is null then raise exception 'Wrong events for earlier ride picker'; end if;
 history:=public.earlier_incident_rides((history->>'earlier')::date,null);
 if history->'rides'->0->>'id'<>'14000000-0000-0000-0000-000000000002' then raise exception 'Older ride missing'; end if;
 if jsonb_array_length(public.earlier_incident_rides(null,'14000000-0000-0000-0000-000000000003')->'rides')<>0
   then raise exception 'Other chapter exposed'; end if;
 perform public.record_ride_incident('14000000-0000-0000-0000-000000000002','16000000-0000-0000-0000-000000000002',
   (now() at time zone 'Australia/Melbourne')::date-75,'10 am','Synthetic stop','A bike stopped.','Crew stopped.','','Captain was absent.');
end $$;
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000005',true);
do $$ begin
 if public.earlier_incident_rides(null,null) <> '{"rides":[],"earlier":null}'::jsonb then raise exception 'Unrelated member sees past events'; end if;
end $$;
rollback;
