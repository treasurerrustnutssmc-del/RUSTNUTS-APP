-- V02: fictional foreground gallery batches, atomic publication and exact retry receipts.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id,email,email_confirmed_at) select id::uuid,name||'@example.com',now() from (values
 ('16000000-0000-0000-0000-000000000001','gallery-one'),('16000000-0000-0000-0000-000000000002','gallery-two'),
 ('16000000-0000-0000-0000-000000000003','gallery-family'),('16000000-0000-0000-0000-000000000004','gallery-pending'))v(id,name);
insert into public.members(id,chapter_id,full_name,status,approval)
 select id::uuid,(select id from public.chapters where slug='west'),name,status::public.member_status,approval::public.approval_state from (values
 ('16000000-0000-0000-0000-000000000001','Gallery One','full','approved'),('16000000-0000-0000-0000-000000000002','Gallery Two','full','approved'),
 ('16000000-0000-0000-0000-000000000003','Gallery Family','family','approved'),('16000000-0000-0000-0000-000000000004','Gallery Pending','full','pending'))v(id,name,status,approval);
insert into public.rides(id,title,starts_at,category) values ('16000000-0000-0000-0000-000000000010','Old album',now()-interval '50 days','west');
insert into storage.objects(bucket_id,name,owner_id)
 select 'chat-media','gallery/'||member||'/'||file,member from (values
 ('16000000-0000-0000-0000-000000000001','one.jpg'),('16000000-0000-0000-0000-000000000001','two.jpg'),
 ('16000000-0000-0000-0000-000000000001','later.jpg'),('16000000-0000-0000-0000-000000000002','one.jpg'))v(member,file);
create function pg_temp.as_gallery(who uuid,stmt text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
 perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true);
 if who is null then set local role anon; else set local role authenticated; end if;
 begin execute stmt into result; exception when others then result:=jsonb_build_object('error',sqlerrm); end;
 reset role; perform set_config('request.jwt.claim.sub','',true); return result;
end $$;
create function pg_temp.gallery_item(who uuid,file text) returns jsonb language sql as $$
 select jsonb_build_object('kind','photo','path','gallery/'||who||'/'||file,'poster_path',null,'width',100,'height',80,'duration_ms',null);
$$;
create function pg_temp.gallery_sql(request uuid,ride uuid,items jsonb,caption text default 'Morning',website boolean default false,consent boolean default false) returns text language sql as $$
 select format('select public.submit_gallery_batch(%L::uuid,%L::uuid,%L,%L,%L,%L::jsonb)',request,ride,caption,website,consent,items);
$$;
do $$
declare
 one uuid:='16000000-0000-0000-0000-000000000001'; two uuid:='16000000-0000-0000-0000-000000000002';
 family uuid:='16000000-0000-0000-0000-000000000003'; pending uuid:='16000000-0000-0000-0000-000000000004';
 album uuid:='16000000-0000-0000-0000-000000000010'; request uuid:='16000000-0000-0000-0000-000000000020';
 items jsonb; result jsonb; total int;
begin
 items:=jsonb_build_array(pg_temp.gallery_item(one,'one.jpg'),pg_temp.gallery_item(one,'two.jpg'));
 result:=pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items,'  Morning  '));
 assert result=jsonb_build_object('count',2),'first atomic publish: '||result::text;
 select count(*) into total from public.gallery_items;
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items))=result,'normalized exact retry returns receipt';
 assert (select count(*) from public.gallery_items)=total,'retry creates no duplicate';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items,'Changed'))->>'error'='That upload request has changed. Open a new batch.','changed caption refused';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,null,items))->>'error'='That upload request has changed. Open a new batch.','changed album refused';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items,'Morning',true,true))->>'error'='That upload request has changed. Open a new batch.','changed website consent refused';
 assert pg_temp.as_gallery(two,pg_temp.gallery_sql(request,null,jsonb_build_array(pg_temp.gallery_item(two,'one.jpg'))))=jsonb_build_object('count',1),'request id isolated per member';
 assert pg_temp.as_gallery(family,pg_temp.gallery_sql(request,null,items))->>'error'='Only approved members can do that.','Family denied';
 assert pg_temp.as_gallery(pending,pg_temp.gallery_sql(request,null,items))->>'error'='Only approved members can do that.','pending denied';
 assert pg_temp.as_gallery(null,pg_temp.gallery_sql(request,null,items))->>'error' like 'permission denied%','anonymous denied';
 assert pg_temp.as_gallery(one,'select count(*)::text::jsonb from private.gallery_submission_receipts')->>'error' like 'permission denied%','receipt table is private';
 update public.members set approval='suspended' where id=one;
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items))->>'error'='Only approved members can do that.','current approval rechecked before completed receipt';
 update public.members set approval='approved' where id=one;
 update public.members set status='family' where id=one;
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items))->>'error'='Only approved members can do that.','same owner now Family cannot replay old receipt';
 update public.members set status='full' where id=one;
 delete from public.rides where id=album;
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql(request,album,items))=result,'completed receipt survives removed source without republishing';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql('16000000-0000-0000-0000-000000000021',album,jsonb_build_array(pg_temp.gallery_item(one,'later.jpg'))))->>'error'='No such ride.','new request validates current ride';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql('16000000-0000-0000-0000-000000000021',null,jsonb_build_array(pg_temp.gallery_item(one,'later.jpg')),'Morning',true,false))->>'error'='Tick that everyone in them is happy to be on the website.','consent retained';
 assert pg_temp.as_gallery(two,pg_temp.gallery_sql('16000000-0000-0000-0000-000000000021',null,jsonb_build_array(pg_temp.gallery_item(one,'later.jpg'))))->>'error'='That file didn’t upload properly. Try again.','foreign storage refused';
 result:=pg_temp.as_gallery(one,pg_temp.gallery_sql('16000000-0000-0000-0000-000000000021',null,jsonb_build_array(pg_temp.gallery_item(one,'later.jpg'),pg_temp.gallery_item(one,'missing.jpg'))));
 assert result->>'error'='That file didn’t upload properly. Try again.','missing file refuses batch';
 assert not exists(select 1 from public.gallery_items where path like '%/later.jpg'),'no half batch';
 assert not exists(select 1 from private.gallery_submission_receipts where request_id='16000000-0000-0000-0000-000000000021'),'no failed receipt';
 assert pg_temp.as_gallery(one,pg_temp.gallery_sql('16000000-0000-0000-0000-000000000021',null,jsonb_build_array(pg_temp.gallery_item(one,'later.jpg'))))=jsonb_build_object('count',1),'known failed key can be corrected';
end $$;
rollback;
