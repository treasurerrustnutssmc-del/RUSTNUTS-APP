\set ON_ERROR_STOP 1
begin;
do $$ begin assert to_regprocedure('public.request_gallery_removal(uuid,text,uuid)') is not null, 'V12 request RPC missing'; end $$;
create function pg_temp.gr_id(k text) returns uuid language sql immutable as $$ select md5('gallery-removal-test:'||k)::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.gr_id(k),'gallery-removal-'||k||'@example.invalid',now()
from unnest(array['owner','reader','other','board','family','pending','erased','editor']) k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.gr_id(k),(select id from public.chapters where slug='west'),'Synthetic gallery '||k,
 case when k='family' then 'family' else 'full' end::public.member_status,
 case when k='pending' then 'pending' else 'approved' end::public.approval_state,current_date
from unnest(array['owner','reader','other','board','family','pending','erased','editor']) k;
insert into public.member_private(member_id,email) values(pg_temp.gr_id('erased'),'gallery-removal-erased@example.invalid');
insert into public.positions(member_id,chapter_id,role,started_on) values
 (pg_temp.gr_id('board'),(select id from public.chapters where slug='west'),'secretary',current_date),
 (pg_temp.gr_id('editor'),(select id from public.chapters where slug='west'),'social_media_officer',current_date);
create function pg_temp.gr_as(who text,stmt text) returns jsonb language plpgsql as $$ declare r jsonb;begin
 perform set_config('request.jwt.claim.sub',coalesce(pg_temp.gr_id(who)::text,''),true);set local role authenticated;
 execute stmt into r;reset role;perform set_config('request.jwt.claim.sub','',true);return r;end $$;
create function pg_temp.gr_try(who text,stmt text) returns text language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',coalesce(pg_temp.gr_id(who)::text,''),true);set local role authenticated;
 execute stmt;reset role;perform set_config('request.jwt.claim.sub','',true);return 'ok';
 exception when others then return sqlerrm;end $$;
create function pg_temp.gr_new(k text,who text default 'owner',kind text default 'photo') returns uuid language plpgsql as $$
declare id uuid:=pg_temp.gr_id(k);path text:='gallery/'||pg_temp.gr_id(who)||'/'||k||'.jpg';poster text;begin
 if kind='video' then poster:=path||'.poster.jpg';end if;
 insert into storage.objects(bucket_id,name,owner_id) select 'chat-media',p,pg_temp.gr_id(who)::text from unnest(array[path,poster])p where p is not null;
 insert into public.gallery_items(id,uploaded_by,kind,path,poster_path,width,height,duration_ms,caption,website_ok)
 values(id,pg_temp.gr_id(who),kind::public.chat_media_kind,path,poster,100,80,case when kind='video' then 1000 end,'Synthetic caption',true);
 return id;end $$;
create function pg_temp.gr_request(who text,target uuid,k text,reason text default ' Please look ') returns jsonb language plpgsql as $$ begin
 return pg_temp.gr_as(who,format('select public.request_gallery_removal(%L,%L,%L)',target,reason,pg_temp.gr_id(k)));end $$;
create function pg_temp.gr_read(who text,target uuid) returns boolean language plpgsql as $$ begin
 return pg_temp.gr_as(who,format('select to_jsonb(public.bookmark_source_media(''gallery_media'',%L) is not null)',target))::boolean;end $$;

