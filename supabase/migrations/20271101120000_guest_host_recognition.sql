-- Consent-selected host recognition photos, separate from meet-up attendance. Local source only.
create table private.guest_meetup_media (
 id uuid primary key, publication_id uuid not null references private.guest_meetup_publications(id) on delete cascade,
 host_id uuid not null references public.members(id) on delete cascade,
 kind text not null check(kind in ('portrait','bike')), path text not null unique,
 content_hash text not null check(content_hash ~ '^[0-9a-f]{64}$'),
 width integer not null check(width between 1 and 2048), height integer not null check(height between 1 and 2048),
 byte_size integer not null check(byte_size between 1 and 2097152),
 created_at timestamptz not null default clock_timestamp(), ready_at timestamptz, revoked_at timestamptz
);
create index guest_meetup_media_parent on private.guest_meetup_media(publication_id);
create index guest_meetup_media_host on private.guest_meetup_media(host_id);
create table private.guest_meetup_recognition (
 id uuid primary key, publication_id uuid not null references private.guest_meetup_publications(id) on delete cascade,
 portrait_id uuid not null unique references private.guest_meetup_media(id) on delete cascade,
 bike_id uuid not null unique references private.guest_meetup_media(id) on delete cascade,
 description text not null check(char_length(description) between 1 and 120),
 consented_at timestamptz not null default clock_timestamp(), approved_at timestamptz,
 approved_by uuid references public.members(id) on delete set null, withdrawn_at timestamptz,
 check(portrait_id<>bike_id)
);
create unique index guest_recognition_current_version on private.guest_meetup_recognition(publication_id) where withdrawn_at is null;
create index guest_meetup_recognition_approver on private.guest_meetup_recognition(approved_by);
alter table private.guest_meetup_media enable row level security;
alter table private.guest_meetup_recognition enable row level security;
revoke all on private.guest_meetup_media,private.guest_meetup_recognition from public,anon,authenticated,service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('guest-meetup-media','guest-meetup-media',false,2097152,array['image/jpeg']);
-- No client policies: only the checked Edge preparation adapter uploads/signs. No upsert.

create function private.lock_guest_recognition_parent(p_id uuid) returns private.guest_meetup_publications
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype;
begin
 select * into p from private.guest_meetup_publications where id=p_id;
 perform 1 from public.rides where id=p.ride_id for update;
 -- SHARE conflicts with membership status updates (KEY SHARE would not). The
 -- membership trigger never takes the ride lock: this avoids a reversed lock order.
 perform 1 from public.members where id=p.host_id for share;
 select * into p from private.guest_meetup_publications where id=p_id;
 if p.id is null then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 return p;
end $$;
create function private.guest_recognition_current(g private.guest_meetup_recognition) returns boolean
language sql volatile set search_path='' as $$
 select g.withdrawn_at is null
 and exists(select 1 from private.guest_meetup_publications p where p.id=g.publication_id and private.guest_meetup_current(p))
 and exists(select 1 from private.guest_meetup_media m where m.id=g.portrait_id and m.publication_id=g.publication_id and m.kind='portrait' and m.ready_at is not null and m.revoked_at is null)
 and exists(select 1 from private.guest_meetup_media m where m.id=g.bike_id and m.publication_id=g.publication_id and m.kind='bike' and m.ready_at is not null and m.revoked_at is null);
$$;
create function private.guest_recognition_json(g private.guest_meetup_recognition) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',g.id,'description',g.description,
 'portrait',jsonb_build_object('id',p.id,'width',p.width,'height',p.height),
 'bike',jsonb_build_object('id',b.id,'width',b.width,'height',b.height))
 from private.guest_meetup_media p,private.guest_meetup_media b where p.id=g.portrait_id and b.id=g.bike_id;
