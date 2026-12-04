-- Run on a disposable local database using three real PostgreSQL connections.
-- No timing-only pass or extension skip. The third session identifies the blocker.
\set ON_ERROR_STOP on
set plpgsql.check_asserts=on;
create extension if not exists dblink;

create function pg_temp.buddy_race(label text, first_sql text, second_sql text, expected text, finish text default 'commit',release_at timestamptz default null) returns void
language plpgsql as $$
declare writer int; waiter int; blocked boolean; outcome text; failure text;
begin
 select pid into writer from dblink('buddy_first','select pg_backend_pid()') as w(pid int);
 select pid into waiter from dblink('buddy_second','select pg_backend_pid()') as w(pid int);
 perform dblink_exec('buddy_first','begin');
 perform dblink_exec('buddy_first',first_sql);
 perform dblink_send_query('buddy_second',second_sql);
 for attempt in 1..300 loop
  blocked:=writer=any(pg_blocking_pids(waiter)); exit when blocked; perform pg_sleep(0.01);
 end loop;
 if blocked and release_at is not null then perform pg_sleep(greatest(0,extract(epoch from release_at-clock_timestamp()))); end if;
 perform dblink_exec('buddy_first',finish);
 begin select result into outcome from dblink_get_result('buddy_second') as w(result text);
 exception when others then failure:=sqlerrm; end;
 perform * from dblink_get_result('buddy_second') as w(result text);
 assert blocked,format('%s did not observe writer %s blocking waiter %s',label,writer,waiter);
 assert coalesce(failure,outcome) is not distinct from expected,
  format('%s expected %L received %L',label,expected,coalesce(failure,outcome));
 raise notice 'PASS % | observer % | writer % blocked waiter % | % | result %',label,pg_backend_pid(),writer,waiter,finish,coalesce(failure,outcome);
end $$;

do $race$
declare
 dsn text:=format('dbname=%L host=%L port=%L user=%L',current_database(),coalesce(host(inet_server_addr()),split_part(current_setting('unix_socket_directories'),',',1)),current_setting('port'),session_user);
 ride uuid:=gen_random_uuid(); host uuid:=gen_random_uuid(); organiser uuid:=gen_random_uuid();
 publication uuid:=gen_random_uuid(); alternate uuid:=gen_random_uuid(); offer uuid:=gen_random_uuid();
 p1 uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid();
 photo_req uuid:=gen_random_uuid(); version_id uuid:=gen_random_uuid(); portrait uuid:=gen_random_uuid(); bike uuid:=gen_random_uuid(); issue text;
 deadline timestamptz; lock_version text; restart_photo text; deletion_actor uuid:=gen_random_uuid(); lapsed uuid:=gen_random_uuid();
 actor_pid int; deletion_pid int; observer_block boolean; actor_done boolean;
 r3 uuid:=gen_random_uuid(); g1 uuid; g2 uuid; booking uuid; fail text:='This introduction is unavailable.';
 a text:=encode(sha256(convert_to(p1::text,'UTF8')),'hex'); b text:=encode(sha256(convert_to(p2::text,'UTF8')),'hex'); req1 text; req2 text; get1 text; offer1 text; offer2 text; confirm2 text; cancel2 text;
 select_first text; select_second text; first_status text; capacity_before jsonb; unchanged jsonb;
