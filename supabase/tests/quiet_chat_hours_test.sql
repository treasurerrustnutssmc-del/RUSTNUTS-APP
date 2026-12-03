\set ON_ERROR_STOP 1
set plpgsql.check_asserts=on;
begin;
do $$begin
 assert to_regprocedure('public.set_quiet_chat_hours(boolean,text,text)') is not null,'Quiet hours RPC must exist';
end$$;
-- Independent minute oracle: retained only in tests to prove the bounded production path.
create function pg_temp.quiet_span_oracle(p_start text,p_end text,p_from timestamptz,p_until timestamptz)
returns boolean language sql stable as $$
 select p_from<=p_until and (
  p_until-p_from>=interval '50 hours'
  or private.quiet_chat_time(p_start,p_end,p_from)
  or exists(select 1 from generate_series(date_trunc('minute',p_from)+interval '1 minute',
    least(p_until,p_from+interval '50 hours'),interval '1 minute') at_time
    where private.quiet_chat_time(p_start,p_end,at_time)));
$$;
do $$declare started timestamptz; oracle_time interval; bounded_time interval; count_matches int;
begin
 -- Typical non-quiet unread lookback, repeated for recipients/messages. A relative budget
 -- tolerates slow hosts while detecting reintroduction of minute-by-minute work.
 started:=clock_timestamp();
 select count(*) into count_matches from generate_series(1,1000) n
 where pg_temp.quiet_span_oracle('22:00','07:00','2026-12-03 20:00Z'::timestamptz+n*interval '1 second','2026-12-04 07:00Z');
 oracle_time:=clock_timestamp()-started;
 started:=clock_timestamp();
 select count(*) into count_matches from generate_series(1,1000) n
 where private.quiet_chat_span('22:00','07:00','2026-12-03 20:00Z'::timestamptz+n*interval '1 second','2026-12-04 07:00Z');
 bounded_time:=clock_timestamp()-started;
 assert bounded_time<oracle_time/4,'ordinary quiet-span checks must avoid per-minute work';
 raise notice 'Quiet span 1000-call budget: bounded %, minute oracle %',bounded_time,oracle_time;
end$$;
do $$declare row record; expected boolean; actual boolean; checked int:=0;
begin
 for row in
  select w.starts,w.ends,p.pivot+o.minutes*interval '1 minute'+interval '0.123456 second' as first_at,
    p.pivot+o.minutes*interval '1 minute'+interval '0.123456 second'+d.seconds*interval '1 second' as last_at
  from (values ('00:00','00:01'),('01:59','02:00'),('02:00','02:01'),('02:15','02:45'),
    ('02:30','03:00'),('02:59','03:01'),('03:00','03:01'),('09:00','17:00'),
    ('22:00','07:00'),('23:59','00:00'),('03:00','02:30'),('00:01','00:00')) w(starts,ends)
  cross join (values ('2026-04-04 16:00Z'::timestamptz),('2026-10-03 16:00Z'::timestamptz),('2026-12-03 16:00Z'::timestamptz)) p(pivot)
  cross join unnest(array[-180,-120,-61,-60,-31,-1,0,1,29,30,59,60,61,120,180]) o(minutes)
  cross join unnest(array[-1,0,0.000001,59.999999,60,900,3600,7200,43200,176400,180000]::numeric[]) d(seconds)
 loop
  expected:=pg_temp.quiet_span_oracle(row.starts,row.ends,row.first_at,row.last_at);
  actual:=private.quiet_chat_span(row.starts,row.ends,row.first_at,row.last_at);
  assert actual is not distinct from expected,format('span differs from oracle: % to %, % through %',row.starts,row.ends,row.first_at,row.last_at);
  checked:=checked+1;
 end loop;
 -- Exact transition microseconds, without the fractional-time matrix's offset.
 assert private.quiet_chat_span('02:00','02:01','2026-04-04 15:59:59.999999Z','2026-04-04 16:00Z');
 assert not private.quiet_chat_span('02:00','03:00','2026-10-03 15:59:59.999999Z','2026-10-03 16:00Z');
 assert private.quiet_chat_span('03:00','03:01','2026-10-03 15:59:59.999999Z','2026-10-03 16:00Z');
 raise notice 'Quiet span matches minute oracle for % ordinary/DST/overnight cases',checked;