$$;
create or replace function private.guest_meetup_json(p private.guest_meetup_publications) returns jsonb
language sql volatile set search_path='' as $$
 select jsonb_build_object('id',p.id,'hostName',p.host_name,'place',p.place,'departsAt',p.departs_at,'contactText',p.contact_text)
 || coalesce((select jsonb_build_object('recognition',private.guest_recognition_json(g))
 from private.guest_meetup_recognition g where g.publication_id=p.id and g.approved_at is not null and g.approved_by is not null
 and private.guest_recognition_current(g) and private.guest_meetup_open(p)),'{}'::jsonb);
$$;
create function private.queue_guest_photo(p_path text,p_host uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 insert into private.storage_purge(bucket,path,member_id)
 select 'guest-meetup-media',p_path,p_host
 where not exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path=p_path and done_at is null)
 and (exists(select 1 from storage.objects where bucket_id='guest-meetup-media' and name=p_path)
 or not exists(select 1 from private.storage_purge where bucket='guest-meetup-media' and path=p_path and done_at is not null));
end $$;
create function private.guest_photo_removed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then perform private.queue_guest_photo(old.path,old.host_id); return old; end if;
 if new.revoked_at is not null and old.revoked_at is null then perform private.queue_guest_photo(new.path,new.host_id); end if;
 return new;
end $$;
create trigger guest_photo_removed before delete or update of revoked_at on private.guest_meetup_media
for each row execute function private.guest_photo_removed();
create function private.guest_recognition_removed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or (new.withdrawn_at is not null and old.withdrawn_at is null) then
  update private.guest_meetup_media set revoked_at=coalesce(revoked_at,clock_timestamp()) where id in(old.portrait_id,old.bike_id);
 end if;
 return null;
end $$;
create trigger guest_recognition_removed after delete or update on private.guest_meetup_recognition
for each row execute function private.guest_recognition_removed();

-- FK SET NULL on an approving member's deletion is a permanent loss of that
-- approved version. Initial pending rows remain eligible for their first approval.
create function private.guest_recognition_approval_lost() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.approved_at is not null and old.approved_by is not null and (new.approved_at is null or new.approved_by is null) then
  new.withdrawn_at:=coalesce(new.withdrawn_at,clock_timestamp());
 end if;
 return new;
end $$;
create trigger guest_recognition_approval_lost before update of approved_at,approved_by on private.guest_meetup_recognition
for each row execute function private.guest_recognition_approval_lost();
create function private.guest_recognition_parent_approval_lost() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.approved_at is not null and old.approved_by is not null and (new.approved_at is null or new.approved_by is null) then
  update private.guest_meetup_recognition set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where publication_id=new.id;
 end if;
 return null;
end $$;
create trigger guest_recognition_parent_approval_lost after update of approved_at,approved_by on private.guest_meetup_publications
for each row execute function private.guest_recognition_parent_approval_lost();

-- Edge-only preparation receives the independently verified JWT subject; never a client chosen owner.
create function public.prepare_guest_meetup_media(p_publication uuid,p_request uuid,p_kind text,p_hash text,p_width integer,p_height integer,p_bytes integer,p_host uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; m private.guest_meetup_media%rowtype;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 if p_host is null or p.host_id<>p_host or not private.guest_meetup_current(p) then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 if p_request is null or p_kind not in('portrait','bike') or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
 or p_width is null or p_width not between 1 and 2048 or p_height is null or p_height not between 1 and 2048
 or p_bytes is null or p_bytes not between 1 and 2097152 then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 select * into m from private.guest_meetup_media where id=p_request;
 if m.id is not null then
  if m.publication_id<>p_publication or m.host_id<>p_host or m.kind<>p_kind or m.content_hash<>p_hash or m.width<>p_width or m.height<>p_height or m.byte_size<>p_bytes
   or m.revoked_at is not null then raise exception 'That photo request cannot be reused.'; end if;
 else
  if (select count(*) from private.guest_meetup_media x where x.host_id=p_host and x.revoked_at is null
   and not exists(select 1 from private.guest_meetup_recognition g where x.id in(g.portrait_id,g.bike_id)))>=12 then
   raise exception 'Finish or remove your pending guest photos before adding more.'; end if;
  insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size)
  values(p_request,p_publication,p_host,p_kind,gen_random_uuid()::text||'.jpg',p_hash,p_width,p_height,p_bytes) returning * into m;
 end if;
 return jsonb_build_object('id',m.id,'path',m.path,'ready',m.ready_at is not null,'width',m.width,'height',m.height);
