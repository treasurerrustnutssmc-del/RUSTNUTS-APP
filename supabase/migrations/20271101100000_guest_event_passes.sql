-- Private event capabilities. Raw bearer secrets never reach Postgres, URLs or stored JSON.
create table private.guest_event_passes (
  request_id uuid primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  signup_id uuid unique references public.website_signups(id) on delete set null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  reference uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (isfinite(expires_at)),
  revoked_at timestamptz
);
create index guest_event_passes_ride on private.guest_event_passes(ride_id);
create table private.guest_meetup_publications (
  id uuid primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  offer_id uuid not null references private.ride_in_offers(id) on delete cascade,
  host_id uuid not null references public.members(id) on delete cascade,
  host_name text not null check (char_length(host_name) between 1 and 80),
  place text not null check (char_length(place) between 1 and 160),
  departs_at timestamptz not null check (isfinite(departs_at)),
  contact_text text not null check (char_length(contact_text)<=200),
  host_consented_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.members(id) on delete set null,
  withdrawn_at timestamptz
);
create index guest_meetup_publications_ride on private.guest_meetup_publications(ride_id,offer_id);
create index guest_meetup_publications_host on private.guest_meetup_publications(host_id);
create index guest_meetup_publications_offer on private.guest_meetup_publications(offer_id);
create index guest_meetup_publications_approver on private.guest_meetup_publications(approved_by);
create table private.guest_meetup_rsvps (
  pass_request_id uuid primary key references private.guest_event_passes(request_id) on delete cascade,
  publication_id uuid not null references private.guest_meetup_publications(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  people integer not null check (people between 1 and 12),
  updated_at timestamptz not null default now()
);
create index guest_meetup_rsvps_publication on private.guest_meetup_rsvps(publication_id);
alter table private.guest_event_passes enable row level security;
alter table private.guest_meetup_publications enable row level security;
alter table private.guest_meetup_rsvps enable row level security;
revoke all on private.guest_event_passes,private.guest_meetup_publications,private.guest_meetup_rsvps from public,anon,authenticated,service_role;

-- Fixed work for each valid SHA-256 digest. Never return a digest or a mismatch position.
create function private.guest_digest_equal(a text,b text) returns boolean
language plpgsql immutable set search_path='' as $$
declare difference integer:=0; i integer;
begin
  if a is null or b is null or length(a)<>64 or length(b)<>64 then return false; end if;
  for i in 1..64 loop difference:=difference | (ascii(substr(a,i,1)) # ascii(substr(b,i,1))); end loop;
  return difference=0;
end $$;

create function private.guest_pass_receipt(p private.guest_event_passes) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('reference',p.reference,'rideId',p.ride_id,'expiresAt',p.expires_at);
$$;

create function public.book_guest_event_pass(p_ride uuid,p_request uuid,p_token_hash text,p_signup jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.rides%rowtype; previous private.guest_event_passes%rowtype;
  clean jsonb; fingerprint text; token_matches boolean; payload_matches boolean; signup uuid; expiry timestamptz;
begin
  if p_request is null or p_ride is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_signup) is distinct from 'object' or octet_length(p_signup::text)>4096 then
    raise exception 'Check the booking details and try again.';
  end if;
  if jsonb_typeof(p_signup->'name') is distinct from 'string' or jsonb_typeof(p_signup->'email') is distinct from 'string'
    or jsonb_typeof(p_signup->'phone') is distinct from 'string' or jsonb_typeof(p_signup->'riding') is distinct from 'boolean'
    or jsonb_typeof(p_signup->'pillion') is distinct from 'boolean' or jsonb_typeof(p_signup->'guests') is distinct from 'number'
    or (p_signup->>'guests') !~ '^([0-9]|10)$' or jsonb_typeof(p_signup->'guestNames') is distinct from 'string'
    or jsonb_typeof(p_signup->'notes') is distinct from 'string'
    or coalesce(jsonb_typeof(p_signup->'job'),'null') not in ('string','null') then
    raise exception 'Check the booking details and try again.';
  end if;
  clean:=jsonb_build_object('name',private.trim_like_app(p_signup->>'name'),'email',lower(private.trim_like_app(p_signup->>'email')),
    'phone',private.trim_like_app(p_signup->>'phone'),'riding',(p_signup->>'riding')::boolean,
    'pillion',(p_signup->>'pillion')::boolean,'guests',(p_signup->>'guests')::integer,
    'guestNames',private.trim_like_app(p_signup->>'guestNames'),'job',nullif(private.trim_like_app(p_signup->>'job'),''),
    'notes',private.trim_like_app(p_signup->>'notes'));
  fingerprint:=encode(sha256(convert_to(clean::text,'UTF8')),'hex');
  select * into r from public.rides where id=p_ride for no key update;
  if not found then raise exception 'This ride isn’t taking sign-ups from the website.'; end if;
  select * into previous from private.guest_event_passes where request_id=p_request;
  if found then
    token_matches:=private.guest_digest_equal(previous.token_hash,p_token_hash);
    payload_matches:=private.guest_digest_equal(previous.payload_hash,fingerprint);
    if previous.ride_id<>p_ride or not token_matches or not payload_matches then raise exception 'That booking request cannot be reused.'; end if;
    if previous.revoked_at is not null or previous.expires_at<=clock_timestamp() then raise exception 'This event pass is unavailable.'; end if;
    return private.guest_pass_receipt(previous);
  end if;
  -- Calendar all-day ends are exclusive. A missing end uses the end of the first Melbourne day.
  expiry:=coalesce(r.ends_at,private.ride_day_end(r.starts_at))+interval '7 days';
  if expiry is null or not isfinite(expiry) or expiry<=clock_timestamp() then raise exception 'This event pass is unavailable.'; end if;
  signup:=public.guest_charity_signup(p_ride,clean->>'name',clean->>'email',clean->>'phone',
    (clean->>'riding')::boolean,(clean->>'pillion')::boolean,(clean->>'guests')::integer,
    clean->>'guestNames',clean->>'job',clean->>'notes');
  insert into private.guest_event_passes(request_id,ride_id,signup_id,token_hash,payload_hash,expires_at)
    values(p_request,p_ride,signup,p_token_hash,fingerprint,expiry) returning * into previous;
  return private.guest_pass_receipt(previous);
exception when unique_violation then
  -- This exception block rolls back BOTH the reservation and pass on cross-event collisions.
  raise exception 'That booking request cannot be reused.';
end $$;

create function private.guest_meetup_current(p private.guest_meetup_publications) returns boolean
language sql volatile set search_path='' as $$
 select p.withdrawn_at is null and exists(
   select 1 from private.ride_in_offers o join public.members m on m.id=o.host_id join public.rides r on r.id=o.ride_id
   where o.id=p.offer_id and o.ride_id=p.ride_id and o.host_id=p.host_id and o.cancelled_at is null
     and m.approval='approved' and m.status<>'family'
     and o.place=p.place and o.departs_at=p.departs_at and o.departs_at>clock_timestamp()
     and o.departs_at<private.ride_answers_close(r)
 ) and exists(select 1 from jsonb_array_elements(public.guest_charity_events(p.ride_id)) e where e->>'status'='on');
$$;
create function private.guest_meetup_open(p private.guest_meetup_publications) returns boolean
language sql volatile set search_path='' as $$
 select p.approved_at is not null and p.approved_by is not null and private.guest_meetup_current(p);
$$;
create function private.guest_meetup_json(p private.guest_meetup_publications) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'hostName',p.host_name,'place',p.place,'departsAt',p.departs_at,'contactText',p.contact_text);
$$;
create function private.guest_pass_find(p_ride uuid,p_token_hash text) returns private.guest_event_passes
language sql volatile set search_path='' as $$
 select p from private.guest_event_passes p where p.ride_id=p_ride and p.token_hash=p_token_hash
   and p.revoked_at is null and p.expires_at>clock_timestamp();
$$;

create function public.guest_event_pass_state(p_ride uuid,p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare p private.guest_event_passes%rowtype; s public.website_signups%rowtype; event jsonb; meetups jsonb; own jsonb;
begin
  p:=private.guest_pass_find(p_ride,p_token_hash);
  if p.request_id is null then return null; end if;
  select * into s from public.website_signups where id=p.signup_id;
  event:=public.guest_charity_events(p_ride)->0;
  select coalesce(jsonb_agg(private.guest_meetup_json(m) order by m.departs_at,m.id),'[]') into meetups
    from private.guest_meetup_publications m where m.ride_id=p_ride and s.id is not null and private.guest_meetup_open(m);
  select jsonb_build_object('id',m.id,'status',case when s.id is not null and private.guest_meetup_open(m) then 'joined' else 'unavailable' end,
    'displayName',g.display_name,'people',g.people) into own
    from private.guest_meetup_rsvps g join private.guest_meetup_publications m on m.id=g.publication_id where g.pass_request_id=p.request_id;
  return private.guest_pass_receipt(p)||jsonb_build_object('booking',jsonb_build_object(
    'status',case when s.id is null then 'removed' else 'reserved' end,'riding',coalesce(s.riding,false),'pillion',coalesce(s.pillion,false),
    'guests',coalesce(s.guests,0),'partySize',case when s.id is null then 0 else 1+s.pillion::int+s.guests end,'job',s.job),
    'eventStatus',coalesce(event->>'status','unavailable'),'event',case when event->>'status' in ('cancelled','postponed') then null else event end,
    'meetups',meetups,'meetup',own);
end $$;

create function public.propose_guest_meetup(p_ride uuid,p_offer uuid,p_request uuid,p_host_name text,p_place text,p_departs_at timestamptz,p_contact_text text) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.rides%rowtype; o private.ride_in_offers%rowtype; previous private.guest_meetup_publications%rowtype;
begin
  r:=private.lock_ride_in_ride(p_ride);
  select * into o from private.ride_in_offers where id=p_offer and ride_id=p_ride;
  if o.id is null or o.host_id<>auth.uid() then raise exception 'Only the current host can offer this meet-up to guests.'; end if;
  p_host_name:=private.trim_like_app(p_host_name); p_place:=private.trim_like_app(p_place); p_contact_text:=coalesce(private.trim_like_app(p_contact_text),'');
  if p_request is null or p_host_name is null or char_length(p_host_name) not between 1 and 80 or char_length(p_contact_text)>200 then
    raise exception 'Enter a host name of 1 to 80 characters and contact guidance up to 200 characters.';
  end if;
  if o.cancelled_at is not null or p_place is distinct from o.place or p_departs_at is distinct from o.departs_at
    or not exists(select 1 from jsonb_array_elements(public.guest_charity_events(p_ride)) e where e->>'status'='on') then
    raise exception 'That guest meet-up is unavailable.';
  end if;
  perform private.check_ride_in_departure(r,p_departs_at);
  select * into previous from private.guest_meetup_publications where id=p_request;
  if found then
    if previous.ride_id=p_ride and previous.offer_id=p_offer and previous.host_id=auth.uid() and previous.host_name=p_host_name
      and previous.place=p_place and previous.departs_at=p_departs_at and previous.contact_text=p_contact_text then return previous.id; end if;
    raise exception 'That meet-up request cannot be reused.';
  end if;
  update private.guest_meetup_publications set withdrawn_at=now() where offer_id=p_offer and withdrawn_at is null;
  insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text)
    values(p_request,p_ride,p_offer,auth.uid(),p_host_name,p_place,p_departs_at,p_contact_text);
  return p_request;
exception when unique_violation then raise exception 'That meet-up request cannot be reused.';
end $$;

create function public.approve_guest_meetup(p_ride uuid,p_publication uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype;
begin
  perform private.lock_ride_in_ride(p_ride);
  if not private.runs_charity(p_ride) then raise exception 'Only the charity organisers can approve guest meet-ups.'; end if;
  select * into p from private.guest_meetup_publications where id=p_publication and ride_id=p_ride;
  if p.id is null or not private.guest_meetup_current(p) then raise exception 'That guest meet-up is unavailable.'; end if;
  update private.guest_meetup_publications set approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,auth.uid()) where id=p.id;
end $$;
create function public.withdraw_guest_meetup(p_ride uuid,p_publication uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype;
begin
  perform private.lock_ride_in_ride(p_ride);
  select * into p from private.guest_meetup_publications where id=p_publication and ride_id=p_ride;
  if p.id is null or (p.host_id<>auth.uid() and not private.runs_charity(p_ride)) then raise exception 'Only the host or charity organisers can withdraw this meet-up.'; end if;
  update private.guest_meetup_publications set withdrawn_at=coalesce(withdrawn_at,now()) where id=p.id;
end $$;
create function public.guest_meetup_review(p_ride uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  return coalesce((select jsonb_agg(private.guest_meetup_json(p)||jsonb_build_object('offerId',p.offer_id,'hostId',p.host_id,
    'status',case when not private.guest_meetup_current(p) then 'unavailable' when p.approved_at is null then 'pending' else 'approved' end)
    order by p.host_consented_at desc,p.id) from private.guest_meetup_publications p
    where p.ride_id=p_ride and (p.host_id=auth.uid() or private.runs_charity(p_ride))),'[]');
end $$;
create function public.guest_meetup_attendees(p_ride uuid,p_publication uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p private.guest_meetup_publications%rowtype;
begin
  select * into p from private.guest_meetup_publications where id=p_publication and ride_id=p_ride;
  if not private.is_approved_member() or p.id is null or not (private.runs_charity(p_ride) or (p.host_id=auth.uid() and exists(
    select 1 from private.ride_in_offers where id=p.offer_id and host_id=auth.uid()))) then
    raise exception 'Only the host or charity organisers can see these guests.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('displayName',g.display_name,'people',g.people) order by g.updated_at,g.pass_request_id)
    from private.guest_meetup_rsvps g join private.guest_event_passes ep on ep.request_id=g.pass_request_id
    where g.publication_id=p.id and ep.revoked_at is null and ep.signup_id is not null and ep.expires_at>clock_timestamp()),'[]');
end $$;

create function public.set_guest_meetup_joined(p_ride uuid,p_token_hash text,p_publication uuid,p_joined boolean,p_display_name text,p_people integer) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_event_passes%rowtype; m private.guest_meetup_publications%rowtype; party integer;
begin
  perform 1 from public.rides where id=p_ride for no key update;
  p:=private.guest_pass_find(p_ride,p_token_hash);
  if p.request_id is null then raise exception 'This event pass is unavailable.'; end if;
  if p_joined is null then raise exception 'Choose whether to meet the group.'; end if;
  if not p_joined then
    delete from private.guest_meetup_rsvps where pass_request_id=p.request_id and publication_id=p_publication; return;
  end if;
  select * into m from private.guest_meetup_publications where id=p_publication and ride_id=p_ride;
  if m.id is null or not private.guest_meetup_open(m) or p.signup_id is null then raise exception 'That guest meet-up is unavailable.'; end if;
  select 1+s.pillion::int+s.guests into party from public.website_signups s where id=p.signup_id;
  if p_people is null or p_people<1 or p_people>party then raise exception 'Choose a party size within this booking.'; end if;
  p_display_name:=private.trim_like_app(p_display_name);
  if p_display_name is null or char_length(p_display_name) not between 1 and 80 then raise exception 'Enter a name of 1 to 80 characters for the host.'; end if;
  insert into private.guest_meetup_rsvps(pass_request_id,publication_id,display_name,people) values(p.request_id,m.id,p_display_name,p_people)
    on conflict(pass_request_id) do update set publication_id=excluded.publication_id,display_name=excluded.display_name,people=excluded.people,updated_at=now();
end $$;
create function public.revoke_guest_event_pass(p_ride uuid,p_reference uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.lock_ride_in_ride(p_ride);
  if not private.runs_charity(p_ride) then raise exception 'Only the charity organisers can revoke event passes.'; end if;
  update private.guest_event_passes set revoked_at=coalesce(revoked_at,now()) where ride_id=p_ride and reference=p_reference;
end $$;

revoke all on function private.guest_digest_equal(text,text),private.guest_pass_receipt(private.guest_event_passes),
  private.guest_meetup_current(private.guest_meetup_publications),private.guest_meetup_open(private.guest_meetup_publications),
  private.guest_meetup_json(private.guest_meetup_publications),private.guest_pass_find(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.book_guest_event_pass(uuid,uuid,text,jsonb),public.guest_event_pass_state(uuid,text),
  public.set_guest_meetup_joined(uuid,text,uuid,boolean,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.book_guest_event_pass(uuid,uuid,text,jsonb),public.guest_event_pass_state(uuid,text),
  public.set_guest_meetup_joined(uuid,text,uuid,boolean,text,integer) to service_role;
revoke all on function public.propose_guest_meetup(uuid,uuid,uuid,text,text,timestamptz,text),public.approve_guest_meetup(uuid,uuid),
  public.withdraw_guest_meetup(uuid,uuid),public.guest_meetup_review(uuid),public.guest_meetup_attendees(uuid,uuid),public.revoke_guest_event_pass(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.propose_guest_meetup(uuid,uuid,uuid,text,text,timestamptz,text),public.approve_guest_meetup(uuid,uuid),
  public.withdraw_guest_meetup(uuid,uuid),public.guest_meetup_review(uuid),public.guest_meetup_attendees(uuid,uuid),public.revoke_guest_event_pass(uuid,uuid) to authenticated;
