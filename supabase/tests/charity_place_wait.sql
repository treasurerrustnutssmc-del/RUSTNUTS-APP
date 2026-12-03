-- Synthetic fixtures, including canonical member and website bookings.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception using errcode='P9999',message='Accepted forbidden command: '||statement;
exception when sqlstate 'P0001' then assert sqlerrm=expected,sqlerrm;
end $$;
do $acl$
declare role_name text; signature text; table_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  foreach signature in array array['charity_place_wait_context(uuid,text)','join_charity_place_wait(uuid,uuid,jsonb)',
   'withdraw_charity_place_wait(uuid,uuid,integer,uuid)','promote_charity_place_wait(uuid,uuid,integer,uuid)',
   'my_charity_place_wait(uuid)','charity_place_wait_queue(uuid,jsonb,jsonb,uuid)'] loop
    assert to_regprocedure('public.'||signature) is not null,'missing authenticated RPC '||signature;
    assert has_function_privilege(role_name,'public.'||signature,'execute')=(role_name='authenticated'),signature;
  end loop;
  foreach signature in array array['guest_charity_place_wait_context(uuid,text,text)','join_guest_charity_place_wait(uuid,uuid,text,jsonb)',
   'withdraw_guest_charity_place_wait(uuid,uuid,text,integer,uuid)','guest_charity_pass_state_v2(uuid,text)','sweep_charity_place_waits()'] loop
    assert has_function_privilege(role_name,'public.'||signature,'execute')=(role_name='service_role'),signature;
  end loop;
  for table_name in select tablename from pg_tables where schemaname='private' and tablename like 'charity_wait_%' loop
    assert not has_table_privilege(role_name,'private.'||table_name,'select,insert,update,delete'),table_name;
  end loop;
 end loop;
end $acl$;
do $test$
declare r uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); q uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); pass uuid:=gen_random_uuid(); guest_req uuid:=gen_random_uuid(); token text:=repeat('e',64);
 ctx jsonb; intent jsonb; actual jsonb; signup jsonb:='{"riding":true,"pillion":true,"guests":0,"job":null,"notes":"","guestNames":""}';
begin
 insert into auth.users(id) select unnest(array[u,manager]);
 insert into public.members(id,chapter_id,full_name,status,approval) select x,c.id,'Synthetic member','full','approved'
 from public.chapters c cross join unnest(array[u,manager]) x where c.slug='west';
 insert into public.positions(member_id,chapter_id,role,started_on) select manager,id,'ride_committee',current_date-2 from public.chapters where slug='west';
 insert into public.rides(id,source,title,website,category,starts_at) values(r,'app','Synthetic charity',true,'west',now()+interval '3 days');
 insert into public.charity_rides(ride_id,cause,jobs,places,website) values(r,'Fixture',array['BBQ'],1,true);
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.my_charity_place_wait(r)='{"booking":null,"wait":null}';
 ctx:=public.charity_place_wait_context(r,'new')->'context';
 assert ctx->>'mode'='new' and length(ctx->>'contextToken')=64;
 intent:=(ctx-'helperJob')||jsonb_build_object('party',signup,'consent',true);
 update public.charity_rides set website=false where ride_id=r;
 update public.charity_rides set website=true where ride_id=r;
 assert public.charity_place_wait_context(r,'new')->'context'=ctx;
 update public.charity_rides set jobs=array['Cook'] where ride_id=r;
 update public.charity_rides set jobs=array['BBQ'] where ride_id=r;
 perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,q,intent),'Your request has changed. Refresh to check it.');
 ctx:=public.charity_place_wait_context(r,'new')->'context'; intent:=(ctx-'helperJob')||jsonb_build_object('party',signup,'consent',true);
 assert public.join_charity_place_wait(r,q,intent)=jsonb_build_object('requestId',q);
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='waiting';
 perform set_config('request.jwt.claim.sub',manager::text,true);
 actual:=public.charity_place_wait_queue(r,null,null,q);
 assert actual->'check'='{"state":"absent"}' and jsonb_array_length(actual->'items')=1;
 assert public.promote_charity_place_wait(r,q,1,op)->>'outcome'='full';
 update public.charity_rides set places=2 where ride_id=r;
 assert public.promote_charity_place_wait(r,q,1,op)->>'outcome'='full';
 op:=gen_random_uuid();
 assert public.promote_charity_place_wait(r,q,1,op)->>'outcome'='promoted';
 assert public.charity_place_wait_queue(r,null,null,q)#>>'{check,party,pillion}'='true';
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.join_charity_place_wait(r,q,intent)=jsonb_build_object('requestId',q);
 assert public.my_charity_place_wait(r)#>>'{booking,pillion}'='true';
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='promoted';
 assert (select count(*) from private.push_outbox where dedupe_key='charity-place-promotion:'||q)=1;
 ctx:=public.guest_charity_place_wait_context(r,token,'new')->'context';
 intent:=(ctx-'helperJob')||jsonb_build_object('consent',true,'party',signup||'{"name":"Synthetic guest","email":"guest@example.invalid","phone":""}');
 actual:=public.join_guest_charity_place_wait(r,guest_req,token,intent);
 assert actual->>'rideId'=r::text and public.guest_event_pass_state(r,token) is null;
 assert public.guest_charity_pass_state_v2(r,token)->>'kind'='waitingPass';
 perform pg_temp.expect_error(format('select public.set_guest_meetup_joined(%L,%L,%L,false,null,null)',r,token,pass),'This event pass is unavailable.');
 perform pg_temp.expect_error(format('select public.set_guest_meetup_joined(%L,%L,%L,true,null,null)',r,token,pass),'This event pass is unavailable.');
 assert public.withdraw_guest_charity_place_wait(r,guest_req,token,1,gen_random_uuid())->>'outcome'='withdrawn';
 assert public.join_guest_charity_place_wait(r,guest_req,token,intent)=actual;
 assert public.guest_charity_pass_state_v2(r,token)#>>'{wait,state}'='withdrawn';