end $$;
create function public.finish_guest_meetup_media(p_media uuid,p_host uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; m private.guest_meetup_media%rowtype;
begin
 select * into m from private.guest_meetup_media where id=p_media;
 p:=private.lock_guest_recognition_parent(m.publication_id);
 select * into m from private.guest_meetup_media where id=p_media;
 if p_host is null or m.host_id<>p_host or p.host_id<>p_host or m.revoked_at is not null or m.created_at<clock_timestamp()-interval '24 hours'
 or not private.guest_meetup_current(p) or not exists(select 1 from storage.objects where bucket_id='guest-meetup-media' and name=m.path)
 then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 update private.guest_meetup_media set ready_at=coalesce(ready_at,clock_timestamp()) where id=p_media;
end $$;
create function public.abandon_guest_meetup_media(p_media uuid,p_host uuid) returns void
language plpgsql security definer set search_path='' as $$
declare m private.guest_meetup_media%rowtype;
begin
 select * into m from private.guest_meetup_media where id=p_media and host_id=p_host;
 if m.id is not null and not exists(select 1 from private.guest_meetup_recognition where m.id in(portrait_id,bike_id) and withdrawn_at is null) then
  update private.guest_meetup_media set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=m.id;
  perform private.queue_guest_photo(m.path,m.host_id);
 end if;
end $$;
create function public.propose_guest_meetup_recognition(p_publication uuid,p_request uuid,p_portrait uuid,p_bike uuid,p_description text,p_consent boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; g private.guest_meetup_recognition%rowtype;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 if not private.is_approved_member() or p.host_id<>auth.uid() or not private.guest_meetup_current(p) then
 raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 p_description:=private.trim_like_app(p_description);
 if p_consent is distinct from true then raise exception 'Choose whether to share these photos with booked guests.'; end if;
 if p_request is null or p_portrait is null or p_bike is null or p_portrait=p_bike then raise exception 'Choose a portrait and a separate bike photo.'; end if;
 if p_description is null or char_length(p_description) not between 1 and 120 then raise exception 'Describe your bike in 1 to 120 characters.'; end if;
 select * into g from private.guest_meetup_recognition where id=p_request;
 if g.id is not null then
  if g.publication_id=p_publication and g.portrait_id=p_portrait and g.bike_id=p_bike and g.description=p_description and g.withdrawn_at is null then return g.id; end if;
  raise exception 'That photo request cannot be reused.';
 end if;
 if (select count(*) from private.guest_meetup_media m where m.publication_id=p_publication and m.host_id=auth.uid() and m.ready_at is not null
 and m.revoked_at is null and m.created_at>clock_timestamp()-interval '24 hours'
 and ((m.id=p_portrait and m.kind='portrait') or (m.id=p_bike and m.kind='bike'))
 and not exists(select 1 from private.guest_meetup_recognition x where m.id in(x.portrait_id,x.bike_id)))<>2 then
 raise exception 'Choose a portrait and a separate bike photo.'; end if;
 update private.guest_meetup_recognition set withdrawn_at=clock_timestamp() where publication_id=p_publication and withdrawn_at is null;
 insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description) values(p_request,p_publication,p_portrait,p_bike,p_description);
 return p_request;
end $$;
create function public.approve_guest_meetup_recognition(p_publication uuid,p_recognition uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; g private.guest_meetup_recognition%rowtype;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 if not private.is_approved_member() or not private.runs_charity(p.ride_id) then raise exception 'Only the charity organisers can approve guest photos.'; end if;
 select * into g from private.guest_meetup_recognition where id=p_recognition and publication_id=p.id;
 if g.id is null or not private.guest_recognition_current(g) then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 perform public.approve_guest_meetup(p.ride_id,p.id);
 update private.guest_meetup_recognition set approved_at=coalesce(approved_at,clock_timestamp()),approved_by=coalesce(approved_by,auth.uid()) where id=g.id;
end $$;
create function public.withdraw_guest_meetup_recognition(p_publication uuid,p_recognition uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 if not private.is_approved_member() or not(p.host_id=auth.uid() or private.runs_charity(p.ride_id)) then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 update private.guest_meetup_recognition set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where id=p_recognition and publication_id=p.id;
end $$;
create function public.guest_meetup_recognition_review(p_ride uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_approved_member() then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 return coalesce((select jsonb_agg(private.guest_recognition_json(g)||jsonb_build_object('publicationId',p.id,'status',
 case when not private.guest_recognition_current(g) then 'unavailable' when g.approved_at is null or g.approved_by is null then 'pending' else 'approved' end) order by g.consented_at desc)
 from private.guest_meetup_recognition g join private.guest_meetup_publications p on p.id=g.publication_id
 where p.ride_id=p_ride and g.withdrawn_at is null and (p.host_id=auth.uid() or private.runs_charity(p_ride))),'[]');
end $$;
create function public.member_guest_meetup_recognition_media(p_publication uuid,p_recognition uuid,p_media uuid) returns text
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; g private.guest_meetup_recognition%rowtype; path text;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 select * into g from private.guest_meetup_recognition where id=p_recognition and publication_id=p.id;
 if not private.is_approved_member() or not(p.host_id=auth.uid() or private.runs_charity(p.ride_id)) or g.id is null or not private.guest_recognition_current(g)
 or p_media is null or p_media not in(g.portrait_id,g.bike_id) then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 select m.path into path from private.guest_meetup_media m where m.id=p_media; return path;
end $$;
create function public.guest_meetup_recognition_media(p_ride uuid,p_token_hash text,p_publication uuid,p_recognition uuid,p_media uuid) returns text
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype; g private.guest_meetup_recognition%rowtype; ep private.guest_event_passes%rowtype; path text;
begin
 p:=private.lock_guest_recognition_parent(p_publication);
 ep:=private.guest_pass_find(p_ride,p_token_hash);
 select * into g from private.guest_meetup_recognition where id=p_recognition and publication_id=p.id;
 if ep.request_id is null or not exists(select 1 from public.website_signups where id=ep.signup_id and ride_id=p_ride)
 or p.ride_id<>p_ride or not private.guest_meetup_open(p) or g.id is null or g.approved_at is null or g.approved_by is null
 or not private.guest_recognition_current(g) or p_media is null or p_media not in(g.portrait_id,g.bike_id) then raise exception 'These guest photos are unavailable. Refresh and try again.'; end if;
 select m.path into path from private.guest_meetup_media m where m.id=p_media; return path;
end $$;
-- Invalidate permanently, even if membership/offer/event eligibility later returns.
create function private.invalidate_guest_recognition() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update private.guest_meetup_recognition g set withdrawn_at=clock_timestamp()
 where g.withdrawn_at is null and not private.guest_recognition_current(g);
 update private.guest_meetup_media m set revoked_at=clock_timestamp()
 where m.revoked_at is null and not exists(select 1 from private.guest_meetup_publications p where p.id=m.publication_id and private.guest_meetup_current(p));
 return null;
end $$;
create trigger guest_recognition_member_change after update of approval,status on public.members for each statement execute function private.invalidate_guest_recognition();
create trigger guest_recognition_offer_change after update on private.ride_in_offers for each statement execute function private.invalidate_guest_recognition();
create trigger guest_recognition_publication_change after update of withdrawn_at on private.guest_meetup_publications for each statement execute function private.invalidate_guest_recognition();
create trigger guest_recognition_ride_change after update on public.rides for each statement execute function private.invalidate_guest_recognition();
create trigger guest_recognition_call_change after insert or update or delete on public.ride_calls for each statement execute function private.invalidate_guest_recognition();
create trigger guest_recognition_charity_change after update or delete on public.charity_rides for each statement execute function private.invalidate_guest_recognition();

-- Called by the existing purge Edge job; no new hosted cron/scheduler change.
create function public.sweep_guest_meetup_media() returns void
language plpgsql security definer set search_path='' as $$
declare orphan record;
begin
 update private.guest_meetup_recognition g set withdrawn_at=clock_timestamp() where g.withdrawn_at is null and not private.guest_recognition_current(g);
 update private.guest_meetup_media x set revoked_at=clock_timestamp() where x.revoked_at is null and (
 not exists(select 1 from private.guest_meetup_publications p where p.id=x.publication_id and private.guest_meetup_current(p)) or
 (x.created_at<clock_timestamp()-interval '24 hours' and not exists(select 1 from private.guest_meetup_recognition g where x.id in(g.portrait_id,g.bike_id) and g.withdrawn_at is null)));
 -- A late/crashed upload after a previous purge still gets removed by the backstop.
 -- Reconcile the exclusive private bucket too: a parent/account cascade can
 -- remove the reservation before its delayed upload reaches Storage.
 for orphan in select o.name,m.host_id from storage.objects o
 left join private.guest_meetup_media m on m.path=o.name
 where o.bucket_id='guest-meetup-media' and (m.id is null or m.revoked_at is not null) loop
  perform private.queue_guest_photo(orphan.name,orphan.host_id);
 end loop;
 delete from private.guest_meetup_recognition g where g.withdrawn_at<clock_timestamp()-interval '30 days'
 and not exists(select 1 from private.guest_meetup_media x where x.id in(g.portrait_id,g.bike_id) and (
 exists(select 1 from storage.objects o where o.bucket_id='guest-meetup-media' and o.name=x.path)
 or not exists(select 1 from private.storage_purge q where q.bucket='guest-meetup-media' and q.path=x.path and q.done_at is not null)));
 delete from private.guest_meetup_media x where x.revoked_at<clock_timestamp()-interval '30 days'
 and not exists(select 1 from private.guest_meetup_recognition g where x.id in(g.portrait_id,g.bike_id))
 and not exists(select 1 from storage.objects o where o.bucket_id='guest-meetup-media' and o.name=x.path)
 and exists(select 1 from private.storage_purge q where q.bucket='guest-meetup-media' and q.path=x.path and q.done_at is not null);
end $$;
revoke all on function private.lock_guest_recognition_parent(uuid),private.guest_recognition_current(private.guest_meetup_recognition),
private.guest_recognition_json(private.guest_meetup_recognition),private.queue_guest_photo(text,uuid),private.guest_photo_removed(),
private.guest_recognition_removed(),private.guest_recognition_approval_lost(),private.guest_recognition_parent_approval_lost(),private.invalidate_guest_recognition() from public,anon,authenticated,service_role;
revoke all on function public.prepare_guest_meetup_media(uuid,uuid,text,text,integer,integer,integer,uuid),public.finish_guest_meetup_media(uuid,uuid),
public.abandon_guest_meetup_media(uuid,uuid),public.guest_meetup_recognition_media(uuid,text,uuid,uuid,uuid),public.sweep_guest_meetup_media() from public,anon,authenticated,service_role;
grant execute on function public.prepare_guest_meetup_media(uuid,uuid,text,text,integer,integer,integer,uuid),public.finish_guest_meetup_media(uuid,uuid),
public.abandon_guest_meetup_media(uuid,uuid),public.guest_meetup_recognition_media(uuid,text,uuid,uuid,uuid),public.sweep_guest_meetup_media() to service_role;
revoke all on function public.propose_guest_meetup_recognition(uuid,uuid,uuid,uuid,text,boolean),public.approve_guest_meetup_recognition(uuid,uuid),
public.withdraw_guest_meetup_recognition(uuid,uuid),public.guest_meetup_recognition_review(uuid),public.member_guest_meetup_recognition_media(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.propose_guest_meetup_recognition(uuid,uuid,uuid,uuid,text,boolean),public.approve_guest_meetup_recognition(uuid,uuid),
public.withdraw_guest_meetup_recognition(uuid,uuid),public.guest_meetup_recognition_review(uuid),public.member_guest_meetup_recognition_media(uuid,uuid,uuid) to authenticated;
