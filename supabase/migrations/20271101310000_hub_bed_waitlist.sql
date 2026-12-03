-- One atomic SQL statement works both inside the migrator's transaction and
-- with psql autocommit. Fence every source before taking the backfill snapshot;
-- keep those locks until the generation triggers and RPC grants are installed.
do $hub_bed_install$
begin
lock table auth.users, public.members, public.rides, public.ride_hubs,
  public.hub_registrations, public.ride_calls in share row exclusive mode;

-- Event and request records survive removal of the hub. Auth erasure is authoritative
-- even though the club keeps an anonymised public.members row.
create table private.hub_bed_events (
  ride_id uuid primary key references public.rides on delete cascade,
  generation uuid not null default gen_random_uuid()
);
-- One lifetime per auth identity. An UPDATE-only booking trigger never needs to
-- lock or reinsert an auth parent while holding a canonical registration lock.
-- Each JSON key is a ride UUID; its value is the last generation, even after withdrawal.
create table private.hub_bed_registration_generations (
  owner_id uuid primary key,
  generations jsonb not null default '{}'::jsonb
);
create table private.hub_bed_requests (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  ride_id uuid not null,
  fingerprint text not null,
  state text not null check(state in ('waiting','withdrawn','promoted','closed','not_joined')),
  version integer not null check(version in (1,2)),
  reason text, joined_at timestamptz not null default clock_timestamp(), decided_at timestamptz,
  expected_event uuid, expected_registration uuid, pillion boolean, share_with text, notes text,
  registration_generation uuid,
  check ((state='waiting' and version=1 and decided_at is null and expected_event is not null and pillion is not null and share_with is not null and notes is not null)
    or (state<>'waiting' and version=case when state='not_joined' then 1 else 2 end and decided_at is not null and
       expected_event is null and expected_registration is null and pillion is null and share_with is null and notes is null))
);
create unique index hub_bed_one_waiting on private.hub_bed_requests(owner_id,ride_id) where state='waiting';
create index hub_bed_requests_owner on private.hub_bed_requests(owner_id,ride_id,decided_at desc);
create index hub_bed_waiting_page on private.hub_bed_requests(ride_id,joined_at,id) where state='waiting';
create table private.hub_bed_operations (
  actor_id uuid not null references auth.users on delete cascade,
  operation_id uuid not null,
  request_id uuid not null references private.hub_bed_requests(id) on delete cascade,
  ride_id uuid not null, kind text not null check(kind in ('withdraw','promote')),
  expected_version integer not null, outcome text not null check(outcome in ('withdrawn','promoted','closed','capacity_unavailable')),
  request_version integer not null, registration_generation uuid,
  primary key(actor_id,operation_id)
);
create index hub_bed_operations_request on private.hub_bed_operations(request_id);

insert into private.hub_bed_events(ride_id) select ride_id from public.ride_hubs;
insert into private.hub_bed_registration_generations(owner_id,generations)
select u.id, coalesce(jsonb_object_agg(b.ride_id,gen_random_uuid()) filter(where b.ride_id is not null),'{}')
from auth.users u left join public.hub_registrations b on b.member_id=u.id group by u.id;

create function private.hub_bed_auth_lifetime() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then insert into private.hub_bed_registration_generations(owner_id) values(new.id);
  else delete from private.hub_bed_registration_generations where owner_id=old.id; end if;
  return null;
end $$;
-- AFTER regular forget_deleted_member booking cleanup (trigger names run alphabetically).
create trigger zz_hub_bed_auth_lifetime after insert or delete on auth.users
for each row execute function private.hub_bed_auth_lifetime();

create function private.hub_bed_finish(q private.hub_bed_requests, final_state text, why text)
returns private.hub_bed_requests language sql volatile set search_path='' as $$
  update private.hub_bed_requests set state=final_state,reason=why,version=2,decided_at=clock_timestamp(),
    expected_event=null,expected_registration=null,pillion=null,share_with=null,notes=null
  where id=q.id and state='waiting' returning *;
