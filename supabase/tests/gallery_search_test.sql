-- Synthetic mirror of src/data/chat/gallerySearch.test.ts; never modifies real member data.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.gs_id(key text) returns uuid language sql immutable as $$ select md5('gallery-search:' || key)::uuid $$;
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.gs_id(key), 'gallery-search-' || key || '@example.com', now()
from unnest(array['reader','author','blocked','pending','family','private-author']) key;
insert into public.members (id, chapter_id, full_name, status, approval, posting_rules_accepted_on)
select pg_temp.gs_id(key), (select id from public.chapters where slug = 'west'), 'Synthetic ' || key,
  case when key = 'family' then 'family' else 'full' end::public.member_status,
  case when key = 'pending' then 'pending' else 'approved' end::public.approval_state, current_date
from unnest(array['reader','author','blocked','pending','family','private-author']) key;
insert into public.member_blocks values (pg_temp.gs_id('reader'), pg_temp.gs_id('blocked'), now());
insert into public.rides (id, title, starts_at, category, location, cancelled_at)
select pg_temp.gs_id(key), 'Coast ' || key, at::timestamptz, 'club', 'Lorne', case when cancelled then now() else null end
from (values ('old','2020-06-01',false), ('empty','2019-01-01',false), ('cancelled','2018-01-01',true),
  ('cancelled-empty','2017-01-01',true), ('future','2099-01-01',false)) v(key,at,cancelled);
update public.conversations set id=pg_temp.gs_id('old-chat') where kind='ride' and ride_id=pg_temp.gs_id('old');
insert into public.conversations (id, kind, direct_key, name) values
  (pg_temp.gs_id('private-chat'), 'direct', 'gallery-search-private', null),
  (pg_temp.gs_id('hidden-group'), 'group', null, 'Synthetic hidden group');
insert into public.conversation_members (conversation_id, member_id)
select pg_temp.gs_id('private-chat'), pg_temp.gs_id(key) from unnest(array['reader','private-author']) key;
insert into public.messages (id, conversation_id, author_id, body, created_at)
select pg_temp.gs_id(key), chat, pg_temp.gs_id(author), caption, '2023-12-31T13:00:00.000123Z'
from (values
  ('same', pg_temp.gs_id('old-chat'), 'author', 'Coffee 100%'),
  ('private', pg_temp.gs_id('private-chat'), 'private-author', 'private-only-secret'),
  ('group', pg_temp.gs_id('hidden-group'), 'private-author', 'group-only-secret'),
  ('board', (select id from public.conversations where kind = 'board' and chapter_id = (select id from public.chapters where slug = 'west')), 'private-author', 'board-only-secret')
) v(key,chat,author,caption);
insert into public.message_media (id,message_id,conversation_id,kind,path,position)
select pg_temp.gs_id(key), m.id,m.conversation_id,'photo','search/' || key || '.jpg',0
from unnest(array['same','private','group','board']) key join public.messages m on m.id=pg_temp.gs_id(key);
insert into public.message_media (id,message_id,conversation_id,kind,path,position)
values (pg_temp.gs_id('second'),pg_temp.gs_id('same'),pg_temp.gs_id('old-chat'),'video','search/second.mp4',1);
insert into public.gallery_items (id,uploaded_by,ride_id,kind,path,caption,created_at,removed_at)
select pg_temp.gs_id(key), case when author is null then null else pg_temp.gs_id(author) end,
  case when ride is null then null else pg_temp.gs_id(ride) end,'photo','search/' || key || '.jpg',caption,at::timestamptz,
  case when removed then now() else null end
from (values
  ('same','author','old','Coffee 100%','2023-12-31T13:00:00.000123Z',false),
  ('blocked','blocked','old','blocked-only-secret','2023-12-31T13:00:00.000123Z',false),
  ('removed','private-author','old','removed-only-secret','2023-12-31T13:00:00.000123Z',true),
  ('anonymous',null,null,'Club life','2023-01-01',false),
  ('cancelled-photo','author','cancelled','A keepsake','2018-01-01',false)
) v(key,author,ride,caption,at,removed);

