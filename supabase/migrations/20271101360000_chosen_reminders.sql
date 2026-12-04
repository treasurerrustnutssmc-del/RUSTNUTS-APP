begin;
-- The lock order for member reads/writes is auth -> member -> authority -> preferences.
-- Workers lock only preferences. Source visibility and destinations share the final statement snapshot.
create table private.chosen_reminder_authority (
  member_id uuid primary key references auth.users(id) on delete cascade,
  consent_epoch uuid not null default gen_random_uuid()
);
create table private.chosen_reminder_prefs (
  member_id uuid primary key references private.chosen_reminder_authority(member_id) on delete cascade,
  service_enabled_at timestamptz,
  borrowed_enabled_at timestamptz,
  revision integer not null check (revision > 0),
  last_claimed_day date,
  open_key uuid,
  check (open_key is null or last_claimed_day is not null)
);
create table private.chosen_reminder_gate (
  singleton boolean primary key default true check (singleton),
  first_club_day date check (isfinite(first_club_day))
);
insert into private.chosen_reminder_gate default values;
alter table private.chosen_reminder_authority enable row level security;
alter table private.chosen_reminder_prefs enable row level security;
alter table private.chosen_reminder_gate enable row level security;
revoke all on private.chosen_reminder_authority, private.chosen_reminder_prefs, private.chosen_reminder_gate
  from public, anon, authenticated, service_role;

create function private.chosen_service_allowed(m public.members) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(m.account_deleted_on is null and m.approval='approved'
    and (m.status='family' or m.posting_rules_accepted_on is not null and isfinite(m.posting_rules_accepted_on)),false)
$$;

create function private.chosen_access_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid := coalesce(new.id,old.id);
  old_service boolean := false;
  old_borrowed boolean := false;
  service boolean := false;
  borrowed boolean := false;
begin
  if tg_op <> 'INSERT' then
    old_service := private.chosen_service_allowed(old);
    old_borrowed := old_service and old.status <> 'family';
  end if;
  if tg_op <> 'DELETE' then
    service := private.chosen_service_allowed(new);
    borrowed := service and new.status <> 'family';
  end if;
  if (old_service,old_borrowed) is distinct from (service,borrowed) then
    update private.chosen_reminder_authority set consent_epoch=gen_random_uuid() where member_id=recipient;
    if found then
      update private.chosen_reminder_prefs set
        -- An exhausted integer generation must never block suspension/erasure. Its fresh
        -- epoch fences all old commands, so restart that generation's revision at one.
        revision=case when revision=2147483647 then 1
          when (not service and service_enabled_at is not null) or (not borrowed and borrowed_enabled_at is not null)
          then revision+1 else revision end,
        service_enabled_at=case when service then service_enabled_at end,
        borrowed_enabled_at=case when borrowed then borrowed_enabled_at end,
        open_key=null
      where member_id=recipient;
    end if;
  end if;
  return null;
end $$;
create trigger chosen_access_change after update of approval,status,posting_rules_accepted_on,account_deleted_on
  or insert or delete on public.members for each row execute function private.chosen_access_change();

create function private.chosen_delivery_available(day date) returns boolean
language sql stable set search_path = '' as $$
  select private.push_enabled() and exists(select from private.chosen_reminder_gate where first_club_day <= day)
$$;

create function private.chosen_due(p private.chosen_reminder_prefs, day date, starts_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from auth.users u join public.members m on m.id=u.id
    where u.id=p.member_id and private.chosen_service_allowed(m) and (
      (p.service_enabled_at < starts_at and exists (
        select from public.bike_maintenance_books b
        join public.bikes k on k.id=b.bike_id and k.member_id=b.owner_id
        join public.bike_maintenance_tasks t on t.book_id=b.id
        where b.owner_id=u.id and b.archived_at is null and t.completed_at is null and t.due_on=day
      )) or (m.status <> 'family' and p.borrowed_enabled_at < starts_at and exists (
        select from public.lending_loans l join public.lending_items i on i.id=l.item_id
        where l.borrower_id=u.id and l.borrower_visible and l.state='out' and l.handed_over_at is not null
          and l.due_on=day and private.lending_pair(i,l)
      ))
    )
  )
