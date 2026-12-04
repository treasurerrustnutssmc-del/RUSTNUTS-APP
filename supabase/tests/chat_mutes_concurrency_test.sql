-- Two real connections: each race must wait, then observe the winner's committed result.
\set ON_ERROR_STOP 1
set plpgsql.check_asserts = on;
create extension if not exists dblink;
create function pg_temp.mute_waits(holder int,waiter int) returns boolean language plpgsql as $$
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
begin
 perform dblink_connect('mute_a',dsn); perform dblink_connect('mute_b',dsn);
 perform dblink_exec('mute_a','set statement_timeout=''10s''');
 perform dblink_exec('mute_b','set statement_timeout=''10s''');
 select pid into a from dblink('mute_a','select pg_backend_pid()') as t(pid int);
 select pid into b from dblink('mute_b','select pg_backend_pid()') as t(pid int);
 perform dblink_exec('mute_a',format($q$
  insert into auth.users(id,email_confirmed_at) values(%L,now()),(%L,now());
  insert into public.members(id,chapter_id,full_name,status,approval)
   select m,id,'Mute race','full','approved' from public.chapters cross join unnest(array[%L,%L]::uuid[]) m where slug='west';
  insert into public.push_devices(token,member_id,platform) values(%L,%L,'android');
  insert into private.app_settings(key,value) values('push_enabled','true') on conflict(key) do update set value='true';
  set request.jwt.claim.sub=%L;
 $q$,sender,reader,sender,reader,'ExponentPushToken['||reader||']',reader,sender));
 select id into chat from dblink('mute_a',format('select public.open_direct_chat(%L)',reader)) as t(id uuid);
 perform dblink_exec('mute_b',format('set request.jwt.claim.sub=%L',reader));

 -- Message enqueue wins: mute waits, then cancels the committed queued row.
 perform dblink_exec('mute_a','begin;set local role authenticated');
 select id into msg from dblink('mute_a',format('select public.send_message(%L,''Enqueue wins'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('mute_a','set constraints all immediate');
 perform dblink_send_query('mute_b',format('select public.set_chat_mute(%L,''forever'')',chat));
 waited:=pg_temp.mute_waits(a,b);
 perform dblink_exec('mute_a','commit');
 perform * from dblink_get_result('mute_b') as t(result jsonb);
 perform * from dblink_get_result('mute_b') as t(result jsonb);
 assert waited,'mute must wait for an already-enqueueing message';
 assert (select status from private.push_outbox where member_id=reader and dedupe_key='chat:'||msg)='skipped',
  'mute cancels work committed while it waited';

 -- Mute wins: deferred enqueue waits, then emits no row for that reader.
 perform dblink_exec('mute_b','begin;set local role authenticated');
 perform * from dblink('mute_b',format('select public.set_chat_mute(%L,''forever'')',chat)) as t(result jsonb);
 perform dblink_send_query('mute_a',format('select public.send_message(%L,''Mute wins'',''[]''::jsonb,null)',chat));
 waited:=pg_temp.mute_waits(b,a);
 perform dblink_exec('mute_b','commit');
 select id into msg from dblink_get_result('mute_a') as t(id uuid);
 perform * from dblink_get_result('mute_a') as t(id uuid);
 assert waited,'enqueue must wait for a saving mute';
 assert not exists(select 1 from private.push_outbox where member_id=reader and dedupe_key='chat:'||msg),
  'the post-wait snapshot sees the committed mute';

 -- Dispatch also waits for mute, then excludes already queued work.
 perform * from dblink('mute_b',format('select public.set_chat_mute(%L,''off'')',chat)) as t(result jsonb);
 select id into msg from dblink('mute_a',format('select public.send_message(%L,''Queued before mute'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('mute_b','begin;set local role authenticated');
 perform * from dblink('mute_b',format('select public.set_chat_mute(%L,''forever'')',chat)) as t(result jsonb);
 perform dblink_send_query('mute_a','select public.push_take(1000)');
 waited:=pg_temp.mute_waits(b,a);
 perform dblink_exec('mute_b','commit');
 select value into result from dblink_get_result('mute_a') as t(value jsonb);
 perform * from dblink_get_result('mute_a') as t(value jsonb);
 assert waited,'dispatch must wait for an in-flight mute before taking outbox locks';
 assert jsonb_array_length(result->'messages')=0,'dispatch cannot return the muted alert';

 -- Dispatch wins: this is the documented hand-off boundary; mute cannot recall sending rows.
 perform * from dblink('mute_b',format('select public.set_chat_mute(%L,''off'')',chat)) as t(result jsonb);
 select id into sent_msg from dblink('mute_a',format('select public.send_message(%L,''Handed off'',''[]''::jsonb,null)',chat)) as t(id uuid);
 perform dblink_exec('mute_a','begin');
 select value into result from dblink('mute_a','select public.push_take(1000)') as t(value jsonb);
 assert jsonb_array_length(result->'messages')=1;
 perform dblink_send_query('mute_b',format('select public.set_chat_mute(%L,''forever'')',chat));
 waited:=pg_temp.mute_waits(a,b);
 perform dblink_exec('mute_a','commit');
 perform * from dblink_get_result('mute_b') as t(result jsonb);
 perform * from dblink_get_result('mute_b') as t(result jsonb);
 assert waited,'mute serializes behind a dispatch that already won';
 assert (select status from private.push_outbox where member_id=reader and dedupe_key='chat:'||sent_msg)='sending',
  'handed-off notification cannot be recalled';
 perform dblink_exec('mute_a',format('delete from public.conversations where id=%L;delete from auth.users where id in(%L,%L)',chat,sender,reader));
 perform dblink_disconnect('mute_a');perform dblink_disconnect('mute_b');
end $race$;
\echo 'CHAT MUTE CONCURRENCY PASSED: enqueue/mute both orders, dispatch/mute both orders'
