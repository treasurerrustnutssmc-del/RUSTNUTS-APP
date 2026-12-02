-- Synthetic members, rides and meeting places. Run on a freshly migrated database.
-- Switch to the same role and JWT claim the API uses for each member.
create function pg_temp.member_session(member_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.rejected(statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm like expected then return; end if;
    raise exception 'Expected %, received % for %', expected, sqlerrm, statement;
  end;
  raise exception 'Statement unexpectedly succeeded: %', statement;
end;
$$;

do $$
declare
  host uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  bystander uuid := gen_random_uuid();
  second_guest uuid := gen_random_uuid();
  restricted_member uuid;
  pending uuid := gen_random_uuid();
  family uuid := gen_random_uuid();
  ride uuid := gen_random_uuid();
  other_ride uuid := gen_random_uuid();
  all_day_ride uuid := gen_random_uuid();
  first_offer uuid := gen_random_uuid();
  next_offer uuid := gen_random_uuid();
  all_day_offer uuid := gen_random_uuid();
  boundary timestamptz := ((private.club_date() + 6)::timestamp at time zone 'Australia/Melbourne');
  departure timestamptz := now() + interval '1 day';
  offer_call text := format('select public.offer_ride_in(%L,%L,%L,%L)', ride, first_offer, '  Town Hall  ', departure);
  join_call text := format('select public.set_ride_in_joined(%L,%L,true)', ride, first_offer);
  cancel_call text := format('select public.cancel_ride_in(%L,%L)', ride, first_offer);
  listed jsonb;
  called_off_at timestamptz;
begin
  insert into auth.users(id, email_confirmed_at)
    select id, now() from unnest(array[host, guest, bystander, pending, family, second_guest]) as fixture(id);
  insert into public.members(id, chapter_id, full_name, approval, status)
    select id, (select id from public.chapters where slug = 'west'), 'Test member ' || n,
           case when id = pending then 'pending' else 'approved' end::public.approval_state,
           case when id = family then 'family' else 'full' end::public.member_status
    from unnest(array[host, guest, bystander, pending, family, second_guest]) with ordinality as fixture(id,n);
  insert into public.rides(id, starts_at, ends_at, all_day, title, category) values
    (ride, now() + interval '2 days', null, false, 'Test ride', 'club'),
    (other_ride, now() + interval '3 days', null, false, 'Other ride', 'west'),
    (all_day_ride, ((private.club_date() + 5)::timestamp at time zone 'Australia/Melbourne'),
      boundary + interval '2 days', true, 'Multi-day event', 'north');

  perform pg_temp.member_session(host);
  assert public.list_ride_ins(ride) = '[]'::jsonb, 'empty ride';
  execute offer_call;
  assert public.offer_ride_in(ride, first_offer, 'Town Hall', departure) = first_offer, 'exact retry';
  listed := public.list_ride_ins(ride);
  assert jsonb_array_length(listed) = 1 and listed->0 = jsonb_build_object(
    'id', first_offer, 'hostId', host, 'place', 'Town Hall', 'departsAt', departure,
    'cancelledAt', null, 'guests', '[]'::jsonb), 'one correctly shaped, normalised offer';
  assert public.list_ride_ins(other_ride) = '[]'::jsonb, 'ride isolation';
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', ride, first_offer, 'Wrong place', departure),
    'That offer request has already been used.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', other_ride, first_offer, 'Town Hall', departure),
    'That offer request has already been used.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', ride, gen_random_uuid(), 'Cafe', departure),
    'You already have a ride-in for this ride.');
  perform pg_temp.rejected(join_call, 'You host this ride-in.');
  perform pg_temp.rejected(format('select public.cancel_ride_in(%L,%L)', other_ride, first_offer), 'No such ride or ride-in.');
  reset role;

  set local role anon;
  perform pg_temp.rejected(format('select public.list_ride_ins(%L)', ride), 'permission denied%');
  perform pg_temp.rejected(offer_call, 'permission denied%');
  perform pg_temp.rejected(join_call, 'permission denied%');
  perform pg_temp.rejected(cancel_call, 'permission denied%');
  reset role;
  foreach restricted_member in array array[pending, family] loop
    perform pg_temp.member_session(restricted_member);
    perform pg_temp.rejected(format('select public.list_ride_ins(%L)', ride), 'Only approved members can do that.');
    perform pg_temp.rejected(offer_call, 'Only approved members can do that.');
    perform pg_temp.rejected(join_call, 'Only approved members can do that.');
    perform pg_temp.rejected(cancel_call, 'Only approved members can do that.');
    reset role;
  end loop;

  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(offer_call, 'That offer request has already been used.');
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,true)', other_ride, first_offer), 'No such ride or ride-in.');
  execute join_call;
  execute join_call;
  assert public.list_ride_ins(ride)->0->'guests' = jsonb_build_array(guest), 'one attendance';
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,false)', other_ride, first_offer), 'No such ride or ride-in.');
  reset role;
  perform pg_temp.member_session(bystander);
  assert public.list_ride_ins(ride)->0->'guests' = '[]'::jsonb, 'other guests are private';
  execute join_call;
  assert public.list_ride_ins(ride)->0->'guests' = jsonb_build_array(bystander), 'guest sees only self';
  reset role;
  perform pg_temp.member_session(host);
  assert jsonb_array_length(public.list_ride_ins(ride)->0->'guests') = 2, 'host sees both guests';
  reset role;
  perform pg_temp.member_session(bystander);
  perform public.set_ride_in_joined(ride, first_offer, false);
  reset role;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(cancel_call, 'Only the host can call off this ride-in.');
  perform public.set_ride_in_joined(ride, first_offer, false);
  perform public.set_ride_in_joined(ride, first_offer, false);
  assert public.list_ride_ins(ride)->0->'guests' = '[]'::jsonb, 'leaving is idempotent';
  perform pg_temp.rejected('select * from private.ride_in_offers', 'permission denied%');
  perform pg_temp.rejected('delete from private.ride_in_guests', 'permission denied%');
  reset role;

  -- Existing offers must follow calendar edits and calls, even if already on someone's screen.
  update public.rides set starts_at = departure where id = ride;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(join_call, 'Leave before the ride starts or its first day ends.');
  reset role;
  update public.rides set starts_at = now() + interval '2 days', cancelled_at = now() where id = ride;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(join_call, 'This ride is called off or postponed.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', ride, gen_random_uuid(), 'Cafe', departure),
    'This ride is called off or postponed.');
  reset role;
  update public.rides set cancelled_at = null where id = ride;
  insert into public.ride_calls (ride_id,state) values (ride,'postponed');
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(join_call, 'This ride is called off or postponed.');
  reset role;
  update public.ride_calls set state = 'off' where ride_id = ride;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(join_call, 'This ride is called off or postponed.');
  reset role;
  update public.ride_calls set state = 'on' where ride_id = ride;
  perform pg_temp.member_session(guest);
  execute join_call;
  reset role;
  perform pg_temp.member_session(second_guest);
  execute join_call;
  reset role;

  -- A host can still call off a meeting if the official ride was cancelled in the meantime.
  update public.rides set cancelled_at = now() where id = ride;
  perform pg_temp.member_session(host);
  execute cancel_call;
  called_off_at := (public.list_ride_ins(ride)->0->>'cancelledAt')::timestamptz;
  execute cancel_call;
  assert (public.list_ride_ins(ride)->0->>'cancelledAt')::timestamptz = called_off_at, 'cancellation is repeatable';
  assert jsonb_array_length(public.list_ride_ins(ride)->0->'guests') = 2, 'host retains the guest list after cancellation';
  reset role;
  update public.rides set cancelled_at = null where id = ride;
  perform pg_temp.member_session(host);
  assert public.offer_ride_in(ride, next_offer, 'Library', departure) = next_offer, 'new offer after cancellation';
  assert public.offer_ride_in(ride, first_offer, 'Town Hall', departure) = first_offer, 'old retry after replacement';
  reset role;
  perform pg_temp.member_session(guest);
  listed := public.list_ride_ins(ride);
  assert jsonb_array_length(listed) = 2, 'guest still sees the called-off offer';
  assert (select o->'guests' from jsonb_array_elements(listed) o
          where o->>'id' = first_offer::text) = jsonb_build_array(guest), 'other guests stay private after cancellation';
  execute join_call; -- an acknowledgement retried after host cancellation changes nothing
  reset role;
  perform pg_temp.member_session(bystander);
  assert jsonb_array_length(public.list_ride_ins(ride)) = 1, 'called-off offers visible to participants only';
  perform pg_temp.rejected(join_call, 'No such ride or ride-in.');
  perform pg_temp.rejected(cancel_call, 'No such ride or ride-in.');
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,false)', ride, first_offer), 'No such ride or ride-in.');
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,false)', ride, gen_random_uuid()), 'No such ride or ride-in.');
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,true)', ride, gen_random_uuid()), 'No such ride or ride-in.');
  perform pg_temp.rejected(format('select public.cancel_ride_in(%L,%L)', ride, gen_random_uuid()), 'No such ride or ride-in.');
  reset role;
  perform pg_temp.member_session(guest);
  perform public.set_ride_in_joined(ride, first_offer, false);
  assert jsonb_array_length(public.list_ride_ins(ride)) = 1, 'guest can leave a called-off offer';
  reset role;

  -- With the previous departure behind it, a host can organise a fresh offer on the same ride.
  update private.ride_in_offers set departs_at = now() - interval '1 minute' where id = next_offer;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,true)', ride, next_offer), 'This ride-in has already departed.');
  reset role;
  perform pg_temp.member_session(host);
  perform public.offer_ride_in(ride, gen_random_uuid(), 'Station', departure);
  assert public.offer_ride_in(ride, next_offer, 'Library', now() - interval '1 minute') = next_offer,
    'an exact retry for a departed offer does not replace the active one';
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', other_ride, gen_random_uuid(), E' \t\n', departure),
    'Enter a public meeting place of 1 to 160 characters.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', other_ride, gen_random_uuid(), repeat('x',161), departure),
    'Enter a public meeting place of 1 to 160 characters.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,now())', other_ride, gen_random_uuid(), 'Station'),
    'This ride-in has already departed.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,null)', other_ride, gen_random_uuid(), 'Station'),
    'Enter a departure date and time.');
  perform pg_temp.rejected(format('select public.offer_ride_in(%L,%L,%L,%L)', all_day_ride, gen_random_uuid(), 'Station', boundary),
    'Leave before the ride starts or its first day ends.');
  perform public.offer_ride_in(all_day_ride, all_day_offer, repeat('x',160), boundary - interval '1 minute');
  reset role;
  -- An all-day ride can become timed after someone has already offered to host.
  update public.rides set all_day = false where id = all_day_ride;
  perform pg_temp.member_session(guest);
  perform pg_temp.rejected(format('select public.set_ride_in_joined(%L,%L,true)', all_day_ride, all_day_offer),
    'Leave before the ride starts or its first day ends.');
  reset role;
  assert not exists(select from public.rsvps where ride_id = ride), 'official answers untouched';
  assert not exists(select from public.ride_crew where ride_id = ride), 'crew untouched';
  assert not exists(select from public.ride_briefings where ride_id = ride), 'briefing untouched';