do $$ declare g uuid;v uuid;r jsonb;s jsonb;rid uuid;other uuid;who text;cnt int;begin
 g:=pg_temp.gr_new('source');v:=pg_temp.gr_new('video','owner','video');
 assert not has_function_privilege('anon','public.request_gallery_removal(uuid,text,uuid)','execute');
 assert not has_function_privilege('anon','public.my_gallery_removal_requests(timestamp with time zone,uuid,integer)','execute');
 assert not has_table_privilege('authenticated','public.content_reports','select');
 assert not has_function_privilege('authenticated','private.gallery_removal_actor(boolean)','execute');
 assert not has_function_privilege('authenticated','private.gallery_remove_effects(uuid,uuid)','execute');
 assert has_function_privilege('authenticated','private.can_read_gallery_file(text,text)','execute');
 foreach who in array array['family','pending'] loop
  assert pg_temp.gr_try(who,format('select public.request_gallery_removal(%L,'''',%L)',g,pg_temp.gr_id(who)))='Only approved members can do that.';
 end loop;
 assert pg_temp.gr_try(null,format('select public.request_gallery_removal(%L,'''',%L)',g,pg_temp.gr_id('empty')))='Sign in first.';
 assert pg_temp.gr_try('owner',format('select public.request_gallery_removal(%L,'''',%L)',g,pg_temp.gr_id('own')))='Use Take down for your own photo or video.';
 assert pg_temp.gr_try('reader',format('select public.report_content(''gallery_media'',%L,'''')',g))='Pick what you’re reporting.';
 assert pg_temp.gr_try('reader',format('select public.request_gallery_removal(%L,%L,%L)',g,repeat('😀',501),pg_temp.gr_id('long')))='Keep the reason under 500 characters.';
 assert pg_temp.gr_request('other',v,'unicode',chr(160)||repeat('😀',500)||chr(12288))->>'reason'=repeat('😀',500);
 assert pg_temp.gr_read('reader',g);
 r:=pg_temp.gr_request('reader',g,'one');rid:=(r->>'id')::uuid;
 assert r->>'reason'='Please look' and (select count(*) from jsonb_object_keys(r))=6;
 assert not(r ? 'snapshot' or r ? 'gallery_request_key' or r ? 'gallery_resolution_remove' or r ? 'author_id');
 assert pg_temp.gr_request('reader',g,'one',chr(160)||'Please look')=r;
 assert pg_temp.gr_try('reader',format('select public.request_gallery_removal(%L,''changed'',%L)',g,pg_temp.gr_id('one')))='That request was already used for different details.';
 assert pg_temp.gr_try('reader',format('select public.request_gallery_removal(%L,'''',%L)',g,pg_temp.gr_id('two')))='You already have an open request for this item.';
 assert not pg_temp.gr_read('reader',g) and pg_temp.gr_read('other',g);
 assert pg_temp.gr_as('reader','select public.my_gallery_removal_requests()')->'items'=jsonb_build_array(r);
 assert jsonb_array_length(pg_temp.gr_as('owner','select public.my_gallery_removal_requests()')->'items')=0;
 assert pg_temp.gr_as('reader',format('select public.gallery_report_media(%L)',rid)) is null;
 s:=pg_temp.gr_as('board',format('select public.gallery_report_media(%L)',rid));assert s->>'id'=g::text;
 assert not(s ? 'gallery_request_key' or s ? 'gallery_resolution_remove' or s ? 'reason');
 assert pg_temp.gr_try('board',format('select public.remove_gallery_item(%L)',g))='Only the member who added it or the website photo crew can take it down.';
 assert pg_temp.gr_try('reader',format('select public.resolve_content_report(%L,true)',rid))='Only the board can do that.';
 other:=(pg_temp.gr_request('other',g,'other')->>'id')::uuid;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',rid))='ok';
 assert (select count(*) from public.content_reports where target_id=g and outcome='dismissed' and gallery_resolution_remove=false)=2;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',other))='ok';
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,true)',other))='That report was already dealt with.';
 assert pg_temp.gr_read('reader',g);
 assert pg_temp.gr_request('reader',g,'one')->>'outcome'='dismissed';
 rid:=(pg_temp.gr_request('reader',g,'new')->>'id')::uuid;
 -- Photo publication follows the existing consent/editor pathway; removal uses the same effects.
 assert pg_temp.gr_try('editor',format('select public.approve_gallery_for_site(%L,'''')',g))='ok';
 assert exists(select 1 from public.public_site_photos() where path=(select path from public.gallery_items where id=g));
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,true)',rid))='ok';
 assert not exists(select 1 from public.public_site_photos() where path=(select path from public.gallery_items where id=g));
 select count(*) into cnt from private.storage_purge where path=(select path from public.gallery_items where id=g);assert cnt=1;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,true)',rid))='ok';
 assert (select count(*) from private.storage_purge where path=(select path from public.gallery_items where id=g))=cnt;
 assert pg_temp.gr_request('reader',g,'new')->>'outcome'='removed';
 assert pg_temp.gr_as('board',format('select public.gallery_report_media(%L)',rid)) is null;
 assert pg_temp.gr_as('owner',format('select to_jsonb(count(*)) from storage.objects where name=%L',(select path from public.gallery_items where id=g)))='0'::jsonb;
 -- Missing source + false intent yields removed; false replay succeeds and true cannot overwrite.
 g:=pg_temp.gr_new('missing');rid:=(pg_temp.gr_request('reader',g,'missing')->>'id')::uuid;
 delete from public.gallery_items where id=g;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',rid))='ok';
 assert (select outcome='removed' and gallery_resolution_remove=false from public.content_reports where id=rid);
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',rid))='ok';
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,true)',rid))='That report was already dealt with.';
end $$;

