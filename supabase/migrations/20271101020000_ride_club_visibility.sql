-- One ride, multiple descriptive labels. Category remains the organising authority.
-- Nullable labels retain legacy payload semantics; guests_welcome is informational only.
alter table public.rides
  add column if not exists labels public.ride_category[],
  add column if not exists guests_welcome boolean not null default false;

create or replace function private.ride_labels_valid(p_category public.ride_category, p_labels public.ride_category[])
returns boolean language sql immutable set search_path = '' as $$
  select case when p_labels is null then true
    when coalesce(array_ndims(p_labels), 0) <> 1 or cardinality(p_labels) = 0 then false
    else coalesce(array_position(p_labels, null) is null
    and cardinality(p_labels) = (select count(distinct x) from unnest(p_labels) x)
    and not (p_labels @> array['north','west']::public.ride_category[])
    and not (p_labels @> array['supported','non_nuts']::public.ride_category[])
    and p_category = (select x from unnest(p_labels) x order by x limit 1), false) end;
$$;
create or replace function private.canonical_ride_labels(p_labels public.ride_category[])
returns public.ride_category[] language sql immutable set search_path = '' as $$
  select case when p_labels is null then null else array(select x from unnest(p_labels) x order by x) end;
$$;
create or replace function private.ride_labels(r public.rides)
returns public.ride_category[] language sql immutable set search_path = '' as $$
  select coalesce(r.labels, array[r.category]);
$$;
create or replace function private.external_ride_label(r public.rides)
returns public.ride_category language sql immutable set search_path = '' as $$
  select case when 'supported' = any(private.ride_labels(r)) then 'supported'::public.ride_category
    when 'non_nuts' = any(private.ride_labels(r)) then 'non_nuts'::public.ride_category end;
$$;
revoke all on function private.ride_labels_valid(public.ride_category, public.ride_category[]),
  private.canonical_ride_labels(public.ride_category[]), private.ride_labels(public.rides),
  private.external_ride_label(public.rides) from public, anon, authenticated;
alter table public.rides add constraint rides_labels_valid check (private.ride_labels_valid(category, labels));