begin
 perform dblink_connect('buddy_first',dsn); perform dblink_connect('buddy_second',dsn);
 perform dblink_exec('buddy_first',$q$set statement_timeout='12s'$q$); perform dblink_exec('buddy_second',$q$set statement_timeout='12s'$q$);
 perform dblink_exec('buddy_first',format($q$
 insert into auth.users(id,email_confirmed_at) values(%1$L,now()),(%2$L,now());
 insert into public.members(id,chapter_id,full_name,status,approval) select x,c.id,'Race fixture','full','approved'
 from public.chapters c cross join unnest(array[%1$L,%2$L]::uuid[]) x where c.slug='west';
 insert into public.positions(member_id,chapter_id,role,started_on) select %2$L,id,'ride_committee',current_date-10 from public.chapters where slug='west';
 insert into public.rides(id,source,website,title,starts_at,category) values(%3$L,'app',true,'Synthetic race',now()+interval '2 days','west');
 insert into public.charity_rides(ride_id,cause,jobs,places,website) values(%3$L,'Synthetic cause',array['BBQ'],12,true);
 insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(%4$L,%3$L,%1$L,'Fixture station',now()+interval '1 day');
 insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
 select x,%3$L,o.id,%1$L,'Fixture host',o.place,o.departs_at,'',now(),%2$L from private.ride_in_offers o
 cross join unnest(array[%5$L,%6$L]::uuid[]) x where o.id=%4$L;
 do $book$ begin
 perform public.book_guest_event_pass(%3$L,%7$L,%9$L,'{"name":"Fixture A","email":"race-a@example.invalid","riding":false,"pillion":false,"guests":0,"job":"BBQ","guestNames":"","phone":"","notes":""}');
 perform public.book_guest_event_pass(%3$L,%8$L,%10$L,'{"name":"Fixture B","email":"race-b@example.invalid","riding":true,"pillion":false,"guests":0,"job":null,"guestNames":"","phone":"","notes":""}');
 perform public.set_guest_meetup_joined(%3$L,%9$L,%5$L,true,'A',1);
 perform public.set_guest_meetup_joined(%3$L,%10$L,%5$L,true,'B',1);
 end $book$;
 $q$,host,organiser,ride,offer,publication,alternate,p1,p2,a,b));
 select selection_id into g1 from private.guest_meetup_rsvps where pass_request_id=p1;
 select selection_id into g2 from private.guest_meetup_rsvps where pass_request_id=p2;
 select signup_id into booking from private.guest_event_passes where request_id=p1;
 capacity_before:=public.guest_charity_events(ride)->0->'placesLeft';
 req1:=format('public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,a,publication,g1,r1);
 req2:=format('public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,b,publication,g2,r2);
 get1:=format('public.guest_event_pass_state(%L,%L)',ride,a);
 offer1:=format('public.offer_guest_ride_buddy(%L,%L,null,true)',ride,r1);
 offer2:=format('public.offer_guest_ride_buddy(%L,%L,null,true)',ride,r2);
 confirm2:=format('public.confirm_guest_ride_buddy(%L,%L,null)',ride,r2);
 cancel2:=format('public.cancel_guest_ride_buddy(%L,%L,%L)',ride,b,r2);

 perform pg_temp.buddy_race('lost response, same request',format('do $$begin perform %s;end$$',req1),'select '||req1,'');
 perform pg_temp.buddy_race('two request IDs for one pass',format('do $$begin perform %s;end$$',req1),
 'select '||replace(req1,r1::text,r3::text),fail);
 perform dblink_exec('buddy_first',format('do $$begin perform %s;end$$',req2));
 perform dblink_exec('buddy_second',format('set request.jwt.claim.sub=%L',host));
 select_first:=format('set local request.jwt.claim.sub=%L; do $$begin perform %s;end$$',host,offer1);
 perform pg_temp.buddy_race('two bookings claim one host',select_first,'select '||offer2,fail);
 assert (select count(*)=1 from private.guest_ride_buddy_requests where ride_id=ride and status='offered');
 perform pg_temp.buddy_race('rollback retains host slot',
 format('do $$begin perform public.cancel_guest_ride_buddy(%L,%L,%L);end$$',ride,a,r1),'select '||offer2,fail,'rollback');
 assert (select count(*)=2 from public.website_signups where ride_id=ride) and capacity_before=public.guest_charity_events(ride)->0->'placesLeft';
 assert (select selection_id=g1 from private.guest_meetup_rsvps where pass_request_id=p1);
 perform pg_temp.buddy_race('vacated slot goes to second booking',
 format('do $$begin perform public.cancel_guest_ride_buddy(%L,%L,%L);end$$',ride,a,r1),'select '||offer2,'');
 perform dblink_exec('buddy_second',format('set request.jwt.claim.sub=%L',organiser));
 perform pg_temp.buddy_race('organiser role removal before confirmation',
 format('update public.positions set ended_on=current_date where member_id=%L',organiser),'select '||confirm2,fail);
 perform dblink_exec('buddy_first',format('update public.positions set ended_on=null where member_id=%L',organiser));
 perform pg_temp.buddy_race('guest cancellation before confirmation',format('do $$begin perform %s;end$$',cancel2),'select '||confirm2,fail);
 r2:=gen_random_uuid();
 perform dblink_exec('buddy_first',format('set request.jwt.claim.sub=%L;do $$begin perform public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true); perform public.offer_guest_ride_buddy(%L,%L,null,true);end$$',host,ride,b,publication,g2,r2,ride,r2));
 perform pg_temp.buddy_race('confirmation before guest cancellation',
 format('set local request.jwt.claim.sub=%L;do $$begin perform public.confirm_guest_ride_buddy(%L,%L,null);end$$',organiser,ride,r2),
 format('select public.cancel_guest_ride_buddy(%L,%L,%L)',ride,b,r2),'');
 assert (select status='ended' from private.guest_ride_buddy_requests where id=r2);

 -- Signer reauthorisation waits on the in-flight withdrawal of the exact version.
 perform dblink_exec('buddy_first',format($q$
  insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
  select id,%1$L,%2$L,kind,id::text||'.jpg',repeat('a',64),60,80,200,now()
  from (values (%3$L::uuid,'portrait'),(%4$L::uuid,'bike')) pair(id,kind);
  insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by)
  values(%5$L,%1$L,%3$L,%4$L,'Fixture bike',now(),%6$L);
  set request.jwt.claim.sub=%2$L;
  do $$begin perform public.request_guest_ride_buddy(%7$L,%8$L,%1$L,%9$L,%10$L,true);end$$;
  set request.jwt.claim.sub=%6$L;

 $q$,publication,host,portrait,bike,version_id,organiser,ride,a,g1,photo_req));
 lock_version:=format('do $$begin perform 1 from private.guest_meetup_recognition where id=%L for update; end$$',version_id);
 -- The first optional photo choice is not yet on the request. Its own wait must
 -- also recheck the pass before a host offer becomes effective.
 deadline:=clock_timestamp()+interval '1 second';
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set expires_at=%L where request_id=%L',deadline,p1));
 perform dblink_exec('buddy_second',format('set request.jwt.claim.sub=%L',host));
 perform pg_temp.buddy_race('pass expires during first offer photo wait',lock_version,
  format('select public.offer_guest_ride_buddy(%L,%L,%L,true)',ride,photo_req,version_id),fail,'commit',deadline+interval '20 milliseconds');
 assert (select offered_at is null from private.guest_ride_buddy_requests where id=photo_req),'expired request was never offered';
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set expires_at=now()+interval ''4 days'' where request_id=%L',p1));
 select selection_id into g1 from private.guest_meetup_rsvps where pass_request_id=p1;
 photo_req:=gen_random_uuid();
 perform dblink_exec('buddy_first',format('set request.jwt.claim.sub=%L; do $$begin perform public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true); perform public.offer_guest_ride_buddy(%L,%L,%L,true);end$$',host,ride,a,publication,g1,photo_req,ride,photo_req,version_id));
 perform dblink_exec('buddy_second',format('set request.jwt.claim.sub=%L',organiser));
 -- Prove that the precondition check itself waits before any state change or media read.
 perform pg_temp.buddy_race('assignment eligibility waits for the pinned version',lock_version,
  format('select (private.lock_guest_buddy_member_request(%L,%L)).status',ride,photo_req),'offered');
 -- An unchanged version still cannot outlive the booking. The observer releases
 -- the actual wait only once the pass has crossed its clock cutoff.
 deadline:=clock_timestamp()+interval '1 second';
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set expires_at=%L where request_id=%L',deadline,p1));
 perform pg_temp.buddy_race('pass expires during confirmation photo wait',lock_version,
  format('select public.confirm_guest_ride_buddy(%L,%L,%L)',ride,photo_req,version_id),fail,'commit',deadline+interval '20 milliseconds');
 assert (select confirmed_at is null from private.guest_ride_buddy_requests where id=photo_req),'expired offer was never confirmed';

 -- Use a fresh consent for each restored pass lifetime, then confirm while valid.
 restart_photo:=format($q$
  update private.guest_event_passes set expires_at=now()+interval '4 days' where request_id=%1$L;
  set request.jwt.claim.sub=%2$L;
  do $$begin perform public.request_guest_ride_buddy(%3$L,%4$L,%5$L,(select selection_id from private.guest_meetup_rsvps where pass_request_id=%1$L),'NEW_REQUEST',true);
   perform public.offer_guest_ride_buddy(%3$L,'NEW_REQUEST',%6$L,true);end$$;
  set request.jwt.claim.sub=%7$L;
  do $$begin perform public.confirm_guest_ride_buddy(%3$L,'NEW_REQUEST',%6$L);end$$;
 $q$,p1,host,ride,a,publication,version_id,organiser);
 photo_req:=gen_random_uuid();
 perform dblink_exec('buddy_first',replace(restart_photo,'NEW_REQUEST',photo_req::text));
 deadline:=clock_timestamp()+interval '1 second';
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set expires_at=%L where request_id=%L',deadline,p1));
 perform pg_temp.buddy_race('pass expires during authorised media recheck',lock_version,
  format('select (public.guest_ride_buddy_media(%L,%L,%L,%L,%L,%L) is null)::text',ride,a,photo_req,publication,version_id,portrait),
  fail,'commit',deadline+interval '20 milliseconds');
 photo_req:=gen_random_uuid();
 perform dblink_exec('buddy_first',replace(restart_photo,'NEW_REQUEST',photo_req::text));
 select selection_id into g1 from private.guest_meetup_rsvps where pass_request_id=p1;
 req1:=format('public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,a,publication,g1,r1);
 issue:=format('select public.guest_ride_buddy_media(%L,%L,%L,%L,%L,%L)',ride,a,photo_req,publication,version_id,portrait);
 select result into first_status from dblink('buddy_first',issue) as w(result text); assert first_status=portrait::text||'.jpg';
 perform pg_temp.buddy_race('photo withdrawal before signer recheck',format('update private.guest_meetup_recognition set withdrawn_at=now() where id=%L',version_id),issue,fail);
 select result into unchanged from dblink('buddy_first','select '||get1||'->''buddy''') as w(result jsonb);
 assert unchanged->>'status'='confirmed' and not(unchanged ? 'recognition');
 select_second:='select '||replace(req1,r1::text,r3::text);
 perform pg_temp.buddy_race('switch away and back during guest consent',
 format('do $$begin perform public.set_guest_meetup_joined(%1$L,%2$L,%3$L,true,''A'',1);perform public.set_guest_meetup_joined(%1$L,%2$L,%4$L,true,''A'',1);end$$',ride,a,alternate,publication),select_second,fail);
 select selection_id into g1 from private.guest_meetup_rsvps where pass_request_id=p1;
 select_second:=format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,a,publication,g1,r3);
 perform pg_temp.buddy_race('legacy leave before guest consent',
 format('do $$begin perform public.set_guest_meetup_joined(%L,%L,%L,false,null,null);end$$',ride,a,publication),select_second,fail);
 perform dblink_exec('buddy_first',format('do $$begin perform public.set_guest_meetup_joined(%L,%L,%L,true,''A'',1);end$$',ride,a,publication));
 select selection_id into g1 from private.guest_meetup_rsvps where pass_request_id=p1;
 req1:=format('public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,a,publication,g1,r3);
 perform pg_temp.buddy_race('host suspension before creation',format('update public.members set approval=''suspended'' where id=%L',host),'select '||req1,fail);
 perform dblink_exec('buddy_first',format('update public.members set approval=''approved'' where id=%L',host));
 perform pg_temp.buddy_race('creation before host suspension',format('do $$begin perform %s;end$$',req1),
 format('update public.members set approval=''suspended'' where id=%L returning approval::text',host),'suspended');
 perform dblink_exec('buddy_first',format('update public.members set approval=''approved'' where id=%L',host));
 assert (select status='ended' from private.guest_ride_buddy_requests where id=r3);
 perform pg_temp.buddy_race('revocation before pass read',format('update private.guest_event_passes set revoked_at=now() where request_id=%L',p1),
 'select ('||get1||' is null)::text','true');
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set revoked_at=null where request_id=%L',p1));
 req1:=replace(req1,r3::text,gen_random_uuid()::text);
 perform pg_temp.buddy_race('pass revocation before guest write',format('update private.guest_event_passes set revoked_at=now() where request_id=%L',p1),'select '||req1,fail);
 perform dblink_exec('buddy_first',format('update private.guest_event_passes set revoked_at=null where request_id=%L',p1));
 perform pg_temp.buddy_race('rolled back booking deletion permits fresh consent',format('delete from public.website_signups where id=%L',booking),'select '||req1,'','rollback');
 perform pg_temp.buddy_race('booking deletion before pass read',format('delete from public.website_signups where id=%L',booking),
 'select '||get1||'->''booking''->>''status''','removed');
 req2:=format('public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,b,publication,g2,gen_random_uuid());
 perform pg_temp.buddy_race('host deletion before guest creation',format('delete from auth.users where id=%L',host),'select '||req2,fail);
 select signup_id into booking from private.guest_event_passes where request_id=p2;
 perform pg_temp.buddy_race('booking deletion before guest write',format('delete from public.website_signups where id=%L',booking),format('select public.cancel_guest_ride_buddy(%L,%L,%L)',ride,b,r2),fail);
 perform dblink_exec('buddy_first',format('delete from public.rides where id=%L; delete from auth.users where id in (%L,%L);',ride,host,organiser));
 perform dblink_exec('buddy_first',format('delete from private.storage_purge where bucket=''guest-meetup-media'' and path in (%L,%L)',portrait::text||'.jpg',bike::text||'.jpg'));
 assert not exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path in (portrait::text||'.jpg',bike::text||'.jpg'));
 perform dblink_disconnect('buddy_first'); perform dblink_disconnect('buddy_second');
end $race$;
\echo 'Guest ride buddy concurrent checks passed'
