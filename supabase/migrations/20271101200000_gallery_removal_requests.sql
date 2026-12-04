-- V12: one existing content-report queue; current-source reads and auth-first erasure.
-- Base: reviewed migration190 (lending_item preserved); no hosted or client file deletion.
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check
 check(kind in('listing','build_update','nomination','mechanic','profile','help_post','informal_plan','lending_item','gallery_media'));
alter table public.content_reports add column gallery_request_key uuid;
alter table public.content_reports add column gallery_resolution_remove boolean;
alter table public.content_reports add constraint gallery_report_receipt_shape check
 ((kind='gallery_media')=(gallery_request_key is not null) and
 (gallery_resolution_remove is null or(kind='gallery_media' and resolved_at is not null)));
create unique index gallery_report_request_once on public.content_reports(reporter_id,gallery_request_key) where kind='gallery_media';

create function private.gallery_removal_eligible() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from auth.users where id=auth.uid())
 and exists(select 1 from public.members where id=auth.uid() and account_deleted_on is null)
 and private.is_approved_member();
$$;
create function private.gallery_removal_actor(p_lock boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); found_id uuid;begin
 if me is null then raise exception 'Sign in first.';end if;
 if p_lock then select id into found_id from auth.users where id=me for key share;
 else select id into found_id from auth.users where id=me;end if;
 if found_id is null or not exists(select 1 from public.members where id=me and account_deleted_on is null)
 then raise exception 'Sign in first.';end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.';end if;
 return me;
end $$;
create function private.gallery_removal_target_lock(p_id uuid) returns void language sql set search_path='' as $$
 select pg_advisory_xact_lock(hashtextextended('gallery-removal-target:'||p_id::text,0));