create or replace function public.save_ride_with_labels(
  p_id uuid, p_title text, p_starts_at timestamptz, p_ends_at timestamptz, p_all_day boolean,
  p_category public.ride_category, p_location text, p_notes text, p_website boolean,
  p_labels public.ride_category[] default null, p_guests_welcome boolean default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing public.rides%rowtype;
  new_title text := private.trim_like_app(p_title);
  place text := nullif(private.trim_like_app(coalesce(p_location, '')), '');
  new_notes text := nullif(private.trim_like_app(coalesce(p_notes, '')), '');
  last_day date;
  saved uuid;
  new_labels public.ride_category[];
  welcome boolean;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_id is not null then
    -- Keep the original host stable through both permission checks and the update.
    select * into existing from public.rides where id = p_id for no key update;
    if not found then raise exception 'No such ride.'; end if;
    if existing.source <> 'app' then raise exception 'This ride comes from the club calendar; change it there.'; end if;
    -- A ride is history once its last Melbourne day has passed (a calendar's all-day end is the midnight after).
    last_day := private.club_date(case
      when existing.ends_at is null then existing.starts_at
      when existing.all_day then existing.ends_at - interval '1 millisecond'
      else existing.ends_at end);
    if last_day < private.club_date() then raise exception 'That ride is history; it can’t change now.'; end if;
  end if;
  if p_category is null then raise exception 'Pick a chapter or colour.'; end if;
  if not private.ride_labels_valid(p_category, p_labels) then
    raise exception 'Choose one host chapter at most, and either Supported or Non-Nuts.';
  end if;
  if not private.manages_chapter_rides(null) then
    raise exception 'Only the board, ride committee or NEC can make and change rides.';
  end if;
  if not private.manages_ride_category(p_category)
     or (p_id is not null and not private.manages_ride_category(existing.category)) then
    raise exception 'Only that chapter’s board or ride committee can run its rides.';
  end if;
  if new_title is null or char_length(new_title) < 3 or char_length(new_title) > 80 then
    raise exception 'Give the ride a title (3 to 80 characters).';
  end if;
  if p_starts_at is null then raise exception 'Pick a start date and time.'; end if;
  -- A new ride, or a moved start, lands today or later; a ride already under way keeps its start.
  if (p_id is null or p_starts_at is distinct from existing.starts_at) and private.club_date(p_starts_at) < private.club_date() then
    raise exception 'A ride starts today or later.';
  end if;
  if p_ends_at is not null then
    if (p_all_day and private.club_date(p_ends_at) < private.club_date(p_starts_at))
       or (not p_all_day and p_ends_at <= p_starts_at) then
      raise exception 'The end comes after the start.';
    end if;
  end if;
  if char_length(coalesce(place, '')) > 120 then raise exception 'Keep the meeting place to 120 characters.'; end if;
  if char_length(coalesce(new_notes, '')) > 1000 then raise exception 'Keep the notes to 1,000 characters.'; end if;

  new_labels := case when p_labels is not null then private.canonical_ride_labels(p_labels)
    when p_id is not null and existing.category = p_category then existing.labels else null end;
  welcome := coalesce(p_guests_welcome, existing.guests_welcome, false);

  if p_id is null then
    insert into public.rides (source, starts_at, ends_at, all_day, title, location, notes, category, website, labels, guests_welcome,
                              created_by, updated_by, updated_at, synced_at)
    values ('app', p_starts_at, p_ends_at, coalesce(p_all_day, false), new_title, place, new_notes, p_category, coalesce(p_website, true), new_labels, welcome,
            me, me, now(), now())
    returning id into saved;
    return saved;
  end if;
  update public.rides
  set starts_at = p_starts_at, ends_at = p_ends_at, all_day = coalesce(p_all_day, false), title = new_title,
      location = place, notes = new_notes, category = p_category, website = coalesce(p_website, true), labels = new_labels, guests_welcome = welcome,
      updated_by = me, updated_at = now(), synced_at = now()
  where id = p_id;
  return p_id;
end;
$$;


revoke all on function public.save_ride_with_labels(uuid, text, timestamptz, timestamptz, boolean,
  public.ride_category, text, text, boolean, public.ride_category[], boolean) from public, anon, authenticated;
grant execute on function public.save_ride_with_labels(uuid, text, timestamptz, timestamptz, boolean,
  public.ride_category, text, text, boolean, public.ride_category[], boolean) to authenticated;

-- Keep the old signature unambiguous. Missing metadata preserves an unchanged organising category.
create or replace function public.save_ride(
  p_id uuid, p_title text, p_starts_at timestamptz, p_ends_at timestamptz, p_all_day boolean,
  p_category public.ride_category, p_location text, p_notes text, p_website boolean)
returns uuid language sql security definer set search_path = '' as $$
  select public.save_ride_with_labels(p_id, p_title, p_starts_at, p_ends_at, p_all_day,
    p_category, p_location, p_notes, p_website, null, null);
$$;
revoke all on function public.save_ride(uuid, text, timestamptz, timestamptz, boolean,
  public.ride_category, text, text, boolean) from public, anon, authenticated;
grant execute on function public.save_ride(uuid, text, timestamptz, timestamptz, boolean,
  public.ride_category, text, text, boolean) to authenticated;


-- Feed sync never infers guest permission; existing guests_welcome is retained.
create or replace function public.apply_ride_sync(p_feed uuid, p_events jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  today_start timestamptz := private.club_date()::timestamp at time zone 'Australia/Melbourne';
  incoming jsonb;
  n int;
  checked record;
begin
  -- Validate the entire feed before any upsert/cancellation. Invalid labels cannot cancel a feed.
  for checked in select * from jsonb_to_recordset(coalesce(p_events, '[]'::jsonb))
    as e(category public.ride_category, labels public.ride_category[]) loop
    if not private.ride_labels_valid(checked.category, checked.labels) then
      raise exception 'Choose one host chapter at most, and either Supported or Non-Nuts.';
    end if;
  end loop;
  -- The rides as listed, one per (uid, start), the later listing winning.
  select coalesce(jsonb_agg(ev), '[]'::jsonb) into incoming
  from (
    select distinct on (e.uid, e."startsAt") x.ev
    from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) with ordinality as x(ev, pos)
    cross join lateral jsonb_to_record(x.ev) as e(uid text, "startsAt" timestamptz, category public.ride_category)
    where e.uid is not null and e."startsAt" is not null and e.category is not null
    order by e.uid, e."startsAt", x.pos desc
  ) listed;

  insert into public.rides as r (source, feed_id, external_uid, starts_at, ends_at, all_day, title, location, notes, category, labels,
                            cancelled_at, synced_at)
  select 'feed', p_feed, e.uid, e."startsAt", e."endsAt", coalesce(e."allDay", false),
         coalesce(nullif(trim(e.title), ''), 'Ride'), nullif(trim(e.location), ''), nullif(trim(e.notes), ''),
         e.category, private.canonical_ride_labels(e.labels), null, now()
  from jsonb_to_recordset(incoming) as e(
    uid text, "startsAt" timestamptz, "endsAt" timestamptz, "allDay" boolean, title text, location text,
    notes text, category public.ride_category, labels public.ride_category[])
  where not exists (
    select 1 from private.ride_takeovers t
    where t.feed_id = p_feed and t.external_uid = e.uid and t.calendar_starts_at = e."startsAt")
  on conflict (feed_id, external_uid, starts_at) do update set
    ends_at = excluded.ends_at, all_day = excluded.all_day, title = excluded.title, location = excluded.location,
    notes = excluded.notes, category = excluded.category,
    labels = case when excluded.labels is not null then excluded.labels when r.category = excluded.category then r.labels else null end, cancelled_at = null, synced_at = now()
  where r.source = 'feed' and (r.ends_at, r.all_day, r.title, r.location, r.notes, r.category, r.labels, r.cancelled_at)
    is distinct from (excluded.ends_at, excluded.all_day, excluded.title, excluded.location, excluded.notes,
                      excluded.category, case when excluded.labels is not null then excluded.labels when r.category = excluded.category then r.labels else null end, null::timestamptz);
  get diagnostics n = row_count;

  update public.rides r set cancelled_at = now(), synced_at = now()
  where r.feed_id = p_feed and r.source = 'feed' and r.cancelled_at is null and r.starts_at >= today_start
    and not exists (
      select 1 from jsonb_to_recordset(incoming) as i(uid text, "startsAt" timestamptz)
      where i.uid = r.external_uid and i."startsAt" = r.starts_at);

  update private.ride_feeds set last_ok_at = now(), last_error = null where id = p_feed;
  return n;
end;
$$;

revoke all on function public.apply_ride_sync(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_ride_sync(uuid, jsonb) to service_role;

create or replace function private.ride_json(r public.rides)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'title', r.title, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
                            'all_day', r.all_day, 'location', r.location, 'notes', r.notes,
                            'category', r.category, 'labels', r.labels, 'guests_welcome', r.guests_welcome, 'cancelled_at', r.cancelled_at);
$$;

create or replace function public.family_rides()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today_start timestamptz := private.club_date()::timestamp at time zone 'Australia/Melbourne';
begin
  if not private.is_family() then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'starts_at', r.starts_at, 'ends_at', r.ends_at, 'all_day', r.all_day, 'title', r.title,
      'location', r.location, 'notes', r.notes, 'category', r.category, 'labels', r.labels, 'guests_welcome', r.guests_welcome, 'cancelled_at', r.cancelled_at)
      order by r.starts_at, r.id)
    from public.rides r
    where r.starts_at >= today_start or r.ends_at > today_start), '[]'::jsonb);