do $$ declare g uuid;r uuid;p text;poster text;before_count int;begin
 g:=pg_temp.gr_new('storage','owner','video');select path,poster_path into p,poster from public.gallery_items where id=g;
 assert pg_temp.gr_as('reader',format('select to_jsonb(count(*)) from storage.objects where name in(%L,%L)',p,poster))='2'::jsonb;
 insert into public.member_blocks(blocker_id,blocked_id) values(pg_temp.gr_id('reader'),pg_temp.gr_id('owner'));
 assert not pg_temp.gr_read('reader',g);
 assert pg_temp.gr_as('reader',format('select to_jsonb(count(*)) from storage.objects where name in(%L,%L)',p,poster))='0'::jsonb;
 delete from public.member_blocks where blocker_id=pg_temp.gr_id('reader');
 r:=(pg_temp.gr_request('reader',g,'storage')->>'id')::uuid;
 assert pg_temp.gr_as('reader',format('select to_jsonb(count(*)) from storage.objects where name in(%L,%L)',p,poster))='0'::jsonb;
 insert into public.member_blocks(blocker_id,blocked_id) values(pg_temp.gr_id('board'),pg_temp.gr_id('owner'));
 assert pg_temp.gr_as('board',format('select to_jsonb(count(*)) from storage.objects where name in(%L,%L)',p,poster))='2'::jsonb;
 assert pg_temp.gr_try('owner',format('select public.remove_gallery_item(%L)',g))='ok';
 assert (select outcome='removed' and gallery_resolution_remove is null from public.content_reports where id=r);
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',r))='ok';
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,true)',r))='ok';
 assert pg_temp.gr_as('board',format('select to_jsonb(count(*)) from storage.objects where name in(%L,%L)',p,poster))='0'::jsonb;
 assert (select count(*) from private.storage_purge where path in(p,poster))=2;
 p:='gallery/'||pg_temp.gr_id('owner')||'/staged.jpg';insert into storage.objects(bucket_id,name,owner_id) values('chat-media',p,pg_temp.gr_id('owner'));
 assert pg_temp.gr_as('owner',format('select to_jsonb(count(*)) from storage.objects where name=%L',p))='1'::jsonb;
 assert pg_temp.gr_as('other',format('select to_jsonb(count(*)) from storage.objects where name=%L',p))='0'::jsonb;
 update public.members set status='family' where id=pg_temp.gr_id('owner');
 assert pg_temp.gr_as('owner',format('select to_jsonb(count(*)) from storage.objects where name=%L',p))='0'::jsonb;
 update public.members set status='full' where id=pg_temp.gr_id('owner');
end $$;