$$;
create function private.hub_bed_close(r uuid,u uuid,why text) returns void language plpgsql set search_path='' as $$
declare q private.hub_bed_requests;
begin
  for q in select * from private.hub_bed_requests where state='waiting'
    and (r is null or ride_id=r) and (u is null or owner_id=u) order by ride_id,owner_id,id
  loop perform private.hub_bed_finish(q,'closed',why); end loop;
end $$;
create function private.hub_bed_booking_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare
  r uuid; u uuid;
begin
  -- Moving the composite key mutates two distinct booking histories.
  if tg_op='DELETE' or (tg_op='UPDATE' and (old.member_id,old.ride_id) is distinct from (new.member_id,new.ride_id)) then
    r:=old.ride_id; u:=old.member_id;
    update private.hub_bed_registration_generations set generations=generations||jsonb_build_object(r,gen_random_uuid()) where owner_id=u;
    -- A member FK cascade still rotates this physical booking's history.
    -- Its DELETE statement closes consent once its remaining parent FK actions
    -- finish. Taking the request here could invert an authored-ride lock.
    if tg_op<>'DELETE' or exists(select 1 from public.members where id=u) then
      perform private.hub_bed_close(r,u,'registration_changed');
    end if;
  end if;
  if tg_op<>'DELETE' then
    r:=new.ride_id; u:=new.member_id;
    update private.hub_bed_registration_generations set generations=generations||jsonb_build_object(r,gen_random_uuid()) where owner_id=u;
    perform private.hub_bed_close(r,u,'registration_changed');
  end if;
  return null;
end $$;
create trigger hub_bed_booking_changed after insert or update or delete on public.hub_registrations
for each row execute function private.hub_bed_booking_changed();

create function private.hub_bed_expired(r public.rides,closing date,at_time timestamptz) returns boolean
language sql stable set search_path='' as $$
  select at_time>=private.ride_answers_close(r) or coalesce(private.club_date(at_time)>closing,false);
$$;
create function private.hub_bed_eligible(u uuid,members_only boolean) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.members m where m.id=u and m.approval='approved' and m.status<>'family'
    and (not members_only or m.status in ('full','nomad','fng')));
$$;
-- Both inputs to eligibility can change independently. Lock pending children
-- before inspecting the other source, even while the old combination is
-- eligible. A separate statement gets a fresh snapshot after any lock wait.
create function private.hub_bed_recheck_eligibility(r uuid,u uuid) returns void language plpgsql set search_path='' as $$
declare q private.hub_bed_requests;
begin
  perform 1 from private.hub_bed_requests w where w.state='waiting'
    and (r is null or w.ride_id=r) and (u is null or w.owner_id=u)
    order by w.ride_id,w.owner_id,w.id for no key update;
  for q in select w.* from private.hub_bed_requests w join public.ride_hubs h on h.ride_id=w.ride_id
    where w.state='waiting' and (r is null or w.ride_id=r) and (u is null or w.owner_id=u)
      and not private.hub_bed_eligible(w.owner_id,h.members_only)
    order by w.ride_id,w.owner_id,w.id
  loop perform private.hub_bed_finish(q,'closed','ineligible'); end loop;
end $$;

create function private.hub_bed_hub_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.rides;
begin
  if tg_op='DELETE' then
    perform private.hub_bed_close(old.ride_id,null,'parent_removed');
    update private.hub_bed_events set generation=gen_random_uuid() where ride_id=old.ride_id;
    return old;
  elsif tg_op='INSERT' then
    insert into private.hub_bed_events(ride_id) values(new.ride_id)
      on conflict(ride_id) do update set generation=excluded.generation;
  else
    select * into r from public.rides where id=old.ride_id;
    if private.hub_bed_expired(r,old.closes_on,clock_timestamp()) or private.hub_bed_expired(r,new.closes_on,clock_timestamp()) then
      perform private.hub_bed_close(old.ride_id,null,'registrations_closed');
    elsif new.members_only and not old.members_only then
      perform private.hub_bed_recheck_eligibility(new.ride_id,null);
    end if;
  end if;
  return new;
end $$;
-- The INSERT leg of INSERT ... ON CONFLICT DO UPDATE must never rotate the event.
create trigger hub_bed_hub_saved after insert or update on public.ride_hubs for each row execute function private.hub_bed_hub_changed();
create trigger hub_bed_hub_removed before delete on public.ride_hubs for each row execute function private.hub_bed_hub_changed();

