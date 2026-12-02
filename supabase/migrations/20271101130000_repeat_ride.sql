-- E02: new app rides seeded from a permitted source, never a clone of event participation.
-- This private receipt is the transaction boundary for an uncertain client's exact retry.
create table private.repeat_ride_receipts (
  member_id uuid not null references public.members(id) on delete cascade,
  request_id uuid not null,
  source_id uuid not null references public.rides(id),
  ride_id uuid not null references public.rides(id),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key(member_id,request_id)
);
alter table private.repeat_ride_receipts enable row level security;
revoke all on private.repeat_ride_receipts from public,anon,authenticated;
create index repeat_ride_receipts_source on private.repeat_ride_receipts(source_id);
create index repeat_ride_receipts_ride on private.repeat_ride_receipts(ride_id);

create function private.check_repeat_ride_manager(p_category public.ride_category)
returns void language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if not private.manages_chapter_rides(null) then raise exception 'Only the board, ride committee or NEC can make and change rides.'; end if;
  if p_category is not null and not private.manages_ride_category(p_category) then
    raise exception 'Only that chapter’s board or ride committee can run its rides.';
  end if;
end $$;
revoke all on function private.check_repeat_ride_manager(public.ride_category) from public,anon,authenticated;

create function public.repeatable_rides(p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.check_repeat_ride_manager(null);
  if (p_before is null) <> (p_before_id is null) then raise exception 'Open Past rides again to load the next page.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'startsAt',r.starts_at,'category',r.category,'cancelledAt',r.cancelled_at)
    order by r.starts_at desc,r.id desc) from (
      select * from public.rides
      where private.manages_ride_category(category)
        and private.club_date(case when ends_at is null then starts_at when all_day then ends_at-interval '1 millisecond' else ends_at end) < private.club_date()
        and (p_before is null or (starts_at,id) < (p_before,p_before_id))
      order by starts_at desc,id desc limit 30
    ) r),'[]'::jsonb);
end $$;

create function public.repeat_ride_source(p_source uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.rides%rowtype; link uuid; route jsonb; plan public.ride_plans%rowtype;
begin
  perform private.check_repeat_ride_manager(null);
  select * into r from public.rides where id=p_source;
  if not found then raise exception 'No such ride.'; end if;
  perform private.check_repeat_ride_manager(r.category);
  select route_id into link from public.ride_routes where ride_id=p_source;
  select jsonb_build_object('id',q.id,'name',q.name,'chapterId',q.chapter_id,'notes',coalesce(q.notes,''),
    'distanceM',q.distance_m,'climbM',q.climb_m,'line',q.line,'stops',q.stops,'bounds',q.bounds,
    'archivedAt',q.archived_at,'updatedAt',q.updated_at) into route from public.routes q where id=link;
  select * into plan from public.ride_plans where ride_id=p_source;
  return jsonb_build_object('ride',jsonb_build_object(
    'id',r.id,'title',r.title,'startsAt',r.starts_at,'endsAt',r.ends_at,'allDay',r.all_day,
    'location',r.location,'notes',r.notes,'category',r.category,'labels',r.labels,'guestsWelcome',r.guests_welcome,
    'cancelledAt',r.cancelled_at,'source',r.source,'website',r.website),
    'routeId',link,'route',route,'stops',coalesce(plan.stops,'[]'::jsonb),'planUpdatedAt',plan.updated_at);
end $$;

create function public.repeat_ride(
  p_request uuid,p_source uuid,p_title text,p_starts_at timestamptz,p_ends_at timestamptz,p_all_day boolean,
  p_category public.ride_category,p_location text,p_notes text,p_website boolean,
  p_labels public.ride_category[],p_guests_welcome boolean,
  p_route uuid,p_plan_seen timestamptz,p_copy_stops boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid(); source public.rides%rowtype; link uuid;
  plan public.ride_plans%rowtype; receipt private.repeat_ride_receipts%rowtype;
  payload jsonb; saved uuid; stops jsonb;
begin
  perform private.check_repeat_ride_manager(null);
  if p_request is null then raise exception 'Couldn’t identify this request. Open the ride again.'; end if;
  -- Serialize identical requests before checking the receipt; a concurrent retry observes its commit.
  perform pg_advisory_xact_lock(hashtextextended(me::text||':'||p_request::text,0));
  select * into source from public.rides where id=p_source for share;
  if not found then raise exception 'No such ride.'; end if;
  perform private.check_repeat_ride_manager(source.category);
  perform private.check_repeat_ride_manager(p_category);
  -- Canonical values make equivalent instants/whitespace the same request, irrespective of session zone.
  payload := jsonb_build_object('source',p_source,'title',private.trim_like_app(p_title),
    'start',extract(epoch from p_starts_at),'end',extract(epoch from p_ends_at),'allDay',coalesce(p_all_day,false),
    'category',p_category,'location',nullif(private.trim_like_app(coalesce(p_location,'')),''),
    'notes',nullif(private.trim_like_app(coalesce(p_notes,'')),''),'website',coalesce(p_website,false),
    'labels',private.canonical_ride_labels(p_labels),'guestsWelcome',coalesce(p_guests_welcome,false),
    'route',p_route,'copyStops',coalesce(p_copy_stops,false),'planSeen',case when p_copy_stops then extract(epoch from p_plan_seen) end);
  select * into receipt from private.repeat_ride_receipts where member_id=me and request_id=p_request;
  if found then
    if receipt.payload is distinct from payload then
      raise exception 'That creation request has already been used. Check the saved ride before starting again.';
    end if;
    -- A receipt is not a permission bypass if the new ride's host changed afterwards.
    perform private.check_repeat_ride_manager((select category from public.rides where id=receipt.ride_id));
    return receipt.ride_id;
  end if;
  saved := public.save_ride_with_labels(null,p_title,p_starts_at,p_ends_at,p_all_day,p_category,p_location,p_notes,
    coalesce(p_website,false),p_labels,coalesce(p_guests_welcome,false));
  if p_route is not null then
    select route_id into link from public.ride_routes where ride_id=p_source for share;
    if link is distinct from p_route then
      raise exception 'The source route has changed. Open the ride again, or leave the route out.';
    end if;
    -- Existing setter locks the current route and refuses missing/archived routes, under current authority.
    perform public.set_ride_route(saved,p_route);
  end if;
  if coalesce(p_copy_stops,false) then
    select * into plan from public.ride_plans where ride_id=p_source for share;
    if not found or p_plan_seen is null or plan.updated_at is distinct from p_plan_seen then
      raise exception 'The source stops have changed. Open the ride again, or leave the stops out.';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name',s->>'name','kind',s->>'kind','km',s->'km','time',null) order by n),'[]'::jsonb)
      into stops from jsonb_array_elements(plan.stops) with ordinality as parts(s,n);
    perform public.save_ride_plan(saved,stops,null);
  end if;
  insert into private.repeat_ride_receipts(member_id,request_id,source_id,ride_id,payload)
    values(me,p_request,p_source,saved,payload);
  return saved;
end $$;

revoke all on function public.repeatable_rides(timestamptz,uuid),public.repeat_ride_source(uuid),
  public.repeat_ride(uuid,uuid,text,timestamptz,timestamptz,boolean,public.ride_category,text,text,boolean,public.ride_category[],boolean,uuid,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.repeatable_rides(timestamptz,uuid),public.repeat_ride_source(uuid),
  public.repeat_ride(uuid,uuid,text,timestamptz,timestamptz,boolean,public.ride_category,text,text,boolean,public.ride_category[],boolean,uuid,timestamptz,boolean) to authenticated;
