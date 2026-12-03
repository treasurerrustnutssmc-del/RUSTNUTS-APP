-- Synthetic metadata fixtures only. Real Storage bytes are written/removed through its API.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('da300000-0000-4000-8000-000000000001','attachment-owner@example.invalid',now()),
 ('da300000-0000-4000-8000-000000000002','attachment-other@example.invalid',now());
insert into public.members(id,chapter_id,full_name,status,approval)
 select id,(select id from public.chapters where slug='west'),'Synthetic receipt owner','family','approved'
 from auth.users where id in ('da300000-0000-4000-8000-000000000001','da300000-0000-4000-8000-000000000002');
create function pg_temp.ok(value boolean,label text) returns void language plpgsql as $$begin
 if value is not true then raise exception 'FAIL: %',label;end if;
 perform set_config('attachments.assertions',(coalesce(nullif(current_setting('attachments.assertions',true),''),'0')::integer+1)::text,true);
end$$;
create function pg_temp.refuses(command text,expected text) returns void language plpgsql as $$begin
 begin execute command;exception when others then if position(expected in sqlerrm)>0 then
  perform set_config('attachments.refusals',(coalesce(nullif(current_setting('attachments.refusals',true),''),'0')::integer+1)::text,true);return;end if;raise;end;
 raise exception 'Expected refusal: %',expected;
end$$;
create function pg_temp.object_metadata(r uuid) returns jsonb language sql security definer set search_path='' as $$
 select o.user_metadata from public.bike_maintenance_attachments a join storage.objects o on o.bucket_id='maintenance-attachments' and o.name=a.object_path
 where a.owner_id=auth.uid() and a.request_id=r;
$$;
create function pg_temp.try_json(command text) returns jsonb language plpgsql as $$declare result jsonb;begin
 execute command into result;return result;
 exception when others then return jsonb_build_object('failure',sqlerrm,'sqlstate',sqlstate);
end$$;
create function pg_temp.work() returns jsonb language plpgsql security definer set search_path='' as $$
declare bike uuid:=gen_random_uuid();b jsonb;e jsonb;begin
 insert into public.bikes(id,member_id,make,model) values(bike,auth.uid(),'Synthetic','Receipt bike');
 b:=public.open_bike_maintenance(bike);
 e:=public.record_bike_maintenance((b->>'id')::uuid,gen_random_uuid(),'{"performed_on":"2026-01-01","kind":"service","summary":"Synthetic oil","odometer_km":null,"parts":"","notes":""}');
 return jsonb_build_object('bike_id',bike,'book_id',b->>'id','entry_id',e->>'entry_id');
end$$;
create function pg_temp.intent(w jsonb,r uuid,label text default 'Workshop receipt.pdf') returns jsonb language plpgsql as $$declare b jsonb;e jsonb;begin
 b:=public.bike_maintenance_book((w->>'book_id')::uuid);
 select item into e from jsonb_array_elements(public.bike_maintenance_entries((w->>'book_id')::uuid)->'items') item where item->>'id'=w->>'entry_id';
 return jsonb_build_object('request_id',r,'book_id',w->>'book_id','entry_id',w->>'entry_id',
  'book_revision',(b->>'revision')::integer,'entry_revision',(e->>'revision')::integer,
  'name',label,'content_type','application/pdf','byte_size',400,'sha256',repeat('a',64));
end$$;
-- Deliberately privileged fixture writer models the service Storage API, never a product RPC.
create function pg_temp.write_object(r uuid,native jsonb default null,custom jsonb default null) returns void language plpgsql security definer set search_path='' as $$declare a record;begin
 select * into strict a from public.bike_maintenance_attachments where owner_id=auth.uid() and request_id=r;
 delete from storage.objects where bucket_id='maintenance-attachments' and name=a.object_path;
 insert into storage.objects(bucket_id,name,metadata,user_metadata) values('maintenance-attachments',a.object_path,
  coalesce(native,jsonb_build_object('size',a.byte_size,'mimetype',a.content_type)),
  coalesce(custom,jsonb_build_object('attachment_id',a.id::text,'request_id',a.request_id::text,'owner_id',a.owner_id::text,'sha256',a.sha256,'intent_fingerprint',a.intent_fingerprint)));
