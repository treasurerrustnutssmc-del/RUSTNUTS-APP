-- Chat colours (docs/superpowers/specs/2026-12-01-chat-colours-design.md). Each chat takes the ride
-- colour of its area; the app works most of it out (chapter, ride, NEC). A group goes by who's in it
-- unless a board member or the NEC picks one of the ride colours for it here.

alter table public.conversations add column if not exists area public.ride_category;

-- Gives a group a ride colour, or null to go by who's in it. Same people as renaming a group.
create or replace function public.set_group_area(p_chat uuid, p_area public.ride_category)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.my_group(p_chat);
  perform private.raise_not_group_runner('change a group’s colour');
  update public.conversations set area = p_area where id = p_chat;
end;
$$;

revoke all on function public.set_group_area(uuid, public.ride_category) from public, anon;
grant execute on function public.set_group_area(uuid, public.ride_category) to authenticated;

-- The chat list carries a group's colour. Otherwise as in 20270980000100_chat_topics.sql.
create or replace function public.chat_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  today date := private.club_date();
begin
  if not private.is_chat_user() then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'id', c.id, 'kind', c.kind, 'chapter_id', c.chapter_id, 'ride_id', c.ride_id, 'committee', c.committee,
        'name', c.name, 'created_by', c.created_by,
        'parent_id', c.parent_id, 'closed_at', c.closed_at, 'closed_by', c.closed_by,
        'area', c.area,
        'pinned_message_id', c.pinned_message_id,
        'member_ids', coalesce((select jsonb_agg(cm.member_id) from public.conversation_members cm where cm.conversation_id = c.id), '[]'::jsonb),
        'ride', (select private.ride_json(r) from public.rides r where r.id = c.ride_id),
        'last', (
          select jsonb_build_object('id', m.id, 'author_id', m.author_id, 'body', m.body, 'created_at', m.created_at,
                                    'removed', m.removed_at is not null,
                                    'media_count', (select count(*) from public.message_media mm where mm.message_id = m.id),
                                    'voice', m.removed_at is null and exists (
                                      select 1 from public.message_media mm where mm.message_id = m.id and mm.kind::text = 'voice'))
          from public.messages m
          where m.conversation_id = c.id
            and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
          order by m.created_at desc limit 1
        ),
        'unread', (
          select count(*) from public.messages m
          where m.conversation_id = c.id and m.author_id <> me and m.removed_at is null
            -- Writing in a chat counts as having read everything before it.
            and m.created_at > greatest(
              coalesce((select read_at from public.chat_reads cr where cr.conversation_id = c.id and cr.member_id = me), '-infinity'),
              coalesce((select max(o.created_at) from public.messages o where o.conversation_id = c.id and o.author_id = me), '-infinity'))
            and not exists (select 1 from public.member_blocks b where b.blocker_id = me and b.blocked_id = m.author_id)
        )
      ) as item
      from public.conversations c
      left join public.rides r on r.id = c.ride_id
      where private.can_read_chat(c.id)
        and (c.kind <> 'ride' or (
          exists (select 1 from public.rsvps a where a.ride_id = r.id and a.member_id = me and a.answer in ('going', 'maybe'))
          and (r.starts_at at time zone 'Australia/Melbourne')::date - 7 <= today
          and private.ride_last_day(r) + 3 >= today
        ))
    ) listed
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.chat_list() from public, anon;
grant execute on function public.chat_list() to authenticated;
