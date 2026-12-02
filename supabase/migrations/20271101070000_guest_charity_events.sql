-- Public guest hub. Discovery is independent of declaration activation and never widens the
-- publication contract. Legacy public_charity_rides/website_signup remain available unchanged.
create function public.guest_charity_events(p_ride uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'rideId',r.id,'title',r.title,'startsAt',r.starts_at,'endsAt',r.ends_at,'allDay',r.all_day,
    'location',r.location,'cause',c.cause,'about',c.about,'closesOn',c.closes_on,'jobs',c.jobs,
    'places',c.places,'placesLeft',case when c.places is null then null else greatest(0,c.places
      - (select coalesce(sum(s.riding::int+s.pillion::int+s.guests),0)::int
         from public.charity_signups s where s.ride_id=r.id and s.withdrawn_at is null)
      - private.website_on_bikes(r.id)) end,
    'status',status.value,
    'bookingOpen',status.value='on' and now()<private.ride_answers_close(r)
      and (c.closes_on is null or private.club_date()<=c.closes_on),
    'declarationAvailable',status.value='on' and exists(
      select 1 from jsonb_array_elements(public.participation_events(r.id)) e where (e->>'guestsAllowed')::boolean)
  ) order by r.starts_at,r.id),'[]'::jsonb)
  from public.charity_rides c join public.rides r on r.id=c.ride_id
  left join public.ride_calls rc on rc.ride_id=r.id
  cross join lateral (select case
    when r.cancelled_at is not null or rc.state='off' then 'cancelled'
    when rc.state='postponed' then 'postponed'
    when ((coalesce(r.ends_at,r.starts_at)-case when r.ends_at is not null and r.all_day then interval '1 millisecond' else interval '0' end)
      at time zone 'Australia/Melbourne')::date<private.club_date() then 'finished'
    else 'on' end value) status
  where c.website and (r.source='feed' or r.website) and (p_ride is null or r.id=p_ride)
    and (p_ride is not null or (r.starts_at<now()+interval '1 year'
      and (r.starts_at>=now()-interval '1 day' or coalesce(r.ends_at,r.starts_at)>=now())));
$$;
revoke all on function public.guest_charity_events(uuid) from public;
grant execute on function public.guest_charity_events(uuid) to anon,authenticated;

-- Only site-api's service client writes. Hold the same ride lock as the existing signup,
-- charity settings and ride call transactions, then reuse their validation/capacity rules.
create function public.guest_charity_signup(p_ride uuid,p_name text,p_email text,p_phone text,
  p_riding boolean,p_pillion boolean,p_guests integer,p_guest_names text,p_job text,p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare ride public.rides%rowtype;
begin
  select * into ride from public.rides where id=p_ride for no key update;
  if not found or not (ride.source='feed' or ride.website)
    or not exists(select 1 from public.charity_rides where ride_id=p_ride and website)
    or exists(select 1 from public.ride_calls where ride_id=p_ride and state<>'on') then
    raise exception 'This ride isn’t taking sign-ups from the website.';
  end if;
  return public.website_signup(p_ride,p_name,p_email,p_phone,p_riding,p_pillion,p_guests,p_guest_names,p_job,p_notes);
end $$;
revoke all on function public.guest_charity_signup(uuid,text,text,text,boolean,boolean,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.guest_charity_signup(uuid,text,text,text,boolean,boolean,integer,text,text,text) to service_role;