$$;
create function private.can_read_gallery_item(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.gallery_removal_eligible() and exists(select 1 from public.gallery_items g where g.id=p_id and g.removed_at is null
 and not exists(select 1 from public.member_blocks b where b.blocker_id=auth.uid() and b.blocked_id=g.uploaded_by)
 and not exists(select 1 from public.content_reports r where r.kind='gallery_media' and r.target_id=g.id and r.reporter_id=auth.uid() and r.resolved_at is null));
$$;
create function private.gallery_removal_status(r public.content_reports) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',r.id,'target_id',r.target_id,'reason',r.reason,'created_at',r.created_at,'resolved_at',r.resolved_at,'outcome',r.outcome);
$$;
create function private.gallery_removal_snapshot(g public.gallery_items) returns text language sql stable security definer set search_path='' as $$
 select left(concat_ws(' · ',case when g.kind='video' then 'Video' else 'Photo' end,
 coalesce((select title from public.rides where id=g.ride_id),case when g.ride_id is null then 'Club life' else 'Ride album' end),
 nullif(private.trim_like_app(g.caption),'')),500);
$$;

create function public.request_gallery_removal(p_target uuid,p_reason text,p_client_ref uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.gallery_removal_actor(true);g public.gallery_items;r public.content_reports;
 reason text:=nullif(private.trim_like_app(coalesce(p_reason,'')),'');begin
 if p_client_ref is null then raise exception 'Start a new removal request.';end if;
 if p_target is null then raise exception 'That photo or video is unavailable.';end if;
 perform pg_advisory_xact_lock(hashtextextended('gallery-removal-request:'||me||':'||p_client_ref,0));
 perform private.gallery_removal_actor(false);
 perform private.gallery_removal_target_lock(p_target);
 perform private.gallery_removal_actor(false);
 select * into r from public.content_reports where kind='gallery_media' and reporter_id=me and gallery_request_key=p_client_ref;
 if r.id is not null then
  if r.target_id is distinct from p_target or r.reason is distinct from reason then raise exception 'That request was already used for different details.';end if;
  return private.gallery_removal_status(r);
 end if;
 if exists(select 1 from public.content_reports where kind='gallery_media' and reporter_id=me and target_id=p_target and resolved_at is null)
 then raise exception 'You already have an open request for this item.';end if;
 select * into g from public.gallery_items where id=p_target for update;
 perform private.gallery_removal_actor(false);
 if g.id is null or not private.can_read_gallery_item(p_target) then raise exception 'That photo or video is unavailable.';end if;
 if g.uploaded_by=me then raise exception 'Use Take down for your own photo or video.';end if;
 if char_length(coalesce(reason,''))>500 then raise exception 'Keep the reason under 500 characters.';end if;
 insert into public.content_reports(kind,target_id,author_id,reporter_id,reason,snapshot,gallery_request_key)
 values('gallery_media',p_target,g.uploaded_by,me,reason,private.gallery_removal_snapshot(g),p_client_ref) returning * into r;
 return private.gallery_removal_status(r);
end $$;

create function public.my_gallery_removal_requests(p_before timestamptz default null,p_before_id uuid default null,p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;lim int:=greatest(1,least(coalesce(p_limit,30),100));begin
 if not private.gallery_removal_eligible() then return '{"items":[],"nextCursor":null}';end if;
 if (p_before is null)<>(p_before_id is null) then raise exception 'Choose a valid request page.';end if;
 with candidates as(select r.* from public.content_reports r where r.kind='gallery_media' and r.reporter_id=auth.uid()
 and(p_before is null or(r.created_at,r.id)<(p_before,p_before_id)) order by r.created_at desc,r.id desc limit lim+1),
 kept as(select * from candidates order by created_at desc,id desc limit lim)
 select jsonb_build_object('items',coalesce((select jsonb_agg(private.gallery_removal_status(k) order by k.created_at desc,k.id desc) from kept k),'[]'),
 'nextCursor',case when(select count(*) from candidates)>lim then
 (select jsonb_build_object('createdAt',created_at,'id',id) from kept order by created_at,id limit 1) else null end) into result;
 return result;
end $$;

create function public.gallery_report_media(p_report uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select private.gallery_json(g) from public.content_reports r join public.gallery_items g on g.id=r.target_id
 where r.id=p_report and r.kind='gallery_media' and r.resolved_at is null and g.removed_at is null
 and private.gallery_removal_eligible() and private.can_act_on_content_report(r.id);
$$;
create function private.can_read_gallery_file(p_name text,p_owner text) returns boolean language sql stable security definer set search_path='' as $$
 select private.gallery_removal_eligible() and split_part(p_name,'/',1)='gallery' and (
 exists(select 1 from public.gallery_items g where(g.path=p_name or g.poster_path=p_name) and g.removed_at is null and
 (private.can_read_gallery_item(g.id) or exists(select 1 from public.content_reports r where r.kind='gallery_media' and r.target_id=g.id
 and r.resolved_at is null and private.can_act_on_content_report(r.id))))
 or(p_owner=auth.uid()::text and split_part(p_name,'/',2)=auth.uid()::text and not private.gallery_file_listed(p_name)));
$$;
drop policy gallery_media_read on storage.objects;
create policy gallery_media_read on storage.objects for select to authenticated
 using(bucket_id='chat-media' and private.can_read_gallery_file(name,owner_id));
drop policy chat_media_read on storage.objects;
create policy chat_media_read on storage.objects for select to authenticated
 using(bucket_id='chat-media' and split_part(name,'/',1)<>'gallery' and private.can_read_chat_file(name,owner_id));

-- Caller has actor auth -> target lock; no client can call effects directly.
create function private.gallery_remove_effects(p_id uuid,p_actor uuid) returns void language plpgsql security definer set search_path='' as $$
declare g public.gallery_items;begin
 select * into g from public.gallery_items where id=p_id for update;
 if g.id is null or g.removed_at is not null then return;end if;
 update public.gallery_items set removed_at=clock_timestamp(),removed_by=p_actor where id=p_id;
 update public.site_photos set status='removed',removed_at=clock_timestamp(),removed_by=p_actor where gallery_id=p_id and status<>'removed';
 insert into private.storage_purge(bucket,path,member_id)
 select 'chat-media',f,g.uploaded_by from unnest(array[g.path,g.poster_path])f where f is not null;
end $$;
create or replace function public.remove_gallery_item(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=private.gallery_removal_actor(true);g public.gallery_items;begin
 perform private.gallery_removal_target_lock(p_id);
 perform private.gallery_removal_actor(false);
 select * into g from public.gallery_items where id=p_id for update;
 perform private.gallery_removal_actor(false);
 if g.id is null then raise exception 'No such photo or video.';end if;
 if g.uploaded_by is distinct from me and not private.is_site_photo_editor() then raise exception 'Only the member who added it or the website photo crew can take it down.';end if;
 if g.removed_at is not null then raise exception 'That has already been taken down.';end if;
 perform private.gallery_remove_effects(p_id,me);
 update public.content_reports set resolved_at=clock_timestamp(),resolved_by=me,outcome='removed',gallery_resolution_remove=null
 where kind='gallery_media' and target_id=p_id and resolved_at is null;
end $$;

-- Auth row is already DELETE-locked; all gallery targets are taken before any report row.
-- Gallery erasure must work even when no member_private row exists. Both hooks reuse it.
create function private.gallery_removal_forget_owner(p_owner uuid) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;begin
 for target in select id from public.gallery_items where uploaded_by=p_owner order by id loop
  perform private.gallery_removal_target_lock(target);
 end loop;
 update public.content_reports set resolved_at=clock_timestamp(),resolved_by=null,outcome='removed',gallery_resolution_remove=null
 where kind='gallery_media' and resolved_at is null and target_id in(select id from public.gallery_items where uploaded_by=p_owner);
 insert into private.storage_purge(bucket,path,member_id)
 select 'chat-media',o.name,p_owner from storage.objects o where o.bucket_id='chat-media'
 and split_part(o.name,'/',1)='gallery' and split_part(o.name,'/',2)=p_owner::text
 and not exists(select 1 from private.storage_purge q where q.bucket='chat-media' and q.path=o.name and q.member_id=p_owner);
 delete from public.gallery_items where uploaded_by=p_owner; -- existing FK removes linked website listings.
 delete from private.gallery_submission_receipts where member_id=p_owner; -- retained members do not cascade auth erasure.
 update public.gallery_items set removed_by=null where removed_by=p_owner;
 update public.gallery_items set website_declined_by=null where website_declined_by=p_owner;
end $$;
create function private.gallery_removal_erase_account() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;begin
 for target in select id from(select target_id id from public.content_reports where kind='gallery_media' and reporter_id=old.id
 union select id from public.gallery_items where uploaded_by=old.id)targets order by id loop
  perform private.gallery_removal_target_lock(target);
 end loop;
 delete from public.content_reports where kind='gallery_media' and reporter_id=old.id;
 perform private.gallery_removal_forget_owner(old.id);
 return old;
end $$;
create trigger zz_gallery_removal_account_erasure before delete on auth.users for each row execute function private.gallery_removal_erase_account();

-- Preserve the final migration190 resolver, adding only the gallery branch before legacy row locks.
CREATE OR REPLACE FUNCTION public.resolve_content_report(p_report uuid, p_remove boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  r public.content_reports%rowtype;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.content_reports where id=p_report;
  if r.kind='gallery_media' then
    perform private.gallery_removal_actor(true);
    perform private.gallery_removal_target_lock(r.target_id);
    perform private.gallery_removal_actor(false);
    select * into r from public.content_reports where id=p_report for update;
    perform private.gallery_removal_actor(false);
    if r.id is null then raise exception 'No such report.';end if;
    if not private.can_act_on_content_report(p_report) then raise exception 'Only the board can do that.';end if;
    if p_remove is null then raise exception 'Choose whether to remove this item.';end if;
    if r.resolved_at is not null then
      if r.gallery_resolution_remove is not null and r.gallery_resolution_remove<>p_remove then raise exception 'That report was already dealt with.';end if;
      return;
    end if;
    if p_remove then perform private.gallery_remove_effects(r.target_id,me);end if;
    update public.content_reports set resolved_at=clock_timestamp(),resolved_by=me,
      outcome=case when p_remove or not exists(select 1 from public.gallery_items where id=r.target_id and removed_at is null) then 'removed' else 'dismissed' end::public.report_outcome,
      gallery_resolution_remove=p_remove where kind='gallery_media' and target_id=r.target_id and resolved_at is null;
    return;
  end if;
  if r.kind='lending_item' then perform private.lending_moderation_lock(r.target_id);end if;
  select * into r from public.content_reports where id = p_report for update;
  if not found then raise exception 'No such report.'; end if;
  if not private.can_act_on_content_report(p_report) then
    raise exception '%', case when r.kind = 'profile' then 'Only that member’s chapter board can do that.' else 'Only the board can do that.' end;
  end if;
  if r.resolved_at is not null then raise exception 'That report was already dealt with.'; end if;
  if p_remove then
    if r.kind = 'lending_item' then
      perform private.lending_cancel_uncollected(r.target_id,'Item removed');
      update public.lending_items set taken_down_at=coalesce(taken_down_at,clock_timestamp()),revision=revision+1,updated_at=clock_timestamp() where id=r.target_id;
    elsif r.kind = 'informal_plan' then
      update public.informal_plans set taken_down_at=now(),updated_at=now(),revision=revision+1 where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'help_post' then
      update public.help_posts set taken_down_at=now(),taken_down_by=me,updated_at=now() where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'listing' then
      update public.listings set taken_down_at = now(), taken_down_by = me, updated_at = now() where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'build_update' then
      update public.build_updates set taken_down_at = now(), taken_down_by = me where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'nomination' then
      update public.brag_nominations set withdrawn_at = now(), withdrawn_by = me where id = r.target_id and withdrawn_at is null;
    elsif r.kind = 'mechanic' then
      update public.mechanics set archived_at = now(), archived_by = me, updated_at = now() where id = r.target_id and archived_at is null;
    elsif r.kind = 'profile' then
      update public.members set bio = null, updated_at = now() where id = r.target_id and bio is not null;
    end if;
  end if;
  update public.content_reports set resolved_at = now(), resolved_by = me, outcome = case when p_remove then 'removed' else 'dismissed' end::public.report_outcome
  where kind = r.kind and target_id = r.target_id and resolved_at is null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.content_report_target(p_kind text, p_target uuid, OUT present boolean, OUT author uuid, OUT gone boolean, OUT snapshot text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  present := false; gone := false; snapshot := '';
  if p_kind = 'listing' then
    select true, l.seller_id, l.taken_down_at is not null, l.title || coalesce(E'\n' || l.details, '')
      into present, author, gone, snapshot from public.listings l where l.id = p_target;
  elsif p_kind = 'build_update' then
    select true, u.author_id, u.taken_down_at is not null, coalesce(u.body, '')
      into present, author, gone, snapshot from public.build_updates u where u.id = p_target;
  elsif p_kind = 'nomination' then
    select true, n.nominated_by, n.withdrawn_at is not null,
           concat_ws(E'\n', n.title, n.story, case when n.reason is not null then '“' || n.reason || '”' end)
      into present, author, gone, snapshot from public.brag_nominations n where n.id = p_target;
  elsif p_kind = 'mechanic' then
    select true, m.added_by, m.archived_at is not null, concat_ws(E'\n', m.name, m.speciality, m.notes)
      into present, author, gone, snapshot from public.mechanics m where m.id = p_target;
  elsif p_kind = 'gallery_media' then
    select true,g.uploaded_by,false,private.gallery_removal_snapshot(g) into present,author,gone,snapshot
    from public.gallery_items g where g.id=p_target and private.can_read_gallery_item(g.id);
  elsif p_kind = 'lending_item' then
    select true,i.owner_id,i.taken_down_at is not null or i.state='archived',concat_ws(E'\n',i.title,i.description,i.area)
    into present,author,gone,snapshot from public.lending_items i where i.id=p_target and private.can_read_lending_item(i.id,false);
  elsif p_kind = 'informal_plan' then
    select true,p.owner_id,p.taken_down_at is not null,concat_ws(E'\n',p.title,p.details,p.place)
    into present,author,gone,snapshot from public.informal_plans p where p.id=p_target and private.can_read_informal_plan(p.id,false);
  elsif p_kind = 'help_post' then
    select true, p.owner_id, p.taken_down_at is not null, concat_ws(E'\n', p.title, p.details, p.area)
      into present, author, gone, snapshot from public.help_posts p
      where p.id=p_target and private.can_read_help_post(p.id,false);
  elsif p_kind = 'profile' then
    select true, m.id, m.approval <> 'approved', concat_ws(E'\n', m.full_name, m.road_name, m.bio)
      into present, author, gone, snapshot from public.members m where m.id = p_target;
  end if;
  present := coalesce(present, false);
  gone := coalesce(gone, false);
  snapshot := coalesce(snapshot, '');
end;
$function$;

CREATE OR REPLACE FUNCTION private.forget_gallery()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.gallery_removal_forget_owner(old.member_id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.approve_gallery_for_site(p_id uuid, p_caption text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  g public.gallery_items%rowtype;
  v_caption text := nullif(private.trim_like_app(coalesce(p_caption, '')), '');
  new_id uuid;
begin
  perform private.gallery_removal_actor(true);
  perform private.gallery_removal_target_lock(p_id);
  perform private.gallery_removal_actor(false);
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if not private.is_site_photo_editor() then
    raise exception 'Only the Social Media Officer, their crew or the NEC can put photos on the website.';
  end if;
  select * into g from public.gallery_items where id = p_id for update;
  perform private.gallery_removal_actor(false);
  if not private.is_site_photo_editor() then raise exception 'Only the Social Media Officer, their crew or the NEC can put photos on the website.';end if;
  if g.id is null or g.removed_at is not null then raise exception 'No such photo or video.'; end if;
  if not g.website_ok or g.website_declined_at is not null or exists (select 1 from public.site_photos where gallery_id = p_id) then
    raise exception 'That one isn’t waiting for the website any more.';
  end if;
  if length(coalesce(v_caption, '')) > 120 then raise exception 'Keep the caption to 120 characters.'; end if;
  insert into public.site_photos (source, gallery_id, bucket, path, poster_path, kind, width, height, caption, posted_by, picked_by, status, decided_at)
  values ('gallery', p_id, 'chat-media', g.path, g.poster_path, g.kind::text, g.width, g.height, coalesce(v_caption, g.caption),
          g.uploaded_by, me, 'live', now())
  returning id into new_id;
  return new_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decline_gallery_for_site(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  g public.gallery_items%rowtype;
begin
  perform private.gallery_removal_actor(true);
  perform private.gallery_removal_target_lock(p_id);
  perform private.gallery_removal_actor(false);
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if not private.is_site_photo_editor() then
    raise exception 'Only the Social Media Officer, their crew or the NEC can put photos on the website.';
  end if;
  select * into g from public.gallery_items where id = p_id for update;
  perform private.gallery_removal_actor(false);
  if not private.is_site_photo_editor() then raise exception 'Only the Social Media Officer, their crew or the NEC can put photos on the website.';end if;
  if g.id is null or g.removed_at is not null then raise exception 'No such photo or video.'; end if;
  if not g.website_ok or g.website_declined_at is not null or exists (select 1 from public.site_photos where gallery_id = p_id) then
    raise exception 'That one isn’t waiting for the website any more.';
  end if;
  update public.gallery_items set website_declined_at = now(), website_declined_by = me where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_gallery_items(p_ride uuid, p_caption text, p_website_ok boolean, p_consent boolean, p_items jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  v_caption text := nullif(private.trim_like_app(coalesce(p_caption, '')), '');
  n int := case when jsonb_typeof(p_items) = 'array' then jsonb_array_length(p_items) else 0 end;
  it jsonb;
  folder text := 'gallery/' || coalesce(me::text, '') || '/';
begin
  perform private.gallery_removal_actor(true);
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if n < 1 then raise exception 'Pick at least one photo or video.'; end if;
  if n > 10 then raise exception 'Up to 10 photos or videos at a time.'; end if;
  if p_ride is not null and not exists (select 1 from public.rides where id = p_ride) then raise exception 'No such ride.'; end if;
  if length(coalesce(v_caption, '')) > 120 then raise exception 'Keep the caption to 120 characters.'; end if;
  if coalesce(p_website_ok, false) and not coalesce(p_consent, false) then
    raise exception 'Tick that everyone in them is happy to be on the website.';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'kind', '') not in ('photo', 'video')
       or coalesce(it->>'path', '') not like folder || '%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-media' and o.name = it->>'path')
       or exists (select 1 from public.gallery_items g where g.path = it->>'path')
       or (it->>'poster_path' is not null and (
             it->>'kind' <> 'video' or it->>'poster_path' not like folder || '%'
             or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-media' and o.name = it->>'poster_path')))
    then
      raise exception 'That file didn’t upload properly. Try again.';
    end if;
  end loop;
  insert into public.gallery_items (uploaded_by, ride_id, kind, path, poster_path, width, height, duration_ms, caption, website_ok)
  select me, p_ride, (x.e->>'kind')::public.chat_media_kind, x.e->>'path', x.e->>'poster_path',
         greatest(coalesce((x.e->>'width')::int, 0), 0), greatest(coalesce((x.e->>'height')::int, 0), 0),
         case when x.e->>'kind' = 'video' then nullif(greatest(coalesce((x.e->>'duration_ms')::int, 0), 0), 0) end,
         v_caption, coalesce(p_website_ok, false)
  from jsonb_array_elements(p_items) with ordinality as x(e, i)
  order by x.i;
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_gallery_batch(p_request uuid, p_ride uuid, p_caption text, p_website_ok boolean, p_consent boolean, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 me uuid:=auth.uid();
 caption text:=private.trim_like_app(coalesce(p_caption,''));
 payload jsonb;
 receipt private.gallery_submission_receipts%rowtype;
 result jsonb;
begin
  perform private.gallery_removal_actor(true);
 if me is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 if p_request is null then raise exception 'Open a new gallery batch before adding these files.'; end if;
 payload:=jsonb_build_object('rideId',p_ride,'caption',caption,'websiteOk',coalesce(p_website_ok,false),
   'consent',coalesce(p_consent,false),'items',p_items);
 perform pg_advisory_xact_lock(hashtextextended('gallery:'||me::text||':'||p_request::text,0));
 -- A request may have waited behind another transaction while membership changed.
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into receipt from private.gallery_submission_receipts where member_id=me and request_id=p_request;
 if found then
   if receipt.payload is distinct from payload then raise exception 'That upload request has changed. Open a new batch.'; end if;
   return receipt.result;
 end if;
 -- The existing atomic function checks ride existence, consent, media ownership/storage and all
 -- gallery rules. A refusal rolls this entire transaction back, including any receipt.
 result:=jsonb_build_object('count',public.add_gallery_items(p_ride,caption,coalesce(p_website_ok,false),coalesce(p_consent,false),p_items));
 insert into private.gallery_submission_receipts(member_id,request_id,payload,result) values(me,p_request,payload,result);
 return result;
end $function$;


-- Ordinary gallery predicates run before filtering, totals, covers and paging. Chat branches stay intact.
CREATE OR REPLACE FUNCTION public.club_photos(p_before timestamp with time zone, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
begin
  if not private.is_approved_member() then return '[]'::jsonb; end if;
  return coalesce((
    with groups as (
      select m.id, m.created_at, false as gallery,
             (select count(*) from public.message_media mm where mm.message_id = m.id and mm.kind in ('photo', 'video')) as n
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
      where c.kind <> 'direct' and m.removed_at is null
        and (p_before is null or m.created_at < p_before)
        and exists (select 1 from public.message_media mm where mm.message_id = m.id and mm.kind in ('photo', 'video'))
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
        and private.can_read_chat(c.id)
      union all
      select g.id, g.created_at, true, 1
      from public.gallery_items g
      where private.can_read_gallery_item(g.id) and (p_before is null or g.created_at < p_before)
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = g.uploaded_by)
    ),
    running as (
      select groups.*, sum(n) over (order by created_at desc, id desc) - n as before_this from groups
    ),
    kept as (
      select * from running where before_this < least(greatest(coalesce(p_limit, 60), 1), 200)
    ),
    items as (
      select private.media_json(mm, m) as j, m.created_at, m.id as gid, mm.position
      from kept k
      join public.messages m on m.id = k.id and not k.gallery
      join public.message_media mm on mm.message_id = m.id and mm.kind in ('photo', 'video')
      union all
      select private.gallery_json(g), g.created_at, g.id, 0
      from kept k join public.gallery_items g on g.id = k.id and k.gallery
    )
    select jsonb_agg(j order by created_at desc, gid desc, position) from items
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.club_photos_page(p_before timestamp with time zone, p_before_id uuid, p_before_gallery boolean, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if not private.is_approved_member() then return '[]'::jsonb; end if;
  if (p_before is null) <> (p_before_id is null) or (p_before is null) <> (p_before_gallery is null) then
    raise exception 'The photo page cursor is incomplete. Refresh photos and try again.';
  end if;
  return coalesce((
    with groups as (
      select m.id, m.created_at, false as gallery,
        (select count(*) from public.message_media mm where mm.message_id = m.id and mm.kind in ('photo', 'video')) as n
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
      where c.kind <> 'direct' and m.removed_at is null
        and (p_before is null or (m.created_at, m.id, false) < (p_before, p_before_id, p_before_gallery))
        and exists (select 1 from public.message_media mm where mm.message_id = m.id and mm.kind in ('photo', 'video'))
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
        and private.can_read_chat(c.id)
      union all
      select g.id, g.created_at, true, 1
      from public.gallery_items g
      where private.can_read_gallery_item(g.id)
        and (p_before is null or (g.created_at, g.id, true) < (p_before, p_before_id, p_before_gallery))
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = g.uploaded_by)
    ),
    running as (
      select groups.*,
        sum(n) over (order by created_at desc, id desc, gallery desc rows unbounded preceding) - n as before_this
      from groups
    ),
    kept as (
      select * from running where before_this < least(greatest(coalesce(p_limit, 60), 1), 200)
    ),
    items as (
      select private.media_json(mm, m) as j, m.created_at, m.id as gid, false as gallery, mm.position, mm.id as iid
      from kept k
      join public.messages m on m.id = k.id and not k.gallery
      join public.message_media mm on mm.message_id = m.id and mm.kind in ('photo', 'video')
      union all
      select private.gallery_json(g), g.created_at, g.id, true, 0, g.id
      from kept k join public.gallery_items g on g.id = k.id and k.gallery
    )
    select jsonb_agg(j || jsonb_build_object('cursor', jsonb_build_object(
      'created_at', created_at, 'id', gid, 'gallery', gallery))
      order by created_at desc, gid desc, gallery desc, position, iid)
    from items
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ride_wall(p_ride uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  r public.rides%rowtype;
  chat uuid;
begin
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.rides where id = p_ride;
  if not found then raise exception 'No such ride.'; end if;
  select id into chat from public.conversations where kind = 'ride' and ride_id = p_ride;
  return jsonb_build_object(
    'ride', private.ride_json(r),
    'chat_id', chat,
    'media', coalesce((
      select jsonb_agg(j order by created_at desc, position)
      from (
        select private.media_json(mm, m) as j, m.created_at, mm.position
        from public.messages m join public.message_media mm on mm.message_id = m.id and mm.kind in ('photo', 'video')
        where m.conversation_id = chat and m.removed_at is null
          and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
        union all
        select private.gallery_json(g), g.created_at, 0
        from public.gallery_items g
        where g.ride_id = p_ride and private.can_read_gallery_item(g.id)
          and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = g.uploaded_by)
      ) x
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ride_walls()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
begin
  if not private.is_approved_member() then return '[]'::jsonb; end if;
  return coalesce((
    with items as (
      select c.ride_id, private.media_json(mm, m) as j, m.created_at, mm.position
      from public.conversations c
      join public.messages m on m.conversation_id = c.id and m.removed_at is null
      join public.message_media mm on mm.message_id = m.id and mm.kind in ('photo', 'video')
      where c.kind = 'ride' and c.ride_id is not null
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
      union all
      select g.ride_id, private.gallery_json(g), g.created_at, 0
      from public.gallery_items g
      where g.ride_id is not null and private.can_read_gallery_item(g.id)
        and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = g.uploaded_by)
    )
    select jsonb_agg(wall order by starts_at desc)
    from (
      select r.starts_at, jsonb_build_object(
        'ride', private.ride_json(r),
        'chat_id', (select c.id from public.conversations c where c.kind = 'ride' and c.ride_id = r.id limit 1),
        'count', count(*),
        'cover', (array_agg(i.j order by i.created_at desc, i.position))[1]
      ) as wall
      from items i join public.rides r on r.id = i.ride_id
      group by r.id
    ) walls
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gallery_for_site()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_site_photo_editor() then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(private.gallery_json(g) || jsonb_build_object('website_ok', true, 'album', r.title) order by g.created_at, g.id)
    from public.gallery_items g
    left join public.rides r on r.id = g.ride_id
    where g.website_ok and g.website_declined_at is null and private.can_read_gallery_item(g.id)
      and not exists (select 1 from public.site_photos p where p.gallery_id = g.id)
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION private.gallery_search_groups()
 RETURNS TABLE(id uuid, created_at timestamp with time zone, gallery boolean, author_id uuid, ride_id uuid, search_text text, n bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select m.id,m.created_at,false,m.author_id,c.ride_id,
    concat_ws(' ',m.body,r.title,r.location),
    (select count(*) from public.message_media mm where mm.message_id=m.id and mm.kind in ('photo','video'))
  from public.messages m join public.conversations c on c.id=m.conversation_id
  left join public.conversations parent on parent.id=c.parent_id
  left join public.rides r on r.id=c.ride_id
  where auth.uid() is not null and private.is_approved_member()
    and c.kind<>'direct' and (parent.id is null or parent.kind<>'direct') and m.removed_at is null
    and exists(select 1 from public.message_media mm where mm.message_id=m.id and mm.kind in ('photo','video'))
    and not exists(select 1 from public.member_blocks b where b.blocker_id=auth.uid() and b.blocked_id=m.author_id)
    and private.can_read_chat(c.id)
  union all
  select g.id,g.created_at,true,g.uploaded_by,g.ride_id,concat_ws(' ',g.caption,r.title,r.location),1::bigint
  from public.gallery_items g left join public.rides r on r.id=g.ride_id
  where auth.uid() is not null and private.is_approved_member() and private.can_read_gallery_item(g.id)
    and not exists(select 1 from public.member_blocks b where b.blocker_id=auth.uid() and b.blocked_id=g.uploaded_by);
$function$;

CREATE OR REPLACE FUNCTION private.bookmark_target(p_kind text, p_target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.routes%rowtype; m public.messages%rowtype; c public.conversations%rowtype; other public.members%rowtype;
  d public.documents%rowtype; v public.document_versions%rowtype; l public.listings%rowtype;
  g public.gallery_items%rowtype; mm public.message_media%rowtype; title text; excerpt text; base jsonb;
begin
  if auth.uid() is null or not private.is_chat_user() then return null; end if;
  base := jsonb_build_object('excerpt',null,'conversation_id',null,'archived',false);
  if p_kind='route' then
    if not private.is_approved_member() then return null; end if;
    select * into r from public.routes where id=p_target;
    if not found then return null; end if;
    return base||jsonb_build_object('title',r.name,'archived',r.archived_at is not null);
  elsif p_kind='document' then
    if not private.is_approved_member() then return null; end if;
    select * into d from public.documents where id=p_target and private.reads_document(kind);
    if not found then return null; end if;
    select * into v from public.document_versions where document_id=d.id
      order by (approved_on is not null and commences_on<=private.club_date()) desc,number desc limit 1;
    return base||jsonb_build_object('title',d.title,'excerpt',coalesce(v.label,'No version yet'),'version_id',v.id);
  elsif p_kind='listing' then
    if not private.is_approved_member() then return null; end if;
    select * into l from public.listings where id=p_target and taken_down_at is null;
    if not found or not exists(select 1 from public.members where id=l.seller_id and approval='approved')
      or exists(select 1 from public.member_blocks where (blocker_id=auth.uid() and blocked_id=l.seller_id) or (blocker_id=l.seller_id and blocked_id=auth.uid()))
      or exists(select 1 from public.content_reports where reporter_id=auth.uid() and kind='listing' and target_id=l.id and resolved_at is null)
      then return null; end if;
    return base||jsonb_build_object('title',l.title,'excerpt',case l.kind when 'sell' then '$'||to_char(l.price_dollars,'FM999,999,999')
      when 'wanted' then 'Wanted' when 'free' then 'Free' else 'Swap' end,
      'status',case when l.sold_at is null then null when l.kind='wanted' then 'Found' else 'Sold' end);
  elsif p_kind='gallery_media' then
    if not private.is_approved_member() then return null; end if;
    select * into g from public.gallery_items where id=p_target and removed_at is null;
    if not found or not private.can_read_gallery_item(g.id) then return null; end if;
    return base||jsonb_build_object('title',coalesce((select ride.title from public.rides ride where ride.id=g.ride_id),'Club life'),
      'excerpt',g.caption,'media_kind',g.kind);
  elsif p_kind='chat_media' then
    select * into mm from public.message_media where id=p_target and kind in ('photo','video');
    if not found then return null; end if;
    base := private.bookmark_target('message',mm.message_id);
    if base is null then return null; end if;
    return base||jsonb_build_object('media_kind',mm.kind,'message_id',mm.message_id);
  elsif p_kind='message' then
    select * into m from public.messages where id=p_target;
    if not found or m.removed_at is not null or not private.can_read_chat(m.conversation_id) then return null; end if;
    if exists(select 1 from public.member_blocks where blocker_id=auth.uid() and blocked_id=m.author_id)
      or exists(select 1 from public.message_reports where reporter_id=auth.uid() and message_id=m.id and resolved_at is null) then return null; end if;
    select * into c from public.conversations where id=m.conversation_id;
    if c.kind='direct' then
      select person.* into other from public.members person join public.conversation_members cm on cm.member_id=person.id
        where cm.conversation_id=c.id and cm.member_id<>auth.uid() order by person.id limit 1;
      title := coalesce(private.short_name(other),'Private chat');
    elsif c.kind='topic' then title := coalesce(c.name,'Topic');
    else title := private.chat_push_title(c,null); end if;
    excerpt := private.trim_like_app(coalesce(nullif(m.body,''),(select question from public.message_polls where message_id=m.id),''));
    if excerpt='' then
      excerpt := case when exists(select 1 from public.message_media where message_id=m.id and kind='voice') then 'Voice note'
        when exists(select 1 from public.message_media where message_id=m.id) then 'Photo or video' else 'Message' end;
    end if;
    return base||jsonb_build_object('title',title,'excerpt',left(excerpt,180),'conversation_id',c.id);
  end if;
  return null;
end $function$;

-- All internal mutators/projections are RPC-only; only the boolean Storage predicate is granted.
do $$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'
 and(p.proname like 'gallery_removal_%' or p.proname in('can_read_gallery_item','can_read_gallery_file','gallery_remove_effects')) loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);end loop;
end $$;
grant execute on function private.can_read_gallery_file(text,text) to authenticated;
revoke all on function public.request_gallery_removal(uuid,text,uuid),
 public.my_gallery_removal_requests(timestamptz,uuid,int),public.gallery_report_media(uuid) from public,anon,authenticated;
grant execute on function public.request_gallery_removal(uuid,text,uuid),
 public.my_gallery_removal_requests(timestamptz,uuid,int),public.gallery_report_media(uuid) to authenticated;

