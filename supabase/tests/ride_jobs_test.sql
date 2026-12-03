-- Synthetic checklist contract. Every row and helper rolls back.
begin;
insert into auth.users(id) select ('76000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,6) s(i);
insert into public.members(id,chapter_id,full_name,status,approval)
select u.id,c.id,'Checklist test '||right(u.id::text,1),'full','approved'
from auth.users u cross join public.chapters c where u.id::text like '76000000-%' and c.slug='west';
update public.members set approval='pending' where id='76000000-0000-0000-0000-000000000004';
update public.members set status='family' where id='76000000-0000-0000-0000-000000000005';
insert into public.positions(member_id,chapter_id,role)
select '76000000-0000-0000-0000-000000000001',id,'secretary' from public.chapters where slug='west';
insert into public.positions(member_id,chapter_id,role)
select '76000000-0000-0000-0000-000000000006',id,'secretary' from public.chapters where slug='north';
insert into public.rides(id,title,starts_at,category) values
('77000000-0000-0000-0000-000000000001','Synthetic checklist ride',now(),'west'),
('77000000-0000-0000-0000-000000000002','Other checklist ride',now(),'club');
create function pg_temp.rejects(q text, expected text) returns void language plpgsql as $$
begin
 begin execute q; exception when others then
  if position(expected in sqlerrm)>0 then return; end if;
  raise exception 'Unexpected refusal: %',sqlerrm;
 end;
 raise exception 'Expected refusal: %',expected;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000001',true);
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',0,' Bring cups ','76000000-0000-0000-0000-000000000002','2028-02-29','open');
do $$ declare j jsonb;begin
 j:=public.list_ride_jobs('77000000-0000-0000-0000-000000000001')->0;
 if j->>'description'<>'Bring cups' or (j->>'version')::int<>1 then raise exception 'saved facts';end if;
end $$;
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',0,'Duplicate',null,null,'open')$q$,'This job changed');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,' ',null,null,'open')$q$,'description');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Cups','76000000-0000-0000-0000-000000000004',null,'open')$q$,'current approved member');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Cups','76000000-0000-0000-0000-000000000005',null,'open')$q$,'current approved member');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Cups',null,'2027-02-29','open')$q$,'real due date');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,repeat('x',301),null,null,'open')$q$,'description');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Cups',null,null,null)$q$,'Choose Open');
select pg_temp.rejects('select * from private.ride_jobs','permission denied');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000003',true);
select pg_temp.rejects($q$select private.ride_jobs_write('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Bypass',null,null,'open',null)$q$,'managers');
select pg_temp.rejects($q$select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',1)$q$,'current assignee');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',1,'Changed',null,null,'done')$q$,'managers');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000006',true);
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',1,'Changed',null,null,'done')$q$,'managers');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000002',true);
select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',1);
do $$declare j jsonb;begin j:=public.list_ride_jobs('77000000-0000-0000-0000-000000000001')->0;
 if j->>'state'<>'done' or j->>'completedBy'<>'76000000-0000-0000-0000-000000000002' or j->>'completedAt' is null then raise exception 'completion evidence';end if;
end $$;
select pg_temp.rejects($q$select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',1)$q$,'This job changed');
select pg_temp.rejects($q$select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',2)$q$,'open job');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000001',true);
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',2,'Changed work','76000000-0000-0000-0000-000000000002','2028-02-29','done')$q$,'Reopen');
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',2,'Bring cups','76000000-0000-0000-0000-000000000003',null,'open');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000002','78000000-0000-0000-0000-000000000001',3,'Cross ride',null,null,'open')$q$,'This job changed');
do $$declare j jsonb;begin j:=public.list_ride_jobs('77000000-0000-0000-0000-000000000001')->0;
 if j->>'completedAt' is not null or j->>'completedBy' is not null then raise exception 'reopen retained completion';end if;