end $test$;
create function pg_temp.person(manager boolean default false) returns uuid language plpgsql as $$
declare u uuid:=gen_random_uuid();
begin
 insert into auth.users(id) values(u);
 insert into public.members(id,chapter_id,full_name,status,approval) select u,id,'Synthetic entrant','full','approved' from public.chapters where slug='west';
 if manager then insert into public.positions(member_id,chapter_id,role,started_on) select u,id,'ride_committee',current_date-2 from public.chapters where slug='west'; end if;
 return u;
end $$;
create function pg_temp.ride() returns uuid language plpgsql as $$
declare r uuid:=gen_random_uuid();
begin
 insert into public.rides(id,source,title,website,category,starts_at) values(r,'app','Synthetic charity',true,'west',now()+interval '5 days');
 insert into public.charity_rides(ride_id,cause,jobs,places,website) values(r,'Synthetic cause',array['BBQ'],1,true);
 return r;
end $$;
create function pg_temp.intent(ctx jsonb,party jsonb) returns jsonb language sql as $$
 select ((ctx->'context')-'helperJob')||jsonb_build_object('consent',true,'party',party);
$$;
create function pg_temp.signup() returns jsonb language sql as $$
 select '{"riding":true,"pillion":true,"guests":0,"job":null,"guestNames":"","notes":""}'::jsonb;
$$;
create function pg_temp.guest(email text) returns jsonb language sql as $$
 select pg_temp.signup()||jsonb_build_object('name','Synthetic entrant','email',email,'phone','');
$$;
-- Exercise the actual RPC grants and callers with the same overlapping refusal cases as demo.
savepoint cursor_and_intake;
do $cursor_and_intake$
declare r uuid:=pg_temp.ride(); other uuid; mgr uuid:=pg_temp.person(true); token text:=repeat('d',64);
 denied text:='This waiting-list request is unavailable.'; cursor_value jsonb; full_cursor jsonb; expected text; address text;
 intent jsonb; command text; i int;
begin
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 set local role authenticated;
 assert public.charity_place_wait_queue(r)=public.charity_place_wait_queue(r,null,null);
 full_cursor:=jsonb_build_object('joinedAt','2026-12-04T02:00:00.123456+11:00','id',mgr);
 perform public.charity_place_wait_queue(r,full_cursor,jsonb_build_object('source','member','id',mgr));
 foreach cursor_value in array array['null'::jsonb,'{}'::jsonb,full_cursor||'{"id":null}',full_cursor||'{"joinedAt":null}',
   full_cursor||'{"id":"bad"}',full_cursor||'{"joinedAt":"2026-02-30T01:00:00Z"}',
   full_cursor||'{"joinedAt":"2026-12-04T00:00:00"}',full_cursor||'{"joinedAt":"2026-12-04T24:00:00Z"}',
   full_cursor||'{"joinedAt":"bad"}',full_cursor||'{"extra":0}'] loop
  perform pg_temp.expect_error(format('select public.charity_place_wait_queue(%L,%L,null)',r,cursor_value),denied);
 end loop;
 full_cursor:=jsonb_build_object('source','guest','id',mgr);
 foreach cursor_value in array array['null'::jsonb,'{}'::jsonb,full_cursor||'{"id":null}',full_cursor||'{"id":"bad"}',
   full_cursor||'{"source":null}',full_cursor||'{"source":"other"}',full_cursor||'{"extra":0}'] loop
  perform pg_temp.expect_error(format('select public.charity_place_wait_queue(%L,null,%L)',r,cursor_value),denied);
 end loop;
 reset role;
 foreach expected in array array['That email is already on the list for this ride. To change it, email the club.',
                                'Too many sign-ups just now. Try again later, or email the club.'] loop
  address:=gen_random_uuid()||'@example.invalid';
  if expected like 'That email%' then
   perform public.website_signup(r,'Already booked',address,'',false,false,0,'','BBQ','');
  else
   for i in 1..5 loop
    other:=pg_temp.ride(); perform public.website_signup(other,'Already booked',address,'',false,false,0,'','BBQ','');
   end loop;
  end if;
  set local role service_role;
  intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,token,'new'),pg_temp.guest(address)||'{"pillion":false}');
  command:=format('select public.join_guest_charity_place_wait(%L,%L,%L,',r,gen_random_uuid(),token);
  perform pg_temp.expect_error(command||quote_literal(jsonb_set(intent,'{party,name}','""'))||')','Tell us your name.');
  perform pg_temp.expect_error(command||quote_literal(intent)||')',expected);
  reset role;
  assert not exists(select from private.guest_event_passes where token_hash=token);
 end loop;
