\set ON_ERROR_STOP on
set plpgsql.check_asserts = on;
do $$ begin
 if current_database() !~ '^chosen_reminders_1204_[a-z0-9_]+$' then raise exception 'Isolated D09 test database required'; end if;
 if current_setting('plpgsql.check_asserts') <> 'on' then raise exception 'Assertions required'; end if;
end $$;
create or replace function pg_temp.fixture_id(n int) returns uuid language sql immutable as $$
 select md5('chosen-reminders-upgrade-' || n)::uuid
$$;
create or replace function pg_temp.legacy_state() returns jsonb language plpgsql as $$
declare result jsonb := '{}'; relation text; contents jsonb;
begin
 foreach relation in array array['private.app_settings','cron.job','public.notification_prefs','private.quiet_chat_hours',
 'public.votes','public.vote_electors','public.push_devices','private.push_outbox','public.bike_maintenance_tasks','public.lending_loans'] loop
   if to_regclass(relation) is null then contents := null;
   else execute format('select jsonb_agg(to_jsonb(t) order by to_jsonb(t)) from %s t', relation) into contents; end if;
   result := result || jsonb_build_object(relation, contents);
 end loop;
 return result;
end $$;
\if :{?upgrade_seed}
begin;
do $$ begin
 assert to_regclass('private.chosen_reminder_authority') is null;
 assert to_regclass('private.saved_collections') is not null or to_regprocedure('public.my_saved_collections()') is not null;
end $$;
insert into auth.users(id) select pg_temp.fixture_id(n) from generate_series(1,2)n;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 select pg_temp.fixture_id(n),(select id from public.chapters where slug='west'),'Legacy fixture','full','approved',current_date from generate_series(1,2)n;
insert into public.bikes(id,member_id,make,model) values(pg_temp.fixture_id(3),pg_temp.fixture_id(1),'Synthetic','Bike');
insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model) values(pg_temp.fixture_id(4),pg_temp.fixture_id(1),pg_temp.fixture_id(3),'Synthetic','Bike');
insert into public.bike_maintenance_tasks(book_id,title,due_on) values(pg_temp.fixture_id(4),'Synthetic task',current_date);
insert into public.lending_items(id,owner_id,category,title,state) values(pg_temp.fixture_id(5),pg_temp.fixture_id(2),'tools','Synthetic item','listed');
insert into public.lending_loans(item_id,owner_id,borrower_id,state,due_on,item_revision,handed_over_at)
 values(pg_temp.fixture_id(5),pg_temp.fixture_id(2),pg_temp.fixture_id(1),'out',current_date,1,now());
insert into public.push_devices(token,member_id,platform) values('ExpoPushToken[synthetic_upgrade]',pg_temp.fixture_id(1),'ios');
insert into private.quiet_chat_hours values(pg_temp.fixture_id(1),true,'22:00','07:00');
insert into public.notification_prefs(member_id,ride_reminders,ride_changes) values(pg_temp.fixture_id(1),false,true);
insert into public.votes(id,chapter_id,subject_member_id,question,electorate,threshold,secret,quorum,closes_at,created_by)
 values(pg_temp.fixture_id(6),(select id from public.chapters where slug='west'),pg_temp.fixture_id(2),'Fixture','chapter_patched','unanimous',true,1,now()+interval '1 week',pg_temp.fixture_id(2));
insert into public.vote_electors(vote_id,member_id) values(pg_temp.fixture_id(6),pg_temp.fixture_id(1));
create table private.d09_upgrade_evidence as select pg_temp.legacy_state() as before;
commit;
\echo PASS populated 162 predecessor seeded
\quit
\endif
\if :{?upgrade_check}
do $$ begin
 assert pg_temp.legacy_state() = (select before from private.d09_upgrade_evidence);
 assert not exists(table private.chosen_reminder_prefs);
 assert not exists(table private.chosen_reminder_authority);
 perform set_config('request.jwt.claim.sub',pg_temp.fixture_id(1)::text,true);
 set local role authenticated;
 assert public.my_chosen_reminders() @> '{"revision":0,"service":false,"borrowed":false,"delivery":"held","tap":"direct"}';
end $$;
\echo PASS populated predecessor data, outbox and settings preserved
\endif

