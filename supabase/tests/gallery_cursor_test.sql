-- Synthetic fixtures only. Rolls back and can follow gallery_test.sql in the same test database.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email, email_confirmed_at)
select ('00000000-0000-0000-0000-00000000d10' || n)::uuid, 'gallery-cursor-' || n || '@example.com', now()
from generate_series(1, 4) n;
insert into public.members (id, chapter_id, full_name, status, approval)
select ('00000000-0000-0000-0000-00000000d10' || n)::uuid, (select id from public.chapters where slug = 'west'),
  'Gallery cursor fixture ' || n, case when n = 4 then 'family' else 'full' end::public.member_status,
  case when n = 3 then 'pending' else 'approved' end::public.approval_state
from generate_series(1, 4) n;

create function pg_temp.cursor_page(who uuid, before_cursor jsonb default null, page_limit int default 60)
returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub', who::text, true);
  set local role authenticated;
  result := public.club_photos_page((before_cursor->>'created_at')::timestamptz,
    (before_cursor->>'id')::uuid, (before_cursor->>'gallery')::boolean, page_limit);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return result;
end $$;

-- A page ending halfway through a batch whose rows share the transaction timestamp.
insert into public.gallery_items (id, uploaded_by, kind, path, created_at)
select md5('cursor-new:' || n)::uuid, '00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/new-' || n || '.jpg', '2099-01-01'
from generate_series(1, 55) n;
insert into public.gallery_items (id, uploaded_by, kind, path, created_at)
select md5('cursor-batch:' || n)::uuid, '00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/batch-' || n || '.jpg', '2098-01-01'
from generate_series(1, 10) n;

do $$
declare
  reader uuid := '00000000-0000-0000-0000-00000000d101';
  first_page jsonb;
  second_page jsonb;
  edge jsonb;
begin
  assert not has_function_privilege('anon', 'public.club_photos_page(timestamptz,uuid,boolean,int)', 'execute'), 'anonymous API access remains refused';
  first_page := pg_temp.cursor_page(reader);
  assert jsonb_array_length(first_page) = 60, 'first page has 60 photos';
  edge := first_page->-1->'cursor';
  assert edge->>'created_at' is not null and edge->>'id' is not null and (edge->>'gallery')::boolean, 'complete exact boundary supplied';
  second_page := pg_temp.cursor_page(reader, edge);
  assert (select count(*) = 5 from jsonb_array_elements(second_page) x where x->>'path' like 'cursor/batch-%'), 'all five remaining batch items appear';
  assert (select count(distinct x->>'id') = 65 from jsonb_array_elements(first_page || second_page) x where x->>'path' like 'cursor/%'), 'all 65 reached without duplicates';
  assert pg_temp.cursor_page('00000000-0000-0000-0000-00000000d103') = '[]'::jsonb, 'pending member sees no feed';
  assert pg_temp.cursor_page('00000000-0000-0000-0000-00000000d104') = '[]'::jsonb, 'Family gains no gallery access';
  assert pg_temp.cursor_page(reader, '{"created_at":"0001-01-01T00:00:00Z","id":"00000000-0000-0000-0000-000000000000","gallery":false}') = '[]'::jsonb, 'empty end page';
  assert jsonb_array_length(pg_temp.cursor_page(reader, null, 0)) = 1, 'lower limit clamps to one whole group';
  assert jsonb_array_length(pg_temp.cursor_page(reader, null, null)) = 60, 'null limit keeps default';
  begin
    perform pg_temp.cursor_page(reader, jsonb_build_object('created_at', '2098-01-01'));
    raise exception 'partial cursor was accepted';
  exception when others then
    assert sqlerrm = 'The photo page cursor is incomplete. Refresh photos and try again.', 'partial cursor fails clearly';
  end;
  -- No row lookup is needed for the boundary; taking it down cannot change the next page.
  update public.gallery_items set removed_at = now() where id = (edge->>'id')::uuid;
  insert into public.gallery_items (uploaded_by, kind, path, created_at)
  values ('00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/new-after-page.jpg', '2100-01-01');
  assert pg_temp.cursor_page(reader, edge) = second_page, 'removal and newer insert do not alter older page';
  -- Preserve the old RPC and its old JSON shape for installed clients.
  perform set_config('request.jwt.claim.sub', reader::text, true);
  set local role authenticated;
  first_page := public.club_photos(null, 1);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  assert jsonb_array_length(first_page) = 1 and not (first_page->0 ? 'cursor'), 'legacy RPC stays compatible';
end $$;

-- Independent source tables can legitimately reuse a UUID. Whole chat messages still travel together.
insert into public.messages (id, conversation_id, author_id, created_at)
select '00000000-0000-0000-0000-00000000d300', id, '00000000-0000-0000-0000-00000000d102', '2200-01-01'
from public.conversations where kind = 'club';
insert into public.message_media (id, message_id, conversation_id, kind, path, position)
select case when n = 0 then '00000000-0000-0000-0000-00000000d300'::uuid else md5('cursor-media:' || n)::uuid end,
  m.id, m.conversation_id, 'photo', 'cursor/chat-' || n || '.jpg', n
from public.messages m cross join generate_series(0, 2) n where m.id = '00000000-0000-0000-0000-00000000d300';
insert into public.gallery_items (id, uploaded_by, kind, path, created_at)
values ('00000000-0000-0000-0000-00000000d300', '00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/same-id-gallery.jpg', '2200-01-01');

