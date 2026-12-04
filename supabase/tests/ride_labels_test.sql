-- Synthetic, transaction-wrapped checks; never run against a live database.
\set ON_ERROR_STOP 1
begin;

insert into auth.users (id, email, email_confirmed_at)
select ('00000000-0000-0000-0000-00000000b10' || n)::uuid, 'ride-label-' || n || '@example.com', now()
from generate_series(1, 7) n;
insert into public.members (id, chapter_id, full_name, status, approval)
select ('00000000-0000-0000-0000-00000000b10' || n)::uuid,
  (select id from public.chapters where slug = case when n in (2, 3, 5, 6) then 'west' else 'north' end),
  'Ride label fixture ' || n, case when n = 5 then 'family' else 'full' end::public.member_status,
  case when n = 6 then 'pending' else 'approved' end::public.approval_state
from generate_series(1, 7) n;
insert into public.positions (member_id, chapter_id, role, started_on)
select ('00000000-0000-0000-0000-00000000b10' || n)::uuid,
  case when n <> 7 then (select chapter_id from public.members where id = ('00000000-0000-0000-0000-00000000b10' || n)::uuid) end,
  case when n = 7 then 'nec_chair' else 'ride_committee' end::public.position_role, '2024-07-01'
from unnest(array[1, 2, 7]) n
where n <> 7 or not exists (select 1 from public.positions where role = 'nec_chair' and ended_on is null);
insert into public.notification_prefs (member_id, new_rides)
values ('00000000-0000-0000-0000-00000000b103', true), ('00000000-0000-0000-0000-00000000b104', true);
insert into private.ride_feeds (id, url) values ('00000000-0000-0000-0000-00000000b200', 'https://example.com/labels.ics');