begin;
insert into auth.users(id) values(pg_temp.fixture_id(77));
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(pg_temp.fixture_id(77),(select id from public.chapters where slug='west'),'Reader','full','approved',current_date);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(77)::text,true);
set local role authenticated;
do $$ declare s jsonb; gen uuid; result jsonb;
begin
 assert to_regprocedure('public.my_chosen_reminders(uuid)') is not null,
   'An approved member must be able to read both choices Off before ever saving';
 s := public.my_chosen_reminders();
 gen := (s->>'consentEpoch')::uuid;
 assert gen is not null;
 assert s=jsonb_build_object('memberId',auth.uid(),'consentEpoch',gen,'revision',0,'service',false,
 'borrowed',false,'delivery','held','tap','direct');
 result := public.set_chosen_reminder('service',true,gen,0);
 assert result=jsonb_build_object('outcome','saved','snapshot',s || '{"revision":1,"service":true}');
 assert public.set_chosen_reminder('service',true,gen,0)=jsonb_set(result,'{outcome}','"conflict"');
 assert public.set_chosen_reminder('service',true,gen,1)->'snapshot'->>'revision'='2';
end $$;
reset role;
rollback;
\echo PASS fresh caller-bound choices, same-value commands and stale CAS

-- These are actual executions with the grantee's current_user and synthetic JWT subject.
begin;
do $$ declare r text; target text; f regprocedure; t regclass; expect boolean;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
   for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='private' and (p.proname like 'chosen_%' or p.proname='take_chosen_due_at')
     or n.nspname='public' and p.proname in ('set_chosen_reminder','my_chosen_reminders','take_chosen_due_reminders') loop
     expect := (f::oid in ('public.my_chosen_reminders(uuid)'::regprocedure,'public.set_chosen_reminder(text,boolean,uuid,integer)'::regprocedure)
       and r='authenticated') or (f::oid='public.take_chosen_due_reminders()'::regprocedure and r='service_role');
     assert has_function_privilege(r,f,'execute')=expect, format('unexpected EXECUTE for %s on %s',r,f);
   end loop;
   execute format('set local role %I',r);
   foreach target in array array['private.chosen_reminder_gate','private.chosen_reminder_prefs','private.chosen_reminder_authority'] loop
     begin execute 'select * from '||target; raise exception 'unexpected read as % on %',r,target;
     exception when insufficient_privilege then null; end;
     begin execute 'delete from '||target||' where false'; raise exception 'unexpected delete as % on %',r,target;
     exception when insufficient_privilege then null; end;
   end loop;
   begin perform private.take_chosen_due_at(now()); raise exception 'clock injection granted to %',r;
   exception when insufficient_privilege then null; end;
   if r<>'service_role' then
     begin perform public.take_chosen_due_reminders(); raise exception 'worker granted to %',r;
     exception when insufficient_privilege then null; end;
   else assert public.take_chosen_due_reminders()='{"claims":[]}'; end if;
   if r<>'authenticated' then
     begin perform public.my_chosen_reminders(); raise exception 'member read granted to %',r;
     exception when insufficient_privilege then null; end;
     begin perform public.set_chosen_reminder('service',true,gen_random_uuid(),0); raise exception 'member write granted to %',r;
     exception when insufficient_privilege then null; end;
   end if;
   reset role;
 end loop;
 for t in select unnest(array['private.chosen_reminder_gate'::regclass,'private.chosen_reminder_prefs'::regclass,
   'private.chosen_reminder_authority'::regclass]) loop
   assert (select relrowsecurity from pg_class where oid=t);
 end loop;
end $$;
rollback;
\echo PASS table RLS and role privileges for all D09 functions

begin;
insert into auth.users(id) values(pg_temp.fixture_id(77));
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(pg_temp.fixture_id(77),(select id from public.chapters where slug='west'),'Reader','full','approved',current_date);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(77)::text,true);
do $$ declare master boolean; gate date; state text; today date:=private.club_date(clock_timestamp());
begin
 foreach master in array array[false,true] loop
   foreach gate in array array[null::date,today+1,today,today-1] loop
     insert into private.app_settings(key,value) values('push_enabled',master::text) on conflict(key) do update set value=excluded.value;
     update private.chosen_reminder_gate set first_club_day=gate;
     set local role authenticated;
     state:=public.my_chosen_reminders()->>'delivery';
     reset role;
     assert state=case when master and gate<=today then 'available' else 'held' end;
   end loop;
 end loop;
end $$;
set local role authenticated;
do $$ declare gen uuid := (public.my_chosen_reminders()->>'consentEpoch')::uuid; a record; command text;
begin
 for a in select * from (values
   (null,true,gen,0),('unknown',true,gen,0),('service',null,gen,0),('borrowed',true,null,0),
   ('service',false,gen,null),('service',false,gen,-1)
 ) v(category,enabled,epoch,revision) loop
   begin perform public.set_chosen_reminder(a.category,a.enabled,a.epoch,a.revision); raise exception 'Invalid command succeeded';
   exception when raise_exception then if sqlerrm <> 'D09_INVALID' then raise; end if; end;
 end loop;
 foreach command in array array[
   $q$select public.set_chosen_reminder('service','sometimes',gen_random_uuid(),0)$q$,
   $q$select public.set_chosen_reminder('service',true,'invalid',0)$q$,
   $q$select public.set_chosen_reminder('service',true,gen_random_uuid(),'1.5')$q$
 ] loop
   begin execute command; raise exception 'Malformed argument succeeded';
   exception when invalid_text_representation then null; end;
 end loop;
 assert public.my_chosen_reminders()->>'revision'='0';
