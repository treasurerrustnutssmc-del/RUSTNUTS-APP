-- Private references to current content. See the 2026-12-02-member-bookmarks design.
-- No content snapshots, alerts, source permission changes or public feed changes.
create table public.member_saved_items (
  member_id uuid not null references public.members(id) on delete cascade,
  kind text not null check (kind in ('route', 'message')),
  target_id uuid not null,
  saved_at timestamptz not null default clock_timestamp(),
  primary key (member_id, kind, target_id)
);
create index member_saved_items_newest on public.member_saved_items (member_id, saved_at desc, kind, target_id);
alter table public.member_saved_items enable row level security;
create policy member_saved_items_owner on public.member_saved_items for select to authenticated
  using (member_id = (select auth.uid()));
revoke all on public.member_saved_items from public, anon, authenticated;

-- Called only from the functions below. Visibility is the current source rule, not a saved grant.
create function private.bookmark_target(p_kind text, p_target uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.routes%rowtype;
  m public.messages%rowtype;
  c public.conversations%rowtype;
  other public.members%rowtype;
  title text;
  excerpt text;
begin
  if auth.uid() is null or not private.is_chat_user() then return null; end if;
  if p_kind = 'route' then
    if not private.is_approved_member() then return null; end if;
    select * into r from public.routes where id = p_target;
    if not found then return null; end if;
    return jsonb_build_object('title', r.name, 'excerpt', null, 'conversation_id', null, 'archived', r.archived_at is not null);
  elsif p_kind = 'message' then
    select * into m from public.messages where id = p_target;
    if not found or m.removed_at is not null or not private.can_read_chat(m.conversation_id) then return null; end if;
    if exists(select 1 from public.member_blocks where blocker_id = auth.uid() and blocked_id = m.author_id)
       or exists(select 1 from public.message_reports where reporter_id = auth.uid() and message_id = m.id and resolved_at is null)
      then return null; end if;
    select * into c from public.conversations where id = m.conversation_id;
    if c.kind = 'direct' then
      select person.* into other from public.members person join public.conversation_members cm on cm.member_id = person.id
        where cm.conversation_id = c.id and cm.member_id <> auth.uid() order by person.id limit 1;
      title := coalesce(private.short_name(other), 'Private chat');
    elsif c.kind = 'topic' then title := coalesce(c.name, 'Topic');
    else title := private.chat_push_title(c, null); end if;
    excerpt := private.trim_like_app(coalesce(nullif(m.body, ''), (select question from public.message_polls where message_id = m.id), ''));
    if excerpt = '' then
      excerpt := case when exists(select 1 from public.message_media where message_id = m.id and kind = 'voice') then 'Voice note'
        when exists(select 1 from public.message_media where message_id = m.id) then 'Photo or video' else 'Message' end;
    end if;
    return jsonb_build_object('title', title, 'excerpt', left(excerpt, 180), 'conversation_id', c.id, 'archived', false);
  end if;
  return null;
end $$;
revoke all on function private.bookmark_target(text, uuid) from public, anon, authenticated;

create function public.set_member_bookmark(p_kind text, p_target uuid, p_saved boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_kind is null or p_kind not in ('route', 'message') then raise exception 'Choose a route or message to save.'; end if;
  if p_target is null then raise exception 'Choose an item to save.'; end if;
  if p_saved is null then raise exception 'Choose whether to save this item.'; end if;
  if not p_saved then
    delete from public.member_saved_items where member_id = auth.uid() and kind = p_kind and target_id = p_target;
    return;
  end if;
  if not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  if private.bookmark_target(p_kind, p_target) is null then raise exception 'That item is unavailable.'; end if;
  insert into public.member_saved_items(member_id, kind, target_id) values (auth.uid(), p_kind, p_target)
    on conflict (member_id, kind, target_id) do nothing;
end $$;

create function public.member_bookmarks()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', b.kind, 'target_id', b.target_id, 'saved_at', b.saved_at,
      'target', private.bookmark_target(b.kind, b.target_id)) order by b.saved_at desc, b.kind, b.target_id), '[]'::jsonb)
  from public.member_saved_items b where b.member_id = auth.uid() and private.is_chat_user();
$$;

create function public.member_bookmark_target(p_kind text, p_target uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.bookmark_target(b.kind, b.target_id) from public.member_saved_items b
    where b.member_id = auth.uid() and b.kind = p_kind and b.target_id = p_target;
$$;

revoke all on function public.set_member_bookmark(text, uuid, boolean), public.member_bookmarks(),
  public.member_bookmark_target(text, uuid) from public, anon;
grant execute on function public.set_member_bookmark(text, uuid, boolean), public.member_bookmarks(),
  public.member_bookmark_target(text, uuid) to authenticated;
