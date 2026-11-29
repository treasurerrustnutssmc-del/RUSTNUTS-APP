-- Checks polls in the chats (2026-11-29-chat-polls-design.md): whoever can post starts one; once it's
-- made nobody can change its question or answers or add answers; readers vote and change their vote;
-- the starter or a moderator ends it.
-- Run with: npm run test:db

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'wes@example.com', now()),   -- West Full, starts the polls
  ('00000000-0000-0000-0000-0000000000d2', 'sue@example.com', now()),   -- West Secretary (board, moderates the club chat)
  ('00000000-0000-0000-0000-0000000000d3', 'nora@example.com', now()),  -- North Full
  ('00000000-0000-0000-0000-0000000000d4', 'cap@example.com', now()),   -- North, has blocked Wes
  ('00000000-0000-0000-0000-0000000000d9', 'nick@example.com', now());  -- West Introduced (might join)

insert into members (id, chapter_id, full_name, road_name, status, approval)
select v.id::uuid, c.id, v.name, v.road, v.status::member_status, v.approval::approval_state
from (values
  ('00000000-0000-0000-0000-0000000000d1', 'west', 'Wes West', 'Wes', 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000d2', 'west', 'Sue Secretary', null, 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000d3', 'north', 'Nora North', 'Nora', 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000d4', 'north', 'Cal Captain', 'Cap', 'full', 'approved'),
  ('00000000-0000-0000-0000-0000000000d9', 'west', 'Nick Newbie', 'Nick', 'introduced', 'approved')
) as v(id, chapter, name, road, status, approval)
join chapters c on c.slug = v.chapter;

insert into positions (member_id, chapter_id, role, started_on)
select '00000000-0000-0000-0000-0000000000d2', c.id, 'secretary', private.club_date() from chapters c where c.slug = 'west';

insert into public.member_blocks (blocker_id, blocked_id) values
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d1');

insert into public.push_devices (token, member_id, platform)
select 'ExponentPushToken[' || id || ']', id, 'android' from public.members;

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

create function pg_temp.value_as(who uuid, stmt text) returns text language plpgsql as $$
declare out text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  if who is null then set local role anon; else set local role authenticated; end if;
  execute stmt into out;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return out;
end $$;

create function pg_temp.chat(k text) returns uuid language sql as $$
  select c.id from public.conversations c left join public.chapters ch on ch.id = c.chapter_id
  where case k when 'club' then c.kind = 'club'
               when 'west' then c.kind = 'chapter' and ch.slug = 'west'
          end;
$$;

create function pg_temp.poll_sql(chat uuid, question text, answers text[], multi boolean) returns text language sql as $$
  select format('select public.start_poll(%L, %L, %L::text[], %L)', chat, question, answers, multi);
$$;

create function pg_temp.start_as(who uuid, chat uuid, question text, answers text[], multi boolean) returns uuid language plpgsql as $$
declare msg uuid;
begin
  msg := pg_temp.value_as(who, pg_temp.poll_sql(chat, question, answers, multi))::uuid;
  set constraints all immediate;
  set constraints all deferred;
  return msg;
end $$;

create function pg_temp.answer(msg uuid, pos int) returns uuid language sql as $$
  select id from public.message_poll_options where message_id = msg and position = pos;
$$;

create function pg_temp.vote(who uuid, msg uuid, answers uuid[]) returns text language sql as $$
  select pg_temp.try_as(who, format('select public.vote_poll(%L, %L::uuid[])', msg, answers));
$$;

create function pg_temp.picks(who uuid, msg uuid) returns int[] language sql as $$
  select coalesce(array_agg(o.position order by o.position), '{}')
  from public.message_poll_votes v join public.message_poll_options o on o.id = v.option_id
  where v.message_id = msg and v.member_id = who;
$$;

-- The polls the checks below use, each made in its own transaction (as the app makes them).
create temp table polls (name text primary key, msg uuid);
grant select on polls to authenticated;

\o
\echo 'Whoever can post starts a poll: its own message, the question and answers in order, one or many'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  msg uuid;
begin
  msg := pg_temp.start_as(wes, pg_temp.chat('club'), '  Brekkie where?  ', array[' Maccas ', 'Bakery', 'Servo'], false);
  assert msg is not null;
  assert (select body from public.messages where id = msg) = '📊 Brekkie where?', (select body from public.messages where id = msg);
  assert (select author_id from public.messages where id = msg) = wes;
  assert (select question from public.message_polls where message_id = msg) = 'Brekkie where?';
  assert (select multi from public.message_polls where message_id = msg) = false;
  assert (select conversation_id from public.message_polls where message_id = msg) = pg_temp.chat('club');
  assert (select string_agg(label, '|' order by position) from public.message_poll_options where message_id = msg) = 'Maccas|Bakery|Servo';
  assert (select array_agg(position order by position) from public.message_poll_options where message_id = msg) = array[0, 1, 2];
  insert into polls values ('brekkie', msg);
  -- It notifies like any message.
  assert exists (select 1 from private.push_outbox o where o.dedupe_key = 'chat:' || msg
                 and o.member_id = '00000000-0000-0000-0000-0000000000d3' and o.body like '%📊 Brekkie where?%');
end $$;

do $$
begin
  insert into polls values ('bring', pg_temp.start_as('00000000-0000-0000-0000-0000000000d1', pg_temp.chat('club'),
    'What are you bringing?', array['Snags', 'Bread', 'Sauce', 'Beer'], true));
  insert into polls values ('west', pg_temp.start_as('00000000-0000-0000-0000-0000000000d1', pg_temp.chat('west'),
    'West ride Sunday?', array['Yes', 'No'], false));
  insert into polls values ('plain', pg_temp.value_as('00000000-0000-0000-0000-0000000000d1',
    format('select public.send_message(%L, %L, %L::jsonb, null)', pg_temp.chat('club'), 'Just a message', '[]'))::uuid);
end $$;

\o
\echo 'A poll needs a question, two to ten different answers, and the words fit'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  club uuid := pg_temp.chat('club');
begin
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, '   ', array['A', 'B'], false)) = 'Ask a question.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, null, array['A', 'B'], false)) = 'Ask a question.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, repeat('q', 201), array['A', 'B'], false)) = 'Keep the question under 200 characters.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, repeat('q', 200), array['A', 'B'], false)) is null;
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['A'], false)) = 'Give at least two answers.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', null, false)) = 'Give at least two answers.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['1','2','3','4','5','6','7','8','9','10','11'], false)) = 'Up to 10 answers.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['1','2','3','4','5','6','7','8','9','10'], false)) is null;
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['A', '  '], false)) = 'An answer can’t be blank.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['A', repeat('a', 81)], false)) = 'Keep each answer under 80 characters.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['Yes', ' yes '], false)) = 'Two answers are the same.';
  assert pg_temp.try_as(wes, pg_temp.poll_sql(club, 'Q', array['A', 'B'], null)) is null, 'no choice means one answer';
  -- Who can post: the West chapter chat is for West members.
  assert pg_temp.try_as('00000000-0000-0000-0000-0000000000d3', pg_temp.poll_sql(pg_temp.chat('west'), 'Q', array['A', 'B'], false))
    = 'That chat is for West chapter members.';
  assert pg_temp.try_as(null, pg_temp.poll_sql(club, 'Q', array['A', 'B'], false)) like 'permission denied%';
