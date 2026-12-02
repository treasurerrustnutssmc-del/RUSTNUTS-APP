-- Private, event-specific declarations. Reservations, places and attendance stay in their
-- existing tables. Nobody has accepted anything, and no ride is open, when this is installed.
create table private.participation_terms (
  version text primary key,
  body jsonb not null check (body->>'version' = version)
);
-- The application test compares every section and acceptance label with this immutable release.
insert into private.participation_terms(version, body) values ('2026-12-02.2', $archive$
{
  "version": "2026-12-02.2",
  "forms": {
    "adult_rider/none": {
      "sections": [
        {
          "heading": "What can happen",
          "text": "Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving."
        },
        {
          "heading": "My ride",
          "text": "I am 18 or older. I will ride within my licence conditions on a registered, roadworthy motorcycle. I will wear a fastened, approved helmet and follow the road rules. I decide my own speed, spacing, turns and overtaking. I will only follow a signal or the group when safe and lawful. Before carrying a passenger I will check my licence, their seat and their helmet."
        },
        {
          "heading": "If plans change",
          "text": "I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000."
        },
        {
          "heading": "My responsibility",
          "text": "I take responsibility for my own conduct and for harm to the extent I cause it. The club and other people remain responsible for their own conduct. I keep my legal rights, including any rights and remedies the law says cannot be excluded."
        }
      ],
      "acknowledgements": [
        {
          "key": "risks",
          "label": "I have read the ride details and understand the risks described here."
        },
        {
          "key": "own_choices",
          "label": "I understand that participation is voluntary and how to stop, regroup or get help."
        },
        {
          "key": "own_conduct",
          "label": "I agree to the responsibilities described here for my role."
        },
        {
          "key": "signature",
          "label": "I am signing electronically with my own name for this ride."
        }
      ]
    },
    "adult_pillion/pillion": {
      "sections": [
        {
          "heading": "What can happen",
          "text": "Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving."
        },
        {
          "heading": "As a passenger",
          "text": "I am 18 or older and am signing for myself. I will wear a fastened, approved helmet and agree how to tell the rider I need to stop. The road rules still apply when we ride with a group. I can speak up or ask the rider to pull over safely at any time."
        },
        {
          "heading": "Pillion seat",
          "text": "In Victoria, a pillion passenger must be at least eight. They sit behind the rider, facing forward, with a leg on each side and both feet on the passenger foot pegs. The rider must be permitted to carry a pillion."
        },
        {
          "heading": "If plans change",
          "text": "I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000."
        },
        {
          "heading": "My responsibility",
          "text": "I take responsibility for my own conduct and for harm to the extent I cause it. The club and other people remain responsible for their own conduct. I keep my legal rights, including any rights and remedies the law says cannot be excluded."
        }
      ],
      "acknowledgements": [
        {
          "key": "risks",
          "label": "I have read the ride details and understand the risks described here."
        },
        {
          "key": "own_choices",
          "label": "I understand that participation is voluntary and how to stop, regroup or get help."
        },
        {
          "key": "own_conduct",
          "label": "I agree to the responsibilities described here for my role."
        },
        {
          "key": "signature",
          "label": "I am signing electronically with my own name for this ride."
        }
      ]
    },
    "adult_pillion/sidecar": {
      "sections": [
        {
          "heading": "What can happen",
          "text": "Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving."
        },
        {
          "heading": "As a passenger",
          "text": "I am 18 or older and am signing for myself. I will wear a fastened, approved helmet and agree how to tell the rider I need to stop. The road rules still apply when we ride with a group. I can speak up or ask the rider to pull over safely at any time."
        },
        {
          "heading": "Sidecar seat",
          "text": "In Victoria, a child under eight can travel in a sidecar. The passenger must be able to sit safely in the sidecar and remain safely seated during the ride. The sidecar must only carry the number of passengers it is designed to carry. The rider must be permitted to carry a sidecar passenger."
        },
        {
          "heading": "If plans change",
          "text": "I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000."
        },
        {
          "heading": "My responsibility",
          "text": "I take responsibility for my own conduct and for harm to the extent I cause it. The club and other people remain responsible for their own conduct. I keep my legal rights, including any rights and remedies the law says cannot be excluded."
        }
      ],
      "acknowledgements": [
        {
          "key": "risks",
          "label": "I have read the ride details and understand the risks described here."
        },
        {
          "key": "own_choices",
          "label": "I understand that participation is voluntary and how to stop, regroup or get help."
        },
        {
          "key": "own_conduct",
          "label": "I agree to the responsibilities described here for my role."
        },
        {
          "key": "signature",
          "label": "I am signing electronically with my own name for this ride."
        }
      ]
    },
    "guardian/pillion": {
      "sections": [
        {
          "heading": "What can happen",
          "text": "Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving."
        },
        {
          "heading": "Travelling with the rider",
          "text": "I have checked with the rider that their licence allows them to carry the child in the selected seat. The child has a correctly fitted, approved helmet that will be fastened. The road rules still apply. The rider and I have checked how the child shows discomfort or distress and how to stop safely. If the child cannot travel safely or shows they do not want to go, they will stay off the bike."
        },
        {
          "heading": "Pillion seat",
          "text": "In Victoria, a pillion passenger must be at least eight. They sit behind the rider, facing forward, with a leg on each side and both feet on the passenger foot pegs. The rider must be permitted to carry a pillion."
        },
        {
          "heading": "If plans change",
          "text": "I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000."
        },
        {
          "heading": "Permission for this child",
          "text": "I am 18 or older and have authority to give permission for the named child to travel as a passenger on this ride. I have involved the child in the decision in a way that suits their age and ability. They can decline or change their mind, through words, gestures or behaviour. The child keeps all their legal rights. This permission does not waive a claim by the child."
        }
      ],
      "acknowledgements": [
        {
          "key": "risks",
          "label": "I have read the ride details and understand the risks described here."
        },
        {
          "key": "own_choices",
          "label": "I understand that participation is voluntary and how to stop, regroup or get help."
        },
        {
          "key": "guardian_permission",
          "label": "I have authority to give permission and agree to the passenger arrangements for this child."
        },
        {
          "key": "child_assent",
          "label": "I checked the child’s wishes in a way that suits their age and ability. They appear willing and comfortable. I will respect any sign that they decline or want to stop."
        },
        {
          "key": "signature",
          "label": "I am signing electronically with my own name for this ride."
        }
      ]
    },
    "guardian/sidecar": {
      "sections": [
        {
          "heading": "What can happen",
          "text": "Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving."
        },
        {
          "heading": "Travelling with the rider",
          "text": "I have checked with the rider that their licence allows them to carry the child in the selected seat. The child has a correctly fitted, approved helmet that will be fastened. The road rules still apply. The rider and I have checked how the child shows discomfort or distress and how to stop safely. If the child cannot travel safely or shows they do not want to go, they will stay off the bike."
        },
        {
          "heading": "Sidecar seat",
          "text": "In Victoria, a child under eight can travel in a sidecar. The passenger must be able to sit safely in the sidecar and remain safely seated during the ride. The sidecar must only carry the number of passengers it is designed to carry. The rider must be permitted to carry a sidecar passenger."
        },
        {
          "heading": "If plans change",
          "text": "I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000."
        },
        {
          "heading": "Permission for this child",
          "text": "I am 18 or older and have authority to give permission for the named child to travel as a passenger on this ride. I have involved the child in the decision in a way that suits their age and ability. They can decline or change their mind, through words, gestures or behaviour. The child keeps all their legal rights. This permission does not waive a claim by the child."
        }
      ],
      "acknowledgements": [
        {
          "key": "risks",
          "label": "I have read the ride details and understand the risks described here."
        },
        {
          "key": "own_choices",
          "label": "I understand that participation is voluntary and how to stop, regroup or get help."
        },
        {
          "key": "guardian_permission",
          "label": "I have authority to give permission and agree to the passenger arrangements for this child."
        },
        {
          "key": "child_assent",
          "label": "I checked the child’s wishes in a way that suits their age and ability. They appear willing and comfortable. I will respect any sign that they decline or want to stop."
        },
        {
          "key": "signature",
          "label": "I am signing electronically with my own name for this ride."
        }
      ]
    }
  }
}
$archive$::jsonb);

