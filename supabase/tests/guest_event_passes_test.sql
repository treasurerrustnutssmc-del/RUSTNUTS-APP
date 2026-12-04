-- Synthetic local tests only. No operational event, guest or member data.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id,email,email_confirmed_at)
select ('00000000-0000-0000-0000-00000000f00'||n)::uuid,'pass-fixture-'||n||'@example.invalid',now() from generate_series(1,4)n;
insert into public.members(id,chapter_id,full_name,status,approval)
select ('00000000-0000-0000-0000-00000000f00'||n)::uuid,(select id from public.chapters where slug='west'),
 'PRIVATE full name '||n,case when n=4 then 'family' else 'full' end::public.member_status,'approved' from generate_series(1,4)n;
insert into public.positions(member_id,chapter_id,role,started_on)
select '00000000-0000-0000-0000-00000000f002',id,'ride_committee','2024-07-01' from public.chapters where slug='west';
insert into public.rides(id,source,website,title,starts_at,ends_at,all_day,category,notes,location)
select ('00000000-0000-0000-0000-00000000f01'||n)::uuid,'app',n<>3,'Public pass event '||n,
 now()+interval '10 days',now()+interval '10 days 4 hours',false,'west','PRIVATE ride notes','Public start' from generate_series(1,3)n;
insert into public.charity_rides(ride_id,cause,about,places,jobs,website)
select ('00000000-0000-0000-0000-00000000f01'||n)::uuid,'Public cause','Public description',2,array['BBQ'],true from generate_series(1,3)n;
insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at)
values('00000000-0000-0000-0000-00000000f020','00000000-0000-0000-0000-00000000f011',
 '00000000-0000-0000-0000-00000000f001','Public station',now()+interval '9 days');

create function pg_temp.pass_try(who text,stmt text) returns text language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',case when who in ('service','anon') then '' else who end,true);
 if who='service' then set local role service_role; elsif who='anon' then set local role anon; else set local role authenticated; end if;
 begin execute stmt; exception when others then reset role; perform set_config('request.jwt.claim.sub','',true); return sqlerrm; end;
 reset role; perform set_config('request.jwt.claim.sub','',true); return null;
end $$;
create function pg_temp.pass_book(p_ride uuid,p_request uuid,p_hash text,p_email text,p_pillion boolean default false) returns jsonb language plpgsql as $$
declare receipt jsonb;
begin
 set local role service_role;
 receipt:=public.book_guest_event_pass(p_ride,p_request,p_hash,jsonb_build_object('name','PRIVATE guest name','email',p_email,
  'phone','PRIVATE phone','riding',true,'pillion',p_pillion,'guests',0,'guestNames','','job',null,'notes','PRIVATE notes'));
 reset role; return receipt;
end $$;
create function pg_temp.pass_state(p_ride uuid,p_hash text) returns jsonb language plpgsql as $$
declare result jsonb;
begin set local role service_role; result:=public.guest_event_pass_state(p_ride,p_hash); reset role; return result; end $$;

do $$
declare
 event uuid:='00000000-0000-0000-0000-00000000f011';
 request uuid:='00000000-0000-0000-0000-00000000f030';
 offer uuid:='00000000-0000-0000-0000-00000000f020';
 publication uuid:='00000000-0000-0000-0000-00000000f040';
 host text:='00000000-0000-0000-0000-00000000f001';
 organiser text:='00000000-0000-0000-0000-00000000f002';
 stranger text:='00000000-0000-0000-0000-00000000f003';
 family text:='00000000-0000-0000-0000-00000000f004';
 hash text:=repeat('a',64);
 receipt jsonb; replay jsonb; shown jsonb; stmt text; expiry timestamptz; err text;