end$$;
do $$declare started timestamptz; baseline interval; scheduled interval; chat uuid:='26000000-0000-0000-0000-000000000098';
begin
 -- Full message trigger: 50 recipients each with 100 unread lines, all outside a quiet
 -- window that starts an hour from now. The global notification gate covers this work.
 insert into auth.users(id,email_confirmed_at)
 select md5('quiet-span-stack-'||n)::uuid,now() from generate_series(0,50) n;
 insert into public.members(id,chapter_id,full_name,status,approval)
 select md5('quiet-span-stack-'||n)::uuid,(select id from public.chapters where slug='west'),
  'Quiet stack '||n,'full','approved' from generate_series(0,50) n;
 insert into public.conversations(id,kind,name,created_by)
 values(chat,'group','Quiet span workload',md5('quiet-span-stack-0')::uuid);
 insert into public.conversation_members(conversation_id,member_id)
 select chat,md5('quiet-span-stack-'||n)::uuid from generate_series(0,50) n;
 insert into public.messages(conversation_id,author_id,body,created_at)
 select chat,md5('quiet-span-stack-0')::uuid,'Unread '||n,clock_timestamp()-interval '11 hours'+n*interval '1 minute'
 from generate_series(1,100) n;
 set constraints all immediate;
 insert into public.push_devices(member_id,token,platform)
 select md5('quiet-span-stack-'||n)::uuid,'ExponentPushToken[quiet-span-stack-'||n||']','android' from generate_series(1,50) n;
 started:=clock_timestamp();
 insert into public.messages(conversation_id,author_id,body)
 values(chat,md5('quiet-span-stack-0')::uuid,'Workload before schedules');
 baseline:=clock_timestamp()-started;
 insert into private.quiet_chat_hours(member_id,enabled,starts,ends)
 select md5('quiet-span-stack-'||n)::uuid,true,
  to_char((clock_timestamp()+interval '1 hour') at time zone 'Australia/Melbourne','HH24:MI'),
  to_char((clock_timestamp()+interval '2 hours') at time zone 'Australia/Melbourne','HH24:MI') from generate_series(1,50) n;
 insert into private.quiet_chat_hours_history(member_id,starts,ends,active_from)
 select h.member_id,h.starts,h.ends,clock_timestamp()-interval '1 day' from private.quiet_chat_hours h
 join public.conversation_members cm on cm.member_id=h.member_id and cm.conversation_id=chat;
 started:=clock_timestamp();
 insert into public.messages(conversation_id,author_id,body)
 values(chat,md5('quiet-span-stack-0')::uuid,'Workload with schedules');
 scheduled:=clock_timestamp()-started;
 assert scheduled<greatest(baseline*8,interval '1 second'),'quiet schedules must not multiply shared-gate message work';
 assert (select count(*) from private.push_outbox where data->>'chatId'=chat::text)=100,'both normal pushes reach all 50 recipients';
 raise notice 'Quiet full-trigger budget: scheduled %, baseline %',scheduled,baseline;
 -- Avoid carrying the workload's queue/phones into later dispatch assertions.
 delete from public.conversations where id=chat;
 delete from private.push_outbox where member_id in(select md5('quiet-span-stack-'||n)::uuid from generate_series(0,50) n);
 delete from auth.users where id in(select md5('quiet-span-stack-'||n)::uuid from generate_series(0,50) n);
 set constraints all deferred;
end$$;
insert into auth.users(id,email_confirmed_at)
select ('26000000-0000-0000-0000-00000000000'||n)::uuid,now() from generate_series(1,4) n;
insert into public.members(id,chapter_id,full_name,road_name,status,approval)
select ('26000000-0000-0000-0000-00000000000'||n)::uuid,(select id from public.chapters where slug='west'),
 'Quiet'||n,'Quiet'||n,case when n=3 then 'family'::public.member_status else 'full'::public.member_status end,
 case when n=4 then 'pending'::public.approval_state else 'approved'::public.approval_state end