end $$;

\o
\echo 'Locked: members can''t write the poll tables, and nobody can change a question or an answer or add one'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  msg uuid := (select p.msg from polls p where name = 'brekkie');
  r text;
begin
  r := pg_temp.try_as(wes, format('update public.message_polls set question = %L where message_id = %L', 'Lunch where?', msg));
  assert r like 'permission denied%', r;
  r := pg_temp.try_as(wes, format('update public.message_poll_options set label = %L where message_id = %L', 'KFC', msg));
  assert r like 'permission denied%', r;
  r := pg_temp.try_as(wes, format('insert into public.message_poll_options (message_id, conversation_id, position, label) values (%L, %L, 3, %L)', msg, pg_temp.chat('club'), 'KFC'));
  assert r like 'permission denied%', r;
  r := pg_temp.try_as(wes, format('insert into public.message_poll_votes (message_id, conversation_id, option_id, member_id) values (%L, %L, %L, %L)', msg, pg_temp.chat('club'), pg_temp.answer(msg, 0), wes));
  assert r like 'permission denied%', r;
  r := pg_temp.try_as(wes, format('delete from public.message_poll_options where message_id = %L', msg));
  assert r like 'permission denied%', r;
end $$;

-- Even the database's own owner (and so any function) is refused, from here on.
do $$
declare
  msg uuid := (select p.msg from polls p where name = 'brekkie');
