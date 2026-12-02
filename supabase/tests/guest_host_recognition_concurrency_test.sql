-- Synthetic two-connection regression: staged uploads / proposals cannot cross a
-- host suspension and restoration without being permanently invalidated.
\set ON_ERROR_STOP 1
do $check$
declare
 dsn text:=format('dbname=%s host=%s port=%s user=%s',current_database(),coalesce(host(inet_server_addr()),split_part(current_setting('unix_socket_directories'),',',1)),current_setting('port'),session_user);
 event uuid:=gen_random_uuid(); host_id uuid:=gen_random_uuid(); offer uuid:=gen_random_uuid(); publication uuid:=gen_random_uuid();
 portrait uuid; bike uuid; recognition uuid; writer integer; waiter integer; blocked boolean; invalidated boolean; outcomes boolean[]:='{}';
begin
 if not exists(select 1 from pg_available_extensions where name='dblink') then
  raise notice 'Skipping host recognition concurrency checks because dblink is unavailable.';return;
 end if;
 create extension if not exists dblink;
 perform dblink_connect('recognition_writer',dsn);perform dblink_connect('recognition_status',dsn);
 perform dblink_exec('recognition_writer','set statement_timeout=''10s''');perform dblink_exec('recognition_status','set statement_timeout=''10s''');
 select pid into writer from dblink('recognition_writer','select pg_backend_pid()') as t(pid integer);
 select pid into waiter from dblink('recognition_status','select pg_backend_pid()') as t(pid integer);
 perform dblink_exec('recognition_writer',format($q$
  insert into auth.users(id,email_confirmed_at) values(%L,now());
  insert into public.members(id,chapter_id,full_name,status,approval) select %L,id,'Concurrent host','full','approved' from public.chapters where slug='west';
  insert into public.rides(id,title,source,website,category,starts_at) values(%L,'Synthetic recognition concurrency','app',true,'west',now()+interval '2 days');
  insert into public.charity_rides(ride_id,cause,places,jobs,website) values(%L,'Fixture',20,'{}',true);
  insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(%L,%L,%L,'Station',now()+interval '1 day');
  insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text)
   select %L,ride_id,id,host_id,'Host',place,departs_at,'' from private.ride_in_offers where id=%L;
  set request.jwt.claim.sub=%L;
 $q$,host_id,host_id,event,event,offer,event,host_id,publication,offer,host_id));
 for scenario in 1..2 loop
  portrait:=gen_random_uuid();bike:=gen_random_uuid();recognition:=gen_random_uuid();
  if scenario=2 then
   perform dblink_exec('recognition_writer',format($q$
    insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
    values(%L,%L,%L,'portrait',%L,repeat('a',64),80,60,200,now()),(%L,%L,%L,'bike',%L,repeat('b',64),80,60,200,now());
   $q$,portrait,publication,host_id,portrait::text||'.jpg',bike,publication,host_id,bike::text||'.jpg'));
  end if;
  perform dblink_exec('recognition_writer','begin');
  if scenario=1 then
   perform * from dblink('recognition_writer',format('select public.prepare_guest_meetup_media(%L,%L,''portrait'',repeat(''a'',64),80,60,200,%L)',publication,portrait,host_id)) as t(result jsonb);
  else
   perform * from dblink('recognition_writer',format('select public.propose_guest_meetup_recognition(%L,%L,%L,%L,''Blue bike'',true)',publication,recognition,portrait,bike)) as t(result uuid);
  end if;
  perform dblink_send_query('recognition_status',format($q$do $status$ begin
   update public.members set approval='suspended' where id=%L;
   update public.members set approval='approved' where id=%L;
  end $status$$q$,host_id,host_id));
  blocked:=false;
  for attempt in 1..100 loop blocked:=writer=any(pg_blocking_pids(waiter));exit when blocked;perform pg_sleep(0.01);end loop;
  perform dblink_exec('recognition_writer','commit');
  perform * from dblink_get_result('recognition_status') as t(result text);
  perform * from dblink_get_result('recognition_status') as t(result text);
  select revoked_at is not null into invalidated from private.guest_meetup_media where id=portrait;
  if scenario=2 then invalidated:=invalidated and exists(select 1 from private.guest_meetup_recognition where id=recognition and withdrawn_at is not null);end if;
  outcomes:=array_append(outcomes,blocked and coalesce(invalidated,false));
 end loop;
 -- Keep the reusable clean database free of the committed synthetic fixtures.
 perform dblink_exec('recognition_writer',format('delete from public.rides where id=%L;delete from public.members where id=%L;delete from auth.users where id=%L;delete from private.storage_purge where member_id=%L',event,host_id,host_id,host_id));
 perform dblink_disconnect('recognition_writer');perform dblink_disconnect('recognition_status');
 assert outcomes[1],'preparation must serialize with suspension and permanently revoke the newly committed upload';
 assert outcomes[2],'proposal must serialize with suspension and permanently withdraw the newly committed recognition';
end $check$;
\echo 'Host recognition concurrent prepare/propose and suspension checks passed'
