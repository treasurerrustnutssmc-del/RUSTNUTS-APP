-- Synthetic fixtures only; every change rolls back.
\set ON_ERROR_STOP 1
begin;

insert into auth.users (id, email, email_confirmed_at)
select ('00000000-0000-0000-0000-00000000c60' || n)::uuid, 'saved-' || n || '@example.com', now()
from generate_series(1, 6) n;
insert into public.members (id, chapter_id, full_name, status, approval)
select ('00000000-0000-0000-0000-00000000c60' || n)::uuid,
  (select id from public.chapters where slug = 'north'), 'Saved fixture ' || n,
  case when n = 3 then 'family' when n = 6 then 'introduced' else 'full' end::public.member_status,
  case when n = 4 then 'pending' else 'approved' end::public.approval_state
from generate_series(1, 6) n;
insert into public.positions (member_id, chapter_id, role, started_on)
select '00000000-0000-0000-0000-00000000c605', id, 'secretary', '2024-07-01' from public.chapters where slug = 'north';
insert into public.routes (id, name, gpx) values ('00000000-0000-0000-0000-00000000c610', 'Saved route', '<gpx/>');
insert into public.conversations (id, kind, name) values ('00000000-0000-0000-0000-00000000c620', 'group', 'Private plans');
insert into public.conversation_members (conversation_id, member_id) values ('00000000-0000-0000-0000-00000000c620', '00000000-0000-0000-0000-00000000c605');
insert into public.conversations (id, kind, name, parent_id) values
  ('00000000-0000-0000-0000-00000000c621', 'topic', 'Working notes', '00000000-0000-0000-0000-00000000c620');
insert into public.messages (id, conversation_id, author_id, body)
select ('00000000-0000-0000-0000-00000000c63' || n)::uuid,
  case when n = 1 then (select id from public.conversations where kind = 'club')
       when n = 2 then (select id from public.conversations where kind = 'family')
       when n = 3 then (select id from public.conversations where kind = 'board' and chapter_id = (select id from public.chapters where slug = 'north'))
       else '00000000-0000-0000-0000-00000000c621'::uuid end,
  '00000000-0000-0000-0000-00000000c602', 'Current words ' || n
from generate_series(1, 4) n;