create table private.participation_forms (
  version uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.charity_rides(ride_id) on delete cascade,
  terms_version text not null references private.participation_terms(version),
  enabled boolean not null,
  title text not null, starts_at timestamptz not null, location text,
  warnings text not null check (length(warnings) <= 1200),
  opened_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  unique(ride_id, version)
);
create unique index participation_current on private.participation_forms(ride_id) where superseded_at is null;
create table private.participation_records (
  sequence bigint generated always as identity primary key,
  reference uuid not null unique default gen_random_uuid(),
  ride_id uuid not null, version uuid not null,
  request uuid not null, declaration jsonb not null,
  accepted_at timestamptz not null default now(),
  unique (ride_id, request),
  foreign key (ride_id, version) references private.participation_forms(ride_id, version) on delete restrict
);
create index participation_desk_page on private.participation_records(ride_id, sequence desc);
create index participation_rate_window on private.participation_records(ride_id, accepted_at);
-- Every foreign key gets a covering index (performance_test.sql).
create index participation_forms_terms on private.participation_forms(terms_version);
create index participation_forms_opener on private.participation_forms(opened_by);
create index participation_records_form on private.participation_records(ride_id, version);
alter table private.participation_terms enable row level security;
alter table private.participation_forms enable row level security;
alter table private.participation_records enable row level security;
revoke all on private.participation_terms, private.participation_forms, private.participation_records
  from public, anon, authenticated, service_role;