do $$
declare
  reader uuid := '00000000-0000-0000-0000-00000000d101';
  first_page jsonb := pg_temp.cursor_page(reader, null, 1);
  second_page jsonb;
  third_page jsonb;
begin
  assert first_page->0->>'path' = 'cursor/same-id-gallery.jpg', 'gallery wins exact source tie';
  second_page := pg_temp.cursor_page(reader, first_page->-1->'cursor', 1);
  assert jsonb_array_length(second_page) = 3, 'chat group not split by a one-item limit';
  assert (select array_agg((x->>'position')::int order by ord) = array[0,1,2] from jsonb_array_elements(second_page) with ordinality e(x, ord)), 'media stays in position order';
  assert (select bool_and(x->'cursor' = second_page->0->'cursor') from jsonb_array_elements(second_page) x), 'whole message uses one group cursor';
  assert first_page->0->>'id' = second_page->0->>'id', 'item UUID collision is preserved across sources';
  third_page := pg_temp.cursor_page(reader, second_page->-1->'cursor', 1);
  assert third_page->0->>'path' = 'cursor/new-after-page.jpg', 'following page moves past both same-UUID sources';
end $$;

-- Microsecond boundaries must survive the round trip without JavaScript millisecond conversion.
insert into public.gallery_items (id, uploaded_by, kind, path, created_at)
select md5('cursor-micro:' || n)::uuid, '00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/micro-' || n || '.jpg',
  '2300-01-01T00:00:00.123450Z'::timestamptz + n * interval '1 microsecond'
from generate_series(1, 3) n;
do $$
declare
  page jsonb;
  edge jsonb;
  n int;
begin
  for n in reverse 3..1 loop
    page := pg_temp.cursor_page('00000000-0000-0000-0000-00000000d101', edge, 1);
    assert page->0->>'path' = 'cursor/micro-' || n || '.jpg', 'microsecond cursor retains every group';
    edge := page->-1->'cursor';
  end loop;
end $$;

insert into public.gallery_items (id, uploaded_by, kind, path, created_at)
select md5('cursor-cap:' || n)::uuid, '00000000-0000-0000-0000-00000000d102', 'photo', 'cursor/cap-' || n || '.jpg', '2400-01-01'
from generate_series(1, 210) n;
do $$
declare page jsonb := pg_temp.cursor_page('00000000-0000-0000-0000-00000000d101', null, 1000);
begin
  assert jsonb_array_length(page) = 200, 'upper item limit remains bounded';
  assert (select count(*) = 10 from jsonb_array_elements(pg_temp.cursor_page('00000000-0000-0000-0000-00000000d101', page->-1->'cursor', 1000)) x
    where x->>'path' like 'cursor/cap-%'), 'large timestamp batch continues after the limit';
end $$;

-- The new cursor changes no visibility: private, unread, non-photo, removed and blocked items stay hidden.
insert into public.conversations (id, kind, direct_key)
values ('00000000-0000-0000-0000-00000000d400', 'direct', 'gallery-cursor-direct');
insert into public.conversation_members (conversation_id, member_id)
values ('00000000-0000-0000-0000-00000000d400', '00000000-0000-0000-0000-00000000d101'),
  ('00000000-0000-0000-0000-00000000d400', '00000000-0000-0000-0000-00000000d102');
insert into public.messages (id, conversation_id, author_id, created_at, removed_at)
select md5('cursor-hidden:' || k)::uuid,
  case when k = 'direct' then '00000000-0000-0000-0000-00000000d400'::uuid
    when k = 'north' then (select c.id from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter' and ch.slug = 'north')
    else (select id from public.conversations where kind = 'club') end,
  '00000000-0000-0000-0000-00000000d101', '2500-01-01', case when k = 'removed' then now() end
from unnest(array['direct','north','removed','gif','voice']) k;
insert into public.message_media (message_id, conversation_id, kind, path, duration_ms)
select m.id, m.conversation_id, case when k in ('gif','voice') then k else 'photo' end::public.chat_media_kind,
  'cursor-hidden/' || k, case when k = 'voice' then 5000 end
from unnest(array['direct','north','removed','gif','voice']) k
join public.messages m on m.id = md5('cursor-hidden:' || k)::uuid;
insert into public.gallery_items (uploaded_by, kind, path, created_at, removed_at)
values ('00000000-0000-0000-0000-00000000d101', 'photo', 'cursor-hidden/removed-gallery', '2500-01-01', now());
do $$
declare page jsonb := pg_temp.cursor_page('00000000-0000-0000-0000-00000000d101');
begin
  assert not exists(select 1 from jsonb_array_elements(page) x where x->>'path' like 'cursor-hidden/%'), 'existing visibility and media-kind exclusions remain';
end $$;
insert into public.member_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-00000000d101', '00000000-0000-0000-0000-00000000d102');
do $$
declare page jsonb := pg_temp.cursor_page('00000000-0000-0000-0000-00000000d101');
begin
  assert not exists(select 1 from jsonb_array_elements(page) x where x->>'path' like 'cursor/%'), 'blocked chat and gallery photos remain hidden';
end $$;
rollback;
\echo 'Gallery cursor: timestamp ties, whole messages, source collisions, precision, visibility and legacy API passed'
