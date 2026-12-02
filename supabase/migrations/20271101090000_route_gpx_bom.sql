-- Explicitly reject a second leading BOM after the existing single-BOM removal.
-- Keep the app and database contract independent of libxml BOM handling.
create or replace function public.save_route(
  p_id uuid, p_name text, p_chapter uuid, p_notes text, p_gpx text,
  p_distance_m int, p_climb_m int, p_line jsonb, p_stops jsonb, p_bounds jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing public.routes%rowtype;
  route_name text := private.trim_like_app(p_name);
  -- A leading byte order mark (some apps write one) is cut off and not kept, as the app's reader skips it.
  file text := case when left(p_gpx, 1) = chr(65279) then substr(p_gpx, 2) else p_gpx end;
  doc xml;
  saved uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_id is not null then
    select * into existing from public.routes where id = p_id for update;
    if not found then raise exception 'That route no longer exists.'; end if;
  end if;
  if not private.manages_chapter_rides(p_chapter)
     or (p_id is not null and not private.manages_chapter_rides(existing.chapter_id)) then
    raise exception 'Only the board or ride committee can change routes.';
  end if;
  if route_name is null or char_length(route_name) not between 1 and 80 then
    raise exception 'Give the route a name.';
  end if;

  if file is null then
    if p_id is null then raise exception 'That route has no track in it.'; end if;
  else
    if octet_length(file) > 5242880 then raise exception 'That file is too big (5 MB at most).'; end if;
    if left(file, 1) = chr(65279) or not xml_is_well_formed_document(file) then raise exception 'That isn’t a GPX file.'; end if;
    doc := xmlparse(document file);
    if (xpath('local-name(/*)', doc))[1]::text is distinct from 'gpx' then
      raise exception 'That isn’t a GPX file.';
    end if;
    if coalesce(cardinality(xpath('//*[local-name()=''trkpt'' or local-name()=''rtept'']', doc)), 0) < 2 then
      raise exception 'That route has no track in it.';
    end if;
  end if;
  -- The summary has to be one the app could have sent: a line of at most 300 points and at most 100
  -- stops (both arrays), and bounds that are an object. Each is optional.
  if (p_line is not null and case when jsonb_typeof(p_line) = 'array' then jsonb_array_length(p_line) > 300 else true end)
     or (p_stops is not null and case when jsonb_typeof(p_stops) = 'array' then jsonb_array_length(p_stops) > 100 else true end)
     or (p_bounds is not null and jsonb_typeof(p_bounds) <> 'object') then
    raise exception 'That isn’t a GPX file.';
  end if;

  if p_id is null then
    insert into public.routes (name, chapter_id, notes, gpx, distance_m, climb_m, line, stops, bounds,
                               created_by, updated_by)
    values (route_name, p_chapter, nullif(private.trim_like_app(p_notes), ''), file, coalesce(p_distance_m, 0), p_climb_m,
            coalesce(p_line, '[]'::jsonb), coalesce(p_stops, '[]'::jsonb), p_bounds, me, me)
    returning id into saved;
  elsif file is null then
    update public.routes
    set name = route_name, chapter_id = p_chapter, notes = nullif(private.trim_like_app(p_notes), ''),
        updated_by = me, updated_at = now()
    where id = p_id
    returning id into saved;
  else
    update public.routes
    set name = route_name, chapter_id = p_chapter, notes = nullif(private.trim_like_app(p_notes), ''),
        gpx = file, distance_m = coalesce(p_distance_m, 0), climb_m = p_climb_m,
        line = coalesce(p_line, '[]'::jsonb), stops = coalesce(p_stops, '[]'::jsonb), bounds = p_bounds,
        updated_by = me, updated_at = now()
    where id = p_id
    returning id into saved;
  end if;
  return saved;
end;
$$;