create function private.hub_bed_ride_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare closing date;
begin
  if tg_op='DELETE' then
    perform private.hub_bed_close(old.id,null,'parent_removed');
    delete from private.hub_bed_events where ride_id=old.id;
    return old;
  end if;
  select closes_on into closing from public.ride_hubs where ride_id=old.id;
  if not found then return new; end if;
  if private.hub_bed_expired(old,closing,clock_timestamp()) then perform private.hub_bed_close(old.id,null,'registrations_closed'); end if;
  if (old.starts_at,old.ends_at,old.all_day,old.cancelled_at) is distinct from (new.starts_at,new.ends_at,new.all_day,new.cancelled_at) then
    perform private.hub_bed_close(old.id,null,'event_changed');
    update private.hub_bed_events set generation=gen_random_uuid() where ride_id=old.id;
  end if;
  return new;
end $$;
create trigger hub_bed_ride_changed before update or delete on public.rides for each row execute function private.hub_bed_ride_changed();

create function private.hub_bed_call_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare r uuid:=coalesce(new.ride_id,old.ride_id); before_state text:=coalesce(old.state::text,'on'); after_state text:=coalesce(new.state::text,'on');
begin
  if before_state<>after_state or (after_state='postponed' and old.new_day is distinct from new.new_day) then
    perform private.hub_bed_close(r,null,'event_changed');
    update private.hub_bed_events set generation=gen_random_uuid() where ride_id=r;
  end if;
  return null;
end $$;
create trigger hub_bed_call_changed after insert or update or delete on public.ride_calls for each row execute function private.hub_bed_call_changed();

create function private.hub_bed_member_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.hub_bed_recheck_eligibility(null,new.id);
  return null;
end $$;
-- Wait until all the deleted members' SET NULL/CASCADE actions have finished
-- before touching requests. No external reader can observe an intermediate
-- state, and a same-transaction lookup immediately after DELETE is terminal.
create function private.hub_bed_members_removed() returns trigger language plpgsql security definer set search_path='' as $$
declare q private.hub_bed_requests;
begin
  for q in select w.* from private.hub_bed_requests w join removed_hub_members d on d.id=w.owner_id
    where w.state='waiting' order by w.ride_id,w.owner_id,w.id
  loop perform private.hub_bed_finish(q,'closed','ineligible'); end loop;
  return null;
end $$;
create trigger hub_bed_member_removed after delete on public.members referencing old table as removed_hub_members
for each statement execute function private.hub_bed_members_removed();
create trigger hub_bed_member_changed after update of status,approval on public.members for each row
when ((old.approval,old.status) is distinct from (new.approval,new.status)) execute function private.hub_bed_member_changed();

create function private.hub_bed_write_registration(r uuid,u uuid,staying public.hub_staying,pillion boolean,sharing text,notes text)
returns void language sql set search_path='' as $$
  insert into public.hub_registrations (ride_id,member_id,staying,pillion,share_with,notes,registered_at,withdrawn_at)
  values(r,u,staying,coalesce(pillion,false),nullif(sharing,''),nullif(notes,''),now(),null)
  on conflict(ride_id,member_id) do update set staying=excluded.staying,pillion=excluded.pillion,share_with=excluded.share_with,
    notes=excluded.notes,registered_at=excluded.registered_at,withdrawn_at=null;
