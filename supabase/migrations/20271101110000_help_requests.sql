-- Expiring requests/offers under existing Help. No notifications or public projection.
create table public.help_posts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.members(id) on delete cascade,
  kind text not null check(kind in ('request','offer')),
  category text not null check(category in ('skill','tools','trailer','lift')),
  skill text check(skill in ('servicing','tyres','electrics','carbs','diagnostics','welding','paint','wheels','suspension','trailer','tools')),
  title text not null check(char_length(title) between 1 and 80),
  details text not null default '' check(char_length(details)<=1000),
  area text check(char_length(area)<=60),
  audience_chapter_id uuid references public.chapters(id),
  expires_on date not null,
  status text not null default 'open' check(status in ('open','answered','closed')),
  created_at timestamptz not null default now(),
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  answered_at timestamptz,
  closed_at timestamptz,
  taken_down_at timestamptz,
  taken_down_by uuid references public.members(id) on delete set null,
  check(skill is null or category='skill')
);
create index help_posts_open_page on public.help_posts(opened_at desc,id desc) where status='open' and taken_down_at is null;
create index help_posts_owner_page on public.help_posts(owner_id,opened_at desc,id desc);
create index help_posts_audience on public.help_posts(audience_chapter_id);
create index help_posts_removed_by on public.help_posts(taken_down_by) where taken_down_by is not null;
alter table public.help_posts enable row level security;
revoke all on public.help_posts from public,anon,authenticated;
-- RPC-only reads/writes. RLS denies direct access even if an accidental grant is added later.
create trigger posting_rules_help_posts before insert or update of title,details,area on public.help_posts
  for each row execute function private.refuse_unagreed_post('owner_id');

create function private.help_expiry_problem(p_expires date,p_today date)
returns text language sql immutable set search_path='' as $$
  select case when p_expires is null or p_expires<p_today or p_expires>p_today+90
    then 'Choose an open-until date from today to 90 days ahead.' end;
$$;
create function private.help_expiry_date(p_words text)
returns date language plpgsql immutable set search_path='' as $$
declare d date;
begin
  if p_words is null or p_words !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad date'; end if;
  d:=p_words::date;
  return d;
exception when others then raise exception 'Choose an open-until date from today to 90 days ahead.';
end $$;
create function private.can_read_help_post(p_id uuid,p_hide_reported boolean default true)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_approved_member() and exists (
    select 1 from public.help_posts p join public.members owner on owner.id=p.owner_id
    where p.id=p_id
      and (p.owner_id=auth.uid() or (p.taken_down_at is null and owner.approval='approved' and owner.status<>'family'
        and (p.audience_chapter_id is null or p.audience_chapter_id=private.chapter_of(auth.uid()))
        and not private.blocked_between(auth.uid(),p.owner_id)))
      and (not p_hide_reported or not exists(select 1 from public.content_reports r
        where r.kind='help_post' and r.target_id=p.id and r.reporter_id=auth.uid() and r.resolved_at is null))
  );
$$;
revoke all on function private.help_expiry_problem(date,date),private.help_expiry_date(text),private.can_read_help_post(uuid,boolean) from public,anon,authenticated;

