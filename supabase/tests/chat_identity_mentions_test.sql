-- Current chat names and historical aliases must resolve to the same people on screen and in pushes.
\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
begin;

insert into auth.users (id, email, email_confirmed_at)
select ('f0000000-0000-0000-0000-00000000000' || n)::uuid,
  'mention-test-' || n || '@example.com', now() from generate_series(1, 7) n;
insert into public.members (id, chapter_id, full_name, road_name, status, approval, posting_rules_accepted_on)
select ('f0000000-0000-0000-0000-00000000000' || v.n)::uuid, c.id, v.name, v.road,
  'full', 'approved', current_date
from (values
  (1, 'west', 'Sender Test', 'Sender'),
  (2, 'west', 'John Smith', null),
  (3, 'west', 'John Brown', null),
  (4, 'west', 'Jack Jones', 'RoadJack'),
  (5, 'west', 'Bill Wolf', E' \tBig\u00a0  Wolf\ufeff '),
  (6, 'west', E'  Mary\t Ann   Smith ', E'\t '),
  (7, 'north', 'Nora North', 'Nora')
) v(n, chapter, name, road) join public.chapters c on c.slug = v.chapter;
insert into public.push_devices (token, member_id, platform)
select 'ExponentPushToken[mention-' || id || ']', id, 'android' from public.members
where id::text like 'f0000000-%';

create function pg_temp.mention_id(n int) returns uuid language sql immutable as $$
  select ('f0000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.mention_chat(k text default 'club') returns uuid language sql as $$
  select c.id from public.conversations c left join public.chapters ch on ch.id = c.chapter_id
  where (k = 'club' and c.kind = 'club') or (k = 'west' and c.kind = 'chapter' and ch.slug = 'west');
$$;
create function pg_temp.mention_send(body text, chat uuid default pg_temp.mention_chat())
returns uuid language plpgsql as $$
declare msg uuid;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.mention_id(1)::text, true);
  set local role authenticated;
  select public.send_message(chat, body, '[]'::jsonb, null) into msg;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  set constraints all immediate;
  set constraints all deferred;
  return msg;
end $$;
create function pg_temp.mention_kind(msg uuid, n int) returns text language sql as $$
  select coalesce((select o.data->>'kind' from private.push_outbox o
    where o.dedupe_key = 'chat:' || msg and o.member_id = pg_temp.mention_id(n)), 'none');
$$;

\o
\echo 'Longest full chat name wins; bare legacy aliases retain ambiguous recipients'
\o /dev/null
do $$ declare msg uuid; begin
  msg := pg_temp.mention_send('@John Smith');
  assert pg_temp.mention_kind(msg, 2) = 'tag', 'Smith receives his full-name tag';
  assert pg_temp.mention_kind(msg, 3) = 'chat', 'John Brown must not receive a tag for John Smith';
  msg := pg_temp.mention_send('@John');
  assert pg_temp.mention_kind(msg, 2) = 'tag' and pg_temp.mention_kind(msg, 3) = 'tag', 'legacy John remains ambiguous';
  update public.members set road_name = 'John' where id = pg_temp.mention_id(4);
  msg := pg_temp.mention_send('@John');
  assert pg_temp.mention_kind(msg, 4) = 'tag', 'current road-name John wins equal-length aliases';
  assert pg_temp.mention_kind(msg, 2) = 'chat' and pg_temp.mention_kind(msg, 3) = 'chat';
  msg := pg_temp.mention_send('@John Smith');
  assert pg_temp.mention_kind(msg, 2) = 'tag' and pg_temp.mention_kind(msg, 4) = 'chat', 'longest wins before current priority';
  msg := pg_temp.mention_send('@John Smith and @John');
  assert pg_temp.mention_kind(msg, 2) = 'tag' and pg_temp.mention_kind(msg, 4) = 'tag';
  assert pg_temp.mention_kind(msg, 3) = 'chat', 'each occurrence resolves separately';
  update public.members set road_name = 'RoadJack' where id = pg_temp.mention_id(4);
end $$;