end $cursor_and_intake$;
rollback to savepoint cursor_and_intake;
do $contexts$
declare r uuid:=pg_temp.ride(); other uuid:=pg_temp.ride(); u uuid:=pg_temp.person(); v uuid:=pg_temp.person();
 q uuid; ctx jsonb; intent jsonb; original jsonb; op uuid; kind text; token text:=repeat('6',64); guest_intent jsonb;
 changed text:='Your request has changed. Refresh to check it.'; denied text:='This waiting-list request is unavailable.';
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 foreach kind in array array['call','occurrence','settings','signup','eligibility','context_scope'] loop
  ctx:=public.charity_place_wait_context(r,'new'); intent:=pg_temp.intent(ctx,pg_temp.signup()); q:=gen_random_uuid();
  case kind
  when 'call' then insert into public.ride_calls(ride_id,state) values(r,'off'); delete from public.ride_calls where ride_id=r;
  when 'occurrence' then update public.rides set location='Changed' where id=r; update public.rides set location=null where id=r;
  when 'settings' then delete from public.charity_rides where ride_id=r;
   insert into public.charity_rides(ride_id,cause,jobs,places,website) values(r,'Synthetic cause',array['BBQ'],1,true);
  when 'signup' then perform public.sign_up_charity(r,false,false,0,'','BBQ',''); perform public.withdraw_charity(r);
  when 'eligibility' then update public.members set status='family' where id=u; update public.members set status='full' where id=u;
  when 'context_scope' then
    perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',other,q,intent),changed);
    perform set_config('request.jwt.claim.sub',v::text,true);
  end case;
  perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,q,intent),changed);
  perform set_config('request.jwt.claim.sub',u::text,true);
  assert not exists(select from private.charity_wait_requests where id=q);
 end loop;
 ctx:=public.charity_place_wait_context(r,'new'); intent:=pg_temp.intent(ctx,pg_temp.signup());
 update public.charity_rides set places=2 where ride_id=r;
 perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,q,intent),'A place is available. Check the booking form.');
 update public.charity_rides set places=1 where ride_id=r;
 perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,q,intent||'{"consent":false}'),denied);
 assert public.join_charity_place_wait(r,q,intent)->>'requestId'=q::text;
 original:=intent; op:=gen_random_uuid();
 assert public.withdraw_charity_place_wait(r,q,1,op)->>'outcome'='withdrawn';
 intent:=pg_temp.intent(public.charity_place_wait_context(r,'new'),pg_temp.signup());
 perform public.join_charity_place_wait(r,gen_random_uuid(),intent);
 assert public.join_charity_place_wait(r,q,original)->>'requestId'=q::text;
 assert public.withdraw_charity_place_wait(r,q,1,op)->>'outcome'='withdrawn';
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='waiting';
 perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,q,intent),denied);
 perform pg_temp.expect_error(format('select public.withdraw_charity_place_wait(%L,%L,2,%L)',r,q,op),denied);
 perform set_config('request.jwt.claim.sub',v::text,true);
 perform pg_temp.expect_error(format('select public.withdraw_charity_place_wait(%L,%L,1,%L)',r,q,op),denied);
 guest_intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,token,'new'),pg_temp.guest('toggle@example.invalid'));
 update public.charity_rides set website=false where ride_id=r; update public.charity_rides set website=true where ride_id=r;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,gen_random_uuid(),token,guest_intent),changed);
 assert not exists(select from private.guest_event_passes where token_hash=token);
 -- Removing all offered jobs must preserve a persisted rider who chose none.
 update public.charity_rides set jobs='{}' where ride_id=r;
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='waiting','removing unrelated jobs retired a rider with no job';
end $contexts$;

do $roster$
declare r uuid:=pg_temp.ride(); mgr uuid:=pg_temp.person(true); u uuid; i int;
 pass uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); tok text:=repeat('8',64); v jsonb; first_page jsonb; second_page jsonb;
 helper jsonb:='{"riding":true,"pillion":true,"guests":0}'; fixture_email text:='roster@example.invalid';
 original_time timestamptz; web_id uuid; operation uuid:=gen_random_uuid(); receipt jsonb; new_req uuid;
