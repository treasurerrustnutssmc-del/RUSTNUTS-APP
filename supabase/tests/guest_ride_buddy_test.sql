-- Local synthetic parties only. Roll back all identities and booking changes.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.buddy_refused(command text) returns boolean language plpgsql as $$
begin
 execute command;
 return false;
exception when sqlstate 'P0001' then return sqlerrm='This introduction is unavailable.';
end $$;

do $acl$
declare signature text; role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  assert not has_table_privilege(role_name,'private.guest_ride_buddy_requests','SELECT,INSERT,UPDATE,DELETE');
  assert not has_table_privilege(role_name,'private.guest_buddy_selections','SELECT');
  foreach signature in array array['public.request_guest_ride_buddy(uuid,text,uuid,uuid,uuid,boolean)',
   'public.cancel_guest_ride_buddy(uuid,text,uuid)','public.guest_ride_buddy_media(uuid,text,uuid,uuid,uuid,uuid)'] loop
   assert has_function_privilege(role_name,signature,'execute')=(role_name='service_role'),signature;
  end loop;
  foreach signature in array array['public.guest_ride_buddy_review(uuid)','public.offer_guest_ride_buddy(uuid,uuid,uuid,boolean)',
   'public.confirm_guest_ride_buddy(uuid,uuid,uuid)','public.end_guest_ride_buddy(uuid,uuid)'] loop
   assert has_function_privilege(role_name,signature,'execute')=(role_name='authenticated'),signature;
  end loop;
 end loop;
end $acl$;

do $fixture$
declare
 ride uuid := gen_random_uuid(); other_ride uuid := gen_random_uuid();
 host uuid := gen_random_uuid(); organiser uuid := gen_random_uuid(); stranger uuid := gen_random_uuid();
 photo_approver uuid:=gen_random_uuid(); family uuid := gen_random_uuid(); suspended uuid := gen_random_uuid(); deleted_member uuid := gen_random_uuid();
 offer uuid := gen_random_uuid(); publication uuid := gen_random_uuid(); replacement uuid := gen_random_uuid();
 pass uuid := gen_random_uuid(); second_pass uuid := gen_random_uuid(); token text := repeat('a',64); other_token text := repeat('b',64);
 req uuid := gen_random_uuid(); other_req uuid := gen_random_uuid(); booking uuid; second_booking uuid;
 generation uuid; fresh uuid; actor uuid; variant text; version_id uuid:=gen_random_uuid(); second_version uuid:=gen_random_uuid();
 portrait uuid:=gen_random_uuid(); bike uuid:=gen_random_uuid(); new_portrait uuid:=gen_random_uuid(); new_bike uuid:=gen_random_uuid();
 issue text; confirm_call text; next_request text; active_req uuid; original_booking uuid; result jsonb; original_capacity jsonb;