do $$ declare g uuid;ride uuid:=pg_temp.gr_id('isolated-ride');rid uuid;p jsonb;n jsonb;fn text;begin
 update public.members set approval='approved' where id=pg_temp.gr_id('pending');
 insert into public.rides(id,title,starts_at,category,location) values(ride,'Removal isolated album','2005-01-01','club','Synthetic');
 g:=pg_temp.gr_new('hidden-feed','pending');
 update public.gallery_items set ride_id=ride,caption='removal-only-keyword',created_at='2006-01-01' where id=g;
 assert (pg_temp.gr_as('reader','select public.club_photos_search(''removal-only-keyword'')')->>'total')::int=1;
 assert pg_temp.gr_as('reader','select public.gallery_search_options()')->'posted_years' @> '[2006]';
 rid:=(pg_temp.gr_request('reader',g,'feed')->>'id')::uuid;
 assert (pg_temp.gr_as('reader','select public.club_photos_search(''removal-only-keyword'')')->>'total')::int=0;
 assert not(pg_temp.gr_as('reader','select public.gallery_search_options()')->'posted_years' @> '[2006]');
 assert not(pg_temp.gr_as('reader','select public.gallery_search_options()')->'author_ids' @> jsonb_build_array(pg_temp.gr_id('pending')));
 foreach fn in array array['public.club_photos(null,100)','public.club_photos_page(null,null,null,100)','public.ride_walls()'] loop
  assert position(g::text in pg_temp.gr_as('reader','select '||fn)::text)=0,fn||' leaked hidden source';
 end loop;
 assert pg_temp.gr_as('reader',format('select public.ride_wall(%L)',ride))->'media'='[]';
 p:=pg_temp.gr_as('reader','select public.ride_albums_page(''Removal isolated album'')')->'items'->0;
 assert p->>'count'='0' and p->'cover'='null';
 assert not pg_temp.gr_read('reader',g);
 assert (pg_temp.gr_as('other','select public.club_photos_search(''removal-only-keyword'')')->>'total')::int=1;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',rid))='ok';
 assert (pg_temp.gr_as('reader','select public.club_photos_search(''removal-only-keyword'')')->>'total')::int=1;
 -- Equal timestamps and final-page cursors never repeat or lose an own status.
 insert into public.content_reports(id,kind,target_id,author_id,reporter_id,reason,snapshot,created_at,resolved_at,outcome,gallery_request_key,gallery_resolution_remove)
 select pg_temp.gr_id('page-'||i),'gallery_media',g,pg_temp.gr_id('pending'),pg_temp.gr_id('editor'),null,'Synthetic','2026-01-01','2026-01-02','dismissed',pg_temp.gr_id('page-key-'||i),false from generate_series(1,31)i;
 p:=pg_temp.gr_as('editor','select public.my_gallery_removal_requests()');
 assert jsonb_array_length(p->'items')=30 and p->'nextCursor'<>'null';
 n:=pg_temp.gr_as('editor',format('select public.my_gallery_removal_requests(%L,%L)',p->'nextCursor'->>'createdAt',p->'nextCursor'->>'id'));
 assert jsonb_array_length(n->'items')=1 and n->'nextCursor'='null';
 assert (select count(distinct x->>'id') from jsonb_array_elements((p->'items')||(n->'items'))x)=31;
 assert pg_temp.gr_try('editor','select public.my_gallery_removal_requests(now(),null)')='Choose a valid request page.';
 assert jsonb_array_length(pg_temp.gr_as('editor','select public.my_gallery_removal_requests(null,null,0)')->'items')=1;
 assert jsonb_array_length(pg_temp.gr_as('editor','select public.my_gallery_removal_requests(null,null,999)')->'items')=31;
 assert not has_function_privilege('anon','public.gallery_report_media(uuid)','execute');
 assert not has_function_privilege('authenticated','private.gallery_removal_erase_account()','execute');
 assert not has_function_privilege('authenticated','private.gallery_removal_target_lock(uuid)','execute');
 assert not has_function_privilege('authenticated','private.can_read_gallery_item(uuid)','execute');
 assert not has_function_privilege('authenticated','private.gallery_removal_status(public.content_reports)','execute');
 assert not has_function_privilege('authenticated','private.gallery_removal_snapshot(public.gallery_items)','execute');
end $$;

