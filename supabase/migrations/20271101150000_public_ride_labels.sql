-- Additive website projection. Keep public_rides() unchanged for installed clients.
-- Its existing public scope and safe notes remain the single publication boundary.
create function public.public_rides_labeled()
returns table (id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean,
  category public.ride_category, location text, notes text, cancelled_at timestamptz,
  labels public.ride_category[], host_category public.ride_category, guests_welcome boolean)
language sql stable security definer set search_path = '' as $$
  select p.id,p.title,p.starts_at,p.ends_at,p.all_day,p.category,p.location,p.notes,p.cancelled_at,
    private.ride_labels(r), case when r.category in ('north','west') then r.category end, r.guests_welcome
  from public.public_rides() p join public.rides r on r.id=p.id
  order by p.starts_at,p.id;
$$;
revoke all on function public.public_rides_labeled() from public;
grant execute on function public.public_rides_labeled() to anon, authenticated;