begin
 for i in 1..25 loop
  u:=pg_temp.person(); perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.sign_up_charity(r,false,false,0,'Keeps names','BBQ','Keeps notes');
  perform public.join_charity_place_wait(r,gen_random_uuid(),pg_temp.intent(public.charity_place_wait_context(r,'helper'),helper));
 end loop;
 receipt:=public.book_guest_event_pass(r,pass,tok,pg_temp.guest(fixture_email)||'{"riding":false,"pillion":false,"job":"BBQ","guestNames":"Keep","notes":"Keep","phone":"123"}');
 select p.signup_id,s.created_at into web_id,original_time from private.guest_event_passes p join public.website_signups s on s.id=p.signup_id where p.request_id=pass;
 v:=pg_temp.intent(public.guest_charity_place_wait_context(r,tok,'helper'),helper);
 update public.website_signups set notes=notes where id=web_id;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,request,tok,v),'Your request has changed. Refresh to check it.');
 v:=pg_temp.intent(public.guest_charity_place_wait_context(r,tok,'helper'),helper);
 assert public.join_guest_charity_place_wait(r,request,tok,v)=receipt;
 assert public.guest_charity_pass_state_v2(r,tok)#>>'{pass,booking,partySize}'='1' and private.charity_wait_places(r)=0;
 perform pg_temp.expect_error(format('select public.website_signup(%L,%L,%L,%L,true,false,0,%L,null,%L)',r,'Other',fixture_email,'','',''),
  'That email is already on the list for this ride. To change it, email the club.');
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 first_page:=public.charity_place_wait_queue(r,null,null,request);
 assert jsonb_array_length(first_page->'confirmed')=25 and jsonb_array_length(first_page->'items')=25;
 assert first_page#>>'{check,state}'='present' and first_page#>>'{check,party,job}'='BBQ';
 assert first_page#>>'{nextConfirmedCursor,source}'='member' and first_page->'nextCursor'<>'null'::jsonb;
 second_page:=public.charity_place_wait_queue(r,first_page->'nextCursor',first_page->'nextConfirmedCursor',gen_random_uuid());
 assert jsonb_array_length(second_page->'confirmed')=1 and jsonb_array_length(second_page->'items')=1;
 assert second_page#>>'{confirmed,0,cursor,id}'=web_id::text and second_page#>>'{items,0,request,id}'=request::text;
 assert second_page->'nextCursor'='null' and second_page->'nextConfirmedCursor'='null' and second_page#>>'{check,state}'='unavailable';
 assert public.charity_place_wait_queue(r)->'check'='{"state":"notRequested"}';
 update public.charity_rides set places=2 where ride_id=r;
 assert public.promote_charity_place_wait(r,request,1,operation)->>'outcome'='promoted';
 assert (select id=web_id and created_at=original_time and updated_at>created_at and notes='Keep' and guest_names='Keep'
   and phone='123' and job='BBQ' and email='roster@example.invalid' from public.website_signups where id=web_id);
 assert (select count(*) from private.charity_wait_promoted_signups where signup_id=web_id)=0;
 assert (select proposal is null and email is null and job is null from private.charity_wait_requests where id=request);
 assert public.guest_charity_pass_state_v2(r,tok)#>>'{pass,booking,partySize}'='2';
 delete from public.website_signups where id=web_id;
 assert public.guest_charity_pass_state_v2(r,tok)#>>'{pass,booking,status}'='removed';
 assert public.charity_place_wait_queue(r,null,null,request)->'check'='{"state":"absent"}';
 update public.charity_rides set website=false where ride_id=r;
 assert public.join_guest_charity_place_wait(r,request,tok,v)=receipt;
 update public.positions set ended_on=current_date where member_id=mgr;
 assert public.promote_charity_place_wait(r,request,1,operation)->>'outcome'='promoted';
 perform pg_temp.expect_error(format('select public.charity_place_wait_queue(%L)',r),'This waiting-list request is unavailable.');
 delete from auth.users where id=mgr;
 perform pg_temp.expect_error(format('select public.promote_charity_place_wait(%L,%L,1,%L)',r,request,operation),'This waiting-list request is unavailable.');
