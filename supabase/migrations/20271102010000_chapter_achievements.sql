begin;

create table public.chapter_achievements (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text check (char_length(btrim(description)) between 1 and 500),
  artwork_path text unique check (
    char_length(artwork_path) <= 200 and artwork_path collate "C" ~ '^[a-z0-9_-]+/[a-z0-9_-]+\.(png|webp|jpe?g)$'
  ),
  active boolean not null default true
);
create index chapter_achievements_chapter_idx on public.chapter_achievements(chapter_id);
comment on table public.chapter_achievements is
  'Club-approved chapter catalogue. Set active to false when retired; prior awards keep their original chapter and artwork.';

create table public.chapter_achievement_awards (
  member_id uuid not null references public.members(id) on delete cascade,
  achievement_id uuid not null references public.chapter_achievements(id),
  earned_on date not null check (earned_on between date '0001-01-01' and date '9999-12-31'),
  primary key (member_id, achievement_id)
);
create index chapter_achievement_awards_achievement_idx on public.chapter_achievement_awards(achievement_id);
comment on table public.chapter_achievement_awards is
  'Recorded awards only. An approved database operator records the member, issued achievement and the actual earned date. The key prevents duplicate awards.';

alter table public.chapter_achievements enable row level security;
alter table public.chapter_achievement_awards enable row level security;
revoke all on public.chapter_achievements, public.chapter_achievement_awards from public, anon, authenticated;
grant select on public.chapter_achievements, public.chapter_achievement_awards to authenticated;
grant select, insert, update, delete on public.chapter_achievements, public.chapter_achievement_awards to service_role;

create policy chapter_achievement_awards_read on public.chapter_achievement_awards
  for select to authenticated using (
    ((select private.is_approved_member()) or (member_id = (select auth.uid()) and (select private.is_family())))
    and exists (select from public.members m where m.id = member_id and m.approval = 'approved')
  );

create policy chapter_achievements_read on public.chapter_achievements
  for select to authenticated using (
    (active and ((select private.is_approved_member()) or (select private.is_family()))
      and chapter_id = (select private.chapter_of((select auth.uid()))))
    or exists (
      select from public.chapter_achievement_awards award where award.achievement_id = chapter_achievements.id
    )
  );

create function public.member_chapter_achievements(p_member_id uuid)
returns table (achievement_id uuid, chapter_id uuid, chapter_name text, title text, description text, artwork_path text, earned_on date)
language sql stable security invoker set search_path = '' as $$
  select a.id, a.chapter_id, c.name, a.title, a.description, a.artwork_path, award.earned_on
  from public.members m
  join public.chapter_achievements a on true
  join public.chapters c on c.id = a.chapter_id
  left join public.chapter_achievement_awards award on award.member_id = m.id and award.achievement_id = a.id
  where m.id = p_member_id and m.approval = 'approved'
    and (award.achievement_id is not null or (m.id = (select auth.uid()) and a.active and a.chapter_id = m.chapter_id));
$$;
revoke all on function public.member_chapter_achievements(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_chapter_achievements(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chapter-achievement-art', 'chapter-achievement-art', false, 524288, array['image/png', 'image/webp', 'image/jpeg']);

create policy chapter_achievement_art_read on storage.objects
  for select to authenticated using (
    bucket_id = 'chapter-achievement-art' and exists (
      select from public.chapter_achievements a where a.artwork_path = objects.name
    )
  );

commit;