end $$;
reset role;
do $$ begin
 assert not exists(select from private.chosen_reminder_prefs where member_id=pg_temp.fixture_id(77));
 assert private.chosen_token('ExpoPushToken['||repeat('a',241)||']') and
   not private.chosen_token('ExpoPushToken['||repeat('a',243)||']');
 assert octet_length('ExpoPushToken['||repeat('a',241)||']')=256;
 assert not private.chosen_token('ExpoPushToken['||repeat('a',242)||']');
 assert private.chosen_token('ExponentPushToken[Ab_9-]') and private.chosen_token('ZXY12345-Zx92-hJ88-T3H3-Ywvvu7985776');
 assert not exists(select from unnest(array['','  ',' ExpoPushToken[a]','ExpoPushToken[a] ',
   'ExpoPushToken[a]'||chr(10), 'ExpoPushToken[a'||chr(13)||']','ExpoPushToken[é]',
   'ExpoPushToken[a]]','expoPushToken[a]','ExpoPushToken[]','ExponentPushToken[a]x',
   'ZZZZZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZZZZZZZZ','ZZZZZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZZZZZZZZ?']) v
   where private.chosen_token(v));
end $$;
rollback;
\echo PASS delivery gate truth table, invalid commands and whole ASCII token bounds


-- Model 400 active owners, ten tasks per book and six historic loans per borrower.
-- Run the two production EXISTS paths against selective keys with the normal planner.
begin;
insert into auth.users(id) select pg_temp.fixture_id(1000+n) from generate_series(1,400)n;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 select pg_temp.fixture_id(1000+n),(select id from public.chapters where slug='west'),'Plan fixture','full','approved',current_date from generate_series(1,400)n;
insert into public.bikes(id,member_id,make,model)
 select pg_temp.fixture_id(2000+n),pg_temp.fixture_id(1000+n),'Synthetic','Bike' from generate_series(1,400)n;
insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model)
 select pg_temp.fixture_id(3000+n),pg_temp.fixture_id(1000+n),pg_temp.fixture_id(2000+n),'Synthetic','Bike' from generate_series(1,400)n;
insert into public.bike_maintenance_tasks(book_id,title,due_on)
 select pg_temp.fixture_id(3000+n),'Synthetic service',date '2042-03-01'+d from generate_series(1,400)n, generate_series(1,10)d;
insert into public.lending_items(id,owner_id,category,title,state)
 select pg_temp.fixture_id(4000+n),pg_temp.fixture_id(1001+(n%400)),'tools','Synthetic wrench','listed' from generate_series(1,400)n;
insert into public.lending_loans(item_id,owner_id,borrower_id,state,item_revision,due_on,handed_over_at)
 select pg_temp.fixture_id(4000+n),pg_temp.fixture_id(1001+(n%400)),pg_temp.fixture_id(1000+n),
 case when d=6 then 'out' else 'returned' end,1,date '2042-03-01'+d,now()
 from generate_series(1,400)n,generate_series(1,6)d;
analyze public.bikes;
analyze public.bike_maintenance_books;
analyze public.bike_maintenance_tasks;
analyze public.lending_items;
analyze public.lending_loans;
\echo D09 plan, own dated service
explain (analyze,costs off,timing off,summary off)
 select exists(select from public.bike_maintenance_books b join public.bikes k on k.id=b.bike_id and k.member_id=b.owner_id
   join public.bike_maintenance_tasks t on t.book_id=b.id where b.owner_id=pg_temp.fixture_id(1142)
   and b.archived_at is null and t.completed_at is null and t.due_on=date '2042-03-07');
\echo D09 plan, physically borrowed and currently visible
explain (analyze,costs off,timing off,summary off)
 select exists(select from public.lending_loans l join public.lending_items i on i.id=l.item_id
   where l.borrower_id=pg_temp.fixture_id(1142) and l.borrower_visible and l.state='out' and l.handed_over_at is not null
   and l.due_on=date '2042-03-07' and private.lending_pair(i,l));
rollback;
\echo PASS populated due query plans