create function pg_temp.gs_as(who text, stmt text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub',pg_temp.gs_id(who)::text,true);
  set local role authenticated;
  execute stmt into result;
  reset role;
  perform set_config('request.jwt.claim.sub','',true);
  return result;
end $$;
create function pg_temp.gs_page(query text default '', year int default null, ride text default null, author text default null,
  cursor jsonb default null, page_limit int default 60) returns jsonb language sql as $$
  select pg_temp.gs_as('reader',format('select public.club_photos_search(%L,%L,%L,%L,%L,%L,%L,%L)',
    query,year,case when ride is null then null else pg_temp.gs_id(ride) end,
    case when author is null then null else pg_temp.gs_id(author) end,
    cursor->>'created_at',cursor->>'id',cursor->>'gallery',page_limit));
$$;

do $$ declare page jsonb; second jsonb; options jsonb; word text; begin
  page := pg_temp.gs_page('coast coffee lorne',2024,'old','author');
  assert (page->>'total')::int=3 and jsonb_array_length(page->'items')=3, 'combined filters match all permitted media';
  assert page->'next_cursor'='null'::jsonb;
  assert (pg_temp.gs_page('%',2024)->>'total')::int=3, 'percent is literal';
  assert (pg_temp.gs_page('',2023,'old')->>'total')::int=0, 'posted year uses Melbourne, not UTC or ride year';
  foreach word in array array['private-only-secret','group-only-secret','board-only-secret','blocked-only-secret','removed-only-secret'] loop
    assert (pg_temp.gs_page(word)->>'total')::int=0, 'hidden keyword must not leak: ' || word;
  end loop;
  page := pg_temp.gs_page('coffee',null,null,null,null,1);
  assert (page->>'total')::int=3 and jsonb_array_length(page->'items')=1;
  assert (page->'items'->0->>'gallery')::boolean, 'gallery wins source tie';
  assert page->'next_cursor'->>'created_at'='2023-12-31T13:00:00.000123+00:00', 'microsecond boundary preserved';
  second := pg_temp.gs_page('coffee',null,null,null,page->'next_cursor',1);
  assert jsonb_array_length(second->'items')=2 and (second->>'total')::int=3, 'whole chat message follows exactly once';
  assert second->'next_cursor'='null'::jsonb;
  assert second->'items'->0->>'position'='0' and second->'items'->1->>'position'='1';
  update public.gallery_items set removed_at=now() where id=pg_temp.gs_id('same');
  assert pg_temp.gs_page('coffee',null,null,null,page->'next_cursor',1)->'items'=second->'items', 'cursor survives removed boundary';
  update public.gallery_items set removed_at=null where id=pg_temp.gs_id('same');
  options := pg_temp.gs_as('reader','select public.gallery_search_options()');
  assert options->'author_ids'=jsonb_build_array(pg_temp.gs_id('author')), 'options never reveal hidden or anonymous identities';
  assert options->'posted_years'='[2024,2023,2018]'::jsonb;
  assert (pg_temp.gs_page()->>'total')::int=5;
  assert pg_temp.gs_page('Club life')->'items'->0->'author_id'='null'::jsonb, 'anonymous item stays visible';
end $$;

do $$ declare first_page jsonb; next_page jsonb; who text; begin
  first_page := pg_temp.gs_as('reader','select public.ride_albums_page(null,null,null,null,1)');
  assert (first_page->>'total')::int=3;
  assert first_page->'items'->0->'ride'->>'id'=pg_temp.gs_id('old')::text;
  assert first_page->'items'->0->>'count'='3';
  next_page := pg_temp.gs_as('reader',format('select public.ride_albums_page(null,null,%L,%L,1)',
    first_page->'next_cursor'->>'starts_at',first_page->'next_cursor'->>'id'));
  assert next_page->'items'->0->'ride'->>'id'=pg_temp.gs_id('empty')::text;
  assert next_page->'items'->0->>'count'='0' and next_page->'items'->0->'cover'='null'::jsonb, 'old empty album is discoverable';
  assert (pg_temp.gs_as('reader','select public.ride_albums_page(''Lorne'',2020)')->>'total')::int=1;
  assert (pg_temp.gs_as('reader','select public.ride_albums_page(null,2024)')->>'total')::int=0, 'album year means ride year';
  foreach who in array array['pending','family'] loop
    assert (pg_temp.gs_as(who,'select public.club_photos_search()')->>'total')::int=0;
    assert (pg_temp.gs_as(who,'select public.ride_albums_page()')->>'total')::int=0;
    assert pg_temp.gs_as(who,'select public.gallery_search_options()')->'author_ids'='[]'::jsonb;
  end loop;
  assert not has_function_privilege('anon','public.club_photos_search(text,int,uuid,uuid,timestamptz,uuid,boolean,int)','EXECUTE');
  assert not has_function_privilege('anon','public.ride_albums_page(text,int,timestamptz,uuid,int)','EXECUTE');
  assert not has_function_privilege('anon','public.gallery_search_options()','EXECUTE');
  assert not has_function_privilege('authenticated','private.gallery_search_groups()','EXECUTE');
  assert pg_temp.gs_as('reader','select public.public_site_photos()') is null, 'search never publishes private media';
end $$;
-- A matching old photo must be found without first downloading newer unrelated pages.
insert into public.gallery_items (id,uploaded_by,kind,path,caption,created_at)
select pg_temp.gs_id('new-' || n),pg_temp.gs_id('author'),'photo','search/new-' || n || '.jpg','Different day','2025-01-01'
from generate_series(1,70) n;
do $$ declare first_page jsonb; next_page jsonb; begin
  assert (pg_temp.gs_page('coffee')->>'total')::int=3, 'search spans beyond a downloaded page';
  first_page := pg_temp.gs_page();
  next_page := pg_temp.gs_page('',null,null,null,first_page->'next_cursor');
  assert (first_page->>'total')::int=75 and jsonb_array_length(first_page->'items')=60;
  assert jsonb_array_length(next_page->'items')=15 and next_page->'next_cursor'='null'::jsonb;
  assert (select count(distinct coalesce(x->>'gallery','false') || ':' || (x->>'id'))
    from jsonb_array_elements(first_page->'items' || (next_page->'items')) x)=75, 'all media reached exactly once';
  begin
    perform pg_temp.gs_page('',null,null,null,'{"id":"00000000-0000-0000-0000-000000000000"}');
    raise exception 'partial cursor accepted';
  exception when others then
    assert sqlerrm='The photo page cursor is incomplete. Refresh photos and try again.';
  end;
end $$;
rollback;
\echo 'GALLERY SEARCH CHECKS PASSED'
