-- Checks patch vote alerts: every Full Member on a patch vote hears it has opened, those who haven't
-- voted get one reminder a day until it closes, the last day says so, and nobody else is told.
-- Run with: npm run test:db

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

-- a1 West President, a2 West Secretary, a3 West Full, a4 West FNG, a5 West Legacy, b1 West Road Captain,
-- a6 North President.
insert into auth.users (id, email, email_confirmed_at)
select ('00000000-0000-0000-0000-0000000000a' || n)::uuid, 'a' || n || '@example.com', now()
from generate_series(1, 6) n;
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000b1', 'b1@example.com', now());

insert into members (id, chapter_id, full_name, road_name, status, approval, fng_started_on)
select v.id::uuid, (select id from chapters where slug = v.ch), v.name, v.road, v.status::member_status, 'approved', v.fng::date
from (values
  ('00000000-0000-0000-0000-0000000000a1', 'west', 'Wes President', null, 'full', null),
  ('00000000-0000-0000-0000-0000000000a2', 'west', 'Sue Secretary', null, 'full', null),
  ('00000000-0000-0000-0000-0000000000a3', 'west', 'Fred Full', null, 'full', null),
  ('00000000-0000-0000-0000-0000000000a4', 'west', 'Fran Newbie', 'Sparky', 'fng', '2025-01-01'),
  ('00000000-0000-0000-0000-0000000000a5', 'west', 'Len Legacy', null, 'legacy', null),
  ('00000000-0000-0000-0000-0000000000a6', 'north', 'Nora President', null, 'full', null),
  ('00000000-0000-0000-0000-0000000000b1', 'west', 'Rhonda Road Captain', null, 'full', null)
) as v(id, ch, name, road, status, fng);

insert into positions (member_id, chapter_id, role, started_on) values
  ('00000000-0000-0000-0000-0000000000a1', (select id from chapters where slug = 'west'), 'president', '2025-08-16'),
  ('00000000-0000-0000-0000-0000000000a2', (select id from chapters where slug = 'west'), 'secretary', '2025-08-16'),
  ('00000000-0000-0000-0000-0000000000b1', (select id from chapters where slug = 'west'), 'road_captain', '2025-08-16'),
  ('00000000-0000-0000-0000-0000000000a6', (select id from chapters where slug = 'north'), 'president', '2025-08-16');

