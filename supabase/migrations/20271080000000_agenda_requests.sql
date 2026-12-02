-- Ask for an agenda item (Jeff, 2 Dec 2026). A member asks for something to go on a meeting's
-- agenda; whoever runs the meeting (its chapter's board, or the NEC for whole-club meetings) adds it
-- to the end of the agenda or declines it, and the member hears either way. The same rules, order and
-- words as src/domain/agendaRequests.ts.
-- Spec: docs/superpowers/specs/2026-12-02-agenda-requests-design.md

create table public.agenda_requests (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  details text check (length(details) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'added', 'declined')),
  note text check (length(note) <= 300),
  answered_by uuid references public.members(id) on delete set null,
  answered_at timestamptz,
  -- The moment it was asked, not the transaction's start, so two in one go keep their order.
  created_at timestamptz not null default clock_timestamp()
);
create index agenda_requests_meeting_idx on public.agenda_requests (meeting_id, created_at);
create index agenda_requests_member_idx on public.agenda_requests (member_id);
create index agenda_requests_answered_by_idx on public.agenda_requests (answered_by);

-- Sees the meeting: any approved member for a members' meeting, the board (and the Auditor) for a
-- board or NEC one. The same as canSeeMeeting and club_business's meetings.
create or replace function private.sees_meeting(m public.meetings)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_approved_member() and (m.kind not in ('board', 'nec') or private.reviews_scope(m.chapter_id));
$$;