end;
$$;


-- Public metadata is generated from safe labels only, never from private app notes.
create or replace function private.ride_public_metadata(r public.rides)
returns text language sql immutable set search_path = '' as $$
  select nullif(concat_ws('. ',
    case when r.labels is not null and r.category in ('north','west')
      then 'Hosted by ' || case when r.category = 'north' then 'North' else 'West' end end,
    case when r.guests_welcome then 'Guests welcome' end), '');
$$;
revoke all on function private.ride_public_metadata(public.rides) from public, anon, authenticated;

-- Preserve the website's exact return signature, projecting additional labels into its category.
create or replace function public.public_rides()
returns table (id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean,
               category public.ride_category, location text, notes text, cancelled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.title, r.starts_at, r.ends_at, r.all_day,
    coalesce(private.external_ride_label(r), case when 'club' = any(private.ride_labels(r)) then 'club'::public.ride_category else r.category end),
    r.location, case when r.source = 'app' then private.ride_public_metadata(r)
      else nullif(concat_ws(E'\n', r.notes, private.ride_public_metadata(r)), '') end,
    r.cancelled_at
  from public.rides r
  where (r.source = 'feed' or r.website)
    and r.starts_at >= now() - interval '1 year' and r.starts_at < now() + interval '2 years'
  order by r.starts_at, r.id;
$$;
revoke all on function public.public_rides() from public;
grant execute on function public.public_rides() to anon, authenticated;


-- The insert contains all labels before the trigger chooses a deduplicated audience.
create or replace function private.push_ride_added()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.cancelled_at is not null or new.starts_at <= now() or new.starts_at > now() + interval '60 days' then
    return new;
  end if;
  -- A calendar event at a new time (or the next of a repeating one) isn't a new ride.
  if new.feed_id is not null and exists (
    select 1 from public.rides x
    where x.feed_id = new.feed_id and x.external_uid = new.external_uid and x.id <> new.id and x.cancelled_at is null
  ) then
    return new;
  end if;
  insert into private.push_outbox (member_id, dedupe_key, title, body, data)
  select m.id, 'ride-new:' || new.id, 'New ride',
    new.title || ' · ' || private.club_day(new.starts_at) ||
      case when new.all_day then '' else ' ' || private.club_time(new.starts_at) end,
    jsonb_build_object('kind', 'ride', 'rideId', new.id)
  from public.members m
  join public.chapters c on c.id = m.chapter_id
  left join public.notification_prefs p on p.member_id = m.id
  where m.approval = 'approved' and coalesce(p.new_rides, false) and m.id is distinct from auth.uid()
    and (private.ride_labels(new) && array['club','supported']::public.ride_category[]
      or c.slug = any(private.ride_labels(new)::text[]))
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end;
$$;

create or replace function public.designate_big4(p_ride uuid, p_chapter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ride public.rides%rowtype;
begin
  if not private.can_designate_big4() then raise exception 'Only the NEC designates Big 4 rides (5.11).'; end if;
  select * into ride from public.rides where id = p_ride for update;
  if not found then raise exception 'No such ride.'; end if;
  if ride.cancelled_at is not null then raise exception 'That ride was cancelled.'; end if;
  if private.external_ride_label(ride) is not null then
    raise exception 'Big 4 rides are Club-only: pick a club, North or West ride.';
  end if;
  if private.club_date(ride.starts_at) <= private.club_date() then
    raise exception 'A Big 4 is designated before the ride, not after (5.11).';
  end if;
  if p_chapter is not null and not exists (select 1 from public.chapters where id = p_chapter) then
    raise exception 'No such chapter.';
  end if;
  insert into public.big4_rides (ride_id, chapter_id, designated_by) values (p_ride, p_chapter, auth.uid())
  on conflict (ride_id) do update set chapter_id = excluded.chapter_id, designated_by = excluded.designated_by, designated_at = now();
end;
$$;

create or replace function public.save_invite_in(
  p_id uuid, p_club uuid, p_chapter uuid, p_title text, p_event_on text, p_place text, p_details text, p_ride uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  i public.club_invites%rowtype;
  r public.rides%rowtype;
  c_title text := coalesce(private.trim_like_app(p_title), '');
  c_place text := nullif(private.trim_like_app(p_place), '');
  c_details text := nullif(private.trim_like_app(p_details), '');
  c_on date;
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_id is not null then
    select * into i from public.club_invites where id = p_id and direction = 'in' for update;
    if not found then raise exception 'No such invite.'; end if;
    if i.archived_at is not null then raise exception 'That invite has been taken off.'; end if;
    if not private.can_change_invite(i) then raise exception 'Only the board or Ride Committee can change that invite.'; end if;
  end if;
  -- A club taken off the list keeps the invites it already has.
  if p_id is null or p_club is distinct from i.club_id then
    perform private.check_club_on_list(p_club);
  end if;
  if p_chapter is not null and not exists (select 1 from public.chapters where id = p_chapter) then
    raise exception 'No such chapter.';
  end if;
  -- Moving it to another chapter: whoever passed it on may, while it waits; a manager needs that chapter too.
  if p_id is not null and i.chapter_id is distinct from p_chapter
     and not coalesce(i.answer = 'waiting' and i.added_by = me, false) and not private.manages_chapter_rides(p_chapter) then
    raise exception 'Only the board or Ride Committee can change that invite.';
  end if;
  if c_title = '' then raise exception 'Give the event a name.'; end if;
  if char_length(c_title) > 80 then raise exception 'Keep the name to 80 characters at most.'; end if;
  if p_event_on is null or p_event_on !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Pick a date.'; end if;
  begin
    c_on := p_event_on::date;
  exception when others then
    raise exception 'Pick a date.';
  end;
  if to_char(c_on, 'YYYY-MM-DD') <> p_event_on then raise exception 'Pick a date.'; end if;
  if c_on < private.club_date() and not (p_id is not null and i.event_on = c_on) then
    raise exception 'That date has passed.';
  end if;
  if char_length(c_place) > 120 then raise exception 'Keep the place to 120 characters at most.'; end if;
  if char_length(c_details) > 1000 then raise exception 'Keep the details to 1,000 characters at most.'; end if;
  -- A ride already linked stays linked.
  if p_ride is not null and not (p_id is not null and i.ride_id is not distinct from p_ride) then
    select * into r from public.rides where id = p_ride;
    if not found then raise exception 'No such ride.'; end if;
    if private.external_ride_label(r) is null then raise exception 'Link it to a Supported or Non-Nuts ride.'; end if;
    if r.cancelled_at is not null then raise exception 'That ride was cancelled.'; end if;
    if (r.starts_at at time zone 'Australia/Melbourne')::date <> c_on then
      raise exception 'That ride is on a different day.';
    end if;
    if exists (select 1 from public.club_invites o
               where o.direction = 'in' and o.ride_id = p_ride and o.archived_at is null and o.id is distinct from p_id) then
      raise exception 'Another invite is already linked to that ride.';
    end if;
  end if;

  if p_id is null then
    begin
      insert into public.club_invites (direction, club_id, chapter_id, ride_id, title, event_on, place, details, added_by)
      values ('in', p_club, p_chapter, p_ride, c_title, c_on, c_place, c_details, me)
      returning id into new_id;
    exception when unique_violation then
      raise exception 'Another invite is already linked to that ride.';
    end;
    return new_id;
  end if;
  begin
    update public.club_invites
    set club_id = p_club, chapter_id = p_chapter, ride_id = p_ride, title = c_title, event_on = c_on, place = c_place,
        details = c_details
    where id = p_id;
  exception when unique_violation then
    raise exception 'Another invite is already linked to that ride.';
  end;
  return p_id;
end;
$$;

create or replace function public.invite_club(p_ride uuid, p_club uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.rides%rowtype;
  c_note text := nullif(private.trim_like_app(p_note), '');
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.rides where id = p_ride;
  if not found then raise exception 'No such ride.'; end if;
  if private.external_ride_label(r) is not null then raise exception 'Only the club’s own rides can go out as invites.'; end if;
  if r.cancelled_at is not null then raise exception 'That ride was cancelled.'; end if;
  if private.ride_last_day(r) < private.club_date() then raise exception 'That ride has been and gone.'; end if;
  if not private.manages_ride(p_ride) then
    raise exception 'Only the ride’s board or Ride Committee can invite other clubs.';
  end if;
  perform private.check_club_on_list(p_club);
  if exists (select 1 from public.club_invites
             where direction = 'out' and ride_id = p_ride and club_id = p_club and archived_at is null) then
    raise exception 'That club has already been invited to this ride.';
  end if;
  if char_length(c_note) > 300 then raise exception 'Keep the note to 300 characters at most.'; end if;

  begin
    insert into public.club_invites (direction, club_id, chapter_id, ride_id, note, added_by)
    values ('out', p_club,
            (select c.id from public.chapters c where r.category in ('north', 'west') and c.slug = r.category::text),
            p_ride, c_note, me)
    returning id into new_id;
  exception when unique_violation then
    raise exception 'That club has already been invited to this ride.';
  end;
  return new_id;
end;
$$;
