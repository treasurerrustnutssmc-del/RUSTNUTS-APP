-- Synthetic local fixtures. No real members/photos.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id,email,email_confirmed_at) select ('10000000-0000-0000-0000-00000000000'||n)::uuid,'recognition-'||n||'@example.invalid',now() from generate_series(1,4)n;
insert into public.members(id,chapter_id,full_name,status,approval)
select ('10000000-0000-0000-0000-00000000000'||n)::uuid,(select id from public.chapters where slug='west'),'PRIVATE person '||n,case when n=4 then 'family' else 'full' end::public.member_status,'approved' from generate_series(1,4)n;
insert into public.positions(member_id,chapter_id,role,started_on)
select '10000000-0000-0000-0000-000000000002',id,'ride_committee','2024-07-01' from public.chapters where slug='west';
insert into public.rides(id,source,website,title,starts_at,ends_at,all_day,category)
values('10000000-0000-0000-0000-000000000010','app',true,'Fixture ride',now()+interval '10 days',now()+interval '11 days',false,'west');
insert into public.charity_rides(ride_id,cause,about,places,jobs,website)
values('10000000-0000-0000-0000-000000000010','Fixture','Fixture',20,'{}',true);
insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at)
values('10000000-0000-0000-0000-000000000020','10000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000001','Station',now()+interval '9 days');
create function pg_temp.rec_try(who text,stmt text) returns text language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',case when who in ('service','anon') then '' else who end,true);
 if who='service' then set local role service_role; elsif who='anon' then set local role anon; else set local role authenticated; end if;
 begin execute stmt; exception when others then reset role; perform set_config('request.jwt.claim.sub','',true); return sqlerrm; end;
 reset role; perform set_config('request.jwt.claim.sub','',true); return null;
end $$;
do $$
declare
 event uuid:='10000000-0000-0000-0000-000000000010'; publication uuid:='10000000-0000-0000-0000-000000000030';
 host text:='10000000-0000-0000-0000-000000000001'; organiser text:='10000000-0000-0000-0000-000000000002';
 stranger text:='10000000-0000-0000-0000-000000000003'; family text:='10000000-0000-0000-0000-000000000004';
 portrait uuid:='10000000-0000-0000-0000-000000000041'; bike uuid:='10000000-0000-0000-0000-000000000042';
 rec uuid:='10000000-0000-0000-0000-000000000050'; hash text:=repeat('a',64); stmt text; result jsonb;