end $roster$;
do $member_helper$
declare r uuid:=pg_temp.ride(); u uuid:=pg_temp.person(); mgr uuid:=pg_temp.person(true); req uuid:=gen_random_uuid(); op uuid:=gen_random_uuid();
 original_time timestamptz; intent jsonb; upgrade jsonb:='{"riding":true,"pillion":true,"guests":1}'; v jsonb; variant text;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.sign_up_charity(r,false,false,0,'Original names','BBQ','Original notes');
 foreach variant in array array['same_edit','withdraw','recreate'] loop
  intent:=pg_temp.intent(public.charity_place_wait_context(r,'helper'),upgrade);
  if variant='withdraw' then perform public.withdraw_charity(r);
  elsif variant='recreate' then delete from public.charity_signups where ride_id=r and member_id=u; end if;
  perform public.sign_up_charity(r,false,false,0,'Original names','BBQ','Original notes');
  perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,req,intent),'Your request has changed. Refresh to check it.');
 end loop;
 select signed_at into original_time from public.charity_signups where member_id=u and ride_id=r;
 intent:=pg_temp.intent(public.charity_place_wait_context(r,'helper'),upgrade);
 perform public.join_charity_place_wait(r,req,intent);
 assert public.my_charity_place_wait(r)#>>'{booking,riding}'='false' and public.my_charity_place_wait(r)#>>'{wait,places}'='3';
 update public.charity_rides set jobs=array['BBQ','Desk'],about='Changed note' where ride_id=r;
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='waiting';
 insert into public.notification_prefs(member_id,ride_changes) values(u,false) on conflict(member_id) do update set ride_changes=false;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 update public.charity_rides set places=null where ride_id=r;
 assert public.promote_charity_place_wait(r,req,1,op)->>'outcome'='promoted';
 assert exists(select from public.charity_signups where ride_id=r and member_id=u and signed_at=original_time and riding and pillion and guests=1
  and guest_names='Original names' and notes='Original notes' and job='BBQ' and withdrawn_at is null);
 assert not exists(select from private.push_outbox where dedupe_key='charity-place-promotion:'||req);
 delete from auth.users where id=u;
 perform pg_temp.expect_error(format('select public.promote_charity_place_wait(%L,%L,1,%L)',r,req,op),'This waiting-list request is unavailable.');
 assert not exists(select from private.charity_wait_requests where id=req) and not exists(select from private.charity_wait_operations where id=op);
end $member_helper$;

do $retention$
declare r uuid:=pg_temp.ride(); r2 uuid:=pg_temp.ride(); mgr uuid:=pg_temp.person(true); req uuid:=gen_random_uuid(); op uuid:=gen_random_uuid();
 h text:=repeat('3',64); form jsonb:=pg_temp.guest('retention@example.invalid'); intent jsonb; receipt jsonb; original_horizon timestamptz;
begin
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,h,'new'),form);
 receipt:=public.join_guest_charity_place_wait(r,req,h,intent);
 select horizon into strict original_horizon from private.charity_wait_requests where id=req;
 assert original_horizon=(select private.ride_day_end(starts_at)+interval '7 days' from public.rides where id=r);
 perform pg_temp.expect_error(format('select public.book_guest_event_pass(%L,%L,%L,%L)',r,req,h,form),'That booking request cannot be reused.');
 assert public.guest_charity_place_wait_context(r2,h,'new')->'context'='null'::jsonb;
 perform public.withdraw_guest_charity_place_wait(r,req,h,1,op);
 update public.rides set starts_at=starts_at+interval '10 days' where id=r;
 assert (select horizon=original_horizon from private.charity_wait_requests where id=req);
 update private.guest_event_passes set expires_at=clock_timestamp() where request_id=req;
 assert public.guest_charity_pass_state_v2(r,h) is null and public.guest_event_pass_state(r,h) is null;
 assert public.guest_charity_place_wait_context(r2,h,'new')->'context'='null'::jsonb;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,req,h,intent),'This event pass is unavailable.');
 perform pg_temp.expect_error(format('select public.withdraw_guest_charity_place_wait(%L,%L,%L,1,%L)',r,req,h,op),'This event pass is unavailable.');
 update private.charity_wait_requests set horizon=clock_timestamp() where id=req;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 assert public.charity_place_wait_queue(r,null,null,req)->'check'='{"state":"unavailable"}';
 assert exists(select from private.charity_wait_operations where id=op);
 perform public.sweep_charity_place_waits();
 assert not exists(select from private.charity_wait_requests where id=req) and not exists(select from private.charity_wait_operations where id=op);
 assert not exists(select from private.guest_event_passes where request_id=req);
 assert public.guest_charity_place_wait_context(r2,h,'new')->'context'<>'null'::jsonb;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,req,h,intent),'Your request has changed. Refresh to check it.');
 assert not exists(select from private.charity_wait_requests where id=req);
 -- Same digest becomes unrecognisable after purge on a different event. Only
 -- its newly displayed occurrence and independently consented command can join.
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r2,h,'new'),form);
 assert public.join_guest_charity_place_wait(r2,gen_random_uuid(),h,intent)->>'rideId'=r2::text;
end $retention$;

do $guest_history$
declare r uuid:=pg_temp.ride(); mgr uuid:=pg_temp.person(true); p uuid:=gen_random_uuid(); h text:=repeat('b',63)||'4'; q uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); h2 text:=repeat('b',63)||'5'; v jsonb; old_intent jsonb; receipt jsonb; later uuid; web uuid; upgrade jsonb:='{"riding":true,"pillion":true,"guests":0}';
 addr text:='proven-helper@example.invalid'; stamp timestamptz;