begin
 insert into auth.users(id,email_confirmed_at) select x,now() from unnest(array[host,organiser,stranger,family,suspended,photo_approver]) x;
 insert into public.members(id,chapter_id,full_name,status,approval)
 select x,c.id,'Fixture member',case when x=family then 'family' else 'full' end::public.member_status,
 case when x=suspended then 'suspended' else 'approved' end::public.approval_state
 from public.chapters c cross join unnest(array[host,organiser,stranger,family,suspended,photo_approver]) x where c.slug='west';
 insert into public.positions(member_id,chapter_id,role,started_on)
 select organiser,id,'ride_committee',current_date-10 from public.chapters where slug='west';
 insert into public.rides(id,source,website,title,starts_at,category)
 select x,'app',true,'Synthetic charity fixture',now()+interval '3 days','west' from unnest(array[ride,other_ride]) x;
 insert into public.charity_rides(ride_id,cause,jobs,places,website) select x,'Fixture',array['BBQ'],20,true from unnest(array[ride,other_ride]) x;
 insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(offer,ride,host,'Fixture meeting',now()+interval '2 days');
 insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
 select publication,ride,id,host,'Fixture host',place,departs_at,'',now(),organiser from private.ride_in_offers where id=offer;
 perform public.book_guest_event_pass(ride,pass,token,'{"name":"Fixture helper","email":"helper-a@example.invalid","phone":"","riding":false,"pillion":false,"guests":0,"guestNames":"","job":"BBQ","notes":""}');
 perform public.book_guest_event_pass(ride,second_pass,other_token,'{"name":"Fixture rider","email":"rider-b@example.invalid","phone":"","riding":true,"pillion":false,"guests":1,"guestNames":"Fixture","job":null,"notes":""}');
 select signup_id into booking from private.guest_event_passes where request_id=pass;
 select signup_id into second_booking from private.guest_event_passes where request_id=second_pass;
 original_capacity:=public.guest_charity_events(ride)->0->'placesLeft';
 assert not public.guest_event_pass_state(ride,token) ? 'buddy','official start visitor keeps booking without buddy';
 perform public.set_guest_meetup_joined(ride,token,publication,true,'Visitor A',1);
 result:=public.guest_event_pass_state(ride,token)->'buddy';
 assert result is not null and result ? 'selection','joined helper must receive an opaque current selection';
 generation:=(result->>'selection')::uuid;
 assert result=jsonb_build_object('selection',generation,'publication',publication);
 update private.guest_event_passes set signup_id=signup_id where request_id=pass;
 assert public.guest_event_pass_state(ride,token)->'buddy'=result,'unchanged booking preserves the current consent generation';
 perform public.set_guest_meetup_joined(ride,token,publication,true,' Visitor A ',1);
 assert public.guest_event_pass_state(ride,token)->'buddy'=result,'identical normalized RSVP preserves consent';
 set local role service_role;
 assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,null)',ride,token,publication,generation,req));
 assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,false)',ride,token,publication,generation,req));
 assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',other_ride,token,publication,generation,req));
 assert pg_temp.buddy_refused(format('select public.cancel_guest_ride_buddy(%L,%L,%L)',ride,token,req));
 perform public.request_guest_ride_buddy(ride,token,publication,generation,req,true);
 perform public.request_guest_ride_buddy(ride,token,publication,generation,req,true);
 reset role;
 assert public.guest_event_pass_state(ride,token)->'buddy'=result||jsonb_build_object('request',req,'status','requested');
 set local role authenticated;
 foreach actor in array array[stranger,family,suspended,deleted_member] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  assert public.guest_ride_buddy_review(ride)='[]','unrelated or ineligible identity has no review';
  begin perform public.offer_guest_ride_buddy(ride,req,null,true); raise exception using errcode='P9001',message='ineligible host accepted'; exception when sqlstate 'P0001' then null; end;
 end loop;
 perform set_config('request.jwt.claim.sub',host::text,true);
 assert public.guest_ride_buddy_review(ride)=jsonb_build_array(jsonb_build_object('request',req,'publication',publication,'displayName','Visitor A','people',1,'status','requested'));
 begin perform public.offer_guest_ride_buddy(ride,req,null,false); raise exception using errcode='P9001',message='missing adult consent'; exception when sqlstate 'P0001' then null; end;
 perform public.offer_guest_ride_buddy(ride,req,null,true);
 perform set_config('request.jwt.claim.sub',organiser::text,true);
 perform public.confirm_guest_ride_buddy(ride,req,null);
 reset role;
 assert public.guest_event_pass_state(ride,token)->'buddy'=result||jsonb_build_object('request',req,'status','confirmed');
 begin perform public.cancel_guest_ride_buddy(ride,other_token,req); raise exception using errcode='P9001',message='other booking cancelled'; exception when sqlstate 'P0001' then null; end;
 insert into public.ride_calls(ride_id,state) values(ride,'off');
 update public.ride_calls set state='on' where ride_id=ride;
 assert public.guest_event_pass_state(ride,token)->'buddy'=result||'{"status":"ended"}'::jsonb,'off then on permanently ends consent';
 perform public.request_guest_ride_buddy(ride,token,publication,generation,req,true);
 perform public.request_guest_ride_buddy(ride,token,publication,generation,other_req,true);
 perform public.cancel_guest_ride_buddy(ride,token,req);
 assert public.guest_event_pass_state(ride,token)->'buddy'->>'request'=other_req::text,'old cancellation cannot touch replacement';
 perform public.set_guest_meetup_joined(ride,token,publication,true,'Updated visitor',1);
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 assert fresh<>generation and public.guest_event_pass_state(ride,token)->'buddy'->>'status'='ended','material edit renews selection';
 begin perform public.request_guest_ride_buddy(ride,token,publication,fresh,req,true); raise exception using errcode='P9001',message='reused intent changed'; exception when sqlstate 'P0001' then null; end;
 perform public.set_guest_meetup_joined(ride,token,publication,false,null,null);
 assert public.guest_event_pass_state(ride,token)->'buddy'='{"status":"ended"}';
 perform public.set_guest_meetup_joined(ride,token,publication,true,'Updated visitor',1);
 assert (public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid<>fresh,'same RSVP recreated has fresh selection';
 assert original_capacity=public.guest_charity_events(ride)->0->'placesLeft','buddy transitions never change capacity';
 assert not exists(select 1 from private.ride_in_guests where offer_id=offer),'no member seat used';
 -- Explicit photo consent and two independently authorised lookups around signing.
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 active_req:=gen_random_uuid();
 next_request:=format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,fresh,active_req);
 execute next_request;
 insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
 select id,publication,host,kind,id::text||'.jpg',repeat('a',64),80,60,200,now()
 from (values(portrait,'portrait'),(bike,'bike'),(new_portrait,'portrait'),(new_bike,'bike')) t(id,kind);
 insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by)
 values(version_id,publication,portrait,bike,'Fixture bike',now(),organiser);
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.offer_guest_ride_buddy(ride,active_req,version_id,true);
 issue:=format('select public.guest_ride_buddy_media(%L,%L,%L,%L,%L,%L)',ride,token,active_req,publication,version_id,portrait);
 assert pg_temp.buddy_refused(issue),'unconfirmed offer cannot issue photo';
 perform set_config('request.jwt.claim.sub',organiser::text,true);
 confirm_call:=format('select public.confirm_guest_ride_buddy(%L,%L,%L)',ride,active_req,version_id);
 assert pg_temp.buddy_refused(format('select public.confirm_guest_ride_buddy(%L,%L,null)',ride,active_req));
 execute confirm_call;
 assert public.guest_event_pass_state(ride,token)->'buddy'->>'recognition'=version_id::text;
 execute issue into variant; assert variant=portrait::text||'.jpg','first exact path';
 assert pg_temp.buddy_refused(replace(issue,token,other_token)) and pg_temp.buddy_refused(replace(issue,ride::text,other_ride::text))
 and pg_temp.buddy_refused(replace(issue,active_req::text,req::text)) and pg_temp.buddy_refused(replace(issue,publication::text,replacement::text))
 and pg_temp.buddy_refused(replace(issue,version_id::text,second_version::text)) and pg_temp.buddy_refused(replace(issue,portrait::text,new_portrait::text)),'scoped refusal is generic for each reference';
 perform public.cancel_guest_ride_buddy(ride,token,active_req);
 assert pg_temp.buddy_refused(issue),'post-sign cancellation blocks second exact path';
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.offer_guest_ride_buddy(ride,active_req,version_id,true);
 update private.guest_meetup_recognition set withdrawn_at=now() where id=version_id;
 insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by)
 values(second_version,publication,new_portrait,new_bike,'New fixture bike',now(),photo_approver);
 perform set_config('request.jwt.claim.sub',organiser::text,true);
 assert not (public.guest_ride_buddy_review(ride)->0 ? 'recognition');
 assert pg_temp.buddy_refused(format('select public.confirm_guest_ride_buddy(%L,%L,%L)',ride,active_req,version_id));
 assert pg_temp.buddy_refused(format('select public.confirm_guest_ride_buddy(%L,%L,%L)',ride,active_req,second_version));
 perform public.confirm_guest_ride_buddy(ride,active_req,null);
 assert (select offered_recognition_id=version_id and recognition_id is null from private.guest_ride_buddy_requests where id=active_req);
 assert public.guest_event_pass_state(ride,token)->'buddy'->>'status'='confirmed' and not(public.guest_event_pass_state(ride,token)->'buddy' ? 'recognition');
 -- Confirmed photo withdrawal hides both the path and recognition without ending the welcome.
 perform public.end_guest_ride_buddy(ride,active_req);
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.offer_guest_ride_buddy(ride,active_req,second_version,true);
 perform set_config('request.jwt.claim.sub',organiser::text,true);
 perform public.confirm_guest_ride_buddy(ride,active_req,second_version);
 issue:=format('select public.guest_ride_buddy_media(%L,%L,%L,%L,%L,%L)',ride,token,active_req,publication,second_version,new_bike);
 execute issue into variant; assert variant=new_bike::text||'.jpg';
 delete from auth.users where id=photo_approver;
 assert pg_temp.buddy_refused(issue) and (select status='confirmed' and recognition_id is null and offered_recognition_id=second_version from private.guest_ride_buddy_requests where id=active_req),'actual photo approver erasure preserves name-only commitment';
 update private.guest_meetup_recognition set withdrawn_at=now() where id=second_version;
 assert pg_temp.buddy_refused(issue) and public.guest_event_pass_state(ride,token)->'buddy'->>'status'='confirmed'
 and not(public.guest_event_pass_state(ride,token)->'buddy' ? 'recognition'),'photo withdrawal between lookups leaves name-only';
 -- An organiser losing a seat loses review immediately. Their past decision remains attributable.
 update public.positions set ended_on=current_date where member_id=organiser;
 assert public.guest_ride_buddy_review(ride)='[]' and public.guest_event_pass_state(ride,token)->'buddy'->>'status'='confirmed';
 update public.positions set ended_on=null where member_id=organiser;
 perform public.end_guest_ride_buddy(ride,active_req);
 insert into public.positions(member_id,chapter_id,role,started_on) select host,id,'charity_committee',current_date-10 from public.chapters where slug='west';
 perform set_config('request.jwt.claim.sub',host::text,true);
 foreach variant in array array['host approval','family','owner','place','offer cancelled','publication approval','publication withdrawal',
   'event website','charity website','event cancelled','ride call','ride call moved','pass revoked','pass booking swap','booking ride swap','count','role','expired then extended'] loop
  fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
  active_req:=gen_random_uuid();
  perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
  assert pg_temp.buddy_refused(format('select public.confirm_guest_ride_buddy(%L,%L,null)',ride,active_req)),'dual role still requires explicit offer';
  perform public.offer_guest_ride_buddy(ride,active_req,null,true);
  perform public.confirm_guest_ride_buddy(ride,active_req,null);
  case variant
   when 'host approval' then update public.members set approval='suspended' where id=host; update public.members set approval='approved' where id=host;
   when 'family' then update public.members set status='family' where id=host; update public.members set status='full' where id=host;
   when 'owner' then update private.ride_in_offers set host_id=stranger where id=offer; update private.ride_in_offers set host_id=host where id=offer;
   when 'place' then update private.ride_in_offers set place='Changed' where id=offer; update private.ride_in_offers set place='Fixture meeting' where id=offer;
   when 'offer cancelled' then update private.ride_in_offers set cancelled_at=now() where id=offer; update private.ride_in_offers set cancelled_at=null where id=offer;
   when 'publication approval' then update private.guest_meetup_publications set approved_by=null where id=publication; update private.guest_meetup_publications set approved_by=organiser where id=publication;
   when 'publication withdrawal' then update private.guest_meetup_publications set withdrawn_at=now() where id=publication; update private.guest_meetup_publications set withdrawn_at=null where id=publication;
   when 'event website' then update public.rides set website=false where id=ride; update public.rides set website=true where id=ride;
   when 'charity website' then update public.charity_rides set website=false where ride_id=ride; update public.charity_rides set website=true where ride_id=ride;
   when 'event cancelled' then update public.rides set cancelled_at=now() where id=ride; update public.rides set cancelled_at=null where id=ride;
   when 'ride call' then update public.ride_calls set state='postponed' where ride_id=ride; update public.ride_calls set state='on' where ride_id=ride;
   when 'ride call moved' then
    delete from public.ride_calls where ride_id=ride;
    insert into public.ride_calls(ride_id,state) values(other_ride,'off');
    update public.ride_calls set ride_id=ride where ride_id=other_ride;
    delete from public.ride_calls where ride_id=ride;
   when 'pass revoked' then update private.guest_event_passes set revoked_at=now() where request_id=pass; update private.guest_event_passes set revoked_at=null where request_id=pass;
   when 'pass booking swap' then
    update private.guest_event_passes set signup_id=null where request_id=second_pass;
    update private.guest_event_passes set signup_id=second_booking where request_id=pass;
    assert not (public.guest_event_pass_state(ride,token)->'buddy' ? 'status'),'other booking cannot see terminal history';
    assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,fresh,active_req));
    generation:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
    assert generation<>fresh,'booking reassignment must renew the consent generation';
    assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,fresh,gen_random_uuid()));
    perform public.request_guest_ride_buddy(ride,token,publication,generation,gen_random_uuid(),true);
    update private.guest_event_passes set signup_id=null where request_id=pass;
    update private.guest_event_passes set signup_id=booking where request_id=pass;
    assert (public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid not in (generation,fresh),'through-null return requires fresh opt-in';
    assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,generation,gen_random_uuid()));
    assert public.guest_event_pass_state(ride,token)->'meetup'->>'displayName'='Updated visitor'
       and public.guest_event_pass_state(ride,token)->'meetup'->>'people'='1','booking rotation preserves party RSVP';
    update private.guest_event_passes set signup_id=second_booking where request_id=second_pass;
   when 'booking ride swap' then
    update public.website_signups set ride_id=other_ride where id=booking;
    assert not public.guest_event_pass_state(ride,token) ? 'buddy';
    update public.website_signups set ride_id=ride where id=booking;
   when 'count' then
    perform public.set_guest_meetup_joined(ride,other_token,publication,true,'Visitor B',2);
    original_booking:=(public.guest_event_pass_state(ride,other_token)->'buddy'->>'selection')::uuid;
    perform public.set_guest_meetup_joined(ride,other_token,publication,true,'Visitor B',1);
    assert original_booking<>(public.guest_event_pass_state(ride,other_token)->'buddy'->>'selection')::uuid;
    perform public.cancel_guest_ride_buddy(ride,token,active_req);
   when 'role' then perform public.end_guest_ride_buddy(ride,active_req);
   when 'expired then extended' then
    update private.guest_event_passes set expires_at=clock_timestamp()+interval '60 milliseconds' where request_id=pass;
    perform pg_sleep(0.09);
    assert public.guest_event_pass_state(ride,token) is null;
    update private.guest_event_passes set expires_at=now()+interval '6 days' where request_id=pass;
  end case;
  assert (select status='ended' from private.guest_ride_buddy_requests where id=active_req),variant;
 end loop;
 -- Re-approval of identical public details is a different publication and generation.
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 perform public.request_guest_ride_buddy(ride,token,publication,fresh,gen_random_uuid(),true);
 update private.guest_meetup_publications set withdrawn_at=now() where id=publication;
 insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
 select replacement,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,now(),approved_by from private.guest_meetup_publications where id=publication;
 perform public.set_guest_meetup_joined(ride,token,replacement,true,'Updated visitor',1);
 assert pg_temp.buddy_refused(format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,fresh,gen_random_uuid()));
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,replacement,fresh,active_req,true);
 delete from private.guest_meetup_publications where id=replacement;
 perform public.request_guest_ride_buddy(ride,token,replacement,fresh,active_req,true);
 assert (select status='ended' and requested_publication_id=replacement from private.guest_ride_buddy_requests where id=active_req),'deleted source keeps immutable terminal retry';
 -- Test through the existing sweep and the real clock, with source loss occurring
 -- while each former commitment is still represented by a retained request UUID.
 update private.guest_meetup_publications set withdrawn_at=null where id=publication;
 foreach variant in array array['requested','offered','confirmed'] loop
  perform public.set_guest_meetup_joined(ride,token,publication,true,'Cleanup fixture',1);
  fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
  active_req:=gen_random_uuid();
  perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
  perform set_config('request.jwt.claim.sub',host::text,true);
  if variant in ('offered','confirmed') then perform public.offer_guest_ride_buddy(ride,active_req,null,true); end if;
  if variant='confirmed' then perform public.confirm_guest_ride_buddy(ride,active_req,null); end if;
  assert (select status=variant from private.guest_ride_buddy_requests where id=active_req);
  perform public.sweep_guest_meetup_media();
  assert exists(select 1 from private.guest_ride_buddy_requests where id=active_req),'live retained before expiry';
  update private.guest_event_passes set expires_at=clock_timestamp()+interval '50 milliseconds' where request_id=pass;
  perform pg_sleep(0.08);
  delete from private.guest_meetup_rsvps where pass_request_id=pass;
  assert (select status='ended' from private.guest_ride_buddy_requests where id=active_req);
  set local role service_role;
  perform public.sweep_guest_meetup_media();
  reset role;
  assert not exists(select 1 from private.guest_ride_buddy_requests where pass_request_id=pass),'expired private rows removed without missing source';
  update private.guest_event_passes set expires_at=now()+interval '6 days' where request_id=pass;
 end loop;
 -- An administrator extending an already swept pass starts a new consent lifetime.
 perform public.set_guest_meetup_joined(ride,token,publication,true,'Retained RSVP',1);
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 active_req:=gen_random_uuid();
 next_request:=format('select public.request_guest_ride_buddy(%L,%L,%L,%L,%L,true)',ride,token,publication,fresh,active_req);
 execute next_request;
 update private.guest_event_passes set expires_at=clock_timestamp()-interval '1 second' where request_id=pass;
 perform public.sweep_guest_meetup_media();
 update private.guest_event_passes set expires_at=now()+interval '6 days' where request_id=pass;
 assert pg_temp.buddy_refused(next_request),'old consent cannot replay after expiry sweep and pass extension';
 assert public.guest_event_pass_state(ride,token)->'meetup'->>'displayName'='Retained RSVP','new consent lifetime preserves party RSVP';
 generation:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 assert generation<>fresh;
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,publication,generation,active_req,true);
 assert public.guest_event_pass_state(ride,token)->'buddy'->>'status'='requested','fresh explicit request uses the renewed selection';
 perform public.cancel_guest_ride_buddy(ride,token,active_req);
 -- Deleting just the confirming identity ends a current pairing. The host and public approval may continue.
 perform public.set_guest_meetup_joined(ride,token,publication,true,'Fixture helper',1);
 fresh:=(public.guest_event_pass_state(ride,token)->'buddy'->>'selection')::uuid;
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
 perform public.offer_guest_ride_buddy(ride,active_req,null,true);
 insert into public.positions(member_id,chapter_id,role,started_on) select stranger,id,'charity_committee',current_date-10 from public.chapters where slug='west';
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 perform public.confirm_guest_ride_buddy(ride,active_req,null);
 perform public.delete_my_account();
 assert exists(select 1 from public.members where id=stranger and account_deleted_on is not null);
 assert (select status='ended' from private.guest_ride_buddy_requests where id=active_req),'real confirmer account erasure ends the pairing';
 perform set_config('request.jwt.claim.sub',host::text,true);
 active_req:=gen_random_uuid();
 perform public.request_guest_ride_buddy(ride,token,publication,fresh,active_req,true);
 perform public.offer_guest_ride_buddy(ride,active_req,null,true);
 perform public.confirm_guest_ride_buddy(ride,active_req,null);
 delete from auth.users where id=organiser;
 assert (select status='ended' from private.guest_ride_buddy_requests where id=active_req),'real publication approver erasure ends the pairing';
 assert not(public.guest_event_pass_state(ride,token)->'buddy' ? 'selection'),'tombstoned publication approval is ineligible';
 delete from public.website_signups where id=booking;
 assert not public.guest_event_pass_state(ride,token) ? 'buddy','removed booking hides entire optional extension';
end $fixture$;
rollback;