do $$ declare g uuid;owned uuid;r uuid;legacy uuid;begin
 g:=pg_temp.gr_new('erasure-target');owned:=pg_temp.gr_new('erasure-owned','erased');
 r:=(pg_temp.gr_request('erased',g,'erased-old')->>'id')::uuid;
 assert pg_temp.gr_try('board',format('select public.resolve_content_report(%L,false)',r))='ok';
 perform pg_temp.gr_request('erased',g,'erased-new');
 r:=(pg_temp.gr_request('other',owned,'survivor')->>'id')::uuid;
 insert into public.content_reports(kind,target_id,author_id,reporter_id,reason,snapshot)
 values('listing',gen_random_uuid(),pg_temp.gr_id('owner'),pg_temp.gr_id('erased'),'legacy reason','legacy snapshot') returning id into legacy;
 delete from auth.users where id=pg_temp.gr_id('erased');
 assert exists(select 1 from public.members where id=pg_temp.gr_id('erased') and account_deleted_on is not null);
 assert not exists(select 1 from public.content_reports where kind='gallery_media' and reporter_id=pg_temp.gr_id('erased'));
 assert exists(select 1 from public.content_reports where id=legacy and reason='legacy reason' and snapshot='legacy snapshot');
 assert not exists(select 1 from public.gallery_items where id=owned);
 assert (select outcome='removed' and gallery_resolution_remove is null from public.content_reports where id=r);
 assert pg_temp.gr_try('erased',format('select public.request_gallery_removal(%L,'''',%L)',g,pg_temp.gr_id('orphan')))='Sign in first.';
 assert pg_temp.gr_as('erased','select public.my_gallery_removal_requests()')='{"items":[],"nextCursor":null}'::jsonb;
end $$;
do $$ declare who text;g uuid;rid uuid;p text;poster text;receipt jsonb;key uuid;queued int;begin
 foreach who in array array['no-private','with-private'] loop
  insert into auth.users(id,email) values(pg_temp.gr_id(who),who||'@example.invalid');
  insert into public.members(id,chapter_id,full_name,status,approval) values(pg_temp.gr_id(who),(select id from public.chapters where slug='west'),'Synthetic gallery erase','full','approved');
  if who='with-private' then insert into public.member_private(member_id,email) values(pg_temp.gr_id(who),who||'@example.invalid');end if;
  g:=pg_temp.gr_new(who,who,'video');select path,poster_path into p,poster from public.gallery_items where id=g;
  rid:=(pg_temp.gr_request('other',g,who)->>'id')::uuid;
  assert pg_temp.gr_try('editor',format('select public.approve_gallery_for_site(%L,'''')',g))='ok';
  key:=pg_temp.gr_id(who||'-publish'); 
  insert into storage.objects(bucket_id,name,owner_id) values('chat-media',p||'.extra',pg_temp.gr_id(who));
  receipt:=pg_temp.gr_as(who,format('select public.submit_gallery_batch(%L,null,''Private caption'',false,false,%L)',key,
    jsonb_build_array(jsonb_build_object('kind','photo','path',p||'.extra','width',10,'height',10))));
  assert receipt='{"count":1}' and pg_temp.gr_as(who,format('select public.submit_gallery_batch(%L,null,''Private caption'',false,false,%L)',key,
    jsonb_build_array(jsonb_build_object('kind','photo','path',p||'.extra','width',10,'height',10))))=receipt;
  delete from auth.users where id=pg_temp.gr_id(who);
  assert not exists(select 1 from public.gallery_items where uploaded_by=pg_temp.gr_id(who));
  assert not exists(select 1 from public.site_photos where gallery_id=g);
  assert not exists(select 1 from private.gallery_submission_receipts where member_id=pg_temp.gr_id(who));
  assert (select outcome='removed' and gallery_resolution_remove is null from public.content_reports where id=rid);
  assert (select count(distinct path) from private.storage_purge where member_id=pg_temp.gr_id(who) and path in(p,poster,p||'.extra'))=3,'all gallery files queued';
  select count(*) into queued from private.storage_purge where member_id=pg_temp.gr_id(who);
  perform private.gallery_removal_forget_owner(pg_temp.gr_id(who));
  assert (select count(*) from private.storage_purge where member_id=pg_temp.gr_id(who))=queued,'repeated gallery cleanup adds no purge work';
  assert not has_function_privilege('authenticated','private.gallery_removal_forget_owner(uuid)','execute');
 end loop;
end $$;
rollback;
\echo 'PASS: gallery removal requests, privacy, storage, publication and real auth erasure'