create function public.help_post(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(p)-'taken_down_by' from public.help_posts p where p.id=p_id and private.can_read_help_post(p.id);
$$;
create function public.help_posts_page(p_scope text default 'open',p_category text default null,p_cursor text default null,p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare after_time timestamptz; after_id uuid; page_limit int:=greatest(1,least(100,coalesce(p_limit,30))); result jsonb;
begin
  if p_scope is null or p_scope not in ('open','mine') then raise exception 'Choose Open or My posts.'; end if;
  if p_category is not null and p_category not in ('skill','tools','trailer','lift') then raise exception 'Choose what the help is for.'; end if;
  if p_cursor is not null then
    begin
      after_time:=(p_cursor::jsonb->>'openedAt')::timestamptz;
      after_id:=(p_cursor::jsonb->>'id')::uuid;
      if after_time is null or after_id is null or not isfinite(after_time) then raise exception 'bad cursor'; end if;
    exception when others then raise exception 'That page is no longer valid. Refresh the list.'; end;
  end if;
  with visible as materialized (
    select p.* from public.help_posts p where private.can_read_help_post(p.id)
      and (p_category is null or p.category=p_category)
      and case when p_scope='mine' then p.owner_id=auth.uid()
        else p.status='open' and p.taken_down_at is null and p.expires_on>=private.club_date() end
  ), page_plus as (
    select * from visible p where after_time is null or (p.opened_at,p.id)<(after_time,after_id)
    order by p.opened_at desc,p.id desc limit page_limit+1
  ), page as (select * from page_plus order by opened_at desc,id desc limit page_limit)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p)-'taken_down_by' order by opened_at desc,id desc) from page p),'[]'::jsonb),
    'total',(select count(*) from visible),
    'next_cursor',case when (select count(*) from page_plus)>page_limit then
      (select jsonb_build_object('openedAt',opened_at,'id',id)::text from page order by opened_at,id limit 1) else null end)
  into result;
  return result;
end $$;

