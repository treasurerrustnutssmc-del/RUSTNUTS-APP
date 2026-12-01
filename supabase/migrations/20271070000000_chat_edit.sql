-- Editing a chat message, for 5 minutes after sending (Jeff, 1 Dec 2026: "Can we add an edit message
-- option with a 5 minute time limit?"). See docs/superpowers/specs/2026-12-01-chat-edit-design.md.
--
-- Your own message only (moderators can remove, not reword), words only (not a poll or a voice note),
-- within 5 minutes of sending by the database's clock. The message shows as edited (edited_at). The
-- app's rules are the same, in the same order and words (src/domain/chat.ts editProblem). Reports keep
-- what was said when it was reported (message_reports.body), and an edit sends no new notification.
-- Needs 20271040000000_chat_polls.sql (message_polls) first.

alter table public.messages add column if not exists edited_at timestamptz;

create or replace function public.edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  m public.messages%rowtype;
  c public.conversations%rowtype;
  words text := btrim(coalesce(p_body, ''), E' \t\r\n');
  other uuid;
  media int;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  -- Locked, so a removal can't slip in between these checks and the update and get its words back.
  select * into m from public.messages where id = p_message for update;
  if not found then raise exception 'No such message.'; end if;
  perform private.raise_chat_problem(m.conversation_id);
  if m.removed_at is not null then raise exception 'That message was removed.'; end if;
  if m.author_id <> me then raise exception 'You can only edit your own messages.'; end if;
  if exists (select 1 from public.message_polls where message_id = p_message) then
    raise exception 'A poll can’t be edited.';
  end if;
  if exists (select 1 from public.message_media where message_id = p_message and kind = 'voice') then
    raise exception 'A voice note can’t be edited.';
  end if;
  if m.created_at < now() - interval '5 minutes' then
    raise exception 'Messages can only be edited for 5 minutes after sending.';
  end if;
  select * into c from public.conversations where id = m.conversation_id;
  if c.kind = 'direct' then
    select member_id into other from public.conversation_members where conversation_id = c.id and member_id <> me;
    if other is not null and private.blocked_between(me, other) then raise exception 'You can’t message them.'; end if;
  end if;
  if c.kind = 'topic' and c.closed_at is not null then raise exception 'This topic is closed. Reopen it to post.'; end if;
  select count(*) into media from public.message_media where message_id = p_message;
  if words = '' and media = 0 then raise exception 'Write something or add a photo.'; end if;
  if char_length(words) > 4000 then raise exception 'Keep it under 4,000 characters.'; end if;

  -- The same words again change nothing.
  if nullif(words, '') is not distinct from m.body then return; end if;
  update public.messages
     set body = nullif(words, ''), edited_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = p_message;
end;
$$;
revoke all on function public.edit_message(uuid, text) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;