$$;

-- Isolate the wall-clock read from statement start: a member RPC can wait across midnight.
create function private.chosen_now() returns timestamptz language sql volatile set search_path = '' as $$
  select clock_timestamp()
$$;
create function private.chosen_snapshot(p_member uuid,p_epoch uuid,p_key uuid) returns jsonb
language sql volatile set search_path = '' as $$
  with today as (select private.club_date(private.chosen_now()) as day)
  select jsonb_build_object('memberId',p_member,'consentEpoch',p_epoch,'revision',coalesce(p.revision,0),
    'service',p.service_enabled_at is not null,'borrowed',p.borrowed_enabled_at is not null,
    'delivery',case when private.chosen_delivery_available(d.day) then 'available' else 'held' end,
    'tap',case when p_key is null then 'direct'
      when p_key=p.open_key and p.last_claimed_day=d.day
        and private.chosen_due(p,d.day,(d.day+time '09:00') at time zone 'Australia/Melbourne') then 'accepted'
      else 'unavailable' end)
  from today d left join private.chosen_reminder_prefs p on p.member_id=p_member
$$;

-- All arguments to the private entry are supplied by the two fixed public wrappers.
create function private.chosen_member_request(writing boolean,open_key uuid,category text,enabled boolean,
  expected_epoch uuid,expected_revision integer) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  me uuid := auth.uid();
  m public.members;
  epoch uuid;
  newly_issued boolean;
  p private.chosen_reminder_prefs;
  instant timestamptz;
begin
  perform from auth.users u where u.id=me for key share;
  if not found then raise exception 'D09_ACCOUNT'; end if;
  select * into m from public.members where id=me for share;
  if not found or not private.chosen_service_allowed(m) then raise exception 'D09_ACCOUNT'; end if;
  if writing then
    if category is null or category not in ('service','borrowed') or enabled is null or expected_epoch is null
      or expected_revision is null or expected_revision < 0 then raise exception 'D09_INVALID'; end if;
    if category='borrowed' and m.status='family' then raise exception 'D09_CATEGORY'; end if;
  end if;
  insert into private.chosen_reminder_authority(member_id) values(me) on conflict do nothing;
  newly_issued := found;
  select consent_epoch into strict epoch from private.chosen_reminder_authority where member_id=me for update;
  if not writing then return private.chosen_snapshot(me,epoch,open_key); end if;

  select * into p from private.chosen_reminder_prefs where member_id=me for update;
  if newly_issued or epoch <> expected_epoch or coalesce(p.revision,0) <> expected_revision then
    return jsonb_build_object('outcome','conflict','snapshot',private.chosen_snapshot(me,epoch,null));
  end if;
  if expected_revision=2147483647 then raise exception 'D09_INVALID'; end if;
  instant := private.chosen_now();
  if category='service' then
    p.service_enabled_at := case when enabled then coalesce(p.service_enabled_at,instant) end;
  else
    p.borrowed_enabled_at := case when enabled then coalesce(p.borrowed_enabled_at,instant) end;
  end if;
  insert into private.chosen_reminder_prefs(member_id,service_enabled_at,borrowed_enabled_at,revision)
    values(me,p.service_enabled_at,p.borrowed_enabled_at,expected_revision+1)
    on conflict (member_id) do update set service_enabled_at=excluded.service_enabled_at,
      borrowed_enabled_at=excluded.borrowed_enabled_at,revision=excluded.revision,open_key=null;
  return jsonb_build_object('outcome','saved','snapshot',private.chosen_snapshot(me,epoch,null));
end $$;

create function public.my_chosen_reminders(p_open_key uuid default null) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select private.chosen_member_request(false,p_open_key,null,null,null,null)
$$;
create function public.set_chosen_reminder(p_category text,p_enabled boolean,p_expected_epoch uuid,p_expected_revision integer)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select private.chosen_member_request(true,null,p_category,p_enabled,p_expected_epoch,p_expected_revision)
$$;

