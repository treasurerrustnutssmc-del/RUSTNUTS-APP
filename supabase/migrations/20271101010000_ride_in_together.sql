-- Members arrange their own trip to the official ride. These records never change RSVPs or crew.
create table private.ride_in_offers (
  id uuid primary key, -- the client's request ID makes a retry safe even after a replacement
  ride_id uuid not null references public.rides(id) on delete cascade,
  host_id uuid not null references public.members(id) on delete cascade,
  place text not null check (char_length(place) between 1 and 160 and place = private.trim_like_app(place)),
  departs_at timestamptz not null check (isfinite(departs_at)),
  cancelled_at timestamptz
);
create index ride_in_offers_ride_host on private.ride_in_offers(ride_id, host_id, departs_at);
create index ride_in_offers_host on private.ride_in_offers(host_id);

create table private.ride_in_guests (
  offer_id uuid not null references private.ride_in_offers(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  primary key (offer_id, member_id)
);
create index ride_in_guests_member on private.ride_in_guests(member_id);

alter table private.ride_in_offers enable row level security;
alter table private.ride_in_guests enable row level security;
revoke all on private.ride_in_offers, private.ride_in_guests from public, anon, authenticated, service_role;

-- The same member gate as the ride's read policy. All writes take the ride lock first,
-- including call_ride and calendar edits. Read offer state after acquiring this lock.
create function private.lock_ride_in_ride(p_ride uuid)
returns public.rides language plpgsql set search_path = '' as $$
declare
  ride public.rides%rowtype;
begin
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into ride from public.rides where id = p_ride for no key update;
  if not found then raise exception 'No such ride or ride-in.'; end if;
  return ride;
end;
$$;

create function private.check_ride_in_departure(ride public.rides, p_departure timestamptz)
returns void language plpgsql set search_path = '' as $$
begin
  if ride.cancelled_at is not null or exists (
    select from public.ride_calls where ride_id = ride.id and state in ('off', 'postponed')
  ) then raise exception 'This ride is called off or postponed.'; end if;
  if p_departure is null or not isfinite(p_departure) then raise exception 'Enter a departure date and time.'; end if;
  if p_departure <= clock_timestamp() then raise exception 'This ride-in has already departed.'; end if;
  if p_departure >= private.ride_answers_close(ride) then
    raise exception 'Leave before the ride starts or its first day ends.';
  end if;
end;
$$;
revoke all on function private.lock_ride_in_ride(uuid), private.check_ride_in_departure(public.rides,timestamptz)
  from public, anon, authenticated, service_role;

-- A called-off plan stays visible to the people who were meeting, including the host.
create function private.ride_in_visible(offer private.ride_in_offers)
returns boolean language sql stable set search_path = '' as $$
  select offer.cancelled_at is null or offer.host_id = auth.uid() or exists (
    select from private.ride_in_guests where offer_id = offer.id and member_id = auth.uid()
  );
$$;
revoke all on function private.ride_in_visible(private.ride_in_offers) from public, anon, authenticated, service_role;

create function public.list_ride_ins(p_ride uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'hostId', o.host_id, 'place', o.place, 'departsAt', o.departs_at, 'cancelledAt', o.cancelled_at,
      'guests', coalesce((select jsonb_agg(g.member_id order by g.member_id)
                          from private.ride_in_guests g where g.offer_id = o.id
                            and (o.host_id = me or g.member_id = me)), '[]'::jsonb)
    ) order by o.departs_at, o.id)
    from private.ride_in_offers o where o.ride_id = p_ride and private.ride_in_visible(o)
  ), '[]'::jsonb);
end;
$$;

create function public.offer_ride_in(p_ride uuid, p_request uuid, p_place text, p_departs_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ride public.rides%rowtype;
  clean_place text := private.trim_like_app(p_place);
  existing private.ride_in_offers%rowtype;
begin
  ride := private.lock_ride_in_ride(p_ride);
  if p_request is null then raise exception 'An offer request ID is required.'; end if;
  select * into existing from private.ride_in_offers where id = p_request;
  if found then
    if existing.host_id = me and existing.ride_id = p_ride and existing.place = clean_place
       and existing.departs_at = p_departs_at then return existing.id; end if;
    raise exception 'That offer request has already been used.';
  end if;
  if clean_place is null or char_length(clean_place) not between 1 and 160 then
    raise exception 'Enter a public meeting place of 1 to 160 characters.';
  end if;
  perform private.check_ride_in_departure(ride, p_departs_at);
  -- Time-dependent uniqueness: an uncancelled offer no longer occupies its host after departure.
  -- The parent ride lock serialises this check with another offer and with cancellation.
  if exists (select from private.ride_in_offers where ride_id = p_ride and host_id = me
             and cancelled_at is null and departs_at > clock_timestamp()) then
    raise exception 'You already have a ride-in for this ride.';
  end if;
  insert into private.ride_in_offers(id, ride_id, host_id, place, departs_at)
  values (p_request, p_ride, me, clean_place, p_departs_at) on conflict (id) do nothing;
  if not found then raise exception 'That offer request has already been used.'; end if;
  return p_request;
end;
$$;

create function public.set_ride_in_joined(p_ride uuid, p_offer uuid, p_joined boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ride public.rides%rowtype;
  offer private.ride_in_offers%rowtype;
begin
  ride := private.lock_ride_in_ride(p_ride);
  select * into offer from private.ride_in_offers o
    where o.ride_id = p_ride and o.id = p_offer and private.ride_in_visible(o);
  if not found then raise exception 'No such ride or ride-in.'; end if;
  if p_joined is null then raise exception 'Choose whether to meet the group.'; end if;
  if not p_joined then
    delete from private.ride_in_guests where offer_id = p_offer and member_id = me;
    return;
  end if;
  if offer.host_id = me then raise exception 'You host this ride-in.'; end if;
  if exists (select from private.ride_in_guests where offer_id = p_offer and member_id = me) then return; end if;
  if offer.cancelled_at is not null then raise exception 'This ride-in has been called off.'; end if;
  perform private.check_ride_in_departure(ride, offer.departs_at);
  insert into private.ride_in_guests(offer_id, member_id) values (p_offer, me);
end;
$$;

create function public.cancel_ride_in(p_ride uuid, p_offer uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  host uuid;
begin
  perform private.lock_ride_in_ride(p_ride);
  select host_id into host from private.ride_in_offers o
    where o.ride_id = p_ride and o.id = p_offer and private.ride_in_visible(o);
  if not found then raise exception 'No such ride or ride-in.'; end if;
  if host <> auth.uid() then raise exception 'Only the host can call off this ride-in.'; end if;
  update private.ride_in_offers set cancelled_at = clock_timestamp() where id = p_offer and cancelled_at is null;
end;
$$;

revoke all on function public.list_ride_ins(uuid), public.offer_ride_in(uuid,uuid,text,timestamptz),
  public.set_ride_in_joined(uuid,uuid,boolean), public.cancel_ride_in(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_ride_ins(uuid), public.offer_ride_in(uuid,uuid,text,timestamptz),
  public.set_ride_in_joined(uuid,uuid,boolean), public.cancel_ride_in(uuid,uuid) to authenticated;