begin
 receipt:=public.book_guest_event_pass(r,p,h,pg_temp.guest(addr)||'{"riding":false,"pillion":false,"job":"BBQ"}');
 select signup_id into web from private.guest_event_passes where request_id=p;
 v:=pg_temp.intent(public.guest_charity_place_wait_context(r,h2,'new'),pg_temp.guest(addr));
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,q,h2,v),'That email is already on the list for this ride. To change it, email the club.');
 assert public.guest_charity_place_wait_context(r,h2,'helper')->'context'='null';
 old_intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,h,'helper'),upgrade);
 perform public.join_guest_charity_place_wait(r,q,h,old_intent);
 assert public.withdraw_guest_charity_place_wait(r,q,h,1,op)->>'outcome'='withdrawn';
 later:=gen_random_uuid(); v:=pg_temp.intent(public.guest_charity_place_wait_context(r,h,'helper'),upgrade);
 assert public.join_guest_charity_place_wait(r,later,h,v)=receipt;
 assert public.join_guest_charity_place_wait(r,q,h,old_intent)=receipt;
 assert public.withdraw_guest_charity_place_wait(r,q,h,1,op)->>'outcome'='withdrawn';
 assert public.guest_charity_pass_state_v2(r,h)#>>'{wait,id}'=later::text;
 assert (select count(*) from private.charity_wait_intakes where email_digest=private.charity_wait_digest(addr))=2;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 perform public.remove_website_signup(web);
 assert public.guest_charity_pass_state_v2(r,h)#>>'{wait,state}'='closed';
 assert public.guest_charity_pass_state_v2(r,h)#>>'{pass,booking,status}'='removed';
 assert public.join_guest_charity_place_wait(r,later,h,v)=receipt;
 web:=public.website_signup(r,'Replacement',addr,'',false,false,0,'','BBQ','');
 assert public.guest_charity_place_wait_context(r,h,'helper')->'context'='null';
 -- Rebinding a capability through NULL requires new evidence even when its
 -- replacement has the same contact and job.
 update private.guest_event_passes set signup_id=web where request_id=p;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,gen_random_uuid(),h,v),'Your request has changed. Refresh to check it.');
 q:=gen_random_uuid(); v:=pg_temp.intent(public.guest_charity_place_wait_context(r,h,'helper'),upgrade);
 perform public.join_guest_charity_place_wait(r,q,h,v);
 update public.charity_rides set places=2 where ride_id=r;
 perform public.promote_charity_place_wait(r,q,1,gen_random_uuid());
 perform public.revoke_guest_event_pass(r,(receipt->>'reference')::uuid);
 assert private.charity_wait_places(r)=2 and public.guest_charity_pass_state_v2(r,h) is null;
end $guest_history$;

do $deadline$
declare r uuid:=pg_temp.ride(); u uuid:=pg_temp.person(); req uuid:=gen_random_uuid(); q2 uuid:=gen_random_uuid(); v jsonb;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 v:=pg_temp.intent(public.charity_place_wait_context(r,'new'),pg_temp.signup());
 perform public.join_charity_place_wait(r,req,v);
 update private.charity_wait_requests set cutoff=clock_timestamp() where id=req;
 update public.charity_rides set closes_on=private.club_date()+3 where ride_id=r;
 assert (select state='closed' and proposal is null and reason='closed' from private.charity_wait_requests where id=req);
 assert public.join_charity_place_wait(r,req,v)->>'requestId'=req::text;
 v:=pg_temp.intent(public.charity_place_wait_context(r,'new'),pg_temp.signup());
 perform public.join_charity_place_wait(r,q2,v);
 insert into public.ride_calls(ride_id,state) values(r,'off'); update public.ride_calls set state='on' where ride_id=r;
 assert public.my_charity_place_wait(r)#>>'{wait,state}'='closed';
 v:=pg_temp.intent(public.charity_place_wait_context(r,'new'),pg_temp.signup());
 delete from auth.users where id=u;
 delete from public.members where id=u;
 insert into auth.users(id) values(u);
 insert into public.members(id,chapter_id,full_name,status,approval)
 select u,id,'Synthetic re-created','full','approved' from public.chapters where slug='west';
 perform pg_temp.expect_error(format('select public.join_charity_place_wait(%L,%L,%L)',r,req,v),'Your request has changed. Refresh to check it.');
 assert not exists(select from private.charity_wait_requests where member_id=u);
end $deadline$;

do $review_digest$
declare r uuid:=pg_temp.ride(); req uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); a text:=repeat('c',64); b text:=repeat('d',64); intent jsonb;
begin
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,a,'new'),pg_temp.guest('digest@example.invalid'));
 perform public.join_guest_charity_place_wait(r,req,a,intent);
 assert public.withdraw_guest_charity_place_wait(r,req,a,1,op)->>'outcome'='withdrawn';
 update private.guest_event_passes set token_hash=b where request_id=req;
 perform pg_temp.expect_error(format('select public.withdraw_guest_charity_place_wait(%L,%L,%L,1,%L)',r,req,a,op),'This event pass is unavailable.');
 perform pg_temp.expect_error(format('select public.withdraw_guest_charity_place_wait(%L,%L,%L,1,%L)',r,req,b,op),'This waiting-list request is unavailable.');
 assert (select count(*) from private.charity_wait_operations where id=op)=1;