begin
 assert not has_function_privilege('anon','public.book_guest_event_pass(uuid,uuid,text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.guest_event_pass_state(uuid,text)','execute');
 assert pg_temp.pass_try('service','select * from private.guest_event_passes') is not null,'only RPC reaches passes';
 receipt:=pg_temp.pass_book(event,request,hash,'pass@example.invalid',true);
 assert receipt-array['reference','rideId','expiresAt']='{}','receipt allowlist';
 assert receipt::text not like '%PRIVATE%' and receipt::text not like '%'||hash||'%','no private payload or secret hash in receipt';
 select expires_at into expiry from private.guest_event_passes where request_id=request;
 assert expiry=(select ends_at+interval '7 days' from public.rides where id=event),'fixed scheduled end plus seven days';
 replay:=pg_temp.pass_book(event,request,hash,'PASS@example.invalid',true);
 assert replay=receipt,'identical canonical retry gets same receipt';
 assert (select count(*)=1 from public.website_signups where ride_id=event),'one reservation';
 assert pg_temp.pass_try('service',format('select public.book_guest_event_pass(%L,%L,%L,''{"name":"PRIVATE guest name","email":"pass@example.invalid","phone":"PRIVATE phone","riding":true,"pillion":true,"guests":0,"guestNames":"","job":null,"notes":"PRIVATE notes"}'')',event,request,repeat('b',64)))='That booking request cannot be reused.','wrong secret cannot replay another request';
 assert pg_temp.pass_try('service',format('select public.book_guest_event_pass(%L,%L,%L,''{"name":"Different","email":"pass@example.invalid","phone":"","riding":true,"pillion":true,"guests":0,"guestNames":"","job":null,"notes":""}'')',event,request,hash))='That booking request cannot be reused.','changed payload refused';
 assert (select count(*)=1 from public.website_signups where ride_id=event),'refusal did not reserve more';
 assert pg_temp.pass_state(event,repeat('b',64)) is null,'wrong capability';
 assert pg_temp.pass_state('00000000-0000-0000-0000-00000000f012',hash) is null,'event-scoped capability';
 shown:=pg_temp.pass_state(event,hash);
 assert shown::text not like '%PRIVATE%' and shown::text not like '%@%' and shown::text not like '%'||host||'%','no name, contact, notes or member identifiers';
 assert shown->'booking'->>'partySize'='2';
 assert shown->'meetups'='[]','existing member offers never publish themselves';
 stmt:=format('select public.propose_guest_meetup(%L,%L,%L,''Host for this event'',''Public station'',%L,''Ask at the public sign'')',event,offer,publication,(now()+interval '9 days')::text);
 assert pg_temp.pass_try(stranger,stmt)='Only the current host can offer this meet-up to guests.';
 assert pg_temp.pass_try(family,stmt)='Only approved members can do that.';
 assert pg_temp.pass_try(host,stmt) is null,'explicit host consent';
 assert pg_temp.pass_try(host,stmt) is null,'same proposal idempotent';
 assert pg_temp.pass_state(event,hash)->'meetups'='[]','host consent alone does not publish';
 stmt:=format('select public.approve_guest_meetup(%L,%L)',event,publication);
 assert pg_temp.pass_try(host,stmt)='Only the charity organisers can approve guest meet-ups.';
 assert pg_temp.pass_try(organiser,stmt) is null;
 shown:=pg_temp.pass_state(event,hash);
 assert jsonb_array_length(shown->'meetups')=1;
 assert (shown->'meetups'->0)-array['id','hostName','place','departsAt','contactText']='{}','guest projection allowlist';
 update public.rides set cancelled_at=now() where id=event;
 shown:=pg_temp.pass_state(event,hash);
 assert shown->'event'='null' and shown->>'eventStatus'='cancelled' and shown->'meetups'='[]','cancellation hides event and meeting details';
 update public.rides set cancelled_at=null where id=event;
 update public.members set approval='suspended' where id=host::uuid;
 assert pg_temp.pass_state(event,hash)->'meetups'='[]','current host approval required';
 update public.members set approval='approved' where id=host::uuid;
 update private.ride_in_offers set host_id=stranger::uuid where id=offer;
 assert pg_temp.pass_state(event,hash)->'meetups'='[]','old host consent cannot follow new owner';
 update private.ride_in_offers set host_id=host::uuid where id=offer;
 stmt:=format('select public.set_guest_meetup_joined(%L,%L,%L,true,''Visitor'',2)',event,hash,publication);
 assert pg_temp.pass_try('service',stmt) is null;
 assert pg_temp.pass_try('service',stmt) is null,'join idempotent';
 assert (select count(*)=1 from private.guest_meetup_rsvps),'one own RSVP';
 assert (select count(*)=0 from private.ride_in_guests),'member attendance unchanged';
 assert pg_temp.pass_try('service',format('select public.set_guest_meetup_joined(%L,%L,%L,true,''Visitor'',3)',event,hash,publication))='Choose a party size within this booking.';
 assert pg_temp.pass_try(stranger,format('select public.guest_meetup_attendees(%L,%L)',event,publication))='Only the host or charity organisers can see these guests.';
 assert pg_temp.pass_try(host,format('select public.guest_meetup_attendees(%L,%L)',event,publication)) is null;
 assert pg_temp.pass_try(host,format('select public.withdraw_guest_meetup(%L,%L)',event,publication)) is null;
 shown:=pg_temp.pass_state(event,hash);
 assert shown->'meetups'='[]' and shown->'meetup'->>'status'='unavailable';
 assert shown::text not like '%Public station%' and shown::text not like '%Host for this event%','withdrawn snapshot suppressed';
 assert pg_temp.pass_try('service',stmt)='That guest meet-up is unavailable.','retry cannot revive withdrawal';
 assert pg_temp.pass_try('service',format('select public.set_guest_meetup_joined(%L,%L,%L,false,null,null)',event,hash,publication)) is null,'leave withdrawn meeting';
 update public.charity_rides set website=false where ride_id=event;
 shown:=pg_temp.pass_state(event,hash);
 assert shown->'event'='null' and shown->>'eventStatus'='unavailable','withdrawn event has no event detail';
 assert shown::text not like '%Public pass event%' and shown::text not like '%Public station%';
 assert pg_temp.pass_book(event,request,hash,'pass@example.invalid',true)=receipt,'completed exact replay survives publication withdrawal without another booking';
 stmt:=format('select public.revoke_guest_event_pass(%L,%L)',event,receipt->>'reference');
 assert pg_temp.pass_try(host,stmt)='Only the charity organisers can revoke event passes.';
 assert pg_temp.pass_try(organiser,stmt) is null;
 assert pg_temp.pass_state(event,hash) is null,'revocation removes access';
 -- An index collision after website_signup must roll back its new reservation as well.
 err:=pg_temp.pass_try('service',format('select public.book_guest_event_pass(''00000000-0000-0000-0000-00000000f012'',''00000000-0000-0000-0000-00000000f031'',%L,''{"name":"Second","email":"second@example.invalid","phone":"","riding":true,"pillion":false,"guests":0,"guestNames":"","job":null,"notes":""}'')',hash));
 assert err='That booking request cannot be reused.';
 assert not exists(select 1 from public.website_signups where ride_id='00000000-0000-0000-0000-00000000f012'),'no orphan reservation';
 update public.rides set ends_at=null where id='00000000-0000-0000-0000-00000000f012';
 replay:=pg_temp.pass_book('00000000-0000-0000-0000-00000000f012','00000000-0000-0000-0000-00000000f032',repeat('c',64),'second@example.invalid');
 assert (replay->>'expiresAt')::timestamptz=(select private.ride_day_end(starts_at)+interval '7 days' from public.rides where id='00000000-0000-0000-0000-00000000f012'),'missing end uses local first day endpoint';
 update private.guest_event_passes set expires_at=clock_timestamp()+interval '30 milliseconds' where request_id='00000000-0000-0000-0000-00000000f032';
 perform pg_sleep(0.06);
 assert pg_temp.pass_state('00000000-0000-0000-0000-00000000f012',repeat('c',64)) is null,'expiry uses actual clock after transaction began';