\o
\echo 'Normalized names, historical aliases, case and punctuation/email boundaries'
\o /dev/null
do $$ declare msg uuid; begin
  msg := pg_temp.mention_send('(@jOhN sMiTh), @Big Wolf and @Mary Ann Smith.');
  assert pg_temp.mention_kind(msg, 2) = 'tag' and pg_temp.mention_kind(msg, 3) = 'chat';
  assert pg_temp.mention_kind(msg, 5) = 'tag' and pg_temp.mention_kind(msg, 6) = 'tag';
  update public.members set road_name = '  Tinman  ' where id = pg_temp.mention_id(5);
  msg := pg_temp.mention_send('@Tinman');
  assert pg_temp.mention_kind(msg, 5) = 'tag', 'padded road name normalizes';
  msg := pg_temp.mention_send('@  Tinman  !');
  assert pg_temp.mention_kind(msg, 5) = 'tag', 'published padded alias still resolves';
  msg := pg_temp.mention_send('email@John Smith _@John Smith @Johns');
  assert pg_temp.mention_kind(msg, 2) = 'chat' and pg_temp.mention_kind(msg, 3) = 'chat';
end $$;

\o
\echo 'Offline longer-name readers prevent prefix misdelivery; blocks and chat access still apply'
\o /dev/null
do $$ declare msg uuid; begin
  delete from public.push_devices where member_id = pg_temp.mention_id(2);
  msg := pg_temp.mention_send('@John Smith');
  assert pg_temp.mention_kind(msg, 2) = 'none';
  assert pg_temp.mention_kind(msg, 3) = 'chat', 'offline Smith still claims his name';
  insert into public.push_devices (token, member_id, platform)
    values ('ExponentPushToken[mention-smith-restored]', pg_temp.mention_id(2), 'android');
  insert into public.member_blocks (blocker_id, blocked_id) values (pg_temp.mention_id(2), pg_temp.mention_id(1));
  msg := pg_temp.mention_send('@John Smith');
  assert pg_temp.mention_kind(msg, 2) = 'none', 'blocked member gets no push';
  assert pg_temp.mention_kind(msg, 3) = 'chat', 'blocked member name does not redirect to a legacy prefix';
  msg := pg_temp.mention_send('@Nora and @everyone', pg_temp.mention_chat('west'));
  assert pg_temp.mention_kind(msg, 7) = 'none', 'nonreader cannot receive even everyone';
  assert pg_temp.mention_kind(msg, 2) = 'none', 'everyone does not bypass blocks';
  assert pg_temp.mention_kind(msg, 1) = 'none', 'sender never receives own push';
  assert pg_temp.mention_kind(msg, 3) = 'tag';
  update public.members set full_name = 'John North', road_name = null where id = pg_temp.mention_id(7);
  msg := pg_temp.mention_send('@John North', pg_temp.mention_chat('west'));
  assert pg_temp.mention_kind(msg, 7) = 'none', 'nonreader remains excluded';
  assert pg_temp.mention_kind(msg, 3) = 'tag', 'nonreader name cannot shadow an eligible historical alias';
end $$;

\o
\echo 'Tags and ordinary chat preferences retain their independent behavior'
\o /dev/null
do $$ declare msg uuid; begin
  insert into public.notification_prefs (member_id, chat_messages, chat_tags)
    values (pg_temp.mention_id(3), false, true)
    on conflict (member_id) do update set chat_messages = false, chat_tags = true;
  msg := pg_temp.mention_send('@John Brown');
  assert pg_temp.mention_kind(msg, 3) = 'tag', 'tags override ordinary chat off';
  update public.notification_prefs set chat_tags = false where member_id = pg_temp.mention_id(3);
  msg := pg_temp.mention_send('@John Brown and @everyone');
  assert pg_temp.mention_kind(msg, 3) = 'none', 'both off suppress every tag';
  update public.notification_prefs set chat_messages = true where member_id = pg_temp.mention_id(3);
  msg := pg_temp.mention_send('@John Brown');
  assert pg_temp.mention_kind(msg, 3) = 'chat', 'tags off preserves ordinary chat';
end $$;
do $$ begin
  assert not has_function_privilege('anon', 'private.chat_mention_targets(text, uuid)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'private.chat_mention_targets(text, uuid)', 'EXECUTE');
  assert not has_function_privilege('anon', 'private.chat_identity_tidy(text)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'private.chat_identity_tidy(text)', 'EXECUTE');
end $$;
rollback;
\o
\echo 'CHAT IDENTITY MENTION CHECKS PASSED'