from generate_series(1,4) n;
insert into public.push_devices(token,member_id,platform)
select 'ExponentPushToken['||id||']',id,'android' from public.members where id::text like '26000000%';
insert into public.conversations(id,kind,name,created_by)
values('26000000-0000-0000-0000-000000000010','group','Quiet test','26000000-0000-0000-0000-000000000001');
insert into public.conversation_members(conversation_id,member_id)
select '26000000-0000-0000-0000-000000000010',('26000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,2) n;
create function pg_temp.reader() returns uuid language sql as $$select '26000000-0000-0000-0000-000000000002'::uuid$$;
create function pg_temp.chat() returns uuid language sql as $$select '26000000-0000-0000-0000-000000000010'::uuid$$;
create function pg_temp.value_as(who uuid,stmt text) returns text language plpgsql as $$
declare result text;
begin
 perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true);set local role authenticated;
 execute stmt into result;reset role;perform set_config('request.jwt.claim.sub','',true);return result;
end$$;
create function pg_temp.try_as(who uuid,stmt text) returns text language plpgsql as $$
begin perform pg_temp.value_as(who,stmt);return null;exception when others then return sqlerrm;end$$;
create function pg_temp.quiet(on_off boolean) returns jsonb language sql as $$
select pg_temp.value_as(pg_temp.reader(),format('select public.set_quiet_chat_hours(%L,%L,%L)',on_off,
 to_char((clock_timestamp()-interval '1 minute') at time zone 'Australia/Melbourne','HH24:MI'),
 to_char((clock_timestamp()+interval '2 minutes') at time zone 'Australia/Melbourne','HH24:MI')))::jsonb;
$$;
create function pg_temp.send(body text) returns uuid language plpgsql as $$
declare msg uuid;
begin
 msg:=pg_temp.value_as('26000000-0000-0000-0000-000000000001',format('select public.send_message(%L,%L,''[]''::jsonb,null)',pg_temp.chat(),body))::uuid;
 set constraints all immediate;set constraints all deferred;return msg;
end$$;

do $$declare response jsonb;bad text;
begin
 response:=pg_temp.value_as(pg_temp.reader(),'select public.my_quiet_chat_hours()')::jsonb;
 assert response->>'memberId'=pg_temp.reader()::text and response->'settings'='{"enabled":false,"start":"","end":""}'::jsonb,'default off, no chosen times';
 assert pg_temp.try_as(null,'select public.my_quiet_chat_hours()')='Sign in first.';
 assert pg_temp.try_as('26000000-0000-0000-0000-000000000004','select public.my_quiet_chat_hours()')='Only approved members can do that.';
 assert pg_temp.try_as('26000000-0000-0000-0000-000000000003','select public.set_quiet_chat_hours(true,''22:00'',''07:00'')') is null,'Family can opt in';
 foreach bad in array array['','7:00','24:00','12:60','22:00'] loop
  assert pg_temp.try_as(pg_temp.reader(),format('select public.set_quiet_chat_hours(true,%L,''22:00'')',bad))=
    'Choose different start and end times in HH:mm format (00:00 to 23:59).','invalid or equal hours refused';
 end loop;
 assert pg_temp.try_as(pg_temp.reader(),'select public.set_quiet_chat_hours(null,''22:00'',''07:00'')') is not null;
 assert not has_table_privilege('authenticated','private.quiet_chat_hours','SELECT'),'no bulk preference reads';
 assert not has_table_privilege('authenticated','private.quiet_chat_hours_history','SELECT'),'no schedule history disclosure';
 assert not has_function_privilege('anon','public.my_quiet_chat_hours()','EXECUTE');
 assert not has_function_privilege('authenticated','private.quiet_chat_suppresses(uuid,timestamptz,timestamptz)','EXECUTE');
 assert (pg_temp.value_as('26000000-0000-0000-0000-000000000001','select public.my_quiet_chat_hours()')::jsonb->'settings'->>'enabled')='false','another member sees only own default';