end$$;

set local request.jwt.claim.sub='da300000-0000-4000-8000-000000000001';
set local role authenticated;
do $$declare w jsonb:=pg_temp.work();i jsonb;r jsonb;begin
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000101');
 r:=pg_temp.try_json(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i));
 perform pg_temp.ok(r->>'state'='pending','approved Family owner reserves a private receipt');
 perform pg_temp.ok(r->'intent'=i,'reservation retains the exact intent including both revisions');
 perform pg_temp.ok(public.reserve_bike_maintenance_attachment(i)=r,'identical reservation retry returns original pending state');
 perform pg_temp.ok(public.bike_maintenance_attachments((w->>'book_id')::uuid,(w->>'entry_id')::uuid)->>'pending_count'='1','pending consumes capacity');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||'{"name":"Changed.pdf"}'),'already used');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||'{"request_id":"da300000-0000-4000-8000-000000000102","book_revision":1}'),'record changed');
 perform pg_temp.refuses($q$select public.finalize_bike_maintenance_attachment('da300000-0000-4000-8000-000000000101')$q$,'receipt is unavailable');
 perform set_config('attachments.work',w::text,true);perform set_config('attachments.intent',i::text,true);
end$$;
select pg_temp.refuses('select * from public.bike_maintenance_attachments','permission denied');
select pg_temp.refuses('select * from private.maintenance_attachment_requests','permission denied');
select pg_temp.refuses('select public.sweep_maintenance_attachments()','permission denied');
select pg_temp.refuses($q$insert into storage.objects(bucket_id,name) values('maintenance-attachments','not-an-upload.pdf')$q$,'row-level security');
select pg_temp.ok((select count(*)=0 from storage.objects where bucket_id='maintenance-attachments'),'no direct private Storage reads');

do $$declare r jsonb;i jsonb:=current_setting('attachments.intent')::jsonb;w jsonb:=current_setting('attachments.work')::jsonb;custom jsonb;k text;begin
 perform pg_temp.write_object((i->>'request_id')::uuid,'{"size":399,"mimetype":"application/pdf"}');
 perform pg_temp.refuses(format('select public.finalize_bike_maintenance_attachment(%L)',i->>'request_id'),'receipt is unavailable');
 perform pg_temp.write_object((i->>'request_id')::uuid,null,'{"sha256":"wrong"}');
 perform pg_temp.refuses(format('select public.finalize_bike_maintenance_attachment(%L)',i->>'request_id'),'receipt is unavailable');
 perform pg_temp.write_object((i->>'request_id')::uuid);
 custom:=pg_temp.object_metadata((i->>'request_id')::uuid);
 foreach k in array array['attachment_id','request_id','owner_id','sha256','intent_fingerprint'] loop
  perform pg_temp.write_object((i->>'request_id')::uuid,null,custom||jsonb_build_object(k,'wrong'));
  perform pg_temp.refuses(format('select public.finalize_bike_maintenance_attachment(%L)',i->>'request_id'),'receipt is unavailable');
 end loop;
 perform pg_temp.write_object((i->>'request_id')::uuid,'{"size":400,"mimetype":"image/jpeg"}',custom);
 perform pg_temp.refuses(format('select public.finalize_bike_maintenance_attachment(%L)',i->>'request_id'),'receipt is unavailable');
 perform pg_temp.write_object((i->>'request_id')::uuid);
 r:=public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid);
 perform pg_temp.ok(r->>'state'='saved' and (r->>'book_revision')::integer=(i->>'book_revision')::integer+1 and (r->>'entry_revision')::integer=(i->>'entry_revision')::integer+1,'finalize bumps both captured counters exactly once');
 perform pg_temp.ok(public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid)=r,'exact finalize retry returns original outcome');
 perform pg_temp.ok(public.reserve_bike_maintenance_attachment(i)=r,'exact reserve retry after publication returns original saved outcome');
 perform pg_temp.ok(public.bike_maintenance_attachment((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(r->'attachment'->>'id')::uuid)=jsonb_build_object('owner_id',auth.uid(),'attachment',r->'attachment'),'read projects only owner and exact public attachment');
 perform pg_temp.ok(not(r::text like '%object_path%' or r::text like '%intent_fingerprint%'),'public saved DTO has no private object references');
 perform set_config('attachments.saved',r::text,true);
end$$;
reset role;
select pg_temp.refuses($q$update public.bike_maintenance_attachments set result_book_revision=null where request_id='da300000-0000-4000-8000-000000000101'$q$,'check constraint');
select pg_temp.refuses($q$update public.bike_maintenance_attachments set result_entry_revision=null where request_id='da300000-0000-4000-8000-000000000101'$q$,'check constraint');
set local role authenticated;

-- Strict format/size/revision input: no coercion and no caller-selected owner.
do $$declare i jsonb:=current_setting('attachments.intent')::jsonb;x jsonb;begin
 for x in select value from jsonb_array_elements('[{"byte_size":0},{"byte_size":10485761},{"byte_size":"400"},{"content_type":"image/png"},{"book_revision":0},{"book_revision":2147483647},{"entry_revision":1.5},{"name":"../receipt.pdf"},{"name":".."},{"sha256":"not-a-digest"},{"owner_id":"da300000-0000-4000-8000-000000000002"}]') loop
  perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||x),'JPEG photo or PDF');
 end loop;
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i-'book_revision'),'JPEG photo or PDF');
end$$;