end $review_digest$;

do $review_receipt$
declare r uuid:=pg_temp.ride(); req uuid:=gen_random_uuid(); a text:=repeat('1',63)||'c'; intent jsonb; receipt jsonb;
begin
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,a,'new'),pg_temp.guest('receipt@example.invalid'));
 receipt:=public.join_guest_charity_place_wait(r,req,a,intent);
 update private.guest_event_passes set expires_at=expires_at-interval '1 day',reference=gen_random_uuid() where request_id=req;
 assert public.join_guest_charity_place_wait(r,req,a,intent)=receipt,'original join receipt drifted with live capability';
 assert public.guest_charity_pass_state_v2(r,a)->'receipt'<>receipt;
 update private.guest_event_passes set expires_at=clock_timestamp() where request_id=req;
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,req,a,intent),'This event pass is unavailable.');
 a:=repeat('2',63)||'d'; req:=gen_random_uuid();
 perform public.book_guest_event_pass(r,gen_random_uuid(),a,pg_temp.guest('receipt-helper@example.invalid')||'{"riding":false,"pillion":false,"job":"BBQ"}');
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,a,'helper'),'{"riding":true,"pillion":true,"guests":0}');
 receipt:=public.join_guest_charity_place_wait(r,req,a,intent);
 update private.guest_event_passes set expires_at=expires_at-interval '1 day' where token_hash=a;
 assert public.join_guest_charity_place_wait(r,req,a,intent)=receipt,'helper join must acknowledge original receipt after expiry edit';
end $review_receipt$;

do $review_intake$
declare r uuid:=pg_temp.ride(); a text:=repeat('3',63)||'d'; pid uuid:=gen_random_uuid(); wid uuid; req uuid:=gen_random_uuid();
 addr text:='mixed-case@example.invalid'; upgrade jsonb:='{"riding":true,"pillion":true,"guests":0}'; v jsonb; i integer;
begin
 perform public.book_guest_event_pass(r,pid,a,pg_temp.guest(addr)||'{"riding":false,"pillion":false,"job":"BBQ"}');
 select signup_id into wid from private.guest_event_passes where request_id=pid;
 update public.website_signups set email=' MIXED-Case@Example.Invalid ' where id=wid;
 perform pg_temp.expect_error(format('select public.website_signup(%L,%L,%L,%L,false,false,0,%L,%L,%L)',r,'Other',addr,'','','BBQ',''),
  'That email is already on the list for this ride. To change it, email the club.');
 v:=pg_temp.intent(public.guest_charity_place_wait_context(r,a,'helper'),upgrade);
 perform public.join_guest_charity_place_wait(r,req,a,v);
 assert (select email=addr from private.charity_wait_requests where id=req);
 assert exists(select from private.charity_wait_intakes where email_digest=private.charity_wait_digest(addr));
 perform public.withdraw_guest_charity_place_wait(r,req,a,1,gen_random_uuid());
 for i in 1..3 loop perform public.website_signup(pg_temp.ride(),'Direct',addr,'',false,false,0,'','BBQ',''); end loop;
 v:=pg_temp.intent(public.guest_charity_place_wait_context(r,a,'helper'),upgrade);
 perform pg_temp.expect_error(format('select public.join_guest_charity_place_wait(%L,%L,%L,%L)',r,gen_random_uuid(),a,v),
  'Too many sign-ups just now. Try again later, or email the club.');
end $review_intake$;

do $review_booked$
declare r uuid:=pg_temp.ride(); host uuid:=pg_temp.person(); mgr uuid:=pg_temp.person(true); offer uuid:=gen_random_uuid(); pub uuid:=gen_random_uuid();
 booked uuid:=gen_random_uuid(); booked_token text:=repeat('d',63)||'1'; waiter uuid:=gen_random_uuid(); wait_token text:=repeat('d',63)||'2';
 portrait uuid:=gen_random_uuid(); bike uuid:=gen_random_uuid(); rec uuid:=gen_random_uuid(); selection uuid; buddy uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid();
