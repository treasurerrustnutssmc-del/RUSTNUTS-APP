-- A stable, source-qualified cursor for the combined chat/gallery feed.
-- Keep club_photos(timestamptz,int) unchanged for installed clients.
create or replace function public.club_photos_page(
  p_before timestamptz, p_before_id uuid, p_before_gallery boolean, p_limit int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      where g.removed_at is null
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
$$;
revoke all on function public.club_photos_page(timestamptz, uuid, boolean, int) from public, anon, authenticated;
grant execute on function public.club_photos_page(timestamptz, uuid, boolean, int) to authenticated;