-- Another owner's identifier cannot read, finalize or mutate this record.
set local request.jwt.claim.sub='da300000-0000-4000-8000-000000000002';
select pg_temp.refuses(format('select public.bike_maintenance_attachments(%L,%L)',current_setting('attachments.work')::jsonb->>'book_id',current_setting('attachments.work')::jsonb->>'entry_id'),'unavailable');
select pg_temp.refuses($q$select public.finalize_bike_maintenance_attachment('da300000-0000-4000-8000-000000000101')$q$,'receipt is unavailable');
set local request.jwt.claim.sub='da300000-0000-4000-8000-000000000001';

do $$declare w jsonb:=current_setting('attachments.work')::jsonb;i jsonb;begin
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000201');perform public.reserve_bike_maintenance_attachment(i);
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000202');perform public.reserve_bike_maintenance_attachment(i);
 perform pg_temp.ok(public.bike_maintenance_attachments((w->>'book_id')::uuid,(w->>'entry_id')::uuid)->>'pending_count'='2','one saved and two pending use all three slots');
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000203');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i),'three receipts');
end$$;
reset role;
update public.bike_maintenance_attachments set expires_at=clock_timestamp()-interval '1 second' where request_id in ('da300000-0000-4000-8000-000000000201','da300000-0000-4000-8000-000000000202');
set local role service_role;
select public.sweep_maintenance_attachments();
select pg_temp.ok((select count(*)=1 from public.bike_maintenance_attachments where owner_id='da300000-0000-4000-8000-000000000001'),'sweep expires only pending reservations');
reset role;
update public.members set approval='suspended' where id='da300000-0000-4000-8000-000000000001';
set local role authenticated;
do $$declare w jsonb:=current_setting('attachments.work')::jsonb;r jsonb:=current_setting('attachments.saved')::jsonb;i jsonb;outcome jsonb;begin
 perform pg_temp.ok(jsonb_array_length(public.bike_maintenance_attachments((w->>'book_id')::uuid,(w->>'entry_id')::uuid)->'items')=1,'unapproved owner retains read access');
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000301');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i),'approved owners');
 outcome:=public.remove_bike_maintenance_attachment((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(r->'attachment'->>'id')::uuid,(r->>'book_revision')::integer,(r->>'entry_revision')::integer);
 perform pg_temp.ok(outcome->>'changed'='true' and (outcome->>'book_revision')::int=(r->>'book_revision')::int+1 and (outcome->>'entry_revision')::int=(r->>'entry_revision')::int+1,'unapproved owner retains removal with paired increments');
 perform pg_temp.ok(public.remove_bike_maintenance_attachment((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(r->'attachment'->>'id')::uuid,(r->>'book_revision')::integer,(r->>'entry_revision')::integer)->>'changed'='false','removal retry is an idempotent acknowledgement');
 i:=current_setting('attachments.intent')::jsonb;
 perform pg_temp.ok(public.reserve_bike_maintenance_attachment(i)=jsonb_build_object('owner_id',auth.uid(),'request_id',i->>'request_id','state','removed'),'removed retry exposes only terminal identity');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||'{"book_revision":9}'),'already used');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||jsonb_build_object('sha256',repeat('b',64))),'already used');
