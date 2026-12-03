-- Read only the current account's open assignments. Existing assignee index narrows
-- the source; one bounded joined query replaces fetching a checklist for every ride.
create function private.my_ride_jobs_page(p_cursor jsonb default null,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid();after_time timestamptz;after_id uuid;result jsonb;
begin
 if me is null or not private.is_approved_member() or not exists(
  select 1 from auth.users u join public.members m on m.id=u.id where u.id=me and not u.is_anonymous and m.account_deleted_on is null
 ) then raise exception using errcode='42501',message='Your ride jobs are unavailable. Refresh your club records and try again.';end if;
 if p_limit is null or p_limit<1 or p_limit>50 then raise exception using errcode='22023',message='Choose a page size between 1 and 50.';end if;
 if p_cursor is not null then
  begin
   if jsonb_typeof(p_cursor)<>'object' or (p_cursor->>'ownerId')::uuid is distinct from me
    or jsonb_typeof(p_cursor->'id') is distinct from 'string' or jsonb_typeof(p_cursor->'createdAt') is distinct from 'string'
    or (p_cursor->>'createdAt') !~ '^\d{4}-\d{2}-\d{2}T.*(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'invalid cursor';end if;
   after_time:=(p_cursor->>'createdAt')::timestamptz;after_id:=(p_cursor->>'id')::uuid;
   if after_time is null or after_id is null or not isfinite(after_time) then raise exception 'invalid cursor';end if;
  exception when others then raise exception using errcode='22023',message='This page is no longer valid. Return to the first page.';end;
 end if;
 -- rides_for_members and the existing ride-job reader allow every existing ride
 -- to an approved non-Family member; cancellation does not remove read access.
 with page_plus as materialized (
  select j.id,j.ride_id,j.description,j.due_on,j.created_at,r.title,r.starts_at,r.all_day,r.cancelled_at
  from private.ride_jobs j join public.rides r on r.id=j.ride_id
  where j.assignee_id=me and j.state='open' and (after_time is null or (j.created_at,j.id)>(after_time,after_id))
  order by j.created_at,j.id limit p_limit+1
 ), page as materialized (select * from page_plus order by created_at,id limit p_limit)
 select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
  'id',p.id,'rideId',p.ride_id,'description',p.description,'dueOn',p.due_on,'rideTitle',p.title,
  'rideStartsAt',p.starts_at,'rideAllDay',p.all_day,'rideCancelledAt',p.cancelled_at) order by p.created_at,p.id) from page p),'[]'::jsonb),
  'nextCursor',case when (select count(*) from page_plus)>p_limit then
   (select jsonb_build_object('ownerId',me,'createdAt',created_at,'id',id) from page order by created_at desc,id desc limit 1) else null end)
 into result;
 return result;
end$$;
create function public.my_ride_jobs_page(p_cursor jsonb default null,p_limit integer default 20) returns jsonb
language sql stable security invoker set search_path='' as $$select private.my_ride_jobs_page(p_cursor,p_limit)$$;
revoke all on function private.my_ride_jobs_page(jsonb,integer),public.my_ride_jobs_page(jsonb,integer) from public,anon,authenticated;
grant execute on function private.my_ride_jobs_page(jsonb,integer),public.my_ride_jobs_page(jsonb,integer) to authenticated;
