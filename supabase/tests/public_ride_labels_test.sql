\set ON_ERROR_STOP 1
begin;
insert into public.rides(id,source,title,starts_at,category,labels,website,notes,guests_welcome) values
 ('00000000-0000-0000-0000-00000000ce01','app','Mixed labels',now()+interval '4 days','north',array['north','club','supported']::public.ride_category[],true,'PRIVATE APP NOTES',true),
 ('00000000-0000-0000-0000-00000000ce02','app','Private event',now()+interval '5 days','west',array['west','club']::public.ride_category[],false,'PRIVATE EVENT',false),
 ('00000000-0000-0000-0000-00000000ce03','feed','Legacy public calendar',now()+interval '6 days','west',null,false,'Public calendar description',false),
 ('00000000-0000-0000-0000-00000000ce04','app','Outside window',now()+interval '3 years','club',null,true,null,false);
update public.rides set cancelled_at=now() where id='00000000-0000-0000-0000-00000000ce03';
set local role anon;
do $$
declare r jsonb; old jsonb;
begin
  select to_jsonb(x) into r from public.public_rides_labeled() x where id='00000000-0000-0000-0000-00000000ce01';
  if r->'labels' <> '["north","club","supported"]'::jsonb or r->>'host_category' <> 'north' or r->>'category' <> 'supported' or r->>'guests_welcome' <> 'true' then
    raise exception 'All labels, host, legacy colour and explicit welcome must survive: %',r;
  end if;
  if r::text like '%PRIVATE%' or r ? 'created_by' or r ? 'source' or r ? 'feed_id' then raise exception 'Private fields leaked: %',r; end if;
  if exists(select 1 from public.public_rides_labeled() where id in ('00000000-0000-0000-0000-00000000ce02','00000000-0000-0000-0000-00000000ce04')) then raise exception 'Public scope widened'; end if;
  select to_jsonb(x) into old from public.public_rides() x where id='00000000-0000-0000-0000-00000000ce01';
  if old <> r - 'labels' - 'host_category' - 'guests_welcome' then raise exception 'Legacy projection changed'; end if;
  select to_jsonb(x) into r from public.public_rides_labeled() x where id='00000000-0000-0000-0000-00000000ce03';
  if r->'labels' <> '["west"]'::jsonb or r->>'notes' <> 'Public calendar description' or r->>'cancelled_at' is null then raise exception 'Legacy or cancellation lost: %',r; end if;
end $$;
reset role;
rollback;
\echo public_ride_labels: ok