begin
  begin
    update public.message_polls set question = 'Lunch where?' where message_id = msg;
    assert false, 'the question changed';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s question and answers can’t be changed.', sqlerrm;
  end;
  begin
    update public.message_polls set multi = true where message_id = msg;
    assert false, 'one-or-many changed';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s question and answers can’t be changed.', sqlerrm;
  end;
  begin
    update public.message_poll_options set label = 'KFC' where message_id = msg and position = 0;
    assert false, 'an answer changed';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s question and answers can’t be changed.', sqlerrm;
  end;
  begin
    update public.message_poll_options set position = 5 where message_id = msg and position = 0;
    assert false, 'an answer moved';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s question and answers can’t be changed.', sqlerrm;
  end;
  begin
    insert into public.message_poll_options (message_id, conversation_id, position, label) values (msg, pg_temp.chat('club'), 3, 'KFC');
    assert false, 'an answer was added';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s answers can’t be added to.', sqlerrm;
  end;
  begin
    delete from public.message_poll_options where message_id = msg and position = 2;
    assert false, 'an answer was taken out';
  exception when raise_exception then
    assert sqlerrm = 'A poll’s question and answers can’t be changed.', sqlerrm;
  end;
  assert (select count(*) from public.message_poll_options where message_id = msg) = 3;
end $$;

\o
\echo 'Readers vote, move their vote, pick several where allowed, and take it back'
\o /dev/null
do $$
declare
  nora constant uuid := '00000000-0000-0000-0000-0000000000d3';
  nick constant uuid := '00000000-0000-0000-0000-0000000000d9';
  brekkie uuid := (select p.msg from polls p where name = 'brekkie');
  bring uuid := (select p.msg from polls p where name = 'bring');
  before timestamptz;
begin
  before := (select updated_at from public.messages where id = brekkie);
  assert pg_temp.vote(nora, brekkie, array[pg_temp.answer(brekkie, 1)]) is null;
  assert pg_temp.picks(nora, brekkie) = array[1];
  assert (select updated_at from public.messages where id = brekkie) > before, 'phones hear about it';
  -- A one-answer poll: another answer moves the vote.
  assert pg_temp.vote(nora, brekkie, array[pg_temp.answer(brekkie, 2)]) is null;
  assert pg_temp.picks(nora, brekkie) = array[2];
  assert pg_temp.vote(nora, brekkie, array[pg_temp.answer(brekkie, 0), pg_temp.answer(brekkie, 1)]) = 'Pick one answer.';
  assert pg_temp.picks(nora, brekkie) = array[2], 'a refused vote changes nothing';
  -- Someone who might join reads the whole-club chat, so votes in it.
  assert pg_temp.vote(nick, brekkie, array[pg_temp.answer(brekkie, 0)]) is null;
  -- Several where the poll allows it, the same answer twice counts once.
  assert pg_temp.vote(nora, bring, array[pg_temp.answer(bring, 0), pg_temp.answer(bring, 3), pg_temp.answer(bring, 3)]) is null;
  assert pg_temp.picks(nora, bring) = array[0, 3];
  assert pg_temp.vote(nora, bring, array[pg_temp.answer(bring, 1)]) is null;
  assert pg_temp.picks(nora, bring) = array[1], 'the new choice replaces the old';
  -- Taking it back.
  assert pg_temp.vote(nora, bring, array[]::uuid[]) is null;
  assert pg_temp.picks(nora, bring) = '{}';
  assert pg_temp.vote(nora, bring, null) is null;
  -- Only that poll's answers.
  assert pg_temp.vote(nora, bring, array[pg_temp.answer(brekkie, 0)]) = 'That answer isn’t in this poll.';
  assert pg_temp.vote(nora, bring, array[gen_random_uuid()]) = 'That answer isn’t in this poll.';
end $$;

\o
\echo 'Only readers of the chat vote or see the poll, and only on a poll that''s still there'
\o /dev/null
do $$
declare
  nora constant uuid := '00000000-0000-0000-0000-0000000000d3';
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  west uuid := (select p.msg from polls p where name = 'west');
  brekkie uuid := (select p.msg from polls p where name = 'brekkie');