begin
 perform public.book_guest_event_pass(r,booked,booked_token,pg_temp.guest('booked-control@example.invalid')||'{"riding":false,"pillion":false,"job":"BBQ"}');
 perform public.join_guest_charity_place_wait(r,waiter,wait_token,pg_temp.intent(public.guest_charity_place_wait_context(r,wait_token,'new'),pg_temp.guest('wait-control@example.invalid')));
 insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(offer,r,host,'Synthetic meeting',now()+interval '2 days');
 insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
  select pub,r,id,host,'Fixture host',place,departs_at,'',now(),mgr from private.ride_in_offers where id=offer;
 perform public.set_guest_meetup_joined(r,booked_token,pub,true,'Fixture guest',1);
 selection:=(public.guest_event_pass_state(r,booked_token)#>>'{buddy,selection}')::uuid;
 assert selection is not null;
 insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
  select id,pub,host,kind,id::text||'.jpg',repeat('a',64),80,60,200,now() from (values(portrait,'portrait'),(bike,'bike')) m(id,kind);
 insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by)
  values(rec,pub,portrait,bike,'Synthetic bike',now(),mgr);
 assert public.guest_meetup_recognition_media(r,booked_token,pub,rec,portrait)=portrait::text||'.jpg';
 perform public.request_guest_ride_buddy(r,booked_token,pub,selection,buddy,true);
 assert exists(select from private.guest_ride_buddy_requests where id=buddy and pass_request_id=booked and status='requested');
 perform pg_temp.expect_error(format('select public.guest_meetup_recognition_media(%L,%L,%L,%L,%L)',r,wait_token,pub,rec,portrait),
  'These guest photos are unavailable. Refresh and try again.');
 perform pg_temp.expect_error(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',r,wait_token,pub,selection,denied),
  'This introduction is unavailable.');
 assert not exists(select from private.guest_ride_buddy_requests where pass_request_id=waiter or id=denied);
 assert not exists(select from private.guest_meetup_rsvps where pass_request_id=waiter);
 assert (select signup_id is null and not ever_booked from private.guest_event_passes where request_id=waiter);
end $review_booked$;

do $promotion$
declare r uuid:=pg_temp.ride(); mgr uuid:=pg_temp.person(true); req uuid:=gen_random_uuid(); h text:=repeat('4',64); op uuid:=gen_random_uuid();
 address text:='delayed-promotion@example.invalid'; form jsonb:=pg_temp.guest(address); intent jsonb; receipt jsonb; signup uuid; i int; extra uuid; used integer;
begin
 intent:=pg_temp.intent(public.guest_charity_place_wait_context(r,h,'new'),form);
 receipt:=public.join_guest_charity_place_wait(r,req,h,intent);
 update private.charity_wait_intakes set admitted_at=clock_timestamp()-interval '25 hours' where email_digest=private.charity_wait_digest(address);
 update private.charity_wait_requests set joined_at=joined_at-interval '25 hours' where id=req;
 perform public.sweep_charity_place_waits();
 assert not exists(select from private.charity_wait_intakes where email_digest=private.charity_wait_digest(address));
 update public.charity_rides set places=2 where ride_id=r;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 assert public.promote_charity_place_wait(r,req,1,op)->>'outcome'='promoted';
 select signup_id into strict signup from private.guest_event_passes where request_id=req and ever_booked;
 assert exists(select from private.charity_wait_promoted_signups where signup_id=signup);
 assert private.charity_wait_places(r)=2 and not exists(select from private.push_outbox where dedupe_key='charity-place-promotion:'||req);
 for i in 1..5 loop
  extra:=pg_temp.ride(); perform public.website_signup(extra,'Direct',address,'',false,false,0,'','BBQ','');
 end loop;
 perform pg_temp.expect_error(format('select public.website_signup(%L,%L,%L,%L,false,false,0,%L,%L,%L)',pg_temp.ride(),'Direct',address,'','','BBQ',''),
  'Too many sign-ups just now. Try again later, or email the club.');
 select (select count(*) from public.website_signups where created_at>clock_timestamp()-interval '1 hour' and id<>signup)
   +(select count(*) from private.charity_wait_intakes where admitted_at>clock_timestamp()-interval '1 hour') into used;
 assert used<30,'run this rollback-only fixture on the isolated synthetic baseline';
 for i in used+1..30 loop
  perform public.website_signup(pg_temp.ride(),'Direct','hour-'||i||'@example.invalid','',false,false,0,'','BBQ','');
 end loop;
 perform pg_temp.expect_error(format('select public.website_signup(%L,%L,%L,%L,false,false,0,%L,%L,%L)',pg_temp.ride(),'Direct','extra-hour@example.invalid','','','BBQ',''),
  'Too many sign-ups just now. Try again later, or email the club.');
 update private.charity_wait_requests set horizon=clock_timestamp() where id=req;
 perform public.sweep_charity_place_waits();
 assert exists(select from private.guest_event_passes where request_id=req and ever_booked and signup_id=signup);
 assert exists(select from public.website_signups where id=signup);
 assert public.guest_charity_pass_state_v2(r,h)#>>'{pass,booking,status}'='reserved';
 delete from public.website_signups where id=signup;
 assert not exists(select from private.charity_wait_promoted_signups where signup_id=signup);
 assert public.guest_event_pass_state(r,h)#>>'{booking,status}'='removed';
 assert public.guest_charity_pass_state_v2(r,h)#>>'{pass,booking,status}'='removed';
 perform public.set_guest_meetup_joined(r,h,gen_random_uuid(),false,null,null);
 perform public.revoke_guest_event_pass(r,(receipt->>'reference')::uuid);
 assert public.guest_charity_pass_state_v2(r,h) is null;
end $promotion$;
rollback;