end$$;
reset role;
select pg_temp.ok((select attachment_id is null and state='removed' and length(intent_fingerprint)=64 from private.maintenance_attachment_requests where owner_id='da300000-0000-4000-8000-000000000001' and request_id='da300000-0000-4000-8000-000000000101'),'removed internal request keeps only opaque retry identity');
select pg_temp.ok(exists(select 1 from private.storage_purge where bucket='maintenance-attachments' and done_at is null),'removal queues the file');
update public.members set approval='approved' where id='da300000-0000-4000-8000-000000000001';
set local role authenticated;

-- Book-only revision changes prevent a held upload from becoming visible.
do $$declare w jsonb:=pg_temp.work();i jsonb;r jsonb;begin
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000401');perform public.reserve_bike_maintenance_attachment(i);perform pg_temp.write_object((i->>'request_id')::uuid);
 perform public.set_bike_maintenance_reading((w->>'book_id')::uuid,(i->>'book_revision')::int,'{"odometer_km":100,"observed_on":"2026-01-01","correction":false}');
 r:=public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid);
 perform pg_temp.ok(r->>'state'='removed','book-only revision change terminally invalidates pending upload');
 perform pg_temp.ok(jsonb_array_length(public.bike_maintenance_attachments((w->>'book_id')::uuid,(w->>'entry_id')::uuid)->'items')=0,'changed parent cannot publish a receipt');
end$$;