end;
$$;

-- Two real sessions trying to publish different offers for the same host and ride.
-- PGlite has a single connection; the native Postgres test runner supplies dblink.
do $$
declare
  who uuid := gen_random_uuid();
  ride uuid := gen_random_uuid();
  dsn text := format('dbname=%s host=%s port=%s user=%s', current_database(),
    coalesce(host(inet_server_addr()), split_part(current_setting('unix_socket_directories'), ',', 1)),
    current_setting('port'), session_user);
  member_session text := format('set role authenticated; set request.jwt.claim.sub = %L', who);
  publish text := format('select public.offer_ride_in(%L, gen_random_uuid(), %L, now() + interval ''1 day'')', ride, 'Library');
  writer_pid integer;
  waiting_pid integer;
  blocked boolean;
  refusal text;
begin
  if not exists (select from pg_available_extensions where name = 'dblink') then
    raise notice 'Skipping the two-session ride-in test because dblink is unavailable.';
    return;
  end if;
  create extension if not exists dblink;
  perform dblink_connect('host_first', dsn);
  perform dblink_connect('host_second', dsn);
  perform dblink_exec('host_first', format(
    $q$insert into auth.users(id, email_confirmed_at) values (%L, now());
       insert into public.members(id, chapter_id, full_name, approval, status)
         select %L, id, 'Concurrent host', 'approved', 'full' from public.chapters where slug = 'west';
       insert into public.rides(id, title, category, starts_at) values (%L, 'Concurrent test', 'west', now() + interval '2 days')$q$,
    who, who, ride));
  perform dblink_exec('host_first', member_session);
  perform dblink_exec('host_second', member_session);
  select pid into writer_pid from dblink('host_first', 'select pg_backend_pid()') as t(pid integer);
  select pid into waiting_pid from dblink('host_second', 'select pg_backend_pid()') as t(pid integer);

  perform dblink_exec('host_first', 'begin');
  perform * from dblink('host_first', publish) as t(id uuid);
  perform dblink_send_query('host_second', publish);
  for attempt in 1..100 loop
    blocked := writer_pid = any(pg_blocking_pids(waiting_pid));
    exit when blocked;
    perform pg_sleep(0.02);
  end loop;
  perform dblink_exec('host_first', 'commit');
  begin
    perform * from dblink_get_result('host_second') as t(id uuid);
  exception when others then refusal := sqlerrm;
  end;
  perform dblink_disconnect('host_first');
  perform dblink_disconnect('host_second');
  assert blocked, 'the second offer must wait for the uncommitted first offer';
  assert refusal = 'You already have a ride-in for this ride.', 'reject the duplicate once the first offer commits';
  assert (select count(*) from private.ride_in_offers o where o.ride_id = ride) = 1, 'one active offer after the race';
end;
$$;