create function pg_temp.labels_try_as(who uuid, stmt text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  if who is null then set local role anon; else set local role authenticated; end if;
  begin execute stmt;
  exception when others then
    reset role;
    perform set_config('request.jwt.claim.sub', '', true);
    return sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return null;
end $$;

create function pg_temp.labels_save(p_id uuid, p_category text, p_labels text[], p_guests boolean default null)
returns text language sql as $$
  select format('select public.save_ride_with_labels(%L::uuid, %L, now() + interval ''7 days'', null, false, %L::public.ride_category, null, %L, true, %L::public.ride_category[], %L::boolean)',
    p_id, 'Labelled ride test', p_category, 'Private route and contact details', p_labels, p_guests);
$$;

do $$
declare
  north_manager uuid := '00000000-0000-0000-0000-00000000b101';
  west_manager uuid := '00000000-0000-0000-0000-00000000b102';
  ordinary uuid := '00000000-0000-0000-0000-00000000b103';
  family uuid := '00000000-0000-0000-0000-00000000b105';
  pending uuid := '00000000-0000-0000-0000-00000000b106';
  chair uuid := (select member_id from public.positions where role = 'nec_chair' and ended_on is null limit 1);
  target_ride uuid;
  stmt text;
  invalid text[];
  shown jsonb;
  err text;
begin
  assert not has_function_privilege('anon', 'public.save_ride_with_labels(uuid,text,timestamptz,timestamptz,boolean,public.ride_category,text,text,boolean,public.ride_category[],boolean)', 'execute'), 'new RPC excludes anon';
  assert pg_temp.labels_try_as(pending, pg_temp.labels_save(null, 'north', array['north','club'])) = 'Only approved members can do that.', 'pending refused';
  assert pg_temp.labels_try_as(family, pg_temp.labels_save(null, 'north', array['north','club'])) = 'Only approved members can do that.', 'family has no management rights';
  assert pg_temp.labels_try_as(ordinary, pg_temp.labels_save(null, 'north', array['north','club'])) = 'Only the board, ride committee or NEC can make and change rides.', 'member refused';
  assert pg_temp.labels_try_as(west_manager, pg_temp.labels_save(null, 'north', array['club','north'])) = 'Only that chapter’s board or ride committee can run its rides.', 'whole club label cannot confer host authority';
  for invalid in select value from (values (array[]::text[]), (array['north','north']), (array['north','west']),
    (array['north','supported','non_nuts']), (array['club']), (array['north',null]), (array[['north'],['club']])) x(value) loop
    assert pg_temp.labels_try_as(north_manager, pg_temp.labels_save(null, 'north', invalid)) =
      'Choose one host chapter at most, and either Supported or Non-Nuts.', 'invalid labels refused';
  end loop;
  assert pg_temp.labels_try_as(north_manager, pg_temp.labels_save(null, 'north', array['club','north'], true)) is null, 'host creates labelled ride';
  select id into target_ride from public.rides where title = 'Labelled ride test';
  assert target_ride is not null;
  assert (select category = 'north' and labels = array['north','club']::public.ride_category[] and guests_welcome from public.rides where id = target_ride), 'canonical labels and guest flag stored together';
  assert (select count(*) = 2 from private.push_outbox where dedupe_key = 'ride-new:' || target_ride and member_id in (ordinary, '00000000-0000-0000-0000-00000000b104')), 'both chapters receive exactly one new ride push';
  assert pg_temp.labels_try_as(west_manager, pg_temp.labels_save(target_ride, 'west', array['west','club'])) = 'Only that chapter’s board or ride committee can run its rides.', 'new host authority cannot replace original host authority';
  assert pg_temp.labels_try_as(ordinary, format('update public.rides set labels = array[''club'']::public.ride_category[] where id = %L', target_ride)) is not null, 'direct table writes remain refused';

  insert into public.rsvps (ride_id, member_id, answer) values (target_ride, ordinary, 'going');
  stmt := format('select public.save_ride(%L::uuid, ''Legacy edit'', now() + interval ''7 days'', null, false, ''north'', null, ''Still private'', true)', target_ride);
  assert pg_temp.labels_try_as(north_manager, stmt) is null, 'old nine-argument RPC still works';
  assert (select labels = array['north','club']::public.ride_category[] and guests_welcome from public.rides where id = target_ride), 'legacy edit retains metadata';
  assert (select answer = 'going' from public.rsvps where ride_id = target_ride and member_id = ordinary), 'same ID and RSVPs retained';

  set local role anon;
  select to_jsonb(r) into shown from public.public_rides() r where id = target_ride;
  reset role;
  assert shown->>'category' = 'club', 'unchanged website API projects combined chapter ride as club';
  assert shown->>'notes' like '%North%' and shown->>'notes' like '%Guests welcome%', 'website receives generated host and guest metadata';
  assert position('private' in lower(shown->>'notes')) = 0, 'private app notes never enter public notes';

  perform set_config('request.jwt.claim.sub', family::text, true);
  set local role authenticated;
  shown := public.family_rides();
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  assert exists(select 1 from jsonb_array_elements(shown) r where r->>'id' = target_ride::text and r->'labels' = '["north","club"]'::jsonb and (r->>'guests_welcome')::boolean), 'family JSON includes label metadata';
  assert (select private.ride_json(r)->'labels' = '["north","club"]'::jsonb from public.rides r where id = target_ride), 'chat ride JSON includes labels';

  assert pg_temp.labels_try_as(north_manager, pg_temp.labels_save(target_ride, 'north', array['supported','north'], false)) is null;
  assert pg_temp.labels_try_as(chair, format('select public.designate_big4(%L, null)', target_ride)) = 'Big 4 rides are Club-only: pick a club, North or West ride.', 'external label cannot qualify as Big 4 through host category';
  assert pg_temp.labels_try_as(north_manager, format('select public.invite_club(%L, null, '''')', target_ride)) = 'Only the club’s own rides can go out as invites.', 'external label cannot qualify for outgoing club invitation';
  assert (select category = 'supported' from public.public_rides() where id = target_ride), 'public external label takes precedence';
  insert into public.other_clubs (id, name) values ('00000000-0000-0000-0000-00000000b300', 'Ride labels guest club');
  stmt := format('select public.save_invite_in(null, ''00000000-0000-0000-0000-00000000b300'', null, ''External event'', %L, null, null, %L)',
    private.club_date(now() + interval '7 days')::text, target_ride);
  assert pg_temp.labels_try_as(ordinary, stmt) is null, 'incoming invite accepts external label with a North host';

  stmt := format('select public.save_ride(%L::uuid, ''Legacy host change'', now() + interval ''7 days'', null, false, ''club'', null, null, true)', target_ride);
  assert pg_temp.labels_try_as(north_manager, stmt) is null;
  assert (select category = 'club' and labels is null and not guests_welcome from public.rides where id = target_ride), 'intentional old category change resets only labels';
  begin
    update public.rides set labels = array['north','west']::public.ride_category[] where id = target_ride;
    raise exception 'invalid labels bypassed storage constraint';
  exception when check_violation then null;
  end;
end $$;

do $$
declare
  feed uuid := '00000000-0000-0000-0000-00000000b200';
  event jsonb := jsonb_build_object('uid','label-feed','startsAt',now() + interval '12 days','title','Public feed labels','category','north',
    'labels',jsonb_build_array('club','north'),'notes','Public calendar description');
  target_ride uuid;
  before_sync jsonb;
  failed boolean := false;
begin
  perform public.apply_ride_sync(feed, jsonb_build_array(event));
  select id into target_ride from public.rides where feed_id = feed and external_uid = 'label-feed';
  assert (select labels = array['north','club']::public.ride_category[] and not guests_welcome from public.rides where id = target_ride), 'new feed labels canonical, guests never inferred';
  assert (select notes like '%Public calendar description%' and category = 'club' from public.public_rides() where id = target_ride), 'public feed description remains public';
  update public.rides set guests_welcome = true where id = target_ride;
  perform public.apply_ride_sync(feed, jsonb_build_array((event - 'labels') || '{"title":"Old sync payload"}'::jsonb));
  assert (select labels = array['north','club']::public.ride_category[] and guests_welcome from public.rides where id = target_ride), 'old sync preserves metadata on unchanged category';
  assert public.apply_ride_sync(feed, jsonb_build_array((event - 'labels') || '{"title":"Old sync payload"}'::jsonb)) = 0, 'unchanged legacy sync stays idempotent';
  select to_jsonb(r) into before_sync from public.rides r where id = target_ride;
  begin
    perform public.apply_ride_sync(feed, jsonb_build_array(event || '{"labels":["north","west"]}'::jsonb));
  exception when others then failed := true;
  end;
  assert failed, 'bad label set fails whole feed';
  assert (select to_jsonb(r) = before_sync from public.rides r where id = target_ride), 'failed feed cannot alter or cancel existing ride';
  perform public.apply_ride_sync(feed, jsonb_build_array((event - 'labels') || '{"category":"west"}'::jsonb));
  assert (select labels is null and category = 'west' and guests_welcome from public.rides where id = target_ride), 'legacy feed category change clears old labels, preserves informational guest flag';
  perform public.apply_ride_sync(feed, jsonb_build_array(event));
  assert pg_temp.labels_try_as('00000000-0000-0000-0000-00000000b101', format('select public.take_over_ride(%L)', target_ride)) is null;
  perform public.apply_ride_sync(feed, jsonb_build_array(event || '{"title":"Must not overwrite"}'::jsonb));
  perform public.apply_ride_sync(feed, '[]'::jsonb);
  assert (select source = 'app' and title = 'Public feed labels' and cancelled_at is null and labels = array['north','club']::public.ride_category[] from public.rides where id = target_ride), 'takeover still protects identity, labels and cancellation';
  assert (select count(*) = 1 from public.rides where feed_id = feed and external_uid = 'label-feed'), 'no duplicate calendar identity';
end $$;
rollback;
\echo 'Ride labels: host authority, legacy compatibility, projections, push and safe sync passed'