$$;
create or replace function public.register_hub(p_ride uuid, p_staying public.hub_staying, p_pillion boolean,
  p_share_with text, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ride public.rides%rowtype;
  hub public.ride_hubs%rowtype;
  clean_share text;
  clean_notes text;
  taken int;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into ride from public.rides where id = p_ride for no key update;
  if not found then raise exception 'No such ride.'; end if;
  if ride.cancelled_at is not null then raise exception 'That ride was cancelled.'; end if;
  select * into hub from public.ride_hubs where ride_id = p_ride;
  if not found then raise exception 'This ride doesn’t take registrations.'; end if;
  if now() >= private.ride_answers_close(ride) or (hub.closes_on is not null and private.club_date() > hub.closes_on) then
    raise exception 'Registrations have closed.';
  end if;
  if hub.members_only and not exists (
    select 1 from public.members where id = me and status in ('fng', 'full', 'nomad')
  ) then
    raise exception 'This one’s for FNG, Full and Nomad members.';
  end if;
  clean_share := nullif(private.trim_like_app(p_share_with), '');
  clean_notes := nullif(private.trim_like_app(p_notes), '');
  if char_length(clean_share) > 80 or char_length(clean_notes) > 200 then
    raise exception 'Keep it short: 80 characters for who you’re sharing with, 200 for notes.';
  end if;
  if p_staying is null then p_staying := 'group'; end if;
  if p_staying = 'group' and hub.beds is not null then
    select coalesce(sum(1 + pillion::int), 0) into taken from public.hub_registrations
    where ride_id = p_ride and staying = 'group' and withdrawn_at is null and member_id <> me;
    if taken + 1 + coalesce(p_pillion, false)::int > hub.beds then raise exception 'The group booking is full.'; end if;
  end if;
  perform private.hub_bed_write_registration(p_ride,me,p_staying,p_pillion,clean_share,clean_notes);
end;
$$;

create function private.hub_bed_fail(problem text) returns void language plpgsql set search_path='' as $$
begin
  raise exception using message='HUB_WAITLIST_'||upper(problem),
    errcode=case problem when 'changed' then '40001' when 'unavailable' then '42501' else '22023' end;
end $$;
create function private.hub_bed_actor() returns uuid language plpgsql stable set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not exists(select 1 from auth.users where id=actor) then perform private.hub_bed_fail('unavailable'); end if;
  return actor;
end $$;
create function private.hub_bed_lock(r uuid,actor uuid,target uuid,manager boolean) returns void language plpgsql set search_path='' as $$
begin
  if r is null then perform private.hub_bed_fail('invalid'); end if;
  perform 1 from auth.users where id in (actor,target) order by id for key share;
  if not exists(select 1 from auth.users where id=actor) then perform private.hub_bed_fail('unavailable'); end if;
  if manager then
    begin lock table private.held_positions in share mode nowait;
    exception when lock_not_available then perform private.hub_bed_fail('changed'); end;
  end if;
  perform 1 from public.rides where id=r for no key update;
  perform 1 from public.members where id in (actor,target) order by id for share;
  perform 1 from public.hub_registrations where ride_id=r and member_id=target for no key update;
  perform 1 from private.hub_bed_registration_generations where owner_id=target for no key update;
end $$;
create function private.hub_bed_manager(r uuid,at_time timestamptz) returns void language plpgsql set search_path='' as $$
begin
  if private.club_date(at_time)<>private.club_date() then perform private.hub_bed_fail('changed'); end if;
  if not private.manages_ride(r) then perform private.hub_bed_fail('unavailable'); end if;
end $$;
create function private.hub_bed_generation(r uuid,u uuid) returns uuid language sql stable set search_path='' as $$
  select (generations->>r::text)::uuid from private.hub_bed_registration_generations where owner_id=u;
$$;
create function private.hub_bed_baseline(r uuid,u uuid) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('generation',private.hub_bed_generation(r,u),'booking',(
    select jsonb_build_object('staying',staying,'pillion',pillion,'shareWith',coalesce(share_with,''),'notes',coalesce(notes,''))
    from public.hub_registrations where ride_id=r and member_id=u and withdrawn_at is null));
$$;
create function private.hub_bed_taken(r uuid,except_owner uuid default null) returns integer language sql stable set search_path='' as $$
  select coalesce(sum(1+pillion::int),0)::int from public.hub_registrations
  where ride_id=r and withdrawn_at is null and staying='group' and member_id is distinct from except_owner;
$$;
create function private.hub_bed_open(r public.rides) returns boolean language sql stable set search_path='' as $$
  select r.cancelled_at is null and not exists(select 1 from public.ride_calls where ride_id=r.id and state in ('off','postponed'));
$$;
create function private.hub_bed_request_json(q private.hub_bed_requests) returns jsonb language sql stable strict set search_path='' as $$
  select jsonb_build_object('state',q.state,'id',q.id,'rideId',q.ride_id,'version',q.version) ||
    case when q.state='waiting' then jsonb_build_object('joinedAt',q.joined_at,'expectedEvent',q.expected_event,
      'expectedRegistration',q.expected_registration,'pillion',q.pillion,'shareWith',q.share_with,'notes',q.notes)
    else jsonb_build_object('decidedAt',q.decided_at) || case q.state
      when 'promoted' then jsonb_build_object('registrationGeneration',q.registration_generation)
      when 'withdrawn' then '{}'::jsonb else jsonb_build_object('reason',q.reason) end end;
$$;
create function private.hub_bed_operation_json(o private.hub_bed_operations) returns jsonb language sql stable strict set search_path='' as $$
  select jsonb_build_object('operationId',o.operation_id,'requestId',o.request_id,'rideId',o.ride_id,'kind',o.kind,
    'outcome',o.outcome,'requestVersion',o.request_version,'registrationGeneration',o.registration_generation);
$$;
create function private.hub_bed_uuid(value text) returns boolean language sql immutable set search_path='' as $$
  select coalesce(value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false);
$$;
create function private.hub_bed_keys(obj jsonb,keys text[]) returns boolean language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(obj)='object' and obj ?& keys and obj-keys='{}'::jsonb,false);
$$;
create function private.hub_bed_fingerprint(u text,r text,event text,baseline text,pillion boolean,sharing text,notes text)
returns text language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(string_agg(length(f)::text||':'||f,'' order by ord),'UTF8')),'hex')
    from unnest(array['hub-bed-waitlist/v1',u,r,event,coalesce(baseline,''),case when pillion then '1' else '0' end,
      private.trim_like_app(sharing),private.trim_like_app(notes),'1']) with ordinality fields(f,ord);