create function pg_temp.bookmark_try(who uuid, stmt text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  if who is null then set local role anon; else set local role authenticated; end if;
  begin execute stmt;
  exception when others then
    reset role; perform set_config('request.jwt.claim.sub', '', true); return sqlerrm;
  end;
  reset role; perform set_config('request.jwt.claim.sub', '', true); return null;
end $$;
create function pg_temp.bookmark_list(who uuid) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub', who::text, true); set local role authenticated;
  result := public.member_bookmarks();
  reset role; perform set_config('request.jwt.claim.sub', '', true); return result;
end $$;
create function pg_temp.bookmark_resolve(who uuid, kind text, target uuid) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub', who::text, true); set local role authenticated;
  result := public.member_bookmark_target(kind, target);
  reset role; perform set_config('request.jwt.claim.sub', '', true); return result;
end $$;

do $$
declare
  rider uuid := '00000000-0000-0000-0000-00000000c601';
  other uuid := '00000000-0000-0000-0000-00000000c602';
  family uuid := '00000000-0000-0000-0000-00000000c603';
  pending uuid := '00000000-0000-0000-0000-00000000c604';
  secretary uuid := '00000000-0000-0000-0000-00000000c605';
  introduced uuid := '00000000-0000-0000-0000-00000000c606';
  route_id uuid := '00000000-0000-0000-0000-00000000c610';
  club_message uuid := '00000000-0000-0000-0000-00000000c631';
  board_message uuid := '00000000-0000-0000-0000-00000000c633';
  topic_message uuid := '00000000-0000-0000-0000-00000000c634';
  save_route text := 'select public.set_member_bookmark(''route'', ''00000000-0000-0000-0000-00000000c610'', true)';
  save_club text := 'select public.set_member_bookmark(''message'', ''00000000-0000-0000-0000-00000000c631'', true)';
  remove_route text := 'select public.set_member_bookmark(''route'', ''00000000-0000-0000-0000-00000000c610'', false)';
  original_time timestamptz;
  shown jsonb;
  pushes bigint;
begin
  assert not has_function_privilege('anon', 'public.member_bookmarks()', 'execute'), 'anonymous list refused';
  assert not has_function_privilege('anon', 'public.set_member_bookmark(text,uuid,boolean)', 'execute'), 'anonymous writes refused';
  assert not has_function_privilege('authenticated', 'private.bookmark_target(text,uuid)', 'execute'), 'private resolver not directly callable';
  assert pg_temp.bookmark_try(rider, 'select * from public.member_saved_items') is not null, 'table not exposed directly';
  assert pg_temp.bookmark_try(rider, 'insert into public.member_saved_items(member_id,kind,target_id) values (auth.uid(), ''route'', gen_random_uuid())') is not null, 'writes must validate source';
  assert pg_temp.bookmark_try(pending, save_route) = 'Only approved members can do that.', 'pending cannot save';
  assert pg_temp.bookmark_list(pending) = '[]', 'pending gets no preview';
  assert pg_temp.bookmark_try(family, save_route) = 'That item is unavailable.', 'Family cannot save member route';
  assert pg_temp.bookmark_try(family, save_club) = 'That item is unavailable.', 'Family cannot save club chat';
  assert pg_temp.bookmark_try(family, 'select public.set_member_bookmark(''message'', ''00000000-0000-0000-0000-00000000c632'', true)') is null, 'Family can save Family message';
  assert pg_temp.bookmark_try(introduced, save_club) is null, 'introduced can save club message';
  assert pg_temp.bookmark_try(introduced, format('select public.set_member_bookmark(''message'', %L, true)', topic_message)) = 'That item is unavailable.', 'introduced cannot use group topic';
  assert pg_temp.bookmark_try(rider, format('select public.set_member_bookmark(''message'', %L, true)', board_message)) = 'That item is unavailable.', 'ordinary member cannot save board message';
  assert pg_temp.bookmark_resolve(rider, 'message', club_message) is null, 'resolve needs own reference';
  select count(*) into pushes from private.push_outbox;
  assert pg_temp.bookmark_try(rider, save_route) is null;
  select saved_at into original_time from public.member_saved_items where member_id = rider and target_id = route_id;
  assert pg_temp.bookmark_try(rider, save_route) is null, 'repeated save succeeds';
  assert (select count(*) = 1 and min(saved_at) = original_time from public.member_saved_items where member_id = rider and target_id = route_id), 'no duplication or timestamp change';
  assert pg_temp.bookmark_try(rider, save_club) is null;
  assert (select count(*) = pushes from private.push_outbox), 'private saves send no alerts';
  assert jsonb_array_length(pg_temp.bookmark_list(rider)) = 2;
  assert pg_temp.bookmark_list(other) = '[]', 'another member sees none';
  assert pg_temp.bookmark_try(other, remove_route) is null;
  assert jsonb_array_length(pg_temp.bookmark_list(rider)) = 2, 'other member removal changes none';
  update public.routes set name = 'Updated route', archived_at = now() where id = route_id;
  shown := pg_temp.bookmark_resolve(rider, 'route', route_id);
  assert shown->>'title' = 'Updated route' and (shown->>'archived')::boolean, 'archived route remains readable with current title';
  update public.messages set body = 'Edited words' where id = club_message;
  assert pg_temp.bookmark_resolve(rider, 'message', club_message)->>'excerpt' = 'Edited words', 'current content replaces old preview';
  insert into public.member_blocks (blocker_id, blocked_id) values (rider, other);
  assert pg_temp.bookmark_resolve(rider, 'message', club_message) is null, 'viewer block hides message';
  assert pg_temp.bookmark_try(rider, save_club) = 'That item is unavailable.';
  delete from public.member_blocks where blocker_id = rider and blocked_id = other;
  insert into public.message_reports (message_id, reporter_id, reason) values (club_message, rider, 'Fixture');
  assert pg_temp.bookmark_resolve(rider, 'message', club_message) is null, 'own unresolved report hides message';
  update public.message_reports set resolved_at = now() where reporter_id = rider;
  assert pg_temp.bookmark_resolve(rider, 'message', club_message) is not null;
  update public.messages set removed_at = now() where id = club_message;
  assert pg_temp.bookmark_resolve(rider, 'message', club_message) is null, 'removed message has no preview';
  assert exists (select 1 from jsonb_array_elements(pg_temp.bookmark_list(rider)) r where r->>'target_id' = club_message::text and r->'target' = 'null'), 'unavailable reference remains removable';
  assert pg_temp.bookmark_try(secretary, format('select public.set_member_bookmark(''message'', %L, true)', board_message)) is null;
  assert pg_temp.bookmark_try(secretary, format('select public.set_member_bookmark(''message'', %L, true)', topic_message)) is null;
  update public.positions set ended_on = current_date where member_id = secretary;
  assert pg_temp.bookmark_resolve(secretary, 'message', board_message) is null, 'revoked board role removes preview';
  delete from public.conversation_members where member_id = secretary;
  assert pg_temp.bookmark_resolve(secretary, 'message', topic_message) is null, 'topic follows parent group removal';
  delete from public.routes where id = route_id;
  assert pg_temp.bookmark_resolve(rider, 'route', route_id) is null, 'deleted route has no stale name';
  assert pg_temp.bookmark_try(rider, remove_route) is null;
  assert pg_temp.bookmark_try(rider, remove_route) is null, 'repeat removal succeeds';
  update public.members set approval = 'pending' where id = secretary;
  assert pg_temp.bookmark_list(secretary) = '[]';
  assert pg_temp.bookmark_try(secretary, format('select public.set_member_bookmark(''message'', %L, false)', board_message)) is null, 'revoked member can remove own reference';
  assert pg_temp.bookmark_try(rider, 'select public.set_member_bookmark(''unknown'', gen_random_uuid(), true)') = 'Choose a route or message to save.';
  assert pg_temp.bookmark_try(rider, 'select public.set_member_bookmark(''route'', null, true)') = 'Choose an item to save.';
end $$;
rollback;
\echo 'Private Saved ownership, access, unavailable items and idempotency passed'
