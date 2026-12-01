-- Checks editing a chat message (2026-12-01-chat-edit-design.md): only your own, only for 5 minutes
-- after sending, words only (not a poll or a voice note), and it shows as edited.
-- Run with: npm run test:db

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'wes@example.com', now()),   -- West Full, writes the messages
  ('00000000-0000-0000-0000-0000000000e2', 'sue@example.com', now()),   -- West Secretary (moderates the club chat)
  ('00000000-0000-0000-0000-0000000000e3', 'nora@example.com', now()),  -- North Full
  ('00000000-0000-0000-0000-0000000000e4', 'cap@example.com', now());   -- North, will block Wes

insert into members (id, chapter_id, full_name, road_name, status, approval)
select v.id::uuid, c.id, v.name, v.road, v.status::member_status, v.approval::approval_state
from (values
  ('00000000-0000-0000-0000-0000000000e1', 'west', 'Wes West', 'Wes', 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000e2', 'west', 'Sue Secretary', null, 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000e3', 'north', 'Nora North', 'Nora', 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000e4', 'north', 'Cal Captain', 'Cap', 'full', 'approved')
) as v(id, chapter, name, road, status, approval)
join chapters c on c.slug = v.chapter;

insert into positions (member_id, chapter_id, role, started_on)
select '00000000-0000-0000-0000-0000000000e2', c.id, 'secretary', private.club_date() from chapters c where c.slug = 'west';

create function pg_temp.try_as(who uuid, stmt text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  if who is null then set local role anon; else set local role authenticated; end if;
  begin
    execute stmt;
  exception when others then
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    return sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return null;
end $$;

create function pg_temp.club() returns uuid language sql as $$
  select id from public.conversations where kind = 'club';
$$;
create function pg_temp.north() returns uuid language sql as $$
  select c.id from public.conversations c join public.chapters ch on ch.id = c.chapter_id
  where c.kind = 'chapter' and ch.slug = 'north';
$$;

-- A message from someone, sent `mins` minutes ago (straight in, as the database's owner).
create function pg_temp.msg(chat uuid, who uuid, body text, mins numeric default 0) returns uuid language sql as $$
  insert into public.messages (conversation_id, author_id, body, created_at)
  values (chat, who, body, now() - mins * interval '1 minute') returning id;
$$;

create function pg_temp.edit(who uuid, m uuid, body text) returns text language sql as $$
  select pg_temp.try_as(who, format('select public.edit_message(%L, %L)', m, body));
$$;

\o
\echo 'A member edits their own message within 5 minutes: new words, marked edited, phones hear it'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  m uuid := pg_temp.msg(pg_temp.club(), wes, 'Meet at the servo at 9', 1);
  before timestamptz := (select updated_at from public.messages where id = m);
begin
  assert (select edited_at from public.messages where id = m) is null;
  assert pg_temp.edit(wes, m, '  Meet at the servo at 9:30  ') is null, pg_temp.edit(wes, m, 'x');
  assert (select body from public.messages where id = m) = 'Meet at the servo at 9:30', (select body from public.messages where id = m);
  assert (select edited_at from public.messages where id = m) is not null;
  assert (select updated_at from public.messages where id = m) > before;
  -- Members can read the mark.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e3', true);
  set local role authenticated;
  assert (select edited_at from public.messages where id = m) is not null;
  reset role;
end $$;

\o
\echo 'Saving the same words changes nothing'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  m uuid := pg_temp.msg(pg_temp.club(), wes, 'Same again', 1);
begin
  assert pg_temp.edit(wes, m, ' Same again ') is null;
  assert (select edited_at from public.messages where id = m) is null;
end $$;

\o
\echo 'After 5 minutes it can''t be edited'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  late uuid := pg_temp.msg(pg_temp.club(), wes, 'Too late', 5.1);
  just uuid := pg_temp.msg(pg_temp.club(), wes, 'Just in time', 4.9);
begin
  assert pg_temp.edit(wes, late, 'Changed') = 'Messages can only be edited for 5 minutes after sending.', pg_temp.edit(wes, late, 'Changed');
  assert (select body from public.messages where id = late) = 'Too late';
  assert pg_temp.edit(wes, just, 'Changed') is null;
end $$;

\o
\echo 'Only your own: not someone else''s, not even a moderator'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  sue constant uuid := '00000000-0000-0000-0000-0000000000e2';
  nora constant uuid := '00000000-0000-0000-0000-0000000000e3';
  m uuid := pg_temp.msg(pg_temp.club(), wes, 'Mine', 1);
begin
  assert pg_temp.edit(nora, m, 'Hijacked') = 'You can only edit your own messages.';
  assert pg_temp.edit(sue, m, 'Tidied') = 'You can only edit your own messages.';
  assert pg_temp.edit(null, m, 'Anon') is not null;
  assert (select body from public.messages where id = m) = 'Mine';
  -- Nor straight into the table.
  assert pg_temp.try_as(wes, format('update public.messages set body = %L where id = %L', 'Sneaky', m)) is not null;
  assert (select body from public.messages where id = m) = 'Mine';
end $$;

\o
\echo 'A chat you can''t read, a message that isn''t there or was removed'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  nora constant uuid := '00000000-0000-0000-0000-0000000000e3';
  north_msg uuid := pg_temp.msg(pg_temp.north(), wes, 'Wes in North somehow', 1);
  gone uuid := pg_temp.msg(pg_temp.club(), wes, 'Gone', 1);
begin
  assert pg_temp.edit(wes, north_msg, 'x') is not null;
  assert pg_temp.edit(wes, north_msg, 'x') <> 'You can only edit your own messages.';
  assert pg_temp.edit(wes, gen_random_uuid(), 'x') = 'No such message.';
  assert pg_temp.try_as(wes, format('select public.remove_message(%L)', gone)) is null;
  assert pg_temp.edit(wes, gone, 'Back') = 'That message was removed.';
end $$;

\o
\echo 'The words: not empty unless it has photos, under 4,000 characters'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  m uuid := pg_temp.msg(pg_temp.club(), wes, 'Words', 1);
  pic uuid := pg_temp.msg(pg_temp.club(), wes, 'Caption', 1);
begin
  insert into public.message_media (message_id, conversation_id, kind, path, width, height, position)
  values (pic, pg_temp.club(), 'gif', 'https://media1.giphy.com/media/x/giphy.gif', 200, 200, 0);
  assert pg_temp.edit(wes, m, '   ') = 'Write something or add a photo.';
  assert pg_temp.edit(wes, m, repeat('a', 4001)) = 'Keep it under 4,000 characters.';
  assert pg_temp.edit(wes, m, repeat('🔥', 4000)) is null;
  assert pg_temp.edit(wes, pic, '') is null;
  assert (select body from public.messages where id = pic) is null;
  assert (select edited_at from public.messages where id = pic) is not null;
end $$;

\o
\echo 'Not a poll, not a voice note'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  voice uuid := pg_temp.msg(pg_temp.club(), wes, null, 1);
  poll uuid;
begin
  insert into public.message_media (message_id, conversation_id, kind, path, width, height, duration_ms, position)
  values (voice, pg_temp.club(), 'voice', pg_temp.club() || '/v.m4a', 0, 0, 4000, 0);
  assert pg_temp.edit(wes, voice, 'Words now') = 'A voice note can’t be edited.';
  perform set_config('request.jwt.claim.sub', wes::text, true);
  set local role authenticated;
  poll := public.start_poll(pg_temp.club(), 'Brekkie?', array['Yes', 'No'], false);
  reset role;
  assert pg_temp.edit(wes, poll, '📊 Lunch?') = 'A poll can’t be edited.';
end $$;

\o
\echo 'Not in a private chat once either of you has blocked the other'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000e1';
  cap constant uuid := '00000000-0000-0000-0000-0000000000e4';
  dm uuid;
  m uuid;
begin
  perform set_config('request.jwt.claim.sub', wes::text, true);
  set local role authenticated;
  dm := public.open_direct_chat(cap);
  reset role;
  m := pg_temp.msg(dm, wes, 'Oi', 1);
  insert into public.member_blocks (blocker_id, blocked_id) values (cap, wes);
  assert pg_temp.edit(wes, m, 'Oi oi') = 'You can’t message them.', pg_temp.edit(wes, m, 'Oi oi');
end $$;

\o
\echo 'CHAT EDIT CHECKS PASSED'
