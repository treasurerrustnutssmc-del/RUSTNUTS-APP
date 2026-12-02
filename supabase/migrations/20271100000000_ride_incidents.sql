-- Confidential records under clauses 7.6–7.9. Attendance, chat, ride alerts and
-- sign-ins have no links or triggers here. Opening a ride or an empty list writes nothing.
create table private.ride_incidents (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id),
  reported_by uuid references public.members(id) on delete set null,
  captain_principal uuid references public.members(id) on delete set null,
  recorded_at timestamptz not null default now(),
  request_id uuid not null,
  entry jsonb not null,
  unique (reported_by, request_id)
);
create index ride_incidents_by_ride on private.ride_incidents(ride_id, recorded_at desc);
create index ride_incidents_captain on private.ride_incidents(captain_principal);
alter table private.ride_incidents enable row level security;
revoke all on private.ride_incidents from public, anon, authenticated;

-- Return the current user's authority and the captain whose duty is being carried
-- out. A later volunteer taking a crew spot cannot browse their predecessor's reports.
create function private.ride_incident_duty(p_ride uuid)
returns table(authority text, principal uuid) language sql stable security definer set search_path = '' as $$
  with active as (
    -- Through the acting-roles view (acting_test.sql guards direct reads of positions).
    select * from private.held_positions where started_on <= private.club_date()
  ), duty as (
    select p.* from active p where not exists (select 1 from active c where c.covers = p.id)
  ), chapter_presidents as (
    -- The president (including formal acting cover) who carries this chapter on the NEC.
    -- Section 11.2 requires the Presidency itself; a vacant seat never promotes a VP here.
    select distinct on (p.chapter_id) p.chapter_id,p.member_id from duty p
    left join active original on original.id = p.covers and p.acting_vote is null
    where p.role = 'president' and not exists
      (select 1 from duty c where c.role = 'nec_chair' and c.member_id = p.member_id)
    order by p.chapter_id,coalesce(original.started_on,p.started_on) desc,p.id
  ), event as (
    select ch.id as chapter, rc.member_id as assigned, coalesce(ch.id,m.chapter_id) as seat_chapter
    from public.rides r
    left join public.chapters ch on r.category in ('west','north') and ch.slug = r.category::text
    left join public.ride_crew rc on rc.ride_id = r.id and rc.role = 'road_captain'
    left join public.members m on m.id = rc.member_id
    where r.id = p_ride and private.is_approved_member()
  ), lead as (
    select e.chapter, coalesce(cover.member_id, e.assigned, seat.member_id) as captain,
      coalesce(e.assigned, original.member_id, seat.member_id) as principal
    from event e
    left join lateral (
      select p.* from active p where p.role = 'road_captain' and p.chapter_id = e.seat_chapter
        and (case when e.assigned is not null then p.member_id = e.assigned
          else exists(select 1 from duty d where d.id = p.id) end)
      order by p.started_on desc, p.id limit 1
    ) seat on true
    left join active original on original.id = seat.covers
    left join duty cover on cover.covers = seat.id and cover.role = seat.role and cover.chapter_id = seat.chapter_id
  )
  select case when l.captain = auth.uid() then 'captain'
    when exists (select 1 from duty p where p.member_id = auth.uid() and (
      (p.chapter_id = l.chapter and p.role in ('road_captain','sergeant_at_arms','vice_president','president'))
      or (p.chapter_id is null and p.role = 'nec_chair')
      or (p.role = 'president' and exists (select 1 from chapter_presidents n where n.chapter_id=p.chapter_id and n.member_id=p.member_id))
    )) then 'escalation' end, l.principal from lead l;
$$;
revoke all on function private.ride_incident_duty(uuid) from public, anon, authenticated;