begin;
insert into auth.users(id) values(pg_temp.fixture_id(77));
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(pg_temp.fixture_id(77),(select id from public.chapters where slug='west'),'Consent fixture','full','approved',current_date);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(77)::text,true);
do $$ declare s jsonb; prev uuid; restricted uuid; service_before timestamptz; p private.chosen_reminder_prefs;
begin
 set local role authenticated;
 s:=public.my_chosen_reminders(); prev:=(s->>'consentEpoch')::uuid;
 perform public.set_chosen_reminder('service',true,prev,0);
 perform public.set_chosen_reminder('borrowed',true,prev,1);
 reset role;
 update private.chosen_reminder_prefs set last_claimed_day=current_date,open_key=gen_random_uuid() where member_id=auth.uid();
 select service_enabled_at into strict service_before from private.chosen_reminder_prefs where member_id=auth.uid();
 update public.members set status='family' where id=auth.uid();
 select consent_epoch into strict restricted from private.chosen_reminder_authority where member_id=auth.uid();
 assert restricted<>prev;
 select * into strict p from private.chosen_reminder_prefs where member_id=auth.uid();
 assert p.service_enabled_at=service_before and p.borrowed_enabled_at is null and p.revision=3
   and p.open_key is null and p.last_claimed_day=current_date;
 update public.members set status='full' where id=auth.uid();
 set local role authenticated;
 s:=public.my_chosen_reminders();
 assert (s->>'consentEpoch')::uuid not in (restricted,prev) and not (s->>'borrowed')::boolean;
 assert public.set_chosen_reminder('borrowed',true,prev,2)->>'outcome'='conflict';
 reset role;
 update public.members set posting_rules_accepted_on=null where id=auth.uid();
 select * into strict p from private.chosen_reminder_prefs where member_id=auth.uid();
 assert p.revision=4 and p.service_enabled_at is null and p.borrowed_enabled_at is null and p.last_claimed_day=current_date;
 update public.members set posting_rules_accepted_on=current_date where id=auth.uid();
 set local role authenticated;
 s:=public.my_chosen_reminders();
 assert s->>'revision'='4' and not (s->>'service')::boolean;
 reset role;
 update public.members set account_deleted_on=current_date where id=auth.uid();
 set local role authenticated;
 begin perform public.my_chosen_reminders(); raise exception 'anonymised roster was accepted';
 exception when raise_exception then if sqlerrm<>'D09_ACCOUNT' then raise; end if; end;
end $$;
rollback;
\echo PASS actual Family, posting-rules and roster changes clear opt-ins and keys while retaining the claimed day

begin;
insert into auth.users(id) values(pg_temp.fixture_id(77));
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(pg_temp.fixture_id(77),(select id from public.chapters where slug='west'),'Revision fixture','full','approved',current_date);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(77)::text,true);
do $$ declare old_epoch uuid; fresh jsonb;
begin
 old_epoch:=(public.my_chosen_reminders()->>'consentEpoch')::uuid;
 insert into private.chosen_reminder_prefs(member_id,service_enabled_at,revision) values(auth.uid(),now(),2147483647);
 set local role authenticated;
 begin perform public.set_chosen_reminder('service',false,old_epoch,2147483647);raise exception 'overflow command accepted';
 exception when raise_exception then if sqlerrm<>'D09_INVALID' then raise;end if;end;
 reset role;
 update public.members set approval='suspended' where id=auth.uid();
 update public.members set approval='approved' where id=auth.uid();
 set local role authenticated;
 fresh:=public.my_chosen_reminders();
 assert (fresh->>'consentEpoch')::uuid<>old_epoch and fresh->>'service'='false';
 assert public.set_chosen_reminder('service',true,old_epoch,2147483647)->>'outcome'='conflict';
 assert public.set_chosen_reminder('service',true,(fresh->>'consentEpoch')::uuid,(fresh->>'revision')::int)->>'outcome'='saved';
end $$;
rollback;
\echo PASS an exhausted old revision cannot prevent capability withdrawal and fresh opt-in

begin;
insert into auth.users(id) values(pg_temp.fixture_id(77));
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(pg_temp.fixture_id(77),(select id from public.chapters where slug='west'),'Rejoin fixture','full','approved',current_date);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(77)::text,true);
do $$ declare orig uuid; lost uuid; restored uuid;
begin
 orig:=(public.my_chosen_reminders()->>'consentEpoch')::uuid;
 delete from public.members where id=auth.uid();
 select consent_epoch into strict lost from private.chosen_reminder_authority where member_id=auth.uid();
 assert lost<>orig;
 insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
 values(auth.uid(),(select id from public.chapters where slug='west'),'Rejoined fixture','full','approved',current_date);
 restored:=(public.my_chosen_reminders()->>'consentEpoch')::uuid;
 assert restored<>lost and restored<>orig,'An issued generation must rotate when a deleted membership is re-created';
end $$;
rollback;
\echo PASS restored membership rotates issued authority after deletion of the roster row