$$;

create function public.hub_bed_waitlist_state(p_ride uuid,p_request uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.hub_bed_actor(); ride public.rides; hub public.ride_hubs; q private.hub_bed_requests;
  context_allowed boolean; event uuid;
begin
  perform private.hub_bed_lock(p_ride,actor,actor,false);
  select * into ride from public.rides where id=p_ride;
  select * into hub from public.ride_hubs where ride_id=p_ride;
  context_allowed:=found and private.hub_bed_eligible(actor,hub.members_only);
  if private.hub_bed_expired(ride,hub.closes_on,clock_timestamp()) then perform private.hub_bed_close(p_ride,actor,'registrations_closed'); end if;
  select * into q from private.hub_bed_requests where owner_id=actor and ride_id=p_ride and (p_request is null or id=p_request)
    order by (state='waiting') desc,decided_at desc,id desc limit 1;
  if not context_allowed and (q.id is null or q.state='waiting') then perform private.hub_bed_fail('unavailable'); end if;
  if context_allowed then select generation into event from private.hub_bed_events where ride_id=p_ride; end if;
  return jsonb_build_object('rideId',p_ride,'eventGeneration',event,
    'registration',case when context_allowed then private.hub_bed_baseline(p_ride,actor) end,
    'capacity',case when context_allowed then jsonb_build_object('beds',hub.beds,'taken',private.hub_bed_taken(p_ride)) end,
    'request',case when q.id is null then jsonb_build_object('state','absent','id',p_request) else private.hub_bed_request_json(q) end);
end $$;

create function public.join_hub_bed_waitlist(p_ride uuid,p_intent jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.hub_bed_actor(); q private.hub_bed_requests; ride public.rides; hub public.ride_hubs;
  i alias for p_intent; k uuid; fp text; event uuid; baseline uuid; sharing text; notes text; party int; own_beds int; reason text;
begin
  if not private.hub_bed_keys(i,array['requestId','expectedEvent','expectedRegistration','pillion','shareWith','notes','consent'])
    or not private.hub_bed_uuid(i->>'requestId') or not private.hub_bed_uuid(i->>'expectedEvent')
    or (i->'expectedRegistration'<>'null'::jsonb and not private.hub_bed_uuid(i->>'expectedRegistration'))
    or jsonb_typeof(i->'pillion')<>'boolean' or i->'consent'<>'true'::jsonb
    or jsonb_typeof(i->'shareWith')<>'string' or jsonb_typeof(i->'notes')<>'string'
  then perform private.hub_bed_fail('invalid'); end if;
  sharing:=private.trim_like_app(i->>'shareWith'); notes:=private.trim_like_app(i->>'notes');
  if length(sharing)>80 or length(notes)>200 then perform private.hub_bed_fail('invalid'); end if;
  k:=(i->>'requestId')::uuid; party:=1+(i->>'pillion')::boolean::int;
  fp:=private.hub_bed_fingerprint(actor::text,p_ride::text,i->>'expectedEvent',i->>'expectedRegistration',party=2,sharing,notes);
  perform private.hub_bed_lock(p_ride,actor,actor,false);
  select * into q from private.hub_bed_requests where id=k and owner_id=actor and ride_id=p_ride for update;
  if (q.id is not null and q.fingerprint<>fp) or
     (q.id is null and exists(select 1 from private.hub_bed_requests where id=k)) then
    perform private.hub_bed_fail('conflict');
  end if;
  select * into ride from public.rides where id=p_ride;
  select * into hub from public.ride_hubs where ride_id=p_ride;
  if q.id is not null then
    if q.state='waiting' and private.hub_bed_expired(ride,hub.closes_on,clock_timestamp()) then
      q:=private.hub_bed_finish(q,'closed','registrations_closed');
    end if;
    return private.hub_bed_request_json(q);
  end if;
  if hub.ride_id is null or not private.hub_bed_eligible(actor,hub.members_only) or not private.hub_bed_open(ride)
     or private.hub_bed_expired(ride,hub.closes_on,clock_timestamp()) then perform private.hub_bed_fail('unavailable'); end if;
  select generation into event from private.hub_bed_events where ride_id=p_ride;
  baseline:=private.hub_bed_generation(p_ride,actor);
  if event is distinct from (i->>'expectedEvent')::uuid or baseline is distinct from (i->>'expectedRegistration')::uuid then
    perform private.hub_bed_fail('changed');
  end if;
  select coalesce(max(1+pillion::int),0) into own_beds from public.hub_registrations
    where ride_id=p_ride and member_id=actor and staying='group' and withdrawn_at is null;
  if exists(select 1 from private.hub_bed_requests where owner_id=actor and ride_id=p_ride and state='waiting') then reason:='already_waiting';
  elsif hub.beds is null or party<=own_beds or private.hub_bed_taken(p_ride,actor)+party<=hub.beds then reason:='use_booking'; end if;
  begin
    insert into private.hub_bed_requests(id,owner_id,ride_id,fingerprint,state,version,reason,decided_at,expected_event,
      expected_registration,pillion,share_with,notes)
    values(k,actor,p_ride,fp,case when reason is null then 'waiting' else 'not_joined' end,1,reason,
      case when reason is not null then clock_timestamp() end,case when reason is null then event end,
      case when reason is null then baseline end,case when reason is null then party=2 end,
      case when reason is null then sharing end,case when reason is null then notes end) returning * into q;
  exception when unique_violation then perform private.hub_bed_fail('conflict'); end;
  return private.hub_bed_request_json(q);
end $$;

create function public.hub_bed_waitlist_review(p_ride uuid,p_after jsonb default null,p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.hub_bed_actor(); ride public.rides; hub public.ride_hubs; seen timestamptz; cursor_id uuid;
  items jsonb; next_cursor jsonb; at_time timestamptz;
begin
  if p_limit is null or p_limit not between 1 and 50 then perform private.hub_bed_fail('invalid'); end if;
  if p_after is not null then
    if not private.hub_bed_keys(p_after,array['joinedAt','requestId']) or not private.hub_bed_uuid(p_after->>'requestId')
      or not coalesce((p_after->>'joinedAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?(Z|[+-][0-9]{2}:[0-5][0-9])$',false)
    then perform private.hub_bed_fail('invalid'); end if;
    begin seen:=(p_after->>'joinedAt')::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
      perform private.hub_bed_fail('invalid'); end;
    cursor_id:=(p_after->>'requestId')::uuid;
  end if;
  perform private.hub_bed_lock(p_ride,actor,null,true);
  at_time:=clock_timestamp(); perform private.hub_bed_manager(p_ride,at_time);
  select * into ride from public.rides where id=p_ride;
  select * into hub from public.ride_hubs where ride_id=p_ride;
  if not found then perform private.hub_bed_fail('unavailable'); end if;
  if private.hub_bed_expired(ride,hub.closes_on,at_time) then perform private.hub_bed_close(p_ride,null,'registrations_closed'); end if;
  with page as (
    select w, jsonb_build_object('request',private.hub_bed_request_json(w),
      'member',jsonb_build_object('id',m.id,'name',coalesce(nullif(m.road_name,''),m.full_name)),
      'registration',private.hub_bed_baseline(p_ride,m.id)) as item
    from private.hub_bed_requests w join public.members m on w.owner_id=m.id
    where w.ride_id=p_ride and w.state='waiting' and (seen is null or (w.joined_at,w.id)>(seen,cursor_id))
    order by w.joined_at,w.id limit p_limit+1
  ), numbered as (select *,row_number() over(order by (w).joined_at,(w).id) as n from page)
  select coalesce(jsonb_agg(item order by n) filter(where n<=p_limit),'[]'),
    case when count(*)>p_limit then (jsonb_agg(jsonb_build_object('joinedAt',(w).joined_at,'requestId',(w).id)) filter(where n=p_limit))->0 end
    into items,next_cursor from numbered;
  -- Expiry reconciliation can wait on a member's pending request after the manager check.
  if private.club_date(clock_timestamp())<>private.club_date() then perform private.hub_bed_fail('changed'); end if;
  return jsonb_build_object('rideId',p_ride,'items',items,'next',next_cursor,
    'capacity',jsonb_build_object('beds',hub.beds,'taken',private.hub_bed_taken(p_ride)));
end $$;

create function private.hub_bed_replay(actor uuid,r uuid,operation uuid,request uuid,kind_arg text,version_arg int)
returns jsonb language plpgsql stable set search_path='' as $$
declare o private.hub_bed_operations;
begin
  select * into o from private.hub_bed_operations where actor_id=actor and operation_id=operation;
  if not found then return null; end if;
  if kind_arg is not null and (o.ride_id,o.request_id,o.kind,o.expected_version) is distinct from (r,request,kind_arg,version_arg) then
    perform private.hub_bed_fail('conflict');
  end if;
  if o.ride_id=r then return private.hub_bed_operation_json(o); end if;
  return null;
end $$;

create function public.hub_bed_waitlist_operation(p_ride uuid,p_operation uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.hub_bed_actor();
begin
  if p_ride is null or p_operation is null then perform private.hub_bed_fail('invalid'); end if;
  return coalesce(private.hub_bed_replay(actor,p_ride,p_operation,null,null,null),jsonb_build_object('state','absent','operationId',p_operation));
end $$;

create function private.hub_bed_action(r uuid,a jsonb,command text) returns jsonb language plpgsql set search_path='' as $$
declare actor uuid:=private.hub_bed_actor(); target uuid; k uuid; operation uuid; v integer; replay jsonb; q private.hub_bed_requests;
  result text; g uuid; ride public.rides; hub public.ride_hubs; at_time timestamptz; manager boolean:=command='promote';
  o private.hub_bed_operations; event uuid; n numeric;
begin
  if r is null or not private.hub_bed_keys(a,array['requestId','operationId','expectedVersion'])
    or not private.hub_bed_uuid(a->>'requestId') or not private.hub_bed_uuid(a->>'operationId')
    or jsonb_typeof(a->'expectedVersion')<>'number' then perform private.hub_bed_fail('invalid'); end if;
  n:=(a->>'expectedVersion')::numeric;
  if n<>trunc(n) or n not between 1 and 2147483647 then perform private.hub_bed_fail('invalid'); end if;
  k:=(a->>'requestId')::uuid; operation:=(a->>'operationId')::uuid; v:=n::int;
  replay:=private.hub_bed_replay(actor,r,operation,k,command,v);
  if replay is not null then return replay; end if;
  select owner_id into target from private.hub_bed_requests where id=k and ride_id=r;
  if not manager and target is distinct from actor then perform private.hub_bed_fail('unavailable'); end if;
  perform private.hub_bed_lock(r,actor,target,manager);
  select * into q from private.hub_bed_requests where id=k and ride_id=r and owner_id=target for update;
  -- An exact concurrent first delivery might have committed while this call waited.
  replay:=private.hub_bed_replay(actor,r,operation,k,command,v);
  if replay is not null then return replay; end if;
  at_time:=clock_timestamp();
  if manager then perform private.hub_bed_manager(r,at_time); end if;
  if q.id is null then perform private.hub_bed_fail('unavailable'); end if;
  if q.state<>'waiting' or q.version<>v then perform private.hub_bed_fail('changed'); end if;
  select * into ride from public.rides where id=r;
  select * into hub from public.ride_hubs where ride_id=r;
  if not found or not private.hub_bed_eligible(target,hub.members_only) or not private.hub_bed_open(ride) then
    perform private.hub_bed_fail('unavailable'); end if;
  select generation into event from private.hub_bed_events where ride_id=r;
  if event is distinct from q.expected_event or private.hub_bed_generation(r,target) is distinct from q.expected_registration then
    perform private.hub_bed_fail('changed');
  end if;
  if private.hub_bed_expired(ride,hub.closes_on,at_time) then
    result:='closed'; perform private.hub_bed_finish(q,result,'registrations_closed');
  elsif not manager then
    result:='withdrawn'; perform private.hub_bed_finish(q,result,null);
  elsif hub.beds is not null and private.hub_bed_taken(r,target)+1+q.pillion::int>hub.beds then result:='capacity_unavailable';
  else
    result:='promoted';
    perform private.hub_bed_finish(q,result,null);
    perform private.hub_bed_write_registration(r,target,'group',q.pillion,q.share_with,q.notes);
    g:=private.hub_bed_generation(r,target);
    update private.hub_bed_requests set registration_generation=g where id=k;
    insert into private.push_outbox(member_id,dedupe_key,title,body,data)
    select target,'hub-bed-promotion:'||k,'Group beds booked',
      'Your waiting-list request was booked. Open the ride to check your registration.',jsonb_build_object('kind','ride','rideId',r)
    where coalesce((select ride_changes from public.notification_prefs where member_id=target),true)
    on conflict(member_id,dedupe_key) do nothing;
  end if;
  begin
    insert into private.hub_bed_operations(actor_id,operation_id,request_id,ride_id,kind,expected_version,outcome,request_version,registration_generation)
    values(actor,operation,k,r,command,v,result,case when result='capacity_unavailable' then v else v+1 end,g) returning * into o;
  exception when unique_violation then perform private.hub_bed_fail('conflict'); end;
  return private.hub_bed_operation_json(o);
end $$;
create function public.withdraw_hub_bed_waitlist(p_ride uuid,p_action jsonb) returns jsonb
language sql security definer set search_path='' as $$select private.hub_bed_action(p_ride,p_action,'withdraw')$$;
create function public.promote_hub_bed_waitlist(p_ride uuid,p_action jsonb) returns jsonb
language sql security definer set search_path='' as $$select private.hub_bed_action(p_ride,p_action,'promote')$$;

-- All exposed methods have authenticated-only execution. Private helpers and
-- ledger rows are inaccessible even to an authenticated caller with schema usage.
do $$
declare name regprocedure; t regclass;
begin
  foreach t in array array['private.hub_bed_events','private.hub_bed_registration_generations',
    'private.hub_bed_requests','private.hub_bed_operations']::regclass[] loop
    execute format('alter table %s enable row level security',t);
    execute format('revoke all on table %s from public, anon, authenticated',t);
  end loop;
  for name in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and starts_with(proname,'hub_bed_')
  loop execute format('revoke all on function %s from public, anon, authenticated',name); end loop;
  foreach name in array array['public.hub_bed_waitlist_state(uuid,uuid)','public.join_hub_bed_waitlist(uuid,jsonb)',
    'public.withdraw_hub_bed_waitlist(uuid,jsonb)','public.hub_bed_waitlist_review(uuid,jsonb,integer)',
    'public.promote_hub_bed_waitlist(uuid,jsonb)','public.hub_bed_waitlist_operation(uuid,uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon',name);
    execute format('grant execute on function %s to authenticated',name);
  end loop;
end $$;
end $hub_bed_install$;