create function public.save_help_post(p_input jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid(); old public.help_posts%rowtype; out_id uuid;
  post_id uuid:=(p_input->>'id')::uuid;
  k text:=p_input->>'kind'; c text:=p_input->>'category'; s text:=p_input->>'skill';
  title text:=btrim(coalesce(p_input->>'title',''),E' \t\r\n');
  details text:=btrim(coalesce(p_input->>'details',''),E' \t\r\n');
  area text:=nullif(btrim(coalesce(p_input->>'area',''),E' \t\r\n'),'');
  chapter uuid:=(p_input->>'audience_chapter_id')::uuid; expires date; problem text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if post_id is not null then
    select * into old from public.help_posts where id=post_id for update;
    if not found then raise exception 'That post is no longer available.'; end if;
    if old.owner_id<>me then raise exception 'Only the member who posted it can do that.'; end if;
    if old.taken_down_at is not null then raise exception 'That post has been taken down.'; end if;
  end if;
  if k is null or k not in ('request','offer') then raise exception 'Choose a request or an offer.'; end if;
  if c is null or c not in ('skill','tools','trailer','lift') then raise exception 'Choose what the help is for.'; end if;
  if s is not null and (c<>'skill' or s not in ('servicing','tyres','electrics','carbs','diagnostics','welding','paint','wheels','suspension','trailer','tools')) then raise exception 'Choose a skill from the list for a Skill post.'; end if;
  if title='' then raise exception 'Give the post a title.'; end if;
  if char_length(title)>80 then raise exception 'Keep the title to 80 characters at most.'; end if;
  if char_length(details)>1000 then raise exception 'Keep the details to 1,000 characters at most.'; end if;
  if char_length(area)>60 then raise exception 'Keep the area to 60 characters at most.'; end if;
  if chapter is not null and chapter<>private.chapter_of(me) then raise exception 'Choose your chapter or the whole club.'; end if;
  expires:=private.help_expiry_date(p_input->>'expires_on');
  if post_id is not null and old.status='open' and old.expires_on<private.club_date() and expires<>old.expires_on then
    raise exception 'Use Reopen to give an expired post a new date.';
  end if;
  if post_id is null or expires<>old.expires_on then
    problem:=private.help_expiry_problem(expires,private.club_date());
    if problem is not null then raise exception '%',problem; end if;
  end if;
  if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.'; end if;
  if post_id is null then
    insert into public.help_posts(owner_id,kind,category,skill,title,details,area,audience_chapter_id,expires_on)
      values(me,k,c,s,title,details,area,chapter,expires) returning id into out_id;
  else
    update public.help_posts set kind=k,category=c,skill=s,title=save_help_post.title,details=save_help_post.details,
      area=save_help_post.area,audience_chapter_id=chapter,expires_on=expires,updated_at=clock_timestamp()
    where id=post_id returning id into out_id;
  end if;
  return out_id;
end $$;

create function public.set_help_post_status(p_id uuid,p_change jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); p public.help_posts%rowtype; action text:=p_change->>'action'; expires date; chapter uuid; problem text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into p from public.help_posts where id=p_id for update;
  if not found then raise exception 'That post is no longer available.'; end if;
  if p.owner_id<>me then raise exception 'Only the member who posted it can do that.'; end if;
  if p.taken_down_at is not null then raise exception 'That post has been taken down.'; end if;
  if action is null or action not in ('answered','closed','reopen') then raise exception 'Choose an action for this post.'; end if;
  if action='reopen' then
    chapter:=case when p_change ? 'audience_chapter_id' then (p_change->>'audience_chapter_id')::uuid else p.audience_chapter_id end;
    if chapter is not null and chapter<>private.chapter_of(me) then raise exception 'Choose your chapter or the whole club.'; end if;
    expires:=private.help_expiry_date(p_change->>'expires_on');
    problem:=private.help_expiry_problem(expires,private.club_date());
    if problem is not null then raise exception '%',problem; end if;
    if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.'; end if;
    update public.help_posts set status='open',expires_on=expires,audience_chapter_id=chapter,opened_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_id;
  elsif action='answered' then
    update public.help_posts set status='answered',answered_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_id;
  else
    update public.help_posts set status='closed',closed_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_id;
  end if;
end $$;

create function public.take_down_help_post(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); p public.help_posts%rowtype;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into p from public.help_posts where id=p_id for update;
  if not found then raise exception 'That post is no longer available.'; end if;
  if p.owner_id<>me and not private.is_any_board() then raise exception 'Only the member who posted it or the board can take it down.'; end if;
  if p.taken_down_at is not null then raise exception 'That post has been taken down.'; end if;
  update public.help_posts set taken_down_at=clock_timestamp(),taken_down_by=me,updated_at=clock_timestamp() where id=p_id;
end $$;
revoke all on function public.help_post(uuid),public.help_posts_page(text,text,text,int),public.save_help_post(jsonb),public.set_help_post_status(uuid,jsonb),public.take_down_help_post(uuid) from public,anon,authenticated;
grant execute on function public.help_post(uuid),public.help_posts_page(text,text,text,int),public.save_help_post(jsonb),public.set_help_post_status(uuid,jsonb),public.take_down_help_post(uuid) to authenticated;

-- Extend the existing private moderation queue. Existing kinds keep their old rules.
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check(kind in ('listing','build_update','nomination','mechanic','profile','help_post'));
-- The existing account-removal flow anonymizes members instead of deleting their row.
-- Match its listing/build cleanup, retaining existing private report snapshots for moderation.
create function private.forget_help_posts()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.help_posts where owner_id=old.id;
  return old;
end $$;
revoke all on function private.forget_help_posts() from public,anon,authenticated;
create trigger forget_help_posts after delete on auth.users for each row execute function private.forget_help_posts();

create or replace function private.content_report_target(p_kind text, p_target uuid, out present boolean, out author uuid, out gone boolean, out snapshot text)
language plpgsql stable security definer set search_path = '' as $$
begin
  present := false; gone := false; snapshot := '';
  if p_kind = 'listing' then
    select true, l.seller_id, l.taken_down_at is not null, l.title || coalesce(E'\n' || l.details, '')
      into present, author, gone, snapshot from public.listings l where l.id = p_target;
  elsif p_kind = 'build_update' then
    select true, u.author_id, u.taken_down_at is not null, coalesce(u.body, '')
      into present, author, gone, snapshot from public.build_updates u where u.id = p_target;
  elsif p_kind = 'nomination' then
    select true, n.nominated_by, n.withdrawn_at is not null,
           concat_ws(E'\n', n.title, n.story, case when n.reason is not null then '“' || n.reason || '”' end)
      into present, author, gone, snapshot from public.brag_nominations n where n.id = p_target;
  elsif p_kind = 'mechanic' then
    select true, m.added_by, m.archived_at is not null, concat_ws(E'\n', m.name, m.speciality, m.notes)
      into present, author, gone, snapshot from public.mechanics m where m.id = p_target;
  elsif p_kind = 'help_post' then
    select true, p.owner_id, p.taken_down_at is not null, concat_ws(E'\n', p.title, p.details, p.area)
      into present, author, gone, snapshot from public.help_posts p
      where p.id=p_target and private.can_read_help_post(p.id,false);
  elsif p_kind = 'profile' then
    select true, m.id, m.approval <> 'approved', concat_ws(E'\n', m.full_name, m.road_name, m.bio)
      into present, author, gone, snapshot from public.members m where m.id = p_target;
  end if;
  present := coalesce(present, false);
  gone := coalesce(gone, false);
  snapshot := coalesce(snapshot, '');
end;
$$;

create or replace function public.report_content(p_kind text, p_target uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t record;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  out uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_kind is null or p_kind not in ('listing', 'build_update', 'nomination', 'mechanic', 'profile', 'help_post') then
    raise exception 'Pick what you’re reporting.';
  end if;
  select * into t from private.content_report_target(p_kind, p_target);
  if not t.present then
    raise exception '%', case p_kind
      when 'help_post' then 'That post is no longer available.' when 'listing' then 'No such listing.' when 'build_update' then 'No such update.'
      when 'nomination' then 'No such nomination.' when 'mechanic' then 'No such workshop.'
      else 'That member no longer exists.' end;
  end if;
  if t.gone then
    raise exception '%', case p_kind
      when 'help_post' then 'That post has been taken down.' when 'listing' then 'That listing has been taken down.' when 'build_update' then 'That update has been taken down.'
      when 'nomination' then 'That nomination has been withdrawn.' when 'mechanic' then 'That workshop is off the list.'
      else 'They’re not an approved member.' end;
  end if;
  if t.author = me then
    raise exception '%', case p_kind
      when 'help_post' then 'You can’t report your own post.' when 'listing' then 'You can’t report your own listing.' when 'build_update' then 'You can’t report your own update.'
      when 'nomination' then 'You can’t report your own nomination.' when 'mechanic' then 'You can’t report your own workshop.'
      else 'You can’t report your own profile.' end;
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'Keep the reason under 500 characters.'; end if;

  insert into public.content_reports (kind, target_id, author_id, reporter_id, reason, snapshot)
  values (p_kind, p_target, t.author, me, reason, t.snapshot)
  -- Reporting again changes the reason of an open report.
  on conflict (kind, target_id, reporter_id) where resolved_at is null do update
    set reason = excluded.reason, snapshot = excluded.snapshot, author_id = excluded.author_id
  returning id into out;
  return out;
end;
$$;

create or replace function public.resolve_content_report(p_report uuid, p_remove boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.content_reports%rowtype;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.content_reports where id = p_report for update;
  if not found then raise exception 'No such report.'; end if;
  if not private.can_act_on_content_report(p_report) then
    raise exception '%', case when r.kind = 'profile' then 'Only that member’s chapter board can do that.' else 'Only the board can do that.' end;
  end if;
  if r.resolved_at is not null then raise exception 'That report was already dealt with.'; end if;
  if p_remove then
    if r.kind = 'help_post' then
      update public.help_posts set taken_down_at=now(),taken_down_by=me,updated_at=now() where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'listing' then
      update public.listings set taken_down_at = now(), taken_down_by = me, updated_at = now() where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'build_update' then
      update public.build_updates set taken_down_at = now(), taken_down_by = me where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'nomination' then
      update public.brag_nominations set withdrawn_at = now(), withdrawn_by = me where id = r.target_id and withdrawn_at is null;
    elsif r.kind = 'mechanic' then
      update public.mechanics set archived_at = now(), archived_by = me, updated_at = now() where id = r.target_id and archived_at is null;
    elsif r.kind = 'profile' then
      update public.members set bio = null, updated_at = now() where id = r.target_id and bio is not null;
    end if;
  end if;
  update public.content_reports set resolved_at = now(), resolved_by = me, outcome = case when p_remove then 'removed' else 'dismissed' end::public.report_outcome
  where kind = r.kind and target_id = r.target_id and resolved_at is null;
end;
$$;
