-- Private member catch-ups. No rides, messages, attendance or scheduled expiry work.
create table public.informal_plans (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null, original_input jsonb not null,
 title text not null check(char_length(title) between 1 and 80), details text not null check(char_length(details)<=1000),
 place text not null check(char_length(place) between 1 and 160), starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
 audience_chapter_id uuid references public.chapters(id), revision int not null default 1 check(revision>0),
 schedule_locked boolean not null default false, cancelled_at timestamptz, taken_down_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(owner_id,request_id)
);
create table public.informal_plan_answers (
 plan_id uuid not null references public.informal_plans(id) on delete cascade,
 member_id uuid not null references auth.users(id) on delete cascade,
 answer text not null check(answer in ('in','maybe','out')), updated_at timestamptz not null default now(), primary key(plan_id,member_id)
);
create index informal_plans_order on public.informal_plans(starts_at,id);
create index informal_plans_audience_chapter on public.informal_plans(audience_chapter_id);
create index informal_plan_answer_member on public.informal_plan_answers(member_id,plan_id);
alter table public.informal_plans enable row level security;
alter table public.informal_plan_answers enable row level security;
revoke all on public.informal_plans,public.informal_plan_answers from public,anon,authenticated;
create trigger posting_rules_informal_plans before insert or update of title,details,place on public.informal_plans for each row execute function private.refuse_unagreed_post('owner_id');

create function private.can_read_informal_plan(p_id uuid,p_hide_reported boolean default true)
returns boolean language sql stable security definer set search_path='' as $$
 select private.is_approved_member() and exists(select 1 from public.informal_plans p join public.members m on m.id=p.owner_id
 where p.id=p_id and (p.owner_id=auth.uid() or (p.taken_down_at is null and m.approval='approved' and m.status<>'family'
 and (p.audience_chapter_id is null or p.audience_chapter_id=private.chapter_of(auth.uid())) and not private.blocked_between(auth.uid(),p.owner_id)))
 and (not p_hide_reported or not exists(select 1 from public.content_reports r where r.kind='informal_plan' and r.target_id=p.id and r.reporter_id=auth.uid() and r.resolved_at is null)))