-- A private ride or a charity event with guest sign-ups switched off is never advertised.
create function public.participation_events(p_ride uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'rideId', r.id, 'title', f.title, 'startsAt', f.starts_at, 'location', f.location,
    'version', f.version, 'termsVersion', f.terms_version, 'warnings', f.warnings,
    'guestsAllowed', (r.source = 'feed' or r.website) and c.website
  ) order by r.starts_at, r.id), '[]'::jsonb)
  from private.participation_forms f
  join public.charity_rides c on c.ride_id=f.ride_id join public.rides r on r.id=f.ride_id
  where f.superseded_at is null and f.enabled and (p_ride is null or r.id=p_ride)
    and (((r.source='feed' or r.website) and c.website) or (p_ride is not null and private.is_approved_member()))
    and r.title=f.title and r.starts_at=f.starts_at and r.location is not distinct from f.location
    and r.cancelled_at is null and now() < private.ride_day_end(r.starts_at)
    and not exists(select 1 from public.ride_calls rc where rc.ride_id=r.id and rc.state<>'on');
$$;

-- Compare the last desk revision under the same ride lock as all reservation and ride changes.
create function public.set_participation_form(p_ride uuid, p_expected uuid, p_enabled boolean, p_warnings text, p_terms text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ride public.rides%rowtype;
  previous uuid;
  warnings text := btrim(coalesce(p_warnings,''));
begin
  if auth.uid() is null or not private.runs_charity(p_ride) then
    raise exception 'Only the people running sign-ups for this ride can open its registration desk.';
  end if;
  select * into ride from public.rides where id=p_ride for no key update;
  if not found or not exists(select 1 from public.charity_rides where ride_id=p_ride) then raise exception 'No charity ride here.'; end if;
  select version into previous from private.participation_forms where ride_id=p_ride and superseded_at is null;
  if previous is distinct from p_expected then raise exception 'The desk changed on another device. Refresh before changing the form.'; end if;
  if p_enabled and p_terms is distinct from '2026-12-02.2' then
    raise exception 'The wording has changed. Update the app and review the new form.';
  end if;
  if p_enabled is null or (p_enabled and (ride.cancelled_at is not null or now() >= private.ride_day_end(ride.starts_at)
    or exists(select 1 from public.ride_calls where ride_id=p_ride and state<>'on'))) then
    raise exception 'This sign-in form has changed or closed. Open the current form and review it again.';
  end if;
  if length(warnings)>1200 then raise exception 'Keep the ride instructions to 1,200 characters.'; end if;
  update private.participation_forms set superseded_at=now() where version=previous;
  insert into private.participation_forms(ride_id, terms_version, enabled, title, starts_at, location, warnings, opened_by)
    values(p_ride, '2026-12-02.2', p_enabled, ride.title, ride.starts_at, ride.location, warnings, auth.uid());
end $$;

-- Returns only the submitter's random receipt and time. Exact retries remain safe after closure.
-- An account is a device session, never the signer's identity. Every adult signs their own name.
create function public.record_ride_participation(p_ride uuid, p_version uuid, p_request uuid, p_declaration jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := p_declaration;
  person text := private.trim_like_app(d->>'participantName');
  signer text := private.trim_like_app(d->>'signerName');
  relationship text := private.trim_like_app(d->>'guardianRelationship');
  phone text := private.trim_like_app(d->>'contact');
  seat text := d->>'seat';
  role_name text := d->>'role';
  age text := d->>'ageBand';
  extras text[] := array['bikeRegistration','emergencyName','emergencyPhone'];
  bike text := coalesce(private.trim_like_app(d->>'bikeRegistration'),'');
  ice_name text := coalesce(private.trim_like_app(d->>'emergencyName'),'');
  ice_phone text := coalesce(private.trim_like_app(d->>'emergencyPhone'),'');
  fields text[] := array['role','ageBand','seat','participantName','signerName','guardianRelationship','contact','acknowledgements'];
  receipt private.participation_records%rowtype;
  required jsonb;
begin
  if d is null or jsonb_typeof(d)<>'object' or octet_length(d::text)>4096 or not (d ?& fields) or (d - fields - extras)<>'{}'
     or p_request is null or p_version is null then raise exception 'Check the declaration and try again.'; end if;
  if exists(select 1 from unnest(array['role','ageBand','participantName','signerName','guardianRelationship','contact']) k
    where jsonb_typeof(d->k)<>'string')
    or exists(select 1 from unnest(extras) k where d ? k and jsonb_typeof(d->k)<>'string') or jsonb_typeof(d->'seat') not in ('string','null')
    or jsonb_typeof(d->'acknowledgements')<>'array' then raise exception 'Check the declaration and try again.'; end if;
  -- Validation and per-event limits on public writes happen in this transaction. Anonymous callers
  -- cannot bypass them via PostgREST. The event lock serialises both desk changes and retries.
  perform 1 from public.rides where id=p_ride for no key update;
  select * into receipt from private.participation_records where ride_id=p_ride and request=p_request;
  if found then
    if receipt.version<>p_version or receipt.declaration<>d then
      raise exception 'That sign-in reference was already used with different details. Start a new form.';
    end if;
    return jsonb_build_object('reference', receipt.reference, 'acceptedAt', receipt.accepted_at);
  end if;
  if (public.participation_events(p_ride)->0->>'version') is distinct from p_version::text then
    raise exception 'This sign-in form has changed or closed. Open the current form and review it again.';
  end if;
  if role_name not in ('adult_rider','adult_pillion','guardian') then raise exception 'Choose who is taking part.'; end if;
  if length(person) not between 1 and 120 or (d->>'participantName') ~ '[[:cntrl:]]'
    then raise exception 'Enter the participant’s name (up to 120 characters).'; end if;
  if length(signer) not between 1 and 120 or (d->>'signerName') ~ '[[:cntrl:]]'
    then raise exception 'Enter your name to sign (up to 120 characters).'; end if;
  if role_name='guardian' then
    if age not in ('under_8','8_to_17') then raise exception 'Choose the child’s age group on the day of the ride.'; end if;
    if length(relationship) not between 1 and 80 or (d->>'guardianRelationship') ~ '[[:cntrl:]]'
      then raise exception 'Enter your relationship to the child (up to 80 characters).'; end if;
  else
    if age<>'adult' then raise exception 'An adult must be 18 or older on the day of the ride.'; end if;
    if person<>signer or (d->>'guardianRelationship')<>'' then raise exception 'Each adult must sign for themselves.'; end if;
  end if;
  if role_name='adult_rider' and seat is not null then raise exception 'A rider signs for themselves. Each passenger needs a separate declaration.'; end if;
  if role_name<>'adult_rider' and (seat is null or seat not in ('sidecar','pillion')) then raise exception 'Choose the passenger’s seat.'; end if;
  if age='under_8' and seat='pillion' then raise exception 'In Victoria a child under eight can only travel in a sidecar. Speak to the ride desk if you need another arrangement.'; end if;
  if phone<>'' and (phone !~ '^[+]?[0-9 ()-]{6,29}$' or length(regexp_replace(phone,'[^0-9]','','g')) not between 6 and 15)
    then raise exception 'Enter a phone number with 6 to 15 digits, or leave it empty.'; end if;
  if length(bike)>12 or (d->>'bikeRegistration') ~ '[[:cntrl:]]' or (bike<>'' and role_name<>'adult_rider')
    then raise exception 'Only a rider can enter a bike registration, up to 12 characters.'; end if;
  if (ice_name='')<>(ice_phone='') or length(ice_name)>120 or (d->>'emergencyName') ~ '[[:cntrl:]]' or
    (ice_phone<>'' and (ice_phone !~ '^[+]?[0-9 ()-]{6,29}$' or length(regexp_replace(ice_phone,'[^0-9]','','g')) not between 6 and 15))
    then raise exception 'Enter both an emergency contact name and phone number, or leave both empty.'; end if;
  select jsonb_agg(item->'key') into required
    from private.participation_forms f join private.participation_terms t on t.version=f.terms_version,
      jsonb_array_elements(t.body->'forms'->(role_name||'/'||coalesce(seat,'none'))->'acknowledgements') item
    where f.version=p_version;
  if required is null or not ((d->'acknowledgements') @> required)
     or jsonb_array_length(d->'acknowledgements')<>jsonb_array_length(required) then raise exception 'Read and confirm each statement before signing.'; end if;
  if (select count(*) from private.participation_records where ride_id=p_ride and accepted_at>now()-interval '1 minute') >= 120
     or (select count(*) from private.participation_records where ride_id=p_ride and accepted_at>now()-interval '1 day') >= 5000 then
    raise exception 'Too many sign-ins just now. Try again later or speak to the ride desk.';
  end if;
  insert into private.participation_records(ride_id, version, request, declaration)
    values (p_ride,p_version,p_request,d) returning * into receipt;
  return jsonb_build_object('reference', receipt.reference, 'acceptedAt', receipt.accepted_at);
end $$;

-- Paginate private records by an immutable sequence, so new desk entries cannot shift a page.
create function public.participation_desk(p_ride uuid, p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  latest private.participation_forms%rowtype;
  ride public.rides%rowtype;
  items jsonb;
begin
  if auth.uid() is null or not private.runs_charity(p_ride)
     or not exists(select 1 from public.charity_rides where ride_id=p_ride) then
    raise exception 'Only the people running sign-ups for this ride can open its registration desk.';
  end if;
  select * into strict ride from public.rides where id=p_ride;
  select * into latest from private.participation_forms where ride_id=p_ride and superseded_at is null;
  select coalesce(jsonb_agg(x.record order by x.sequence desc),'[]') into items from (
    select r.sequence, r.declaration || jsonb_build_object('sequence',r.sequence,'requestId',r.request,'reference',r.reference,
      'acceptedAt',r.accepted_at,'version',r.version,'termsVersion',f.terms_version,'warnings',f.warnings,
      'eventTitle',f.title,'eventStart',f.starts_at,'eventLocation',f.location) as record
    from private.participation_records r join private.participation_forms f on f.version=r.version
    where r.ride_id=p_ride and (p_before is null or r.sequence<p_before) order by r.sequence desc limit 26
  ) x;
  return jsonb_build_object('ride',jsonb_build_object('rideId',ride.id,'title',ride.title,'startsAt',ride.starts_at,
    'mayOpen', ride.cancelled_at is null and now()<private.ride_day_end(ride.starts_at) and not exists(
      select 1 from public.ride_calls where ride_id=p_ride and state<>'on')), 'revision',latest.version,'warnings',coalesce(latest.warnings,''),
    'event',public.participation_events(p_ride)->0,'records',(items - 25),'more',jsonb_array_length(items)>25);
end $$;

-- Past desks stay reachable after ride_calendar() drops a ride. Only authorised organisers
-- receive a title/date, and only for events which actually had a sign-in desk configured.
create function public.past_participation_desks(p_before timestamptz default null, p_before_ride uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with page as (
    select r.id,r.title,r.starts_at from private.participation_forms f join public.rides r on r.id=f.ride_id
    where f.superseded_at is null and private.is_approved_member() and private.runs_charity(r.id)
      and private.ride_day_end(r.starts_at) <= now()
      and ((p_before is null and p_before_ride is null) or (r.starts_at,r.id) < (p_before,p_before_ride))
    order by r.starts_at desc,r.id desc limit 16
  ), result as (
    select coalesce(jsonb_agg(jsonb_build_object('rideId',id,'title',title,'startsAt',starts_at)
      order by starts_at desc,id desc),'[]') as items from page
  )
  select jsonb_build_object('rides',items-15,'more',jsonb_array_length(items)>15) from result;
$$;

-- A phone that lost the reply can check its own random request token without resending
-- personal details. Scope to one ride and form revision; no participant details are returned.
create function public.participation_receipt(p_ride uuid,p_version uuid,p_request uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('reference',r.reference,'acceptedAt',r.accepted_at)
    from private.participation_records r where r.ride_id=p_ride and r.version=p_version and r.request=p_request;
$$;

-- Retrieve the exact archived text for a desk record, even after the app wording changes.
create function public.participation_evidence(p_ride uuid, p_reference uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare words jsonb;
begin
  if auth.uid() is null or not private.runs_charity(p_ride) then
    raise exception 'Only the people running sign-ups for this ride can open its registration desk.';
  end if;
  select t.body->'forms'->((r.declaration->>'role')||'/'||coalesce(r.declaration->>'seat','none')) into words
    from private.participation_records r join private.participation_forms f on f.version=r.version
    join private.participation_terms t on t.version=f.terms_version where r.reference=p_reference and r.ride_id=p_ride;
  if words is null then raise exception 'No declaration here with that reference.'; end if;
  return words;
end $$;

revoke all on function public.past_participation_desks(timestamptz,uuid), public.participation_receipt(uuid,uuid,uuid), public.participation_evidence(uuid,uuid), public.participation_events(uuid), public.record_ride_participation(uuid,uuid,uuid,jsonb),
 public.set_participation_form(uuid,uuid,boolean,text,text), public.participation_desk(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.participation_receipt(uuid,uuid,uuid), public.participation_events(uuid), public.record_ride_participation(uuid,uuid,uuid,jsonb) to anon,authenticated;
grant execute on function public.past_participation_desks(timestamptz,uuid), public.participation_evidence(uuid,uuid), public.set_participation_form(uuid,uuid,boolean,text,text), public.participation_desk(uuid,bigint) to authenticated;