end $$;
rollback;
\echo 'Guest event pass, atomic retry, publication authority and RSVP privacy checks passed'

-- Real concurrent sessions: repeatable regression for atomic replay, last-place contention,
-- and authorization that expires while waiting behind the parent ride lock.
do $$
declare
  dsn text:=format('dbname=%s host=%s port=%s user=%s',current_database(),
    coalesce(host(inet_server_addr()),split_part(current_setting('unix_socket_directories'),',',1)),current_setting('port'),session_user);
  event uuid:=gen_random_uuid(); limited uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); host_id uuid:=gen_random_uuid();
  offer uuid:=gen_random_uuid(); publication uuid:=gen_random_uuid(); secret text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  publish text; compete text; join_sql text; first_receipt jsonb; second_receipt jsonb; refusal text; writer integer; waiter integer; blocked boolean;
begin
  if not exists(select 1 from pg_available_extensions where name='dblink') then
    raise notice 'Skipping multi-session guest pass checks because dblink is unavailable.'; return;
  end if;
  create extension if not exists dblink;
  perform dblink_connect('gp_first',dsn); perform dblink_connect('gp_wait',dsn);
  perform dblink_exec('gp_first',format($q$
    insert into public.rides(id,title,source,website,category,starts_at) values
      (%L,'Concurrent public event','app',true,'west',now()+interval '2 days'),
      (%L,'Last public place','app',true,'west',now()+interval '2 days');
    insert into public.charity_rides(ride_id,cause,jobs,places,website) values
      (%L,'Public cause',array[]::text[],2,true),(%L,'Public cause',array[]::text[],1,true);
  $q$,event,limited,event,limited));
  perform dblink_exec('gp_first','set role service_role'); perform dblink_exec('gp_wait','set role service_role');
  select pid into writer from dblink('gp_first','select pg_backend_pid()') as t(pid integer);
  select pid into waiter from dblink('gp_wait','select pg_backend_pid()') as t(pid integer);
  publish:=format($q$select public.book_guest_event_pass(%L,%L,%L,jsonb_build_object('name','Concurrent guest','email',%L,
    'phone','','riding',true,'pillion',false,'guests',0,'guestNames','','job',null,'notes',''))$q$,event,request,secret,request::text||'@example.invalid');
  perform dblink_exec('gp_first','begin');
  select receipt into first_receipt from dblink('gp_first',publish) as t(receipt jsonb);
  perform dblink_send_query('gp_wait',publish);
  for attempt in 1..100 loop blocked:=writer=any(pg_blocking_pids(waiter)); exit when blocked; perform pg_sleep(0.01); end loop;
  perform dblink_exec('gp_first','commit');
  select receipt into second_receipt from dblink_get_result('gp_wait') as t(receipt jsonb);
  perform * from dblink_get_result('gp_wait') as t(receipt jsonb);
  assert blocked and first_receipt=second_receipt,'concurrent identical retries return one receipt';
  assert (select count(*)=1 from public.website_signups where ride_id=event),'one concurrent reservation';
  assert (select count(*)=1 from private.guest_event_passes where ride_id=event),'one concurrent pass';

  publish:=replace(replace(publish,event::text,limited::text),request::text,gen_random_uuid()::text);
  publish:=replace(publish,secret,repeat('d',64));
  compete:=replace(replace(publish,repeat('d',64),repeat('e',64)),'Concurrent guest','Second guest');
  -- Independent request and email: capacity, rather than duplicate email, decides the loser.
  compete:=regexp_replace(compete,'[0-9a-f-]{36}@example.invalid',gen_random_uuid()::text||'@example.invalid');
  compete:=regexp_replace(compete,'book_guest_event_pass\('''||limited::text||''',''[0-9a-f-]{36}''',
    'book_guest_event_pass('''||limited::text||''','''||gen_random_uuid()::text||'''');
  perform dblink_exec('gp_first','begin'); perform * from dblink('gp_first',publish) as t(receipt jsonb);
  perform dblink_send_query('gp_wait',compete);
  for attempt in 1..100 loop blocked:=writer=any(pg_blocking_pids(waiter)); exit when blocked; perform pg_sleep(0.01); end loop;
  perform dblink_exec('gp_first','commit');
  begin perform * from dblink_get_result('gp_wait') as t(receipt jsonb); exception when others then refusal:=sqlerrm; end;
  perform * from dblink_get_result('gp_wait') as t(receipt jsonb);
  assert blocked and refusal='The ride’s full.','competing requests cannot overbook the last place';
  assert (select count(*)=1 from public.website_signups where ride_id=limited);

  perform dblink_exec('gp_first','reset role');
  perform dblink_exec('gp_first',format($q$
    insert into auth.users(id,email_confirmed_at) values(%L,now());
    insert into public.members(id,chapter_id,full_name,approval,status) select %L,id,'Concurrent host','approved','full' from public.chapters where slug='west';
    insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(%L,%L,%L,'Public station',now()+interval '1 day');
    insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
      select %L,ride_id,id,host_id,'Public host',place,departs_at,'',now(),host_id from private.ride_in_offers where id=%L;
  $q$,host_id,host_id,offer,event,host_id,publication,offer));
  join_sql:=format('select public.set_guest_meetup_joined(%L,%L,%L,true,''Visitor'',1)',event,secret,publication);
  for scenario in 1..2 loop
    if scenario=1 then
      perform dblink_exec('gp_first',format('update private.guest_event_passes set expires_at=clock_timestamp()+interval ''500 milliseconds'' where request_id=%L',request));
    else
      perform dblink_exec('gp_first',format($q$
        update private.guest_event_passes set expires_at=clock_timestamp()+interval '1 day' where request_id=%L;
        update private.ride_in_offers set departs_at=clock_timestamp()+interval '500 milliseconds' where id=%L;
        update private.guest_meetup_publications set departs_at=(select departs_at from private.ride_in_offers where id=%L) where id=%L;
      $q$,request,offer,offer,publication));
    end if;
    perform dblink_exec('gp_first','begin');
    perform dblink_exec('gp_first',format('update public.rides set title=title where id=%L',event));
    perform dblink_send_query('gp_wait',join_sql);
    for attempt in 1..100 loop blocked:=writer=any(pg_blocking_pids(waiter)); exit when blocked; perform pg_sleep(0.01); end loop;
    perform pg_sleep(0.55); perform dblink_exec('gp_first','commit'); refusal:=null;
    begin perform * from dblink_get_result('gp_wait') as t(result text); exception when others then refusal:=sqlerrm; end;
    perform * from dblink_get_result('gp_wait') as t(result text);
    assert blocked and refusal=case when scenario=1 then 'This event pass is unavailable.' else 'That guest meet-up is unavailable.' end,
      'authorization must recheck the actual clock after the row lock wait';
    assert not exists(select 1 from private.guest_meetup_rsvps where pass_request_id=request),'expired/departed join creates no RSVP';
  end loop;
  perform dblink_exec('gp_first',format('delete from public.rides where id in (%L,%L); delete from auth.users where id=%L',event,limited,host_id));
  perform dblink_disconnect('gp_first'); perform dblink_disconnect('gp_wait');
end $$;
\echo 'Guest pass concurrent replay, final capacity and lock-wait expiry checks passed'