begin
 assert not has_table_privilege('authenticated','private.guest_meetup_media','select');
 assert not has_table_privilege('service_role','private.guest_meetup_recognition','select');
 assert not has_function_privilege('authenticated','public.prepare_guest_meetup_media(uuid,uuid,text,text,integer,integer,integer,uuid)','execute');
 assert not has_function_privilege('anon','public.propose_guest_meetup_recognition(uuid,uuid,uuid,uuid,text,boolean)','execute');
 assert pg_temp.rec_try(host,format('select public.propose_guest_meetup(%L,''10000000-0000-0000-0000-000000000020'',%L,''Chosen host'',''Station'',%L,'''')',event,publication,now()+interval '9 days')) is null;
 for i in 1..2 loop
  stmt:=format('select public.prepare_guest_meetup_media(%L,%L,%L,%L,80,60,200,%L)',publication,case when i=1 then portrait else bike end,case when i=1 then 'portrait' else 'bike' end,repeat(i::text,64),host);
  assert pg_temp.rec_try('service',stmt) is null,'service preparation verifies verified member';
  assert pg_temp.rec_try('service',stmt) is null,'identical preparation retry';
  insert into storage.objects(bucket_id,name) select 'guest-meetup-media',path from private.guest_meetup_media where id=case when i=1 then portrait else bike end;
  assert pg_temp.rec_try('service',format('select public.finish_guest_meetup_media(%L,%L)',case when i=1 then portrait else bike end,host)) is null;
 end loop;
 assert pg_temp.rec_try('service',format('select public.prepare_guest_meetup_media(%L,%L,''portrait'',%L,80,60,200,%L)',publication,portrait,repeat('f',64),host)) is not null,'changed content retry';
 stmt:=format('select public.propose_guest_meetup_recognition(%L,%L,%L,%L,''Blue bike'',true)',publication,rec,portrait,bike);
 assert pg_temp.rec_try(stranger,stmt) is not null; assert pg_temp.rec_try(family,stmt) is not null;
 assert pg_temp.rec_try(host,replace(stmt,'true','false')) is not null,'explicit consent';
 assert pg_temp.rec_try(host,stmt) is null; assert pg_temp.rec_try(host,stmt) is null;
 assert pg_temp.rec_try(host,replace(stmt,'Blue bike','Red bike')) is not null,'immutable version';
 assert pg_temp.rec_try(organiser,format('select public.approve_guest_meetup(%L,%L)',event,publication)) is null;
 assert not exists(select 1 from private.guest_meetup_recognition where approved_at is not null),'old text approval never approves photos';
 assert pg_temp.rec_try(host,format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is not null;
 assert pg_temp.rec_try(organiser,format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is null;
 set local role service_role;
 result:=public.book_guest_event_pass(event,'10000000-0000-0000-0000-000000000060',hash,'{"name":"Visitor","email":"recognition@example.invalid","phone":"","riding":true,"pillion":false,"guests":0,"guestNames":"","job":null,"notes":""}');
 result:=public.guest_event_pass_state(event,hash);
 reset role;
 assert result->'meetups'->0->'recognition'->>'id'=rec::text;
 assert result::text not like '%PRIVATE%' and result::text not like '%jpg%' and result::text not like '%'||host||'%';
 assert pg_temp.rec_try('service',format('select public.guest_meetup_recognition_media(%L,%L,%L,%L,%L)',event,repeat('b',64),publication,rec,portrait)) is not null;
 assert pg_temp.rec_try('service',format('select public.guest_meetup_recognition_media(%L,%L,%L,%L,%L)',event,hash,publication,rec,portrait)) is null;
 assert pg_temp.rec_try(stranger,format('select public.member_guest_meetup_recognition_media(%L,%L,%L)',publication,rec,portrait)) is not null;
 assert pg_temp.rec_try(host,format('select public.member_guest_meetup_recognition_media(%L,%L,%L)',publication,rec,portrait)) is null;
 assert pg_temp.rec_try('service',format('select public.set_guest_meetup_joined(%L,%L,%L,true,''Visitor'',1)',event,hash,publication)) is null;
 assert pg_temp.rec_try(host,format('select public.withdraw_guest_meetup_recognition(%L,%L)',publication,rec)) is null;
 assert exists(select 1 from private.guest_meetup_rsvps where publication_id=publication),'photo removal preserves meetup RSVP';
 assert exists(select 1 from private.guest_meetup_publications where id=publication and withdrawn_at is null),'photo removal preserves publication';
 assert (select count(*)=2 from private.storage_purge where bucket='guest-meetup-media'),'files queued';
 assert pg_temp.rec_try('service',format('select public.guest_meetup_recognition_media(%L,%L,%L,%L,%L)',event,hash,publication,rec,portrait)) is not null;
 assert pg_temp.rec_try(organiser,format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is not null,'withdrawal cannot revive';
end $$;
do $$
declare
 event uuid:='10000000-0000-0000-0000-000000000010'; publication uuid:='10000000-0000-0000-0000-000000000030';
 host text:='10000000-0000-0000-0000-000000000001'; organiser text:='10000000-0000-0000-0000-000000000002';
 portrait uuid; bike uuid; rec uuid; old_depart timestamptz; err text;
begin
 select departs_at into old_depart from private.ride_in_offers where ride_id=event;
 for scenario in 1..10 loop
  portrait:=('20000000-0000-0000-0000-'||lpad((scenario*10+1)::text,12,'0'))::uuid;
  bike:=('20000000-0000-0000-0000-'||lpad((scenario*10+2)::text,12,'0'))::uuid;
  rec:=('20000000-0000-0000-0000-'||lpad((scenario*10+3)::text,12,'0'))::uuid;
  insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
  values(portrait,publication,host::uuid,'portrait',portrait::text||'.jpg',repeat('a',64),80,60,200,now()),
  (bike,publication,host::uuid,'bike',bike::text||'.jpg',repeat('b',64),80,60,200,now());
  insert into storage.objects(bucket_id,name) values('guest-meetup-media',portrait::text||'.jpg'),('guest-meetup-media',bike::text||'.jpg');
  assert pg_temp.rec_try(host,format('select public.propose_guest_meetup_recognition(%L,%L,%L,%L,''Fixture bike'',true)',publication,rec,portrait,bike)) is null;
  assert pg_temp.rec_try(organiser,format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is null;
  assert pg_temp.rec_try(host,format('select public.member_guest_meetup_recognition_media(%L,%L,null)',publication,rec)) is not null,'null media is not authorised';
  assert pg_temp.rec_try('service',format('select public.guest_meetup_recognition_media(%L,%L,%L,%L,null)',event,repeat('a',64),publication,rec)) is not null;
  if scenario=1 then
   update public.members set approval='suspended' where id=host::uuid;
   update public.members set approval='approved' where id=host::uuid;
  elsif scenario=2 then
   update private.ride_in_offers set host_id='10000000-0000-0000-0000-000000000003' where ride_id=event;
   update private.ride_in_offers set host_id=host::uuid where ride_id=event;
  elsif scenario=3 then
   update public.rides set website=false where id=event; update public.rides set website=true where id=event;
  elsif scenario=4 then
   update public.charity_rides set website=false where ride_id=event; update public.charity_rides set website=true where ride_id=event;
  elsif scenario=5 then
   update public.rides set cancelled_at=now() where id=event; update public.rides set cancelled_at=null where id=event;
  elsif scenario=6 then
   update private.ride_in_offers set cancelled_at=now() where ride_id=event; update private.ride_in_offers set cancelled_at=null where ride_id=event;
  elsif scenario=7 then
   update private.ride_in_offers set departs_at=now()-interval '1 minute' where ride_id=event;
   update private.ride_in_offers set departs_at=old_depart where ride_id=event;
  elsif scenario=8 then
   insert into public.ride_calls(ride_id,state) values(event,'off');
   update public.ride_calls set state='on' where ride_id=event;
  elsif scenario=9 then
   update public.ride_calls set state='postponed' where ride_id=event;
   update public.ride_calls set state='on' where ride_id=event;
  else
   update public.ride_calls set state='off' where ride_id=event;
   delete from public.ride_calls where ride_id=event;
  end if;
  assert exists(select 1 from private.guest_meetup_recognition where id=rec and withdrawn_at is not null),'loss permanently withdraws recognition';
  assert (select count(*)=2 from private.guest_meetup_media where id in(portrait,bike) and revoked_at is not null);
  assert pg_temp.rec_try(organiser,format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is not null,'eligibility restoration cannot revive';
 end loop;
 -- No direct Storage reads or uploads, even by the host.
 perform set_config('request.jwt.claim.sub',host,true);set local role authenticated;
 assert not exists(select 1 from storage.objects where bucket_id='guest-meetup-media');
 reset role;
 err:=pg_temp.rec_try(host,'insert into storage.objects(bucket_id,name) values(''guest-meetup-media'',''client.jpg'')');
 assert err is not null,'client cannot bypass sanitiser';
 -- Abandoned upload expires; a late upload after a completed purge is re-queued.
 portrait:='30000000-0000-0000-0000-000000000001';
 insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,created_at)
 values(portrait,publication,host::uuid,'portrait',portrait::text||'.jpg',repeat('a',64),80,60,200,now()-interval '25 hours');
 assert pg_temp.rec_try('service','select public.sweep_guest_meetup_media()') is null;
 assert exists(select 1 from private.guest_meetup_media where id=portrait and revoked_at is not null);
 update private.storage_purge set done_at=now() where bucket='guest-meetup-media' and path=portrait::text||'.jpg';
 insert into storage.objects(bucket_id,name) values('guest-meetup-media',portrait::text||'.jpg');
 assert pg_temp.rec_try('service','select public.sweep_guest_meetup_media()') is null;
 assert exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path=portrait::text||'.jpg' and done_at is null),'late object is queued again';
 -- Metadata remains until the object is confirmed gone, then only the explicit 30-day default expires it.
 update private.guest_meetup_media set revoked_at=now()-interval '31 days' where id=portrait;
 assert pg_temp.rec_try('service','select public.sweep_guest_meetup_media()') is null;
 assert exists(select 1 from private.guest_meetup_media where id=portrait),'file still present';
 delete from storage.objects where bucket_id='guest-meetup-media' and name=portrait::text||'.jpg';
 update private.storage_purge set done_at=now() where bucket='guest-meetup-media' and path=portrait::text||'.jpg';
 assert pg_temp.rec_try('service','select public.sweep_guest_meetup_media()') is null;
 assert not exists(select 1 from private.guest_meetup_media where id=portrait),'expired metadata removed only after deletion';
 assert not exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path=portrait::text||'.jpg' and done_at is null),'confirmed absent file is not requeued by metadata retention';
 assert pg_temp.rec_try('service',format('select public.prepare_guest_meetup_media(%L,%L,''portrait'',%L,80,60,200,%L)',publication,portrait,repeat('a',64),host)) is null;
 assert (select path<>portrait::text||'.jpg' from private.guest_meetup_media where id=portrait),'reused request ID gets unrelated new storage path';
end $$;

do $$
declare
 event uuid:='10000000-0000-0000-0000-000000000010'; host uuid:='10000000-0000-0000-0000-000000000001';
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); publication uuid; portrait uuid; bike uuid; rec uuid; reserved_path text;
begin
 insert into auth.users(id,email_confirmed_at) values(a,now()),(b,now());
 insert into public.members(id,chapter_id,full_name,status,approval) select x,id,'Synthetic organiser','full','approved' from public.chapters cross join unnest(array[a,b])x where slug='west';
 insert into public.positions(member_id,chapter_id,role,started_on) select x,id,'ride_committee','2024-07-01' from public.chapters cross join unnest(array[a,b])x where slug='west';
 for scenario in 1..2 loop
  publication:=gen_random_uuid();portrait:=gen_random_uuid();bike:=gen_random_uuid();rec:=gen_random_uuid();
  insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
   select publication,ride_id,id,host_id,'Host',place,departs_at,'',now(),case when scenario=1 then a else '10000000-0000-0000-0000-000000000002'::uuid end from private.ride_in_offers where ride_id=event;
  insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
   values(portrait,publication,host,'portrait',gen_random_uuid()::text||'.jpg',repeat('a',64),80,60,200,now()),(bike,publication,host,'bike',gen_random_uuid()::text||'.jpg',repeat('b',64),80,60,200,now());
  insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by) values(rec,publication,portrait,bike,'Blue bike',now(),b);
  if scenario=1 then delete from public.members where id=a; else delete from public.members where id=b; end if;
  if scenario=2 then
   assert exists(select 1 from private.guest_meetup_publications where id=publication and approved_by='10000000-0000-0000-0000-000000000002'),
     'photo-only approver loss leaves the separate text approval intact';
  end if;
  assert exists(select 1 from private.guest_meetup_recognition where id=rec and withdrawn_at is not null),'deleted text or photo approver permanently withdraws photos';
  assert (select count(*)=2 from private.guest_meetup_media where id in(portrait,bike) and revoked_at is not null);
  assert pg_temp.rec_try('10000000-0000-0000-0000-000000000002',format('select public.approve_guest_meetup(%L,%L)',event,publication)) is null;
  assert pg_temp.rec_try('10000000-0000-0000-0000-000000000002',format('select public.approve_guest_meetup_recognition(%L,%L)',publication,rec)) is not null,'fresh text approval cannot revive old recognition';
  delete from private.guest_meetup_publications where id=publication;
 end loop;
 -- Reservation may outlive every database parent while Storage upload is still in flight.
 publication:=gen_random_uuid();portrait:=gen_random_uuid();
 insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text)
  select publication,ride_id,id,host_id,'Host',place,departs_at,'' from private.ride_in_offers where ride_id=event;
 assert pg_temp.rec_try('service',format('select public.prepare_guest_meetup_media(%L,%L,''portrait'',%L,80,60,200,%L)',publication,portrait,repeat('a',64),host)) is null;
 select path into reserved_path from private.guest_meetup_media where id=portrait;
 delete from private.guest_meetup_publications where id=publication;
 update private.storage_purge set done_at=now() where bucket='guest-meetup-media' and path=reserved_path;
 insert into storage.objects(bucket_id,name) values('guest-meetup-media',reserved_path);
 assert pg_temp.rec_try('service','select public.sweep_guest_meetup_media()') is null;
 assert exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path=reserved_path and done_at is null),'orphan after parent cascade and completed purge is queued again';
 assert pg_temp.rec_try('service',format('select public.finish_guest_meetup_media(%L,%L)',portrait,host)) is not null;
end $$;

rollback;
\echo 'Guest host recognition authority and removal tests passed'
