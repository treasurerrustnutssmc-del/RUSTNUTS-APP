-- Synthetic help-post authority tests, isolated from other feature fixtures.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.hp_id(key text) returns uuid language sql immutable as $$ select md5('help-post:' || key)::uuid $$;
insert into auth.users (id,email,email_confirmed_at)
select pg_temp.hp_id(k), 'help-' || k || '@example.com', now() from unnest(array['owner','reader','north','board','family','pending','introduced','legacy','fresh']) k;
insert into public.members (id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.hp_id(k), (select id from public.chapters where slug=case when k in ('north','board') then 'north' else 'west' end),
  'Synthetic ' || k, case when k in ('family','introduced','legacy') then k else 'full' end::public.member_status,
  case when k='pending' then 'pending' else 'approved' end::public.approval_state,
  case when k='fresh' then null else current_date end
from unnest(array['owner','reader','north','board','family','pending','introduced','legacy','fresh']) k;
insert into public.positions(member_id,chapter_id,role,started_on)
values(pg_temp.hp_id('board'),(select id from public.chapters where slug='north'),'president',current_date);
create function pg_temp.hp_as(who text, stmt text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub',pg_temp.hp_id(who)::text,true);
  set local role authenticated;
  execute stmt into result;
  reset role;
  perform set_config('request.jwt.claim.sub','',true);
  return result;
end $$;
create function pg_temp.hp_try(who text, stmt text) returns text language plpgsql as $$
begin perform pg_temp.hp_as(who,stmt); return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.hp_input() returns jsonb language sql as $$
select jsonb_build_object('id',null,'kind','request','category','tools','skill',null,'title','Torque wrench for Saturday',
  'details','A small job.','area','Sunshine','audience_chapter_id',(select id from public.chapters where slug='west'),
  'expires_on',private.club_date()+7)
$$;

do $$ declare who text; p uuid; page jsonb; err text; begin
  assert private.help_expiry_problem('2026-12-02', '2026-12-02') is null;
  assert private.help_expiry_problem('2027-03-02', '2026-12-02') is null;
  assert private.help_expiry_problem('2027-03-03', '2026-12-02') is not null;
  assert private.club_date('2026-12-02T12:59:59Z')='2026-12-02' and private.club_date('2026-12-02T13:00:00Z')='2026-12-03';
  assert private.club_date('2026-07-02T13:59:59Z')='2026-07-02' and private.club_date('2026-07-02T14:00:00Z')='2026-07-03';
  p := (pg_temp.hp_as('owner',format('select to_jsonb(public.save_help_post(%L::jsonb))',pg_temp.hp_input())) #>> '{}')::uuid;
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=1;
  foreach who in array array['north','board','family','pending'] loop
    assert (pg_temp.hp_as(who,'select public.help_posts_page()')->>'total')::int=0, 'scope: ' || who;
    assert pg_temp.hp_as(who,format('select public.help_post(%L)',p)) is null, 'direct-ID: ' || who;
  end loop;
  foreach who in array array['introduced','legacy'] loop
    assert (pg_temp.hp_as(who,'select public.help_posts_page()')->>'total')::int=1;
  end loop;
  assert pg_temp.hp_try('north',format('select to_jsonb(public.report_content(''help_post'',%L,''secret?''))',p))='That post is no longer available.';
  assert pg_temp.hp_try('reader',format('select to_jsonb(public.set_help_post_status(%L,''{"action":"answered"}''))',p))='Only the member who posted it can do that.';
  assert pg_temp.hp_try('board',format('select to_jsonb(public.set_help_post_status(%L,''{"action":"closed"}''))',p))='Only the member who posted it can do that.';
  assert pg_temp.hp_try('fresh',format('select to_jsonb(public.save_help_post(%L::jsonb))',pg_temp.hp_input()))='Agree to the club rules for chats and posts first.';
  foreach who in array array['family','pending'] loop
    assert pg_temp.hp_try(who,format('select to_jsonb(public.save_help_post(%L::jsonb))',pg_temp.hp_input()))='Only approved members can do that.';
  end loop;
  assert pg_temp.hp_try('owner',format('select to_jsonb(public.save_help_post(%L::jsonb))',pg_temp.hp_input() || '{"expires_on":"2026-02-30"}'))='Choose an open-until date from today to 90 days ahead.';
  assert pg_temp.hp_try('owner',format('select to_jsonb(public.save_help_post(%L::jsonb))',pg_temp.hp_input() || jsonb_build_object('audience_chapter_id',(select id from public.chapters where slug='north'))))='Choose your chapter or the whole club.';
  assert not has_table_privilege('authenticated','public.help_posts','INSERT');
  assert not has_table_privilege('authenticated','public.help_posts','SELECT');
  assert not has_function_privilege('anon','public.help_posts_page(text,text,text,integer)','EXECUTE');
  assert not has_function_privilege('authenticated','private.can_read_help_post(uuid,boolean)','EXECUTE');
end $$;

do $$ declare p uuid; report uuid; first_page jsonb; next_page jsonb; saved_created timestamptz; begin
  select id,created_at into p,saved_created from public.help_posts limit 1;
  -- Both block directions must hide the item, count, direct ID and report target.
  insert into public.member_blocks values(pg_temp.hp_id('owner'),pg_temp.hp_id('reader'),now());
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  assert pg_temp.hp_as('reader',format('select public.help_post(%L)',p)) is null;
  assert pg_temp.hp_try('reader',format('select to_jsonb(public.report_content(''help_post'',%L,''''))',p))='That post is no longer available.';
  delete from public.member_blocks where blocker_id=pg_temp.hp_id('owner');
  insert into public.member_blocks values(pg_temp.hp_id('reader'),pg_temp.hp_id('owner'),now());
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  delete from public.member_blocks where blocker_id=pg_temp.hp_id('reader');
  update public.members set approval='suspended' where id=pg_temp.hp_id('owner');
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  update public.members set approval='approved' where id=pg_temp.hp_id('owner');
  perform pg_temp.hp_as('owner',format('select to_jsonb(public.set_help_post_status(%L,''{"action":"answered"}''))',p));
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  assert pg_temp.hp_as('reader',format('select public.help_post(%L)',p))->>'status'='answered';
  assert (pg_temp.hp_as('owner','select public.help_posts_page(''mine'')')->>'total')::int=1;
  update public.members set chapter_id=(select id from public.chapters where slug='north') where id=pg_temp.hp_id('owner');
  assert pg_temp.hp_try('owner',format('select to_jsonb(public.set_help_post_status(%L,%L::jsonb))',p,jsonb_build_object('action','reopen','expires_on',private.club_date()+7)))='Choose your chapter or the whole club.';
  perform pg_temp.hp_as('owner',format('select to_jsonb(public.set_help_post_status(%L,%L::jsonb))',p,jsonb_build_object('action','reopen','expires_on',private.club_date()+7,'audience_chapter_id',null)));
  assert (select created_at=saved_created and answered_at is not null and status='open' from public.help_posts where id=p);
  -- Server expiry has no scheduled cleanup dependency.
  update public.help_posts set expires_on=private.club_date()-1 where id=p;
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  assert pg_temp.hp_as('owner',format('select public.help_post(%L)',p)) is not null;
  perform pg_temp.hp_as('owner',format('select to_jsonb(public.set_help_post_status(%L,''{"action":"closed"}''))',p));
  perform pg_temp.hp_as('owner',format('select to_jsonb(public.set_help_post_status(%L,%L::jsonb))',p,jsonb_build_object('action','reopen','expires_on',private.club_date()+7)));
  assert (select closed_at is not null and answered_at is not null from public.help_posts where id=p);
  report := (pg_temp.hp_as('reader',format('select to_jsonb(public.report_content(''help_post'',%L,''Not on''))',p)) #>> '{}')::uuid;
  assert (pg_temp.hp_as('reader','select public.help_posts_page()')->>'total')::int=0;
  assert pg_temp.hp_as('reader',format('select public.help_post(%L)',p)) is null;
  assert jsonb_array_length(pg_temp.hp_as('board','select public.content_reports()'))=1;
  perform pg_temp.hp_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',report));
  assert (select taken_down_at is not null from public.help_posts where id=p);
  assert pg_temp.hp_as('north',format('select public.help_post(%L)',p)) is null;
  assert pg_temp.hp_as('owner',format('select public.help_post(%L)',p)) is not null;
  assert pg_temp.hp_try('owner',format('select to_jsonb(public.set_help_post_status(%L,%L::jsonb))',p,jsonb_build_object('action','reopen','expires_on',private.club_date()+7)))='That post has been taken down.';
end $$;

-- Equal timestamps use the UUID as a real cursor tie-breaker, including after boundary removal.
insert into public.help_posts(id,owner_id,kind,category,title,expires_on,opened_at)
select pg_temp.hp_id('page-' || n),pg_temp.hp_id('owner'),'offer','tools','Tools to lend',private.club_date()+7,'2026-12-02T01:00:00.000123Z'
from generate_series(1,4) n;
do $$ declare first_page jsonb; next_page jsonb; begin
  first_page := pg_temp.hp_as('reader','select public.help_posts_page(''open'',null,null,2)');
  assert (first_page->>'total')::int=4 and jsonb_array_length(first_page->'items')=2;
  next_page := pg_temp.hp_as('reader',format('select public.help_posts_page(''open'',null,%L,2)',first_page->>'next_cursor'));
  assert (next_page->>'total')::int=4 and jsonb_array_length(next_page->'items')=2;
  assert next_page->'next_cursor'='null'::jsonb;
  assert first_page->'items'->0->>'id' <> next_page->'items'->0->>'id';
  update public.help_posts set taken_down_at=now() where id=(first_page->'items'->1->>'id')::uuid;
  assert pg_temp.hp_as('reader',format('select public.help_posts_page(''open'',null,%L,2)',first_page->>'next_cursor'))->'items'=next_page->'items';
  assert pg_temp.hp_try('reader','select public.help_posts_page(''open'',null,''bad'',2)')='That page is no longer valid. Refresh the list.';
end $$;
-- Account deletion anonymizes the member row, so an owner FK alone would not clean up posts.
do $$ begin
  delete from auth.users where id=pg_temp.hp_id('owner');
  assert not exists(select 1 from public.help_posts where owner_id=pg_temp.hp_id('owner')), 'deleted account help content is removed';
  assert exists(select 1 from public.content_reports where kind='help_post'), 'existing private moderation snapshot retention is unchanged';
end $$;
rollback;
\echo 'help requests: all assertions passed'