-- Your own, or any on a meeting you run.
create or replace function private.sees_agenda_request(p_member uuid, p_meeting uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_approved_member() and (
    p_member = auth.uid()
    or exists (select 1 from public.meetings m where m.id = p_meeting and private.runs_scope(m.chapter_id)));
$$;
revoke all on function private.sees_meeting(public.meetings), private.sees_agenda_request(uuid, uuid) from public, anon;
grant execute on function private.sees_meeting(public.meetings), private.sees_agenda_request(uuid, uuid) to authenticated;

alter table public.agenda_requests enable row level security;
revoke all on public.agenda_requests from public, anon, authenticated;
grant select on public.agenda_requests to authenticated;
create policy agenda_requests_own_or_runner on public.agenda_requests for select to authenticated
  using (private.sees_agenda_request(member_id, meeting_id));

-- A member asks. Refusals in the app's order and words.
create or replace function public.ask_agenda_item(p_meeting uuid, p_title text, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me public.members%rowtype;
  m public.meetings%rowtype;
  v_title text := trim(coalesce(p_title, ''));
  v_details text := nullif(trim(coalesce(p_details, '')), '');
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into me from public.members where id = auth.uid();
  if not found or me.approval <> 'approved' then raise exception 'Only approved members can do that.'; end if;
  if me.status = 'family' then raise exception 'Family members can’t add to the agenda.'; end if;
  select * into m from public.meetings where id = p_meeting;
  if not found or not private.sees_meeting(m) then raise exception 'No such meeting.'; end if;
  if m.cancelled_at is not null then raise exception 'That meeting was cancelled.'; end if;
  if now() >= m.starts_at then raise exception 'That meeting has started. Ask for it at the next one.'; end if;
  if v_title = '' then raise exception 'Say what you’d like discussed.'; end if;
  if length(v_title) > 80 then raise exception 'Keep the item to 80 characters.'; end if;
  if length(v_details) > 500 then raise exception 'Keep the details to 500 characters.'; end if;
  -- One at a time, so two sent together can't both squeeze under the limit.
  perform pg_advisory_xact_lock(hashtext('agenda_requests:' || auth.uid()::text || ':' || p_meeting::text));
  if (select count(*) from public.agenda_requests r
      where r.meeting_id = p_meeting and r.member_id = auth.uid() and r.status = 'waiting') >= 3 then
    raise exception 'You’ve three waiting for this meeting. Give the board a chance to answer them.';
  end if;
  insert into public.agenda_requests (meeting_id, member_id, title, details)
  values (p_meeting, auth.uid(), v_title, v_details)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.ask_agenda_item(uuid, text, text) from public, anon;
grant execute on function public.ask_agenda_item(uuid, text, text) to authenticated;

-- The member takes back their own request while it waits.
create or replace function public.withdraw_agenda_item(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.agenda_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.agenda_requests where id = p_id for update;
  if not found or r.member_id <> auth.uid() then raise exception 'No such request.'; end if;
  if r.status <> 'waiting' then raise exception 'The board has already answered that one.'; end if;
  delete from public.agenda_requests where id = p_id;
end;
$$;
revoke all on function public.withdraw_agenda_item(uuid) from public, anon;
grant execute on function public.withdraw_agenda_item(uuid) to authenticated;

-- Whoever runs the meeting adds it to the end of the agenda (p_add true) or declines it, with an
-- optional reason. An added item reads "Raised by <road name>." and the details, as addedAgendaItem.
create or replace function public.answer_agenda_item(p_id uuid, p_add boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.agenda_requests%rowtype;
  m public.meetings%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  who text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.agenda_requests where id = p_id for update;
  if not found then raise exception 'No such request.'; end if;
  -- The meeting row is locked too, so two adds land one after the other. (A save_meeting from an Edit
  -- screen opened before the add still writes its own list; the board's list then shows the item as
  -- added but missing from the agenda, so it's seen and put back.)
  select * into m from public.meetings where id = r.meeting_id for update;
  perform private.require_scope(m.chapter_id);
  if r.status <> 'waiting' then raise exception 'The board has already answered that one.'; end if;
  -- A cancelled meeting's requests can still be declined, so none is left waiting for ever.
  if coalesce(p_add, false) and m.cancelled_at is not null then raise exception 'That meeting was cancelled.'; end if;
  if coalesce(p_add, false) and now() >= m.starts_at then
    raise exception 'The meeting has started, so it can’t go on the agenda now. Decline it instead.';
  end if;
  if length(v_note) > 300 then raise exception 'Keep the reason to 300 characters.'; end if;

  if coalesce(p_add, false) then
    who := (select private.short_name(x) from public.members x where x.id = r.member_id);
    update public.meetings
    set agenda = coalesce(agenda, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'title', r.title,
      'notes', 'Raised by ' || who || '.' || coalesce(' ' || r.details, '')))
    where id = m.id;
  end if;
  update public.agenda_requests
  set status = case when coalesce(p_add, false) then 'added' else 'declined' end,
      note = case when coalesce(p_add, false) then null else v_note end,
      answered_by = auth.uid(), answered_at = now()
  where id = p_id;
end;
$$;
revoke all on function public.answer_agenda_item(uuid, boolean, text) from public, anon;
grant execute on function public.answer_agenda_item(uuid, boolean, text) to authenticated;

-- What the caller may see, with the asker's road (or first) name and the meeting's chapter.
-- Waiting first, then oldest first.
create or replace function public.list_agenda_requests()
returns table (id uuid, meeting_id uuid, chapter_id uuid, member_id uuid, member_name text, title text, details text,
               status text, note text, answered_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.meeting_id, mt.chapter_id, r.member_id, private.short_name(m), r.title, r.details,
         r.status, r.note, r.answered_at, r.created_at
  from public.agenda_requests r
  join public.meetings mt on mt.id = r.meeting_id
  join public.members m on m.id = r.member_id
  where private.sees_agenda_request(r.member_id, r.meeting_id)
  order by (r.status = 'waiting') desc, r.created_at, r.id;
$$;
revoke all on function public.list_agenda_requests() from public, anon;
grant execute on function public.list_agenda_requests() to authenticated;

-- A new request: the scope's Secretary hears (chapter Secretary, or NEC Secretary for a whole-club
-- meeting), or everyone who runs it when no Secretary is seated. Their "approvals" setting, like a
-- join request. Never the asker. Tapping opens the meeting.
create or replace function private.push_agenda_asked()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings%rowtype;
  who text := (select private.short_name(x) from public.members x where x.id = new.member_id);
  runners uuid[];
  secretaries uuid[];
begin
  select * into m from public.meetings where id = new.meeting_id;
  if m.chapter_id is null then
    select array_agg(distinct d.member_id) into runners from private.duty_positions d
      where d.role in ('nec_chair', 'nec_secretary', 'president');
    select array_agg(distinct d.member_id) into secretaries from private.duty_positions d where d.role = 'nec_secretary';
  else
    select array_agg(distinct h.member_id) into runners from private.held_positions h
      where h.chapter_id = m.chapter_id
        and h.role in ('president', 'vice_president', 'secretary', 'treasurer', 'sergeant_at_arms', 'road_captain');
    select array_agg(distinct h.member_id) into secretaries from private.held_positions h
      where h.chapter_id = m.chapter_id and h.role = 'secretary';
  end if;

  -- Who can hear: approved, not Family, not the asker, "approvals" on. The Secretary if one of them
  -- can, otherwise everyone who runs the meeting.
  with can_hear as (
    select k.id from public.members k
    left join public.notification_prefs p on p.member_id = k.id
    where k.id = any(runners || coalesce(secretaries, '{}'))
      and k.approval = 'approved' and k.status <> 'family' and k.id <> new.member_id
      and coalesce(p.approvals, true)
  ), hears as (
    select id from can_hear where id = any(coalesce(secretaries, '{}'))
    union all
    select id from can_hear where not exists (select 1 from can_hear c where c.id = any(coalesce(secretaries, '{}')))
      and id = any(coalesce(runners, '{}'))
  )
  insert into private.push_outbox (member_id, dedupe_key, title, body, data)
  select distinct h.id, 'agenda-asked:' || new.id, 'Agenda item asked for',
    who || ' asked for “' || left(new.title, 60) || '” at ' || m.title || '.',
    jsonb_build_object('kind', 'agenda', 'meetingId', m.id)
  from hears h
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end;
$$;
create trigger agenda_requests_push_asked after insert on public.agenda_requests
  for each row execute function private.push_agenda_asked();

-- An answer: the member who asked hears, whatever their settings (it's their own request).
create or replace function private.push_agenda_answered()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m_title text := (select m.title from public.meetings m where m.id = new.meeting_id);
begin
  if new.status <> old.status and new.status in ('added', 'declined') then
    insert into private.push_outbox (member_id, dedupe_key, title, body, data)
    values (new.member_id, 'agenda-answered:' || new.id,
      case when new.status = 'added' then 'On the agenda' else 'Not on the agenda this time' end,
      case when new.status = 'added'
        then '“' || left(new.title, 60) || '” is on the agenda for ' || m_title || '.'
        else '“' || left(new.title, 60) || '” won’t be on the agenda for ' || m_title || '.'
          || coalesce(' ' || left(new.note, 80), '') end,
      jsonb_build_object('kind', 'agenda', 'meetingId', new.meeting_id))
    on conflict (member_id, dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger agenda_requests_push_answered after update on public.agenda_requests
  for each row execute function private.push_agenda_answered();

-- Delete my account: their requests go with them.
create or replace function private.forget_agenda_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_deleted_on is not null and old.account_deleted_on is null then
    delete from public.agenda_requests where member_id = new.id;
  end if;
  return new;
end;
$$;
create trigger members_forget_agenda_requests after update of account_deleted_on on public.members
  for each row execute function private.forget_agenda_requests();

revoke all on function private.push_agenda_asked(), private.push_agenda_answered(), private.forget_agenda_requests()
  from public, anon, authenticated;