end$$;

do $$begin
 assert private.quiet_chat_time('22:00','07:00','2026-12-03 11:00Z');
 assert not private.quiet_chat_time('22:00','07:00','2026-12-03 20:00Z');
 assert private.quiet_chat_time('09:00','17:00','2026-12-02 22:00Z');
 assert not private.quiet_chat_time('09:00','17:00','2026-12-03 06:00Z');
 assert private.quiet_chat_time('02:15','02:45','2026-04-04 15:20Z');
 assert private.quiet_chat_time('02:15','02:45','2026-04-04 16:20Z');
 assert not private.quiet_chat_time('02:15','02:45','2026-04-04 15:45Z');
 assert not private.quiet_chat_time('02:15','02:45','2026-04-04 16:45Z');
 assert not private.quiet_chat_span('02:15','02:45','2026-10-03 15:59:59Z','2026-10-03 16:59:59Z'),'spring skip does not invent quiet minutes';
 assert private.quiet_chat_span('02:15','02:45','2026-04-04 15:45Z','2026-04-04 16:30Z'),'fall repetition is found in delayed work';
 assert not private.quiet_chat_span('09:00','17:00','2026-12-03 06:00Z','2026-12-03 06:00:30Z'),'end is exclusive';
end$$;

do $$declare before_msg uuid;quiet_msg uuid;fresh_msg uuid;tag_msg uuid;result jsonb;
begin
 before_msg:=pg_temp.send('Before quiet');
 assert exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||before_msg),'ordinary enqueue before opt-in';
 perform pg_temp.quiet(true);
 assert (select status from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||before_msg)='skipped','opt-in cancels waiting chat';
 quiet_msg:=pg_temp.send('Quiet interval content');tag_msg:=pg_temp.send('@Quiet2 quiet tag');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key in('chat:'||quiet_msg,'chat:'||tag_msg)),'messages and tags suppressed at enqueue';
 assert exists(select 1 from public.messages where id=quiet_msg and removed_at is null),'quiet message still readable';
 assert not exists(select 1 from public.chat_reads where member_id=pg_temp.reader() and conversation_id=pg_temp.chat()),'unread stays unread';
 assert not private.chat_push_suppressed(pg_temp.reader(),jsonb_build_object('kind','ride_alert'),clock_timestamp()),'ride alert untouched';
 assert not private.chat_push_suppressed(pg_temp.reader(),jsonb_build_object('kind','emergency'),clock_timestamp()),'emergency untouched';
 -- Rows prepared before the daily window are not delayed until the window ends.
 insert into private.push_outbox(member_id,dedupe_key,title,body,data,status,created_at)
 values(pg_temp.reader(),'quiet-held','old','old',jsonb_build_object('kind','tag','chatId',pg_temp.chat()),'held',clock_timestamp());
 perform public.push_take(500);
 assert (select status from private.push_outbox where dedupe_key='quiet-held')='skipped','held tags rechecked at dispatch';
 perform pg_temp.quiet(false);
 fresh_msg:=pg_temp.send('Fresh outside quiet');
 assert exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||fresh_msg),'normal notifications resume';
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||fresh_msg and body like '%Quiet interval content%'),'no stack backlog after disabling';
 -- Existing per-chat mute and categories remain authoritative.
 perform pg_temp.value_as(pg_temp.reader(),format('select public.set_chat_mute(%L,''forever'')',pg_temp.chat()));
 fresh_msg:=pg_temp.send('Per chat still muted');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||fresh_msg);
 perform pg_temp.value_as(pg_temp.reader(),format('select public.set_chat_mute(%L,''off'')',pg_temp.chat()));
 insert into public.notification_prefs(member_id,chat_messages,chat_tags) values(pg_temp.reader(),false,false)
 on conflict(member_id) do update set chat_messages=false,chat_tags=false;
 fresh_msg:=pg_temp.send('@Quiet2 categories off');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||fresh_msg),'quiet hours does not enable categories';
end$$;

