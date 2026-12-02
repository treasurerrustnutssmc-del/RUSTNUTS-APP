-- Checks asking for an agenda item: ask_agenda_item's refusals and limit, who sees which requests,
-- answering (add to the end of the agenda, or decline), taking one back, the pushes written and the
-- account-deletion clean-up, in the same words and order as src/domain/agendaRequests.ts.
-- Run with: npm run test:db

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000ab1', 'sec@example.com', now()),   -- West Secretary
  ('00000000-0000-0000-0000-000000000ab2', 'pres@example.com', now()),  -- West President
  ('00000000-0000-0000-0000-000000000ab3', 'chair@example.com', now()), -- NEC Chairman (North)
  ('00000000-0000-0000-0000-000000000ab4', 'nell@example.com', now()),  -- West Full, no seat
  ('00000000-0000-0000-0000-000000000ab5', 'paul@example.com', now()),  -- pending
  ('00000000-0000-0000-0000-000000000ab6', 'fam@example.com', now()),   -- Family
  ('00000000-0000-0000-0000-000000000ab7', 'nora@example.com', now()),  -- North Full, no seat
  ('00000000-0000-0000-0000-000000000ab8', 'nsec@example.com', now());  -- NEC Secretary

insert into members (id, chapter_id, full_name, road_name, status, approval)
select v.id::uuid, c.id, v.name, v.road, v.status::member_status, v.approval::approval_state
from (values
  ('00000000-0000-0000-0000-000000000ab1', 'west', 'Sam Secretary', 'Scribe', 'full', 'approved'),
  ('00000000-0000-0000-0000-000000000ab2', 'west', 'Roger Pres', 'Rockhard', 'full', 'approved'),
  ('00000000-0000-0000-0000-000000000ab3', 'north', 'Charlie Chair', null, 'full', 'approved'),
  ('00000000-0000-0000-0000-000000000ab4', 'west', 'Nell Member', null, 'full', 'approved'),
  ('00000000-0000-0000-0000-000000000ab5', 'west', 'Paul Pending', null, 'full', 'pending'),
  ('00000000-0000-0000-0000-000000000ab6', 'west', 'Fran Family', null, 'family', 'approved'),
  ('00000000-0000-0000-0000-000000000ab7', 'north', 'Nora North', 'Nitro', 'full', 'approved'),
  ('00000000-0000-0000-0000-000000000ab8', 'north', 'Nick NecSec', null, 'full', 'approved')
) as v(id, slug, name, road, status, approval)
join chapters c on c.slug = v.slug;

insert into positions (member_id, chapter_id, role, started_on)
select v.id::uuid, (select id from chapters where slug = v.slug), v.role::position_role, '2024-07-01'
from (values
  ('00000000-0000-0000-0000-000000000ab1', 'west', 'secretary'),
  ('00000000-0000-0000-0000-000000000ab2', 'west', 'president'),
  ('00000000-0000-0000-0000-000000000ab3', null, 'nec_chair'),
  ('00000000-0000-0000-0000-000000000ab8', null, 'nec_secretary')
) as v(id, slug, role);

-- West's general meeting next week, its board meeting, the club AGM, a cancelled one and one held.
insert into meetings (id, chapter_id, kind, title, starts_at, agenda, created_by, cancelled_at)
select v.id::uuid, (select id from chapters where slug = v.slug), v.kind::meeting_kind, v.title, now() + v.offs::interval,
  v.agenda::jsonb, '00000000-0000-0000-0000-000000000ab1', case when v.cancelled then now() end
from (values
  ('00000000-0000-0000-0000-00000000a001', 'west', 'general', 'December general meeting', '7 days', '[{"title":"Toy Run","notes":null}]', false),
  ('00000000-0000-0000-0000-00000000a002', 'west', 'board', 'December board meeting', '7 days', '[]', false),
  ('00000000-0000-0000-0000-00000000a003', null, 'agm', 'Club AGM', '30 days', '[]', false),
  ('00000000-0000-0000-0000-00000000a004', 'west', 'general', 'Called off', '7 days', '[]', true),
  ('00000000-0000-0000-0000-00000000a005', 'west', 'general', 'November general meeting', '-7 days', '[]', false)
) as v(id, slug, kind, title, offs, agenda, cancelled);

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

-- The titles a signed-in user gets back from list_agenda_requests(), in order.
create function pg_temp.list_as(who uuid) returns text language plpgsql as $$
declare out text;
begin
  perform set_config('request.jwt.claim.sub', who::text, true);
  set local role authenticated;
  select coalesce(string_agg(title, ','), '') into out from (select title from public.list_agenda_requests()) l;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return out;