create function pg_temp.value_as(who uuid, expr text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  set local role authenticated;
  execute 'select (' || expr || ')::text' into v;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
end $$;
create function pg_temp.west() returns uuid language sql as $$ select id from chapters where slug = 'west' $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000a' || n)::uuid $$;
create function pg_temp.rc() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000b1'::uuid $$;
grant execute on function pg_temp.value_as(uuid, text), pg_temp.west(), pg_temp.u(int), pg_temp.rc() to authenticated;

\o

do $$
declare
  v uuid;
  board uuid;
  r record;
begin
  -- The Secretary opens Sparky's patch vote, closing in a week.
  v := pg_temp.value_as(pg_temp.u(2), format(
    $q$public.open_vote(%L, null, %L, 'Patch Sparky?', null, 'chapter_patched', 'unanimous', true, 4, now() + interval '7 days')$q$,
    pg_temp.west(), pg_temp.u(4)))::uuid;

  -- Every Full Member on it hears, except the Secretary who opened it (she's looking at it).
  assert (select array_agg(member_id order by member_id) from private.push_outbox where dedupe_key = 'patch-vote:' || v)
    = array[pg_temp.u(1), pg_temp.u(3), pg_temp.rc()], 'the electors hear the patch vote opened';
  select * into r from private.push_outbox where dedupe_key = 'patch-vote:' || v and member_id = pg_temp.u(3);
  assert r.title = 'Your vote is needed', 'title: ' || r.title;
  assert r.body like 'Sparky’s patch vote is open. Every Full Member has to vote before Sparky can be patched. Closes %', 'body: ' || r.body;
  assert r.data = jsonb_build_object('kind', 'vote', 'voteId', v), 'it opens the vote';
  assert not exists (select 1 from private.push_outbox where member_id in (pg_temp.u(4), pg_temp.u(5), pg_temp.u(6))),
    'not the FNG, the Legacy member, or another chapter';

  -- Any other vote doesn't send this.
  board := pg_temp.value_as(pg_temp.u(2), format(
    $q$public.open_vote(%L, null, null, 'Buy a banner?', null, 'chapter_board', 'majority', false, 3, now() + interval '7 days')$q$,
    pg_temp.west()))::uuid;
  assert not exists (select 1 from private.push_outbox where dedupe_key like '%' || board || '%'), 'a board vote sends no patch alert';

  -- Nor does a vote to remove a board member, though it's the chapter's Full Members voting about someone (9.3).
  begin
    insert into votes (chapter_id, subject_member_id, subject_role, question, electorate, threshold, secret, quorum, closes_at, created_by)
    values (pg_temp.west(), pg_temp.rc(), 'road_captain', 'Remove?', 'chapter_patched', 'two_thirds', true, 3, now() + interval '7 days', pg_temp.u(1))
    returning id into board;
    insert into vote_electors (vote_id, member_id) values (board, pg_temp.u(3));
    update votes set opened_at = now() - interval '2 days' where id = board;
    perform private.patch_vote_reminders();
    assert not exists (select 1 from private.push_outbox where dedupe_key like '%' || board || '%'), 'a removal vote sends no patch alert';
    raise exception 'undo';
  exception when raise_exception then null;
  end;

  -- The day it opened, no reminder yet.
  perform private.patch_vote_reminders();
  assert not exists (select 1 from private.push_outbox where dedupe_key like 'patch-vote-reminder:%'), 'no reminder on the day it opens';

  -- Two days on, Fred votes; everyone else on it still hasn't, the Secretary included.
  update votes set opened_at = now() - interval '2 days' where id = v;
  perform set_config('request.jwt.claim.sub', pg_temp.u(3)::text, true);
  perform public.cast_ballot(v, 'yes');
  perform set_config('request.jwt.claim.sub', '', true);
  perform private.patch_vote_reminders();
  assert (select array_agg(member_id order by member_id) from private.push_outbox where dedupe_key like 'patch-vote-reminder:' || v || ':%')
    = array[pg_temp.u(1), pg_temp.u(2), pg_temp.rc()], 'a reminder for each elector who hasn''t voted';
  select * into r from private.push_outbox where dedupe_key like 'patch-vote-reminder:' || v || ':%' and member_id = pg_temp.u(1);
  assert r.title = 'Still waiting on your vote', 'reminder title: ' || r.title;
  assert r.body like 'Sparky’s patch vote can’t go forward without your vote. Closes %', 'reminder body: ' || r.body;
  assert r.data = jsonb_build_object('kind', 'vote', 'voteId', v), 'the reminder opens the vote';

  -- The FNG never learns their vote is on: no push, and the club's business shows them no vote about them.
  assert not exists (select 1 from private.push_outbox where member_id = pg_temp.u(4)), 'the FNG is sent nothing';
  assert not exists (
    select 1 from jsonb_array_elements(pg_temp.value_as(pg_temp.u(4), 'public.club_business()')::jsonb -> 'votes') x
    where x ->> 'subject_member_id' = pg_temp.u(4)::text), 'the FNG can''t see their own patch vote';
  assert exists (
    select 1 from jsonb_array_elements(pg_temp.value_as(pg_temp.u(3), 'public.club_business()')::jsonb -> 'votes') x
    where x ->> 'id' = v::text), 'an elector can';

  -- Run again the same day: nothing new.
  perform private.patch_vote_reminders();
  assert (select count(*) from private.push_outbox where dedupe_key like 'patch-vote-reminder:%') = 3, 'one reminder a day';

  -- The last day says so.
  delete from private.push_outbox where dedupe_key like 'patch-vote-reminder:%';
  update votes set closes_at = now() + interval '5 hours' where id = v;
  perform private.patch_vote_reminders();
  select * into r from private.push_outbox where dedupe_key like 'patch-vote-reminder:' || v || ':%' and member_id = pg_temp.u(1);
  assert r.title = 'Last day to vote', 'last-day title: ' || r.title;

  -- An FNG who is no longer one (resigned, say): no more reminders.
  delete from private.push_outbox where dedupe_key like 'patch-vote-reminder:%';
  begin
    update members set status = 'supporter' where id = pg_temp.u(4);
    perform private.patch_vote_reminders();
    assert not exists (select 1 from private.push_outbox where dedupe_key like 'patch-vote-reminder:%'), 'not once the FNG has gone';
    raise exception 'undo';
  exception when raise_exception then null;
  end;

  -- A member who has left the club, a closed vote or one past its time gets nothing.
  delete from private.push_outbox where dedupe_key like 'patch-vote-reminder:%';
  update members set approval = 'suspended' where id = pg_temp.rc();
  perform private.patch_vote_reminders();
  assert not exists (select 1 from private.push_outbox where member_id = pg_temp.rc() and dedupe_key like 'patch-vote-reminder:%'),
    'not someone no longer approved';
  delete from private.push_outbox where dedupe_key like 'patch-vote-reminder:%';
  update votes set closes_at = now() - interval '1 minute' where id = v;
  perform private.patch_vote_reminders();
  assert not exists (select 1 from private.push_outbox where dedupe_key like 'patch-vote-reminder:%'), 'not once its time is up';
  update votes set closes_at = now() + interval '1 day', closed_at = now() where id = v;
  perform private.patch_vote_reminders();
  assert not exists (select 1 from private.push_outbox where dedupe_key like 'patch-vote-reminder:%'), 'not once it''s closed';

  -- Only the database runs the reminders.
  assert not has_function_privilege('authenticated', 'private.patch_vote_reminders()', 'execute'), 'members can''t run the reminders';
end $$;

\echo 'Patch vote alerts: the electors hear it opened, those yet to vote get a daily reminder, the last day says so'