do $$declare at_time timestamptz:=clock_timestamp();
begin
 -- Synthetic past revision: worker sleeps through the complete quiet window, then resumes.
 insert into private.quiet_chat_hours_history(member_id,starts,ends,active_from,active_until)
 values(pg_temp.reader(),'22:00','07:00','2026-12-01 00:00Z','2026-12-02 00:00Z');
 assert private.quiet_chat_suppresses(pg_temp.reader(),'2026-12-01 10:00Z','2026-12-01 21:00Z'),'pending pre-window work cannot backlog after the end';
 assert not private.quiet_chat_suppresses(pg_temp.reader(),'2026-12-01 20:00Z','2026-12-01 21:00Z'),'fresh work exactly at end resumes';
 update public.members set approval='suspended' where id=pg_temp.reader();
 assert pg_temp.try_as(pg_temp.reader(),'select public.set_quiet_chat_hours(false,'''','''')')='Only approved members can do that.';
 delete from auth.users where id=pg_temp.reader();
 assert not exists(select 1 from private.quiet_chat_hours where member_id=pg_temp.reader());
 assert not exists(select 1 from private.quiet_chat_hours_history where member_id=pg_temp.reader()),'account erasure clears schedule history';
end$$;
rollback;
\echo 'Quiet chat hours privacy, boundaries, DST, enqueue, dispatch and no-backlog checks passed'

-- Separate real connections verify the inherited transaction ordering.
-- Two real connections: each race must wait, then observe the winner's committed result.
\set ON_ERROR_STOP 1
set plpgsql.check_asserts = on;
create extension if not exists dblink;
create function pg_temp.quiet_waits(holder int,waiter int) returns boolean language plpgsql as $$
begin
 for attempt in 1..150 loop
  if holder=any(pg_blocking_pids(waiter)) then return true; end if;
  perform pg_sleep(0.01);
 end loop;
 return false;
end $$;
do $race$
declare
 dsn text:=format('dbname=%s host=%s port=%s user=%s',current_database(),coalesce(host(inet_server_addr()),split_part(current_setting('unix_socket_directories'),',',1)),current_setting('port'),session_user);
 sender uuid:=gen_random_uuid(); reader uuid:=gen_random_uuid(); chat uuid; msg uuid; sent_msg uuid;
 a int; b int; waited boolean; result jsonb;
 quiet_start text:=to_char(clock_timestamp() at time zone 'Australia/Melbourne','HH24:MI');
 quiet_end text:=to_char((clock_timestamp()+interval '30 minutes') at time zone 'Australia/Melbourne','HH24:MI');
