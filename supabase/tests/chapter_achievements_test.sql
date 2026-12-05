\set ON_ERROR_STOP 1
begin;

insert into public.chapters (slug, name, area) values ('fixture-chapter', 'Fixture chapter', 'Test area');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a101', 'collection-owner@example.com'),
  ('00000000-0000-0000-0000-00000000a102', 'collection-viewer@example.com'),
  ('00000000-0000-0000-0000-00000000a103', 'collection-family@example.com'),
  ('00000000-0000-0000-0000-00000000a104', 'collection-pending@example.com');
insert into public.members (id, chapter_id, full_name, status, approval)
select v.id::uuid, c.id, v.name, v.status::public.member_status, v.approval::public.approval_state
from (values
  ('00000000-0000-0000-0000-00000000a101', 'fixture-chapter', 'Collection Owner', 'full', 'approved'),
  ('00000000-0000-0000-0000-00000000a102', 'west', 'Collection Viewer', 'full', 'approved'),
  ('00000000-0000-0000-0000-00000000a103', 'west', 'Collection Family', 'family', 'approved'),
  ('00000000-0000-0000-0000-00000000a104', 'west', 'Collection Pending', 'introduced', 'pending')
) as v(id, chapter, name, status, approval)
join public.chapters c on c.slug = v.chapter;

insert into public.chapter_achievements (id, chapter_id, title, artwork_path, active)
select v.id::uuid, c.id, v.title, v.path, v.active from (values
  ('00000000-0000-0000-0000-00000000a111', 'north', 'Earned before transfer', 'north/earned.webp', false),
  ('00000000-0000-0000-0000-00000000a112', 'fixture-chapter', 'Available now', null, true),
  ('00000000-0000-0000-0000-00000000a113', 'west', 'Available elsewhere', 'west/available.png', true),
  ('00000000-0000-0000-0000-00000000a114', 'north', 'Retired and unearned', null, false)
) as v(id, chapter, title, path, active)
join public.chapters c on c.slug = v.chapter;
insert into public.chapter_achievement_awards (achievement_id, member_id, earned_on) values
  ('00000000-0000-0000-0000-00000000a111', '00000000-0000-0000-0000-00000000a101', '2026-10-01');
insert into storage.objects (bucket_id, name) values
  ('chapter-achievement-art', 'north/earned.webp'),
  ('chapter-achievement-art', 'west/available.png'),
  ('chapter-achievement-art', 'west/unlinked.png');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a101', true);
do $$
begin
  assert (select count(*) from public.member_chapter_achievements(auth.uid())) = 2, 'own chapter availability and historic award';
  assert (select chapter_name from public.member_chapter_achievements(auth.uid()) where earned_on is null) = 'Fixture chapter';
  assert (select chapter_name from public.member_chapter_achievements(auth.uid()) where earned_on is not null) = 'North';
  assert (select count(*) from storage.objects where bucket_id = 'chapter-achievement-art') = 1, 'only referenced visible artwork';
  assert not has_table_privilege('public.chapter_achievements', 'insert');
  assert not has_table_privilege('public.chapter_achievement_awards', 'insert');
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a102', true);
do $$
begin
  assert (select count(*) from public.member_chapter_achievements('00000000-0000-0000-0000-00000000a101')) = 1, 'other cards get earned only';
  assert (select count(*) from public.member_chapter_achievements('00000000-0000-0000-0000-00000000a104')) = 0, 'pending members have no collection';
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a103', true);
do $$
begin
  assert (select count(*) from public.member_chapter_achievements(auth.uid())) = 1, 'family has its own card';
  assert (select count(*) from public.member_chapter_achievements('00000000-0000-0000-0000-00000000a101')) = 0;
  assert (select count(*) from public.chapter_achievement_awards) = 0;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a104', true);
do $$
begin
  assert (select count(*) from public.member_chapter_achievements('00000000-0000-0000-0000-00000000a101')) = 0;
  assert (select count(*) from public.chapter_achievements) = 0;
  assert (select count(*) from storage.objects where bucket_id = 'chapter-achievement-art') = 0;
end $$;

reset role;
update public.members set approval = 'suspended' where id = '00000000-0000-0000-0000-00000000a101';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a102', true);
do $$
begin
  assert (select count(*) from public.member_chapter_achievements('00000000-0000-0000-0000-00000000a101')) = 0;
  assert (select count(*) from public.chapter_achievement_awards) = 0, 'suspended target awards are private';
  assert (select count(*) from storage.objects where name = 'north/earned.webp') = 0;
end $$;
reset role;
set local role anon;
do $$
begin
  assert not has_function_privilege('public.member_chapter_achievements(uuid)', 'execute');
  assert not has_table_privilege('public.chapter_achievement_awards', 'select');
end $$;
rollback;