create function public.list_ride_incidents(p_ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor record;
begin
  select * into actor from private.ride_incident_duty(p_ride);
  if actor.authority is null then raise insufficient_privilege using message = 'This ride’s incident records are restricted.'; end if;
  return (select coalesce(jsonb_agg(i.entry || jsonb_build_object('id',i.id,'recordedBy',i.reported_by,'recordedAt',i.recorded_at)
      order by i.recorded_at desc,i.id),'[]')
    from private.ride_incidents i where i.ride_id = p_ride and
      (i.reported_by = auth.uid() or (actor.authority = 'captain' and i.captain_principal = actor.principal)));
end $$;

create function public.record_ride_incident(p_ride uuid, p_request uuid, p_date date, p_time text, p_place text,
  p_facts text, p_actions text, p_follow_up text, p_escalation text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor record; payload jsonb; saved uuid; prev private.ride_incidents%rowtype;
begin
  -- Crew updates take this same ride lock. Capture authority and the responsible captain together.
  perform 1 from public.rides where id = p_ride for share;
  select * into actor from private.ride_incident_duty(p_ride);
  if actor.authority is null then raise insufficient_privilege using message = 'This ride’s incident records are restricted.'; end if;
  if p_request is null then raise invalid_parameter_value using message = 'Reopen the form and try again.'; end if;
  if p_date is null or not isfinite(p_date) or p_date < date '0001-01-01' or p_date > private.club_date() then
    raise invalid_parameter_value using message = 'Enter the date the incident happened, up to today.'; end if;
  select jsonb_object_agg(field, regexp_replace(coalesce(value,''),'^[[:space:]]+|[[:space:]]+$','','g'))
    || jsonb_build_object('occurredOn',p_date) into payload
  from (values ('time',p_time), ('place',p_place), ('facts',p_facts), ('actions',p_actions),
               ('followUp',p_follow_up), ('escalation',p_escalation)) fields(field,value);
  if payload->>'time' = '' then raise invalid_parameter_value using message = 'Give the time, even an estimate, or write “unknown”.'; end if;
  if payload->>'place' = '' then raise invalid_parameter_value using message = 'Describe where it happened.'; end if;
  if payload->>'facts' = '' then raise invalid_parameter_value using message = 'Describe what you saw or were told.'; end if;
  if payload->>'actions' = '' then raise invalid_parameter_value using message = 'Record what was done at the time.'; end if;
  if actor.authority = 'escalation' and payload->>'escalation' = '' then
    raise invalid_parameter_value using message = 'Record why you stepped in.'; end if;
  if exists (select 1 from (values ('time',80),('place',240),('facts',3000),('actions',2000),
      ('followUp',1600),('escalation',600)) bounds(field,cap) where length(payload->>field) > cap) then
    raise invalid_parameter_value using message = 'One entry is too long. Shorten it and try again.'; end if;

  insert into private.ride_incidents(ride_id, reported_by, captain_principal, request_id, entry)
    values (p_ride, auth.uid(), case when actor.authority = 'captain' then actor.principal end, p_request, payload)
    on conflict (reported_by, request_id) do nothing returning id into saved;
  if saved is not null then return saved; end if;
  select * into strict prev from private.ride_incidents where reported_by = auth.uid() and request_id = p_request;
  if prev.ride_id <> p_ride or prev.entry <> payload then
    raise invalid_parameter_value using message = 'This report has already been saved. Reopen it to check what was recorded.'; end if;
  return prev.id;
end $$;
revoke all on function public.record_ride_incident(uuid,uuid,date,text,text,text,text,text,text),
  public.list_ride_incidents(uuid) from public,anon,authenticated;
grant execute on function public.record_ride_incident(uuid,uuid,date,text,text,text,text,text,text),
  public.list_ride_incidents(uuid) to authenticated;

-- The public calendar drops finished rides at Melbourne midnight. Return only the names
-- and dates a responsible officer needs. A month is one page, never a filing deadline.
create function public.earlier_incident_rides(p_until date, p_ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare end_day date := least(coalesce(p_until,private.club_date()-1),private.club_date()-1);
begin
  if not private.is_approved_member() then return jsonb_build_object('rides','[]'::jsonb,'earlier',null); end if;
  -- Most members hold no relevant seat and have never captained a ride. Avoid inspecting
  -- the historical calendar in that case. The per-event duty check remains authoritative.
  if not exists (select 1 from public.ride_crew where member_id=auth.uid() and role='road_captain')
    and not exists (select 1 from private.held_positions where member_id=auth.uid() and started_on <= private.club_date()
      and role in ('road_captain','sergeant_at_arms','vice_president','president','nec_chair')) then
    return jsonb_build_object('rides','[]'::jsonb,'earlier',null);
  end if;
  return (
    with candidates as (
      select r.id,r.title,r.starts_at,private.club_date(coalesce(r.ends_at -
        (case when r.all_day then interval '1 millisecond' else interval '0' end),r.starts_at)) as finished
      from public.rides r where (p_ride is null or r.id = p_ride)
        and r.starts_at < ((end_day+1)::timestamp at time zone 'Australia/Melbourne')
    ), eligible as (
      select r.*,a.authority from candidates r cross join lateral private.ride_incident_duty(r.id) a
      where r.finished <= end_day and a.authority is not null
    )
    select jsonb_build_object('rides',coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'startsAt',starts_at,
      'authority',authority) order by starts_at desc,id)
      filter (where p_ride is not null or finished >= end_day-29),'[]'::jsonb),
      'earlier',max(finished) filter (where p_ride is null and finished < end_day-29)) from eligible
  );
end $$;
revoke all on function public.earlier_incident_rides(date,uuid) from public,anon,authenticated;
grant execute on function public.earlier_incident_rides(date,uuid) to authenticated;