$$;
create function public.informal_plan(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with p as (select * from public.informal_plans where id=p_id and private.can_read_informal_plan(id)), eligible as (
 select a.* from public.informal_plan_answers a join p on p.id=a.plan_id join public.members m on m.id=a.member_id
 where m.approval='approved' and m.status<>'family' and (p.audience_chapter_id is null or m.chapter_id=p.audience_chapter_id)
 and not private.blocked_between(a.member_id,p.owner_id) and not private.blocked_between(a.member_id,auth.uid()))
 select (to_jsonb(p)-'request_id'-'original_input')||jsonb_build_object('my_answer',(select answer from eligible where member_id=auth.uid()),
 'counts',jsonb_build_object('in',(select count(*) from eligible where answer='in'),'maybe',(select count(*) from eligible where answer='maybe'),'out',(select count(*) from eligible where answer='out')),
 'respondents',case when p.owner_id=auth.uid() then coalesce((select jsonb_agg(jsonb_build_object('member_id',member_id,'answer',answer) order by member_id) from eligible),'[]'::jsonb) else '[]'::jsonb end) from p
$$;
create function public.informal_plans_page(p_scope text default 'upcoming',p_cursor text default null,p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare at_time timestamptz; at_id uuid; n int:=greatest(1,least(100,coalesce(p_limit,30))); result jsonb;
begin
 if p_scope is null or p_scope not in ('upcoming','mine') then raise exception 'Choose Upcoming or Mine.'; end if;
 if p_cursor is not null then begin
  at_time:=(p_cursor::jsonb->>'startsAt')::timestamptz; at_id:=(p_cursor::jsonb->>'id')::uuid;
  if at_time is null or not isfinite(at_time) or at_id is null then raise exception 'cursor'; end if;
 exception when others then raise exception 'That page is no longer valid. Refresh the list.'; end; end if;
 with rows as (select p.* from public.informal_plans p where private.can_read_informal_plan(p.id)
 and case when p_scope='mine' then p.owner_id=auth.uid() or exists(select 1 from public.informal_plan_answers a where a.plan_id=p.id and a.member_id=auth.uid())
 else p.cancelled_at is null and p.taken_down_at is null and p.ends_at>now() end
 and (at_time is null or (p.starts_at,p.id)>(at_time,at_id)) order by p.starts_at,p.id limit n+1), page as (select * from rows order by starts_at,id limit n)
 select jsonb_build_object('items',coalesce((select jsonb_agg(public.informal_plan(id) order by starts_at,id) from page),'[]'::jsonb),
 'next_cursor',case when (select count(*) from rows)>n then (select jsonb_build_object('startsAt',starts_at,'id',id)::text from page order by starts_at desc,id desc limit 1) else null end) into result;
 return result;
end $$;
create function private.informal_plan_input(raw jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare s timestamptz; e timestamptz;
begin
 begin s:=(raw->>'starts_at')::timestamptz; if s is null or not isfinite(s) then raise exception 'date'; end if;
 exception when others then raise exception 'Choose a start time now or later.'; end;
 begin e:=(raw->>'ends_at')::timestamptz; if e is null or not isfinite(e) then raise exception 'date'; end if;
 exception when others then raise exception 'Choose an end after the start and after now.'; end;
 return jsonb_build_object('title',btrim(coalesce(raw->>'title',''),E' \t\r\n'),'details',btrim(coalesce(raw->>'details',''),E' \t\r\n'),
 'place',btrim(coalesce(raw->>'place',''),E' \t\r\n'),'starts_at',to_char(s at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 'ends_at',to_char(e at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'audience_chapter_id',(raw->>'audience_chapter_id')::uuid);
end $$;
create function private.check_informal_plan_input(i jsonb,old public.informal_plans default null) returns void language plpgsql security definer set search_path='' as $$
declare s timestamptz:=(i->>'starts_at')::timestamptz; e timestamptz:=(i->>'ends_at')::timestamptz; ch uuid:=(i->>'audience_chapter_id')::uuid;
begin
 if old.id is null then
  if ch is not null and ch is distinct from private.chapter_of(auth.uid()) then raise exception 'Choose your chapter or the whole club.'; end if;
 elsif ch is distinct from old.audience_chapter_id then raise exception 'A catch-up’s audience cannot change.'; end if;
 if char_length(i->>'title') not between 1 and 80 then raise exception 'Give the catch-up a title of 1 to 80 characters.'; end if;
 if char_length(i->>'details')>1000 then raise exception 'Keep the details to 1,000 characters at most.'; end if;
 if char_length(i->>'place') not between 1 and 160 then raise exception 'Enter a meeting place of 1 to 160 characters.'; end if;
 if (old.id is null or s<>old.starts_at) and s<clock_timestamp() then raise exception 'Choose a start time now or later.'; end if;
 if e<=s or e<=clock_timestamp() then raise exception 'Choose an end after the start and after now.'; end if;
 if old.schedule_locked and (s<>old.starts_at or e<>old.ends_at or i->>'place'<>old.place) then raise exception 'Someone has answered. Cancel this catch-up and make a new one to change the time or place.'; end if;
end $$;
create function private.require_open_informal_plan(p public.informal_plans) returns void language plpgsql set search_path='' as $$ begin
 if p.taken_down_at is not null then raise exception 'That catch-up is unavailable.'; end if;
 if p.cancelled_at is not null then raise exception 'This catch-up was cancelled.'; end if;
 if p.ends_at<=clock_timestamp() then raise exception 'This catch-up has ended.'; end if;
end $$;
create function public.create_informal_plan(p_request uuid,p_input jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare i jsonb; p public.informal_plans%rowtype; result uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 if p_request is null then raise exception 'Start a new catch-up and try again.'; end if;
 i:=private.informal_plan_input(p_input);
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_request::text,0));
 select * into p from public.informal_plans where owner_id=auth.uid() and request_id=p_request;
 if found then if p.original_input<>i then raise exception 'That request was used for a different catch-up. Start a new catch-up.'; end if; return p.id; end if;
 perform private.check_informal_plan_input(i);
 insert into public.informal_plans(owner_id,request_id,original_input,title,details,place,starts_at,ends_at,audience_chapter_id)
 values(auth.uid(),p_request,i,i->>'title',i->>'details',i->>'place',(i->>'starts_at')::timestamptz,(i->>'ends_at')::timestamptz,(i->>'audience_chapter_id')::uuid) returning id into result;
 return result;
end $$;
create function public.edit_informal_plan(p_id uuid,p_revision int,p_input jsonb) returns void language plpgsql security definer set search_path='' as $$
declare p public.informal_plans%rowtype; i jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into p from public.informal_plans where id=p_id for update;
 if not found then raise exception 'That catch-up is unavailable.'; end if;
 if p.owner_id<>auth.uid() then raise exception 'Only the member who posted it can do that.'; end if;
 perform private.require_open_informal_plan(p);
 if p_revision is distinct from p.revision then raise exception 'This catch-up changed. Refresh before trying again.'; end if;
 i:=private.informal_plan_input(p_input); perform private.check_informal_plan_input(i,p);
 update public.informal_plans set title=i->>'title',details=i->>'details',place=i->>'place',starts_at=(i->>'starts_at')::timestamptz,ends_at=(i->>'ends_at')::timestamptz,
 revision=revision+1,updated_at=clock_timestamp() where id=p_id;
end $$;
create function public.answer_informal_plan(p_id uuid,p_revision int,p_answer text) returns void language plpgsql security definer set search_path='' as $$
declare p public.informal_plans%rowtype; previous text;
begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into p from public.informal_plans where id=p_id for update;
 if not found or not private.can_read_informal_plan(p_id) or (p.audience_chapter_id is not null and p.audience_chapter_id is distinct from private.chapter_of(auth.uid())) then raise exception 'That catch-up is unavailable.'; end if;
 if p_answer is not null and p_answer not in ('in','maybe','out') then raise exception 'Choose an answer.'; end if;
 perform private.require_open_informal_plan(p);
 select answer into previous from public.informal_plan_answers where plan_id=p_id and member_id=auth.uid();
 if previous is not distinct from p_answer then return; end if;
 if p_revision is distinct from p.revision then raise exception 'This catch-up changed. Refresh before trying again.'; end if;
 if p_answer is null then delete from public.informal_plan_answers where plan_id=p_id and member_id=auth.uid();
 else
  insert into public.informal_plan_answers(plan_id,member_id,answer) values(p_id,auth.uid(),p_answer)
  on conflict(plan_id,member_id) do update set answer=excluded.answer,updated_at=clock_timestamp();
  if p.owner_id<>auth.uid() then update public.informal_plans set schedule_locked=true where id=p_id; end if;
 end if;
end $$;
create function public.cancel_informal_plan(p_id uuid,p_revision int) returns void language plpgsql security definer set search_path='' as $$
declare p public.informal_plans%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into p from public.informal_plans where id=p_id for update;
 if not found then raise exception 'That catch-up is unavailable.'; end if;
 if p.owner_id<>auth.uid() then raise exception 'Only the member who posted it can do that.'; end if;
 if p.cancelled_at is not null then return; end if;
 perform private.require_open_informal_plan(p);
 if p_revision is distinct from p.revision then raise exception 'This catch-up changed. Refresh before trying again.'; end if;
 update public.informal_plans set cancelled_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() where id=p_id;
end $$;
revoke all on function private.can_read_informal_plan(uuid,boolean),private.informal_plan_input(jsonb),private.check_informal_plan_input(jsonb,public.informal_plans),private.require_open_informal_plan(public.informal_plans) from public,anon,authenticated;
revoke all on function public.informal_plan(uuid),public.informal_plans_page(text,text,int),public.create_informal_plan(uuid,jsonb),public.edit_informal_plan(uuid,int,jsonb),public.answer_informal_plan(uuid,int,text),public.cancel_informal_plan(uuid,int) from public,anon,authenticated;
grant execute on function public.informal_plan(uuid),public.informal_plans_page(text,text,int),public.create_informal_plan(uuid,jsonb),public.edit_informal_plan(uuid,int,jsonb),public.answer_informal_plan(uuid,int,text),public.cancel_informal_plan(uuid,int) to authenticated;
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check(kind in ('listing','build_update','nomination','mechanic','profile','help_post','informal_plan'));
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
  elsif p_kind = 'informal_plan' then
    select true,p.owner_id,p.taken_down_at is not null,concat_ws(E'\n',p.title,p.details,p.place)
    into present,author,gone,snapshot from public.informal_plans p where p.id=p_target and private.can_read_informal_plan(p.id,false);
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
  if p_kind is null or p_kind not in ('listing', 'build_update', 'nomination', 'mechanic', 'profile', 'help_post', 'informal_plan') then
    raise exception 'Pick what you’re reporting.';
  end if;
  select * into t from private.content_report_target(p_kind, p_target);
  if not t.present then
    raise exception '%', case p_kind
      when 'informal_plan' then 'That catch-up is unavailable.' when 'help_post' then 'That post is no longer available.' when 'listing' then 'No such listing.' when 'build_update' then 'No such update.'
      when 'nomination' then 'No such nomination.' when 'mechanic' then 'No such workshop.'
      else 'That member no longer exists.' end;
  end if;
  if t.gone then
    raise exception '%', case p_kind
      when 'informal_plan' then 'That catch-up is unavailable.' when 'help_post' then 'That post has been taken down.' when 'listing' then 'That listing has been taken down.' when 'build_update' then 'That update has been taken down.'
      when 'nomination' then 'That nomination has been withdrawn.' when 'mechanic' then 'That workshop is off the list.'
      else 'They’re not an approved member.' end;
  end if;
  if t.author = me then
    raise exception '%', case p_kind
      when 'informal_plan' then 'You can’t report your own catch-up.' when 'help_post' then 'You can’t report your own post.' when 'listing' then 'You can’t report your own listing.' when 'build_update' then 'You can’t report your own update.'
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
    if r.kind = 'informal_plan' then
      update public.informal_plans set taken_down_at=now(),updated_at=now(),revision=revision+1 where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'help_post' then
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