begin
 perform dblink_connect('quiet_a',dsn); perform dblink_connect('quiet_b',dsn);
 perform dblink_exec('quiet_a','set statement_timeout=''10s''');
 perform dblink_exec('quiet_b','set statement_timeout=''10s''');
 select pid into a from dblink('quiet_a','select pg_backend_pid()') as t(pid int);
 select pid into b from dblink('quiet_b','select pg_backend_pid()') as t(pid int);
 perform dblink_exec('quiet_a',format($q$
  insert into auth.users(id,email_confirmed_at) values(%L,now()),(%L,now());
  insert into public.members(id,chapter_id,full_name,status,approval)
   select m,id,'Mute race','full','approved' from public.chapters cross join unnest(array[%L,%L]::uuid[]) m where slug='west';
  insert into public.push_devices(token,member_id,platform) values(%L,%L,'android');
  insert into private.app_settings(key,value) values('push_enabled','true') on conflict(key) do update set value='true';
  set request.jwt.claim.sub=%L;
 $q$,sender,reader,sender,reader,'ExponentPushToken['||reader||']',reader,sender));
 select id into chat from dblink('quiet_a',format('select public.open_direct_chat(%L)',reader)) as t(id uuid);
 perform dblink_exec('quiet_b',format('set request.jwt.claim.sub=%L',reader));

 -- Message enqueue wins: mute waits, then cancels the committed queued row.
 perform dblink_exec('quiet_a','begin;set local role authenticated');
 select id into msg from dblink('quiet_a',format('select public.send_message(%L,''Enqueue wins'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('quiet_a','set constraints all immediate');
 perform dblink_send_query('quiet_b',format('select public.set_quiet_chat_hours(true,%L,%L)',quiet_start,quiet_end));
 waited:=pg_temp.quiet_waits(a,b);
 perform dblink_exec('quiet_a','commit');
 perform * from dblink_get_result('quiet_b') as t(result jsonb);
 perform * from dblink_get_result('quiet_b') as t(result jsonb);
 assert waited,'mute must wait for an already-enqueueing message';
 assert (select status from private.push_outbox where member_id=reader and dedupe_key='chat:'||msg)='skipped',
  'mute cancels work committed while it waited';

 -- Mute wins: deferred enqueue waits, then emits no row for that reader.
 perform dblink_exec('quiet_b','begin;set local role authenticated');
 perform * from dblink('quiet_b',format('select public.set_quiet_chat_hours(true,%L,%L)',quiet_start,quiet_end)) as t(result jsonb);
 perform dblink_send_query('quiet_a',format('select public.send_message(%L,''Mute wins'',''[]''::jsonb,null)',chat));
 waited:=pg_temp.quiet_waits(b,a);
 perform dblink_exec('quiet_b','commit');
 select id into msg from dblink_get_result('quiet_a') as t(id uuid);
 perform * from dblink_get_result('quiet_a') as t(id uuid);
 assert waited,'enqueue must wait for a saving mute';
 assert not exists(select 1 from private.push_outbox where member_id=reader and dedupe_key='chat:'||msg),
  'the post-wait snapshot sees the committed mute';

 -- Dispatch also waits for mute, then excludes already queued work.
 perform * from dblink('quiet_b',format('select public.set_quiet_chat_hours(false,%L,%L)',quiet_start,quiet_end)) as t(result jsonb);
 select id into msg from dblink('quiet_a',format('select public.send_message(%L,''Queued before mute'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('quiet_b','begin;set local role authenticated');
 perform * from dblink('quiet_b',format('select public.set_quiet_chat_hours(true,%L,%L)',quiet_start,quiet_end)) as t(result jsonb);
 perform dblink_send_query('quiet_a','select public.push_take(1000)');
 waited:=pg_temp.quiet_waits(b,a);
 perform dblink_exec('quiet_b','commit');
 select value into result from dblink_get_result('quiet_a') as t(value jsonb);
 perform * from dblink_get_result('quiet_a') as t(value jsonb);
 assert waited,'dispatch must wait for an in-flight mute before taking outbox locks';
 assert jsonb_array_length(result->'messages')=0,'dispatch cannot return the muted alert';

 -- Dispatch wins: this is the documented hand-off boundary; mute cannot recall sending rows.
 perform * from dblink('quiet_b',format('select public.set_quiet_chat_hours(false,%L,%L)',quiet_start,quiet_end)) as t(result jsonb);
 select id into sent_msg from dblink('quiet_a',format('select public.send_message(%L,''Handed off'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('quiet_a','begin');
 select value into result from dblink('quiet_a','select public.push_take(1000)') as t(value jsonb);
 assert jsonb_array_length(result->'messages')=1;
 perform dblink_send_query('quiet_b',format('select public.set_quiet_chat_hours(true,%L,%L)',quiet_start,quiet_end));
 waited:=pg_temp.quiet_waits(a,b);
 perform dblink_exec('quiet_a','commit');
 perform * from dblink_get_result('quiet_b') as t(result jsonb);
 perform * from dblink_get_result('quiet_b') as t(result jsonb);
 assert waited,'mute serializes behind a dispatch that already won';
 assert (select status from private.push_outbox where member_id=reader and dedupe_key='chat:'||sent_msg)='sending',
  'handed-off notification cannot be recalled';
 perform dblink_exec('quiet_a',format('delete from public.conversations where id=%L;delete from auth.users where id in(%L,%L)',chat,sender,reader));
 perform dblink_disconnect('quiet_a');perform dblink_disconnect('quiet_b');
end $race$;
\echo 'QUIET HOURS CONCURRENCY PASSED: enqueue/mute both orders, dispatch/mute both orders'