create function private.chosen_token(token text) returns boolean language sql immutable strict set search_path = '' as $$
  select octet_length(token) between 1 and 256 and token collate "C" ~
    '\A(Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]|[A-Za-z0-9]{8}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{12})\Z'
$$;

create function private.chosen_window(instant timestamptz)
returns table(day date,starts_at timestamptz,ends_at timestamptz) language sql stable set search_path = '' as $$
  select d, s, s+interval '15 minutes'
  from (select private.club_date(instant) d) dates
  cross join lateral (select (d+time '09:00') at time zone 'Australia/Melbourne' s) bounds
  where instant >= s and instant < s+interval '15 minutes'
$$;
-- A second VOLATILE SQL command gets its own READ COMMITTED snapshot, after selection/locking.
create function private.chosen_finish_claims(locked_ids uuid[],p_test_at timestamptz) returns jsonb
language sql volatile set search_path = '' as $$
  with window_now as materialized (
    select * from private.chosen_window(coalesce(p_test_at,private.chosen_now()))
  ), eligible as materialized (
    select p.member_id,w.day,w.ends_at,phones.tokens
    from private.chosen_reminder_prefs p cross join window_now w
    cross join lateral (
      select array(select d.token from public.push_devices d
        where d.member_id=p.member_id and private.chosen_token(d.token)
        order by d.updated_at desc,d.token collate "C" limit 5) tokens
    ) phones
    where p.member_id=any(locked_ids) and private.chosen_delivery_available(w.day)
      and (p.last_claimed_day is null or p.last_claimed_day < w.day)
      and private.chosen_due(p,w.day,w.starts_at) and cardinality(phones.tokens)>0
  ), claimed as (
    update private.chosen_reminder_prefs p set last_claimed_day=e.day, open_key=gen_random_uuid()
    from eligible e where p.member_id=e.member_id
    returning jsonb_build_object('openKey',p.open_key,'expiresAt',extract(epoch from e.ends_at)::bigint,
      'tokens',e.tokens,'sound',private.alert_sound_for(p.member_id)) as claim
  )
  select jsonb_build_object('claims',coalesce(jsonb_agg(claim),'[]'::jsonb)) from claimed
$$;
create function private.take_chosen_due_at(p_test_at timestamptz default null) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare locked_ids uuid[];
begin
  select array(
    select p.member_id from private.chosen_reminder_prefs p
    cross join private.chosen_window(coalesce(p_test_at,private.chosen_now())) w
    where private.chosen_delivery_available(w.day) and (p.last_claimed_day is null or p.last_claimed_day < w.day)
      and private.chosen_due(p,w.day,w.starts_at)
      and exists(select from public.push_devices d where d.member_id=p.member_id and private.chosen_token(d.token))
    order by p.member_id limit 10 for update of p skip locked
  ) into locked_ids;
  if cardinality(locked_ids)=0 then return '{"claims":[]}'; end if;
  return private.chosen_finish_claims(locked_ids,p_test_at);
end $$;
create function public.take_chosen_due_reminders() returns jsonb language sql volatile security definer set search_path = '' as $$
  select private.take_chosen_due_at(null)
$$;

revoke all on function private.chosen_service_allowed(public.members),private.chosen_access_change(),
  private.chosen_delivery_available(date),private.chosen_due(private.chosen_reminder_prefs,date,timestamptz),
  private.chosen_snapshot(uuid,uuid,uuid),private.chosen_member_request(boolean,uuid,text,boolean,uuid,integer),
  private.chosen_now(),private.chosen_token(text),private.chosen_window(timestamptz),private.chosen_finish_claims(uuid[],timestamptz),
  private.take_chosen_due_at(timestamptz),public.my_chosen_reminders(uuid),
  public.set_chosen_reminder(text,boolean,uuid,integer),public.take_chosen_due_reminders()
  from public,anon,authenticated,service_role;
grant execute on function public.my_chosen_reminders(uuid),public.set_chosen_reminder(text,boolean,uuid,integer) to authenticated;
grant execute on function public.take_chosen_due_reminders() to service_role;
commit;