end $$;
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',3)$q$,'current assignee');
reset role;
update public.members set approval='suspended' where id='76000000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000001',true);
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',3,'Bring cups','76000000-0000-0000-0000-000000000003',null,'cancelled');
do $$declare j jsonb;begin j:=public.list_ride_jobs('77000000-0000-0000-0000-000000000001')->0;
 if j->>'state'<>'cancelled' or j->>'assigneeId'<>'76000000-0000-0000-0000-000000000003' or j->>'completedAt' is not null then raise exception 'historical cancellation facts';end if;
end $$;
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',3,'Bring cups','76000000-0000-0000-0000-000000000003',null,'cancelled')$q$,'This job changed');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',4,'Bring cups','76000000-0000-0000-0000-000000000003',null,'open')$q$,'current approved member');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',4,'Bring cups','76000000-0000-0000-0000-000000000005',null,'cancelled')$q$,'current approved member');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Bring cups','76000000-0000-0000-0000-000000000003',null,'cancelled')$q$,'current approved member');
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',4,'Bring cups','76000000-0000-0000-0000-000000000002',null,'open');
reset role;
update public.members set status='family' where id='76000000-0000-0000-0000-000000000002';
set local role authenticated;
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',5,'Bring cups','76000000-0000-0000-0000-000000000002',null,'cancelled');
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',6,'Bring cups','76000000-0000-0000-0000-000000000002',null,'open')$q$,'current approved member');
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',6,'Bring cups',null,null,'open');
reset role;
update public.positions set ended_on=private.club_date() where member_id='76000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000003',true);
select pg_temp.rejects($q$select public.complete_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',3)$q$,'unavailable');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000001',true);
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000001',3,'Changed',null,null,'cancelled')$q$,'managers');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000004',true);
select pg_temp.rejects($q$select public.list_ride_jobs('77000000-0000-0000-0000-000000000001')$q$,'unavailable');
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000005',true);
select pg_temp.rejects($q$select public.list_ride_jobs('77000000-0000-0000-0000-000000000001')$q$,'unavailable');
reset role;
do $$begin
 if has_function_privilege('anon','public.list_ride_jobs(uuid)','execute') or has_function_privilege('anon','public.save_ride_job(uuid,uuid,integer,text,uuid,text,text)','execute') or has_function_privilege('anon','public.complete_ride_job(uuid,uuid,integer)','execute') then raise exception 'guest/public execute leaked';end if;
end $$;
-- Current acting board authority uses the same held/duty views as ordinary ride management.
-- A lapsed-but-unclosed row must not regain authority just because the storage is locked.
insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,acting_why)
select '76000000-0000-0000-0000-000000000107','76000000-0000-0000-0000-000000000001',id,'secretary',
 private.club_date()-2,private.club_date()+1,'Synthetic acting checklist test' from public.chapters where slug='west';
set local role authenticated;
select set_config('request.jwt.claim.sub','76000000-0000-0000-0000-000000000001',true);
select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',0,'Acting member can organise',null,null,'open');
reset role;
do $$begin
 assert exists(select 1 from pg_locks where pid=pg_backend_pid() and relation='public.positions'::regclass and mode='ShareLock' and granted),
  'locking the held view must retain the positions SHARE lock against concurrent role changes';
 assert exists(select 1 from private.ride_jobs where id='78000000-0000-0000-0000-000000000002' and version=1);
end $$;
update public.positions set acting_until=private.club_date()-1 where id='76000000-0000-0000-0000-000000000107';
set local role authenticated;
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',1,'Lapsed acting member',null,null,'open')$q$,'managers');
reset role;
update public.positions set acting_until=private.club_date()+1,ended_on=private.club_date(),ended_reason='stepped_down' where id='76000000-0000-0000-0000-000000000107';
set local role authenticated;
select pg_temp.rejects($q$select public.save_ride_job('77000000-0000-0000-0000-000000000001','78000000-0000-0000-0000-000000000002',1,'Ended acting member',null,null,'open')$q$,'managers');
reset role;
rollback;
\echo 'Ride jobs SQL: private read/manager/assignee/input/version/state checks passed'
