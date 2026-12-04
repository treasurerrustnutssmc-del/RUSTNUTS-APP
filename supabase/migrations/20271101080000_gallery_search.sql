-- Member-private gallery search and past albums. Existing photo/album RPCs and public_site_photos
-- remain untouched. Every count, option and match starts with the same permitted groups.
create or replace function private.gallery_search_words(p_text text, p_query text)
returns boolean language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from regexp_split_to_table(left(btrim(regexp_replace(coalesce(p_query,''),
      U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+',' ','g')),100),' ') word
    where word <> '' and strpos(lower(coalesce(p_text,'')),lower(word))=0
  );
$$;
revoke all on function private.gallery_search_words(text,text) from public,anon,authenticated;

create or replace function private.gallery_search_groups()
returns table(id uuid,created_at timestamptz,gallery boolean,author_id uuid,ride_id uuid,search_text text,n bigint)
language sql stable set search_path = '' as $$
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
  where auth.uid() is not null and private.is_approved_member() and g.removed_at is null
    and not exists(select 1 from public.member_blocks b where b.blocker_id=auth.uid() and b.blocked_id=g.uploaded_by);
$$;
revoke all on function private.gallery_search_groups() from public,anon,authenticated;

create or replace function public.club_photos_search(
  p_query text default null,p_year int default null,p_ride uuid default null,p_author uuid default null,
  p_before timestamptz default null,p_before_id uuid default null,p_before_gallery boolean default null,p_limit int default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (p_before is null)<>(p_before_id is null) or (p_before is null)<>(p_before_gallery is null) then
    raise exception 'The photo page cursor is incomplete. Refresh photos and try again.';
  end if;
  return (
    with matching as materialized (
      select * from private.gallery_search_groups() g
      where (p_year is null or extract(year from g.created_at at time zone 'Australia/Melbourne')=p_year)
        and (p_ride is null or g.ride_id=p_ride) and (p_author is null or g.author_id=p_author)
        and private.gallery_search_words(g.search_text,p_query)
    ), running as (
      select matching.*,sum(n) over(order by created_at desc,id desc,gallery desc rows unbounded preceding)-n as before_this
      from matching where p_before is null or (created_at,id,gallery)<(p_before,p_before_id,p_before_gallery)
    ), kept as materialized (
      select * from running where before_this<least(greatest(coalesce(p_limit,60),1),200)
    ), items as (
      select private.media_json(mm,m) as j,m.created_at,m.id as gid,false as gallery,mm.position,mm.id as iid
      from kept k join public.messages m on m.id=k.id and not k.gallery
      join public.message_media mm on mm.message_id=m.id and mm.kind in ('photo','video')
      union all
      select private.gallery_json(g),g.created_at,g.id,true,0,g.id
      from kept k join public.gallery_items g on g.id=k.id and k.gallery
    )
    select jsonb_build_object(
      'items',coalesce((select jsonb_agg(j || jsonb_build_object('cursor',jsonb_build_object(
        'created_at',created_at,'id',gid,'gallery',gallery)) order by created_at desc,gid desc,gallery desc,position,iid) from items),'[]'::jsonb),
      'total',coalesce((select sum(n) from matching),0),
      'next_cursor',case when exists(select 1 from running where before_this>=least(greatest(coalesce(p_limit,60),1),200))
        then (select jsonb_build_object('created_at',created_at,'id',id,'gallery',gallery)
          from kept order by created_at,id,gallery limit 1) else null end
    )
  );
end;
$$;
revoke all on function public.club_photos_search(text,int,uuid,uuid,timestamptz,uuid,boolean,int) from public,anon,authenticated;
grant execute on function public.club_photos_search(text,int,uuid,uuid,timestamptz,uuid,boolean,int) to authenticated;

-- All approved non-Family members already read these ride records. Empty cancelled/future rides
-- are not albums to browse. Covers/counts only include the caller's permitted, unblocked media.
create or replace function private.gallery_album_rows()
returns table(ride public.rides,chat_id uuid,media_count bigint,cover jsonb)
language sql stable set search_path = '' as $$
  with groups as materialized (select * from private.gallery_search_groups())
  select r,c.id,coalesce(t.n,0),first_item.j
  from public.rides r
  left join public.conversations c on c.kind='ride' and c.ride_id=r.id
  left join lateral (select sum(g.n) as n from groups g where g.ride_id=r.id) t on true
  left join lateral (
    select case when g.gallery then (select private.gallery_json(gi) from public.gallery_items gi where gi.id=g.id)
      else (select private.media_json(mm,m) from public.message_media mm join public.messages m on m.id=mm.message_id
        where m.id=g.id and mm.kind in ('photo','video') order by mm.position,mm.id limit 1) end as j
    from groups g where g.ride_id=r.id order by g.created_at desc,g.id desc,g.gallery desc limit 1
  ) first_item on true
  where auth.uid() is not null and private.is_approved_member()
    and (r.starts_at at time zone 'Australia/Melbourne')::date<=private.club_date()
    and (r.cancelled_at is null or coalesce(t.n,0)>0);
$$;
revoke all on function private.gallery_album_rows() from public,anon,authenticated;

create or replace function public.ride_albums_page(
  p_query text default null,p_year int default null,p_before timestamptz default null,p_before_id uuid default null,p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (p_before is null)<>(p_before_id is null) then
    raise exception 'The album page cursor is incomplete. Refresh albums and try again.';
  end if;
  return (
    with matching as materialized (
      select * from private.gallery_album_rows() a
      where (p_year is null or extract(year from (a.ride).starts_at at time zone 'Australia/Melbourne')=p_year)
        and private.gallery_search_words(concat_ws(' ',(a.ride).title,(a.ride).location),p_query)
    ), remaining as materialized (
      select * from matching where p_before is null or ((ride).starts_at,(ride).id)<(p_before,p_before_id)
    ), kept as (
      select * from remaining order by (ride).starts_at desc,(ride).id desc limit least(greatest(coalesce(p_limit,30),1),200)
    )
    select jsonb_build_object(
      'items',coalesce((select jsonb_agg(jsonb_build_object('ride',private.ride_json(ride),'chat_id',chat_id,'count',media_count,'cover',cover)
        order by (ride).starts_at desc,(ride).id desc) from kept),'[]'::jsonb),
      'total',(select count(*) from matching),
      'next_cursor',case when (select count(*) from remaining)>least(greatest(coalesce(p_limit,30),1),200)
        then (select jsonb_build_object('starts_at',(ride).starts_at,'id',(ride).id) from kept order by (ride).starts_at,(ride).id limit 1)
        else null end
    )
  );
end;
$$;
revoke all on function public.ride_albums_page(text,int,timestamptz,uuid,int) from public,anon,authenticated;
grant execute on function public.ride_albums_page(text,int,timestamptz,uuid,int) to authenticated;

-- Identity-free options: author labels come only from the caller's existing permitted member list.
create or replace function public.gallery_search_options()
returns jsonb language sql stable security definer set search_path = '' as $$
  with groups as materialized (select * from private.gallery_search_groups()),
    albums as materialized (select * from private.gallery_album_rows())
  select jsonb_build_object(
    'posted_years',coalesce((select jsonb_agg(y order by y desc) from
      (select distinct extract(year from created_at at time zone 'Australia/Melbourne')::int y from groups) years),'[]'::jsonb),
    'ride_years',coalesce((select jsonb_agg(y order by y desc) from
      (select distinct extract(year from (ride).starts_at at time zone 'Australia/Melbourne')::int y from albums) years),'[]'::jsonb),
    'rides',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'starts_at',r.starts_at,'cancelled_at',r.cancelled_at)
      order by r.starts_at desc,r.id desc) from public.rides r where exists(select 1 from groups g where g.ride_id=r.id)),'[]'::jsonb),
    'author_ids',coalesce((select jsonb_agg(author_id order by author_id) from
      (select distinct author_id from groups where author_id is not null) authors),'[]'::jsonb)
  );
$$;
revoke all on function public.gallery_search_options() from public,anon,authenticated;
grant execute on function public.gallery_search_options() to authenticated;