begin
  assert pg_temp.vote(nora, west, array[pg_temp.answer(west, 0)]) = 'That chat is for West chapter members.';
  assert pg_temp.value_as(nora, format('select count(*) from public.message_polls where message_id = %L', west)) = '0';
  assert pg_temp.value_as(nora, format('select count(*) from public.message_poll_options where message_id = %L', west)) = '0';
  assert pg_temp.value_as(nora, format('select count(*) from public.message_polls where message_id = %L', brekkie)) = '1';
  assert pg_temp.value_as(nora, format('select count(*) from public.message_poll_options where message_id = %L', brekkie)) = '3';
  assert pg_temp.value_as(nora, format('select count(*) from public.message_poll_votes where message_id = %L', brekkie)) = '2';
  assert pg_temp.vote(wes, west, array[pg_temp.answer(west, 0)]) is null;
  assert pg_temp.value_as(nora, format('select count(*) from public.message_poll_votes where message_id = %L', west)) = '0';
  assert pg_temp.vote(nora, (select p.msg from polls p where name = 'plain'), array[]::uuid[]) = 'That message isn’t a poll.';
  assert pg_temp.vote(nora, gen_random_uuid(), array[]::uuid[]) = 'No such message.';
  assert pg_temp.vote(null, brekkie, array[]::uuid[]) like 'permission denied%';
end $$;

\o
\echo 'The starter or a moderator ends a poll: results stay, no more votes, and it can''t be reopened'
\o /dev/null
do $$
declare
  nora constant uuid := '00000000-0000-0000-0000-0000000000d3';
  sue constant uuid := '00000000-0000-0000-0000-0000000000d2';
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  brekkie uuid := (select p.msg from polls p where name = 'brekkie');
  bring uuid := (select p.msg from polls p where name = 'bring');
  q text := 'select public.end_poll(%L)';
begin
  assert pg_temp.try_as(nora, format(q, brekkie)) = 'Only whoever started the poll, or a moderator, can end it.';
  assert pg_temp.try_as(sue, format(q, brekkie)) is null, 'a board member moderates the club chat';
  assert (select closed_by from public.message_polls where message_id = brekkie) = sue;
  assert (select closed_at from public.message_polls where message_id = brekkie) is not null;
  assert pg_temp.vote(nora, brekkie, array[pg_temp.answer(brekkie, 0)]) = 'This poll has ended.';
  assert pg_temp.picks(nora, brekkie) = array[2], 'the results stay';
  assert pg_temp.try_as(wes, format(q, brekkie)) = 'This poll has already ended.';
  assert pg_temp.try_as(wes, format(q, bring)) is null, 'the starter ends their own';
  assert pg_temp.try_as(wes, format(q, (select p.msg from polls p where name = 'plain'))) = 'That message isn’t a poll.';
  begin
    update public.message_polls set closed_at = null, closed_by = null where message_id = brekkie;
    assert false, 'reopened';
  exception when raise_exception then
    assert sqlerrm = 'An ended poll can’t be reopened.', sqlerrm;
  end;
end $$;

\o
\echo 'Losing whoever ended a poll leaves it ended; a deleted account''s votes go'
\o /dev/null
do $$
declare
  brekkie uuid := (select p.msg from polls p where name = 'brekkie');
begin
  -- What on delete set null does when a member row is deleted.
  update public.message_polls set closed_by = null where message_id = brekkie;
  assert (select closed_at from public.message_polls where message_id = brekkie) is not null;
  -- Delete my account: Nick's vote goes with his sign-in.
  assert exists (select 1 from public.message_poll_votes where member_id = '00000000-0000-0000-0000-0000000000d9');
  delete from auth.users where id = '00000000-0000-0000-0000-0000000000d9';
  assert not exists (select 1 from public.message_poll_votes where member_id = '00000000-0000-0000-0000-0000000000d9');
end $$;

\o
\echo 'Removing the poll''s message takes the poll and its votes with it'
\o /dev/null
do $$
declare
  wes constant uuid := '00000000-0000-0000-0000-0000000000d1';
  nora constant uuid := '00000000-0000-0000-0000-0000000000d3';
  west uuid := (select p.msg from polls p where name = 'west');
  brekkie uuid := (select p.msg from polls p where name = 'brekkie');
begin
  assert pg_temp.try_as(wes, format('select public.remove_message(%L)', west)) is null;
  assert not exists (select 1 from public.message_polls where message_id = west);
  assert not exists (select 1 from public.message_poll_options where message_id = west);
  assert not exists (select 1 from public.message_poll_votes where message_id = west);
  assert pg_temp.vote(wes, west, array[]::uuid[]) = 'That message was removed.';
  assert pg_temp.try_as(wes, format('select public.end_poll(%L)', west)) = 'That message was removed.';
  -- The others are untouched.
  assert exists (select 1 from public.message_polls where message_id = brekkie);
end $$;

\o
\echo 'CHAT POLL CHECKS PASSED'