-- Archived history retains saved receipts, but new uploads cannot be published there.
do $$declare w jsonb:=pg_temp.work();i jsonb;r jsonb;b jsonb;begin
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000501');perform public.reserve_bike_maintenance_attachment(i);perform pg_temp.write_object((i->>'request_id')::uuid);r:=public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid);
 perform public.remove_bike((w->>'bike_id')::uuid);b:=public.bike_maintenance_book((w->>'book_id')::uuid);
 perform pg_temp.ok(public.bike_maintenance_attachment((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(r->'attachment'->>'id')::uuid)->'attachment'=r->'attachment','archived owner retains exact read');
 perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',pg_temp.intent(w,gen_random_uuid())),'bike was removed');
 perform public.remove_bike_maintenance_attachment((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(r->'attachment'->>'id')::uuid,(b->>'revision')::int,(r->>'entry_revision')::int);
 perform pg_temp.ok(public.bike_maintenance_attachment_request((w->>'book_id')::uuid,(w->>'entry_id')::uuid,(i->>'request_id')::uuid)->>'state'='removed','archived owner retains removal');
end$$;

-- Both entry and book cascades queue bytes and retain exact consumed request fingerprints.
do $$declare w jsonb;i jsonb;r jsonb;k integer;begin
 for k in 1..2 loop
  w:=pg_temp.work();i:=pg_temp.intent(w,gen_random_uuid());perform public.reserve_bike_maintenance_attachment(i);perform pg_temp.write_object((i->>'request_id')::uuid);r:=public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid);
  if k=1 then perform public.remove_bike_maintenance_entry((w->>'entry_id')::uuid,(r->>'entry_revision')::int);
  else perform public.erase_bike_maintenance((w->>'book_id')::uuid,(r->>'book_revision')::int);end if;
  perform pg_temp.ok(public.reserve_bike_maintenance_attachment(i)->>'state'='removed','parent erasure cannot recreate attachment');
  perform pg_temp.refuses(format('select public.reserve_bike_maintenance_attachment(%L::jsonb)',i||'{"name":"Changed after erasure.pdf"}'),'already used');
 end loop;
end$$;

-- A file arriving after account erasure and an already completed purge is queued again.
set local request.jwt.claim.sub='da300000-0000-4000-8000-000000000002';
do $$declare w jsonb:=pg_temp.work();i jsonb;begin
 i:=pg_temp.intent(w,'da300000-0000-4000-8000-000000000601');perform public.reserve_bike_maintenance_attachment(i);
end$$;
reset role;
select set_config('attachments.late_path',(select object_path from public.bike_maintenance_attachments where request_id='da300000-0000-4000-8000-000000000601'),true);
delete from auth.users where id='da300000-0000-4000-8000-000000000002';
select pg_temp.ok(not exists(select 1 from public.bike_maintenance_attachments where owner_id='da300000-0000-4000-8000-000000000002'),'account erasure clears manifest');
select pg_temp.ok(not exists(select 1 from private.maintenance_attachment_requests where owner_id='da300000-0000-4000-8000-000000000002'),'account erasure clears private request fingerprints');
update private.storage_purge set done_at=clock_timestamp() where bucket='maintenance-attachments' and path=current_setting('attachments.late_path');
insert into storage.objects(bucket_id,name,metadata,user_metadata) values('maintenance-attachments',current_setting('attachments.late_path'),'{"size":400,"mimetype":"application/pdf"}','{"owner_id":"da300000-0000-4000-8000-000000000002"}');
set local role service_role;
select public.sweep_maintenance_attachments();
reset role;
select pg_temp.ok(exists(select 1 from private.storage_purge where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null),'late object after earlier purge remains discoverable');
update private.storage_purge set taken_at=null,attempts=1,error='Synthetic retry' where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null;
set local role service_role;
select public.sweep_maintenance_attachments();
reset role;
select pg_temp.ok((select count(*)=1 from private.storage_purge where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null),'failed pending cleanup remains retryable without duplicate queue rows');
-- The shared worker caps each retry batch at five; only released/stale attachment leases may be rearmed.
update private.storage_purge set taken_at=clock_timestamp(),attempts=5,error='Synthetic fifth attempt' where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null;
insert into private.storage_purge(bucket,path,attempts,error) values('avatars','synthetic-other-bucket-retry',5,'Synthetic unrelated failure');
set local role service_role;
select public.sweep_maintenance_attachments();
reset role;
select pg_temp.ok((select attempts=5 and taken_at is not null from private.storage_purge where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null),'sweep preserves an active fifth-attempt lease');
update private.storage_purge set taken_at=null where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null;
set local role service_role;
select public.sweep_maintenance_attachments();
reset role;
select pg_temp.ok((select attempts<5 and taken_at is null from private.storage_purge where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null),'released exhausted attachment cleanup becomes retryable');
select pg_temp.ok((select attempts=5 and taken_at is null from private.storage_purge where bucket='avatars' and path='synthetic-other-bucket-retry'),'attachment sweep leaves other bucket retries unchanged');
update private.storage_purge set taken_at=clock_timestamp()-interval '11 minutes',attempts=5 where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null;
set local role service_role;
select public.sweep_maintenance_attachments();
reset role;
select pg_temp.ok((select attempts<5 and taken_at is null from private.storage_purge where bucket='maintenance-attachments' and path=current_setting('attachments.late_path') and done_at is null),'expired exhausted attachment lease becomes retryable');
select pg_temp.ok((select public=false and file_size_limit=10485760 and allowed_mime_types=array['image/jpeg','application/pdf'] from storage.buckets where id='maintenance-attachments'),'bucket is private and bounded');
set local role anon;
select pg_temp.refuses('select public.sweep_maintenance_attachments()','permission denied');
select pg_temp.refuses($q$select public.reserve_bike_maintenance_attachment('{}')$q$,'permission denied');
reset role;
select 'Maintenance attachments: '||current_setting('attachments.assertions')||' assertions and '||current_setting('attachments.refusals')||' expected refusals passed';
rollback;