end $$;

create function pg_temp.count_as(who uuid) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', who::text, true);
  set local role authenticated;
  select count(*) into n from public.agenda_requests;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return n;
end $$;

create function pg_temp.ask_sql(meeting text, title text, details text) returns text language sql as $$
  select format('select public.ask_agenda_item(%L, %L, %L)', meeting, title, details);
$$;
create function pg_temp.answer_sql(id uuid, add boolean, note text) returns text language sql as $$
  select format('select public.answer_agenda_item(%L, %L, %L)', id, add, note);
$$;

\o
\echo 'Agenda requests: a member asks, with the checks in the app''s order and three waiting at most'
\o /dev/null
do $$
declare
  nell constant uuid := '00000000-0000-0000-0000-000000000ab4';
  paul constant uuid := '00000000-0000-0000-0000-000000000ab5';
  fam constant uuid := '00000000-0000-0000-0000-000000000ab6';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
  sec constant uuid := '00000000-0000-0000-0000-000000000ab1';
  gen constant text := '00000000-0000-0000-0000-00000000a001';
  r agenda_requests%rowtype;
begin
  assert pg_temp.try_as(null, pg_temp.ask_sql(gen, 'Banner', '')) like 'permission denied%', 'anon can''t ask';
  assert pg_temp.try_as(paul, pg_temp.ask_sql(gen, 'Banner', '')) = 'Only approved members can do that.', 'pending';
  assert pg_temp.try_as(fam, pg_temp.ask_sql(gen, 'Banner', '')) = 'Family members can’t add to the agenda.', 'family';
  assert pg_temp.try_as(nell, pg_temp.ask_sql('00000000-0000-0000-0000-00000000ffff', 'Banner', '')) = 'No such meeting.', 'no meeting';
  assert pg_temp.try_as(nell, pg_temp.ask_sql('00000000-0000-0000-0000-00000000a002', 'Banner', '')) = 'No such meeting.', 'a board meeting is the board''s';
  assert pg_temp.try_as(sec, pg_temp.ask_sql('00000000-0000-0000-0000-00000000a002', 'Banner', '')) is null, 'the board may (the screen offers Edit meeting instead)';
  delete from agenda_requests; delete from private.push_outbox;
  assert pg_temp.try_as(nell, pg_temp.ask_sql('00000000-0000-0000-0000-00000000a004', 'Banner', '')) = 'That meeting was cancelled.', 'cancelled';
  assert pg_temp.try_as(nell, pg_temp.ask_sql('00000000-0000-0000-0000-00000000a005', 'Banner', '')) = 'That meeting has started. Ask for it at the next one.', 'held';
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, '   ', '')) = 'Say what you’d like discussed.', 'empty';
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, repeat('x', 81), '')) = 'Keep the item to 80 characters.', 'long title';
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, 'Banner', repeat('x', 501))) = 'Keep the details to 500 characters.', 'long details';
  assert pg_temp.try_as(nell, 'insert into agenda_requests (meeting_id, member_id, title) values (''' || gen || ''', auth.uid(), ''x'')') like 'permission denied%', 'no direct insert';

  -- Stored trimmed, empty details as null; West's Secretary hears, not the President.
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, '  New club banner  ', '   ')) is null, 'a good one';
  select * into r from agenda_requests;
  assert r.member_id = nell and r.title = 'New club banner' and r.details is null and r.status = 'waiting', 'kept clean';
  assert (select count(*) from private.push_outbox where dedupe_key = 'agenda-asked:' || r.id) = 1, 'one hears';
  assert (select member_id from private.push_outbox where dedupe_key = 'agenda-asked:' || r.id) = sec, 'the Secretary';
  assert (select body from private.push_outbox where dedupe_key = 'agenda-asked:' || r.id)
    = 'Nell asked for “New club banner” at December general meeting.', 'with who, what and which meeting';
  assert (select data from private.push_outbox where dedupe_key = 'agenda-asked:' || r.id)
    = jsonb_build_object('kind', 'agenda', 'meetingId', gen::uuid), 'tap opens the meeting';

  -- North's members may ask at West's members' meeting too.
  assert pg_temp.try_as(nora, pg_temp.ask_sql(gen, 'Joint ride', 'Both chapters to the Toy Run')) is null, 'North asks';

  -- Three waiting each, per meeting.
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, 'Two', '')) is null, 'second';
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, 'Three', '')) is null, 'third';
  assert pg_temp.try_as(nell, pg_temp.ask_sql(gen, 'Four', '')) = 'You’ve three waiting for this meeting. Give the board a chance to answer them.', 'fourth refused';
  assert pg_temp.try_as(nell, pg_temp.ask_sql('00000000-0000-0000-0000-00000000a003', 'Club item', '')) is null, 'another meeting has its own three';
end $$;

\o
\echo 'Agenda requests: your own, or every one on a meeting you run'
\o /dev/null
do $$
declare
  nell constant uuid := '00000000-0000-0000-0000-000000000ab4';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
  sec constant uuid := '00000000-0000-0000-0000-000000000ab1';
  chair constant uuid := '00000000-0000-0000-0000-000000000ab3';
  nsec constant uuid := '00000000-0000-0000-0000-000000000ab8';
begin
  assert pg_temp.list_as(nell) = 'New club banner,Two,Three,Club item', 'her own, oldest first';
  assert pg_temp.list_as(nora) = 'Joint ride', 'his own';
  assert pg_temp.list_as(sec) = 'New club banner,Joint ride,Two,Three', 'West''s board: West''s meeting';
  assert pg_temp.list_as(chair) = 'Club item', 'the NEC: the club''s meeting';
  assert pg_temp.count_as(nell) = 4 and pg_temp.count_as(sec) = 4 and pg_temp.count_as(chair) = 1, 'the table reads the same';
  assert (select member_id from private.push_outbox where dedupe_key like 'agenda-asked:%'
          and dedupe_key = 'agenda-asked:' || (select id from agenda_requests where title = 'Club item')) = nsec,
    'a club meeting: the NEC Secretary hears';
end $$;

\o
\echo 'Agenda requests: whoever runs the meeting adds or declines; the member hears'
\o /dev/null
do $$
declare
  nell constant uuid := '00000000-0000-0000-0000-000000000ab4';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
  sec constant uuid := '00000000-0000-0000-0000-000000000ab1';
  pres constant uuid := '00000000-0000-0000-0000-000000000ab2';
  chair constant uuid := '00000000-0000-0000-0000-000000000ab3';
  gen constant uuid := '00000000-0000-0000-0000-00000000a001';
  banner uuid := (select id from agenda_requests where title = 'New club banner');
  joint uuid := (select id from agenda_requests where title = 'Joint ride');
  two uuid := (select id from agenda_requests where title = 'Two');
  club uuid := (select id from agenda_requests where title = 'Club item');
begin
  assert pg_temp.try_as(nell, pg_temp.answer_sql(banner, true, '')) = 'Only that chapter’s board can do that.', 'a member can''t';
  assert pg_temp.try_as(chair, pg_temp.answer_sql(banner, true, '')) = 'Only that chapter’s board can do that.', 'nor the NEC on a chapter''s';
  assert pg_temp.try_as(sec, pg_temp.answer_sql(club, true, '')) = 'Only the NEC can do that.', 'a chapter board on the club''s';
  assert pg_temp.try_as(sec, pg_temp.answer_sql('00000000-0000-0000-0000-00000000ffff', true, '')) = 'No such request.', 'none';
  assert pg_temp.try_as(sec, pg_temp.answer_sql(two, false, repeat('x', 301))) = 'Keep the reason to 300 characters.', 'long reason';

  -- Added: to the end of the agenda, as "Raised by" and the details.
  assert pg_temp.try_as(sec, pg_temp.answer_sql(banner, true, 'ignored on an add')) is null, 'Secretary adds';
  assert pg_temp.try_as(pres, pg_temp.answer_sql(joint, true, '')) is null, 'the President too';
  assert (select agenda from meetings where id = gen) = '[{"title":"Toy Run","notes":null},
    {"title":"New club banner","notes":"Raised by Nell."},
    {"title":"Joint ride","notes":"Raised by Nitro. Both chapters to the Toy Run"}]'::jsonb, 'on the end, in order';
  assert (select status from agenda_requests where id = banner) = 'added'
    and (select note from agenda_requests where id = banner) is null
    and (select answered_by from agenda_requests where id = banner) = sec, 'marked';
  assert (select title || ' / ' || body from private.push_outbox where dedupe_key = 'agenda-answered:' || banner and member_id = nell)
    = 'On the agenda / “New club banner” is on the agenda for December general meeting.', 'Nell hears';
  assert pg_temp.try_as(sec, pg_temp.answer_sql(banner, false, '')) = 'The board has already answered that one.', 'only once';

  -- Declined, with a reason.
  assert pg_temp.try_as(sec, pg_temp.answer_sql(two, false, '  Next month, the treasurer is away.  ')) is null, 'declined';
  assert (select status || ' / ' || note from agenda_requests where id = two) = 'declined / Next month, the treasurer is away.', 'with the reason';
  assert (select title || ' / ' || body from private.push_outbox where dedupe_key = 'agenda-answered:' || two and member_id = nell)
    = 'Not on the agenda this time / “Two” won’t be on the agenda for December general meeting. Next month, the treasurer is away.', 'Nell hears why';

  -- After it starts, it can only be declined; once it's cancelled, neither.
  update meetings set starts_at = now() - interval '1 minute' where id = gen;
  assert pg_temp.try_as(sec, pg_temp.answer_sql((select id from agenda_requests where title = 'Three'), true, ''))
    = 'The meeting has started, so it can’t go on the agenda now. Decline it instead.', 'too late to add';
  update meetings set starts_at = now() + interval '7 days', cancelled_at = now() where id = gen;
  assert pg_temp.try_as(sec, pg_temp.answer_sql((select id from agenda_requests where title = 'Three'), true, ''))
    = 'That meeting was cancelled.', 'cancelled: no adding';
  update meetings set cancelled_at = null where id = gen;

  assert pg_temp.try_as(chair, pg_temp.answer_sql(club, true, '')) is null, 'the NEC adds to the club''s';
end $$;

\o
\echo 'Agenda requests: a member takes back their own while it waits'
\o /dev/null
do $$
declare
  nell constant uuid := '00000000-0000-0000-0000-000000000ab4';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
  three uuid := (select id from agenda_requests where title = 'Three');
  banner uuid := (select id from agenda_requests where title = 'New club banner');
begin
  assert pg_temp.try_as(nora, format('select public.withdraw_agenda_item(%L)', three)) = 'No such request.', 'not his';
  assert pg_temp.try_as(nell, format('select public.withdraw_agenda_item(%L)', banner)) = 'The board has already answered that one.', 'answered';
  assert pg_temp.try_as(nell, format('select public.withdraw_agenda_item(%L)', three)) is null, 'hers, waiting';
  assert (select count(*) from agenda_requests where id = three) = 0, 'gone';
end $$;

\o
\echo 'Agenda requests: deleting the account takes their requests'
\o /dev/null
do $$
declare
  nell constant uuid := '00000000-0000-0000-0000-000000000ab4';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
begin
  perform private.forget_member(nell, 'nell@example.com');
  assert (select count(*) from agenda_requests where member_id = nell) = 0, 'hers are gone';
  assert (select count(*) from agenda_requests where member_id = nora) = 1, 'Nora''s stay';
end $$;

\o
\echo 'Agenda requests: the Secretary hears, or the rest of the board when the Secretary can''t'
\o /dev/null
do $$
declare
  sec constant uuid := '00000000-0000-0000-0000-000000000ab1';
  pres constant uuid := '00000000-0000-0000-0000-000000000ab2';
  nora constant uuid := '00000000-0000-0000-0000-000000000ab7';
  fam constant uuid := '00000000-0000-0000-0000-000000000ab6';
  gen constant text := '00000000-0000-0000-0000-00000000a001';
  r uuid;
begin
  insert into notification_prefs (member_id, approvals) values (sec, false);
  assert pg_temp.try_as(nora, pg_temp.ask_sql(gen, 'Quiet Secretary', '')) is null, 'asked';
  r := (select id from agenda_requests where title = 'Quiet Secretary');
  assert (select array_agg(member_id) from private.push_outbox where dedupe_key = 'agenda-asked:' || r) = array[pres], 'the President hears instead';
  -- A cancelled meeting's waiting requests can still be declined.
  update meetings set cancelled_at = now() where id = gen::uuid;
  assert pg_temp.try_as(pres, pg_temp.answer_sql(r, false, 'Meeting called off')) is null, 'declined after cancelling';
  update meetings set cancelled_at = null where id = gen::uuid;
  -- Family get the database's own words on taking one back.
  assert pg_temp.try_as(fam, format('select public.withdraw_agenda_item(%L)', r)) = 'Only approved members can do that.', 'family';
end $$;

\o
\echo 'Agenda requests: all checks passed'
