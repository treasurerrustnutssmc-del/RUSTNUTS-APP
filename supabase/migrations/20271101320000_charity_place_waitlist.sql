-- A wait is private consent for a future, whole-party booking. Only canonical
-- signup rows consume places. Install the backfill and source hooks together.
begin;
lock table auth.users,public.members,public.rides,public.charity_rides,public.ride_calls,
  public.charity_signups,public.website_signups,private.guest_event_passes in share row exclusive mode;

alter table private.guest_event_passes
  add column origin text not null default 'book' check (origin in ('book','wait')),
  add column ever_booked boolean not null default true,
  add check (ever_booked or (origin='wait' and signup_id is null));

create table private.charity_wait_events (
  ride_id uuid primary key references public.charity_rides on delete cascade,
  common_nonce uuid not null default gen_random_uuid(),
  public_nonce uuid not null default gen_random_uuid()
);
create table private.charity_wait_members (
  member_id uuid primary key references public.members on delete cascade,
  nonce uuid not null default gen_random_uuid()
);
create table private.charity_wait_slots (
  ride_id uuid references private.charity_wait_events on delete cascade,
  member_id uuid references private.charity_wait_members on delete cascade,
  nonce uuid not null default gen_random_uuid(), primary key (ride_id,member_id)
);
create index charity_wait_slots_owner on private.charity_wait_slots(member_id);
create table private.charity_wait_passes (
  sweep_key bigint generated always as identity unique,
  pass_id uuid primary key references private.guest_event_passes on delete cascade,
  nonce uuid not null default gen_random_uuid()
);
insert into private.charity_wait_events(ride_id) select ride_id from public.charity_rides;
insert into private.charity_wait_members(member_id)
  select m.id from public.members m join auth.users a on a.id=m.id where m.account_deleted_on is null;
insert into private.charity_wait_slots(ride_id,member_id)
  select s.ride_id,s.member_id from public.charity_signups s join private.charity_wait_events e using(ride_id)
  join private.charity_wait_members m using(member_id);
insert into private.charity_wait_passes(pass_id) select request_id from private.guest_event_passes;

create table private.charity_wait_requests (
  sweep_key bigint generated always as identity unique,
  id uuid primary key, ride_id uuid not null references public.rides on delete cascade,
  member_id uuid references private.charity_wait_members on delete cascade,
  pass_id uuid references private.guest_event_passes on delete cascade,
  mode text not null check(mode in ('new','helper')),
  guest_reference uuid, guest_expires_at timestamptz,
  check ((pass_id is null and guest_reference is null and guest_expires_at is null) or
    (pass_id is not null and guest_reference is not null and guest_expires_at is not null)),
  fingerprint text not null, joined_at timestamptz not null, horizon timestamptz not null,
  cutoff timestamptz not null, state text not null default 'waiting'
    check(state in ('waiting','promoted','withdrawn','closed')),
  decided_at timestamptz, reason text, proposal jsonb, places integer, job text, email text,
  check(num_nonnulls(member_id,pass_id)=1),
  check((state='waiting')=(proposal is not null)),
  check((state='waiting')=(places is not null)),
  check((state='waiting')=(decided_at is null)),
  check((state='closed')=(reason is not null)),
  check(state='waiting' or (job is null and email is null))
);
create unique index charity_wait_one_member on private.charity_wait_requests(ride_id,member_id) where state='waiting';
create unique index charity_wait_one_pass on private.charity_wait_requests(pass_id) where state='waiting';
create unique index charity_wait_one_email on private.charity_wait_requests(ride_id,email) where state='waiting';
create index charity_wait_queue_order on private.charity_wait_requests(ride_id,joined_at,id) where state='waiting';
create index charity_wait_member_history on private.charity_wait_requests(member_id,ride_id,joined_at desc,id desc);
create index charity_wait_pass_history on private.charity_wait_requests(pass_id,joined_at desc,id desc);
create index charity_wait_horizon on private.charity_wait_requests(horizon,id);
create index charity_wait_cutoff on private.charity_wait_requests(cutoff,id) where state='waiting';
create table private.charity_wait_operations (
  id uuid primary key, request_id uuid not null references private.charity_wait_requests on delete cascade,
  actor uuid references private.charity_wait_members on delete cascade,
  pass_id uuid references private.guest_event_passes on delete cascade,
  guest_proof text, check ((pass_id is null)=(guest_proof is null)),
  kind text not null check(kind in ('promote','withdraw')), version integer not null,
  outcome text not null check(outcome in ('promoted','withdrawn','full','changed')),
  decided_at timestamptz not null, check(num_nonnulls(actor,pass_id)=1)
);
create index charity_wait_operations_request on private.charity_wait_operations(request_id);
create index charity_wait_operations_actor on private.charity_wait_operations(actor);
create index charity_wait_operations_pass on private.charity_wait_operations(pass_id);
create table private.charity_wait_intakes (
  id bigint generated always as identity primary key, email_digest text not null,
  admitted_at timestamptz not null, origin text not null check(origin in ('new','helper'))
);
create index charity_wait_intakes_age on private.charity_wait_intakes(admitted_at);
create index charity_wait_intakes_address on private.charity_wait_intakes(email_digest,admitted_at);
create table private.charity_wait_promoted_signups (
  signup_id uuid primary key references public.website_signups on delete cascade
);
-- Monotonic scan positions carry no actor, request, address or capability.
-- A fixed upper bound per pass through the backlog lets skipped rows be
-- revisited even while new rows continue to arrive.
create table private.charity_wait_sweep_progress (
  singleton boolean primary key default true check(singleton),
  request_after bigint not null default 0, request_through bigint,
  pass_after bigint not null default 0, pass_through bigint
);
insert into private.charity_wait_sweep_progress default values;
do $$ declare t regclass; begin
 for t in select c.oid::regclass from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='private' and c.relkind='r' and starts_with(c.relname,'charity_wait_') loop
   execute format('alter table %s enable row level security',t);
   execute format('revoke all on %s from public,anon,authenticated,service_role',t);
 end loop;
end $$;

create function private.charity_wait_fail(kind text) returns void language plpgsql set search_path='' as $$
begin
 raise exception '%',case kind when 'changed' then 'Your request has changed. Refresh to check it.'
  when 'fits' then 'A place is available. Check the booking form.' when 'pass' then 'This event pass is unavailable.'
  else 'This waiting-list request is unavailable.' end;
end $$;
create function private.charity_wait_digest(v text) returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(v,'UTF8')),'hex');
$$;
create function private.charity_wait_eligible(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.members m join auth.users a on a.id=m.id where m.id=u
   and m.account_deleted_on is null and m.approval='approved' and m.status<>'family');
$$;
create function private.charity_wait_cutoff(r public.rides,c public.charity_rides)
returns timestamptz language sql stable set search_path='' as $$
 select least(private.ride_answers_close(r),((c.closes_on+1)::timestamp at time zone 'Australia/Melbourne'));
$$;
create function private.charity_wait_places(r uuid,except_member uuid default null) returns integer language sql stable set search_path='' as $$
 select coalesce((select sum(s.riding::int+s.pillion::int+s.guests) from public.charity_signups s where s.ride_id=r
  and s.withdrawn_at is null and s.member_id is distinct from except_member),0)::integer+private.website_on_bikes(r);
$$;
create function private.charity_wait_party(riding boolean,pillion boolean,guests integer,job text)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('riding',riding,'pillion',pillion,'guests',guests,'job',job);
$$;
create function private.charity_wait_json(q private.charity_wait_requests) returns jsonb language sql stable strict set search_path='' as $$
 select jsonb_build_object('id',q.id,'mode',q.mode,'joinedAt',q.joined_at,'state',q.state,
   'version',case q.state when 'waiting' then 1 else 2 end,'places',q.places,'job',q.job,'reason',q.reason);
$$;

-- Source writers already own their ancestor. Invalidation only touches private
-- descendants. A deleted canonical signup updates an existing marker, never
-- inserts one while erasure is cascading.
create function private.charity_wait_finish(q private.charity_wait_requests,final_state text,why text)
returns void language plpgsql set search_path='' as $$
begin
 if q.member_id is not null then
  update private.charity_wait_slots set nonce=gen_random_uuid() where ride_id=q.ride_id and member_id=q.member_id;
 elsif q.mode='helper' then
  update private.charity_wait_passes set nonce=gen_random_uuid() where pass_id=q.pass_id;
 end if;
 update private.charity_wait_requests set state=final_state,reason=why,decided_at=clock_timestamp(),
   proposal=null,email=null,places=null,job=null where id=q.id and state='waiting';
end $$;
create function private.charity_wait_close(r uuid,u uuid,p uuid,why text,guest_only boolean default false,retained_jobs text[] default null)
returns void language plpgsql set search_path='' as $$
declare q private.charity_wait_requests;
begin
 for q in select * from private.charity_wait_requests where state='waiting' and (r is null or ride_id=r)
   and (u is null or member_id=u) and (p is null or pass_id=p) and (not guest_only or pass_id is not null)
   and (retained_jobs is null or (job is not null and job<>all(retained_jobs))) order by ride_id,member_id,pass_id,id loop
  perform private.charity_wait_finish(q,'closed',why);
 end loop;
end $$;
create function private.charity_wait_member_source() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or new.account_deleted_on is not null then
  delete from private.charity_wait_members where member_id=old.id;
 elsif tg_op='INSERT' or old.account_deleted_on is not null then
  insert into private.charity_wait_members(member_id) select new.id where exists(select 1 from auth.users where id=new.id)
    on conflict do nothing;
 elsif ((old.approval='approved' and old.status<>'family') is distinct from (new.approval='approved' and new.status<>'family')) then
  update private.charity_wait_members set nonce=gen_random_uuid() where member_id=new.id;
  perform private.charity_wait_close(null,new.id,null,'ineligible');
 end if;
 return null;
end $$;
create trigger charity_wait_member_source after insert or update or delete on public.members for each row execute function private.charity_wait_member_source();
create function private.charity_wait_auth_source() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then delete from private.charity_wait_members where member_id=old.id;
 else insert into private.charity_wait_members(member_id) select id from public.members
   where id=new.id and account_deleted_on is null on conflict do nothing; end if;
 return null;
end $$;
create trigger zz_charity_wait_auth_source after insert or delete on auth.users for each row execute function private.charity_wait_auth_source();

create function private.charity_wait_slot_source() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or (tg_op='UPDATE' and (old.ride_id,old.member_id) is distinct from (new.ride_id,new.member_id)) then
  update private.charity_wait_slots set nonce=gen_random_uuid() where ride_id=old.ride_id and member_id=old.member_id;
  perform private.charity_wait_close(old.ride_id,old.member_id,null,'signup_changed');
 end if;
 if tg_op<>'DELETE' then
  update private.charity_wait_slots set nonce=gen_random_uuid() where ride_id=new.ride_id and member_id=new.member_id;
  if not found then
   insert into private.charity_wait_slots(ride_id,member_id)
   select e.ride_id,m.member_id from private.charity_wait_events e cross join private.charity_wait_members m
    where e.ride_id=new.ride_id and m.member_id=new.member_id on conflict(ride_id,member_id) do update set nonce=gen_random_uuid();
  end if;
  perform private.charity_wait_close(new.ride_id,new.member_id,null,'signup_changed');
 end if;
 return null;
end $$;
create trigger charity_wait_member_signup after insert or update or delete on public.charity_signups for each row execute function private.charity_wait_slot_source();
create function private.charity_wait_pass_source() returns trigger language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
 if tg_table_name='website_signups' then
  for p in select request_id from private.guest_event_passes where signup_id=old.id order by request_id loop
   update private.charity_wait_passes set nonce=gen_random_uuid() where pass_id=p;
   perform private.charity_wait_close(null,null,p,'signup_changed');
  end loop;
 elsif tg_op='INSERT' then
  insert into private.charity_wait_passes(pass_id) values(new.request_id);
 elsif (old.ride_id,old.signup_id,old.token_hash,old.revoked_at,old.expires_at)
    is distinct from (new.ride_id,new.signup_id,new.token_hash,new.revoked_at,new.expires_at) then
  update private.charity_wait_passes set nonce=gen_random_uuid() where pass_id=new.request_id;
  perform private.charity_wait_close(null,null,new.request_id,case when old.signup_id is distinct from new.signup_id then 'signup_changed' else 'pass_unavailable' end);
 end if;
 return null;
end $$;
create trigger charity_wait_pass_source after insert or update on private.guest_event_passes for each row execute function private.charity_wait_pass_source();
create trigger charity_wait_website_source after update or delete on public.website_signups for each row execute function private.charity_wait_pass_source();

create function private.charity_wait_event_source() returns trigger language plpgsql security definer set search_path='' as $$
declare r uuid; common_change boolean:=false; public_change boolean:=false; why text; row_ride public.rides; q private.charity_wait_requests;
begin
 if tg_table_name='ride_calls' then
  r:=coalesce(new.ride_id,old.ride_id);
  common_change:=coalesce(old.state,'on')<>coalesce(new.state,'on');
  if common_change then why:='event_changed'; end if;
 elsif tg_table_name='rides' then
  r:=new.id;
  common_change:=(old.starts_at,old.ends_at,old.all_day,old.location,old.cancelled_at is null) is distinct from
    (new.starts_at,new.ends_at,new.all_day,new.location,new.cancelled_at is null);
  public_change:=(old.website or old.source='feed') is distinct from (new.website or new.source='feed');
  if common_change then why:='event_changed'; end if;
 else
  r:=coalesce(new.ride_id,old.ride_id);
  if tg_op='INSERT' then
   insert into private.charity_wait_events(ride_id) values(r); return null;
  elsif tg_op='DELETE' then
   perform private.charity_wait_close(r,null,null,'closed'); return null;
  end if;
  common_change:=(old.cause,old.closes_on,old.jobs) is distinct from (new.cause,new.closes_on,new.jobs);
  public_change:=old.website<>new.website;
  if old.cause<>new.cause then why:='event_changed'; end if;
 end if;
 if common_change or public_change then
  update private.charity_wait_events set common_nonce=case when common_change then gen_random_uuid() else common_nonce end,
   public_nonce=case when public_change then gen_random_uuid() else public_nonce end where ride_id=r;
 end if;
 if why is not null then perform private.charity_wait_close(r,null,null,why); end if;
 if public_change then perform private.charity_wait_close(r,null,null,'unpublished',true); end if;
 if tg_table_name='charity_rides' and tg_op='UPDATE' then
  if old.jobs is distinct from new.jobs then perform private.charity_wait_close(r,null,null,'job_changed',false,new.jobs); end if;
  if old.closes_on is distinct from new.closes_on then
   select * into row_ride from public.rides where id=r;
   for q in select * from private.charity_wait_requests where ride_id=r and state='waiting' order by member_id,pass_id,id loop
    if least(q.cutoff,private.charity_wait_cutoff(row_ride,new))<=clock_timestamp() then
     perform private.charity_wait_finish(q,'closed','closed');
    else update private.charity_wait_requests set cutoff=private.charity_wait_cutoff(row_ride,new) where id=q.id; end if;
   end loop;
  end if;
 end if;
 return null;
end $$;
create trigger charity_wait_settings_source after insert or update or delete on public.charity_rides for each row execute function private.charity_wait_event_source();
create trigger charity_wait_ride_source after update on public.rides for each row execute function private.charity_wait_event_source();
create trigger charity_wait_call_source after insert or update or delete on public.ride_calls for each row execute function private.charity_wait_event_source();

-- Field and capacity validation is shared by ordinary registration and by
-- target-bound promotion. Only the public wrapper derives a member from auth.uid().
create function private.charity_wait_address(value text) returns text language sql immutable set search_path='' as $$
 select lower(trim(coalesce(value,'')));
$$;
create function private.charity_wait_normalize(c public.charity_rides,input jsonb,guest boolean)
returns jsonb language plpgsql set search_path='' as $$
declare v jsonb; job text:=nullif(private.trim_like_app(input->>'job'),'');
 name text:=private.trim_like_app(input->>'name'); email text:=private.charity_wait_address(input->>'email');
 phone text:=nullif(private.trim_like_app(input->>'phone'),'');
 names text:=nullif(private.trim_like_app(input->>'guestNames'),''); notes text:=nullif(private.trim_like_app(input->>'notes'),'');
 riding boolean:=coalesce((input->>'riding')::boolean,false); pillion boolean:=coalesce((input->>'pillion')::boolean,false);
 guests integer:=coalesce((input->>'guests')::int,0);
begin
 if guest then
  if coalesce(name,'')='' then raise exception 'Tell us your name.'; end if;
  if char_length(name)>80 then raise exception 'Keep your name to 80 characters.'; end if;
  if char_length(email)>200 or email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then raise exception 'That email address does not look right.'; end if;
  if char_length(phone)>30 then raise exception 'Keep the phone number to 30 characters.'; end if;
 end if;
 if not riding and job is null then raise exception 'Say you’re riding, or pick a job to help with.'; end if;
 if not riding and pillion then raise exception 'A pillion needs a rider: say you’re riding too.'; end if;
 if guests not between 0 and 10 then raise exception 'Guests: 0 to 10.'; end if;
 if job is not null and job<>all(c.jobs) then raise exception 'That job isn’t on the list.'; end if;
 if char_length(names)>200 or char_length(notes)>200 then raise exception 'Keep it short: 200 characters for guests’ names, 200 for notes.'; end if;
 v:=private.charity_wait_party(riding,pillion,guests,job)||jsonb_build_object('guestNames',names,'notes',notes);
 if guest then v:=v||jsonb_build_object('name',name,'email',email,'phone',phone); end if;
 return v;
end $$;
create function private.charity_wait_headcount(v jsonb) returns integer language sql immutable strict set search_path='' as $$
 select (v->>'riding')::boolean::int+(v->>'pillion')::boolean::int+(v->>'guests')::int;
$$;
create function private.charity_wait_signup(r uuid,u uuid,existing_guest uuid,v jsonb,upgrade boolean)
returns uuid language plpgsql set search_path='' as $$
declare web_id uuid; v_riding boolean:=(v->>'riding')::boolean; v_pillion boolean:=(v->>'pillion')::boolean;
 v_guests integer:=(v->>'guests')::integer; cap integer;
begin
 select places into cap from public.charity_rides where ride_id=r;
 if private.charity_wait_headcount(v)>0 and private.charity_wait_places(r,u)+private.charity_wait_headcount(v)>cap then
  raise exception 'The ride’s full.';
 end if;
 if u is not null then
  if upgrade then
   update public.charity_signups s set riding=v_riding,pillion=v_pillion,
    guests=v_guests where s.ride_id=r and s.member_id=u and s.withdrawn_at is null
    and not s.riding and not s.pillion and s.guests=0 and s.job is not null;
   if not found then perform private.charity_wait_fail('changed'); end if;
  else
   insert into public.charity_signups(ride_id,member_id,riding,pillion,guests,guest_names,job,notes,signed_at,withdrawn_at)
   values(r,u,v_riding,v_pillion,v_guests,v->>'guestNames',v->>'job',v->>'notes',clock_timestamp(),null)
   on conflict(ride_id,member_id) do update set riding=excluded.riding,pillion=excluded.pillion,guests=excluded.guests,
    guest_names=excluded.guest_names,job=excluded.job,notes=excluded.notes,signed_at=excluded.signed_at,withdrawn_at=null;
  end if;
 elsif upgrade then
  update public.website_signups s set riding=v_riding,pillion=v_pillion,
    guests=v_guests,updated_at=clock_timestamp() where s.ride_id=r and s.id=existing_guest
    and not s.riding and not s.pillion and s.guests=0 and s.job is not null returning id into web_id;
  if not found then perform private.charity_wait_fail('changed'); end if;
 else
  insert into public.website_signups(ride_id,name,email,phone,riding,pillion,guests,guest_names,job,notes,created_at,updated_at)
  values(r,v->>'name',v->>'email',v->>'phone',v_riding,v_pillion,v_guests,v->>'guestNames',v->>'job',v->>'notes',clock_timestamp(),clock_timestamp())
  returning id into web_id;
 end if;
 return web_id;
end $$;
create function private.charity_wait_intake(r uuid,address text,exempt uuid) returns void language plpgsql set search_path='' as $$
declare t timestamptz:=clock_timestamp(); h text:=private.charity_wait_digest(address); per_address integer; total integer;
begin
 if exists(select 1 from public.website_signups where ride_id=r and private.charity_wait_address(email)=address and id is distinct from exempt)
 or exists(select 1 from private.charity_wait_requests q join private.guest_event_passes p on p.request_id=q.pass_id
   where q.ride_id=r and q.email=address and q.state='waiting' and least(q.cutoff,q.horizon,p.expires_at)>t and p.revoked_at is null) then
  raise exception 'That email is already on the list for this ride. To change it, email the club.';
 end if;
 select count(*) filter(where e=address),count(*) filter(where at_time>t-interval '1 hour') into per_address,total
 from (select private.charity_wait_address(w.email) e,w.created_at at_time from public.website_signups w where w.created_at>t-interval '24 hours'
   and not exists(select from private.charity_wait_promoted_signups x where x.signup_id=w.id)
  union all select case when i.email_digest=h then address end,i.admitted_at from private.charity_wait_intakes i
   where i.admitted_at>t-interval '24 hours') admissions;
 if per_address>=5 or total>=30 then raise exception 'Too many sign-ups just now. Try again later, or email the club.'; end if;
end $$;
create or replace function public.website_signup(p_ride uuid,p_name text,p_email text,p_phone text,p_riding boolean,
 p_pillion boolean,p_guests integer,p_guest_names text,p_job text,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.rides; c public.charity_rides; v jsonb;
begin
 select * into r from public.rides where id=p_ride for no key update;
 select * into c from public.charity_rides where ride_id=p_ride;
 if r.id is null or c.ride_id is null or not c.website or r.cancelled_at is not null then
  raise exception 'This ride isn’t taking sign-ups from the website.';
 end if;
 if clock_timestamp()>=private.charity_wait_cutoff(r,c) then raise exception 'Sign-ups have closed.'; end if;
 v:=private.charity_wait_normalize(c,jsonb_build_object('name',p_name,'email',p_email,'phone',p_phone,'riding',p_riding,
  'pillion',p_pillion,'guests',p_guests,'guestNames',p_guest_names,'job',p_job,'notes',p_notes),true);
 perform pg_advisory_xact_lock(hashtext('website_signup'));
 if clock_timestamp()>=private.charity_wait_cutoff(r,c) then raise exception 'Sign-ups have closed.'; end if;
 perform private.charity_wait_intake(p_ride,v->>'email',null);
 return private.charity_wait_signup(p_ride,null,null,v,false);
end $$;
create or replace function public.sign_up_charity(p_ride uuid,p_riding boolean,p_pillion boolean,p_guests integer,p_guest_names text,p_job text,p_notes text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r public.rides; c public.charity_rides; v jsonb;
begin
 if u is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into r from public.rides where id=p_ride for no key update;
 if not found then raise exception 'No such ride.'; end if;
 if r.cancelled_at is not null then raise exception 'That ride was cancelled.'; end if;
 select * into c from public.charity_rides where ride_id=p_ride;
 if not found then raise exception 'This ride doesn’t take sign-ups.'; end if;
 if clock_timestamp()>=private.charity_wait_cutoff(r,c) then raise exception 'Sign-ups have closed.'; end if;
 v:=private.charity_wait_normalize(c,jsonb_build_object('riding',p_riding,'pillion',p_pillion,'guests',p_guests,
  'guestNames',p_guest_names,'job',p_job,'notes',p_notes),false);
 perform private.charity_wait_signup(p_ride,u,null,v,false);
end $$;

-- Retain the installed booking fingerprint and Buddy-aware projections.
CREATE OR REPLACE FUNCTION public.book_guest_event_pass(p_ride uuid, p_request uuid, p_token_hash text, p_signup jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if previous.origin<>'book' or previous.ride_id<>p_ride or not token_matches or not payload_matches then raise exception 'That booking request cannot be reused.'; end if;
    if previous.revoked_at is not null or previous.expires_at<=clock_timestamp() then raise exception 'This event pass is unavailable.'; end if;
    return private.guest_pass_receipt(previous);
  end if;
  if exists(select 1 from private.charity_wait_requests where id=p_request) then raise exception 'That booking request cannot be reused.'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.set_guest_meetup_joined(p_ride uuid, p_token_hash text, p_publication uuid, p_joined boolean, p_display_name text, p_people integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p private.guest_event_passes%rowtype; m private.guest_meetup_publications%rowtype; party integer;
begin
  perform 1 from public.rides where id=p_ride for no key update;
  p:=private.guest_pass_find(p_ride,p_token_hash);
  if p.request_id is null or not p.ever_booked then raise exception 'This event pass is unavailable.'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.guest_event_pass_state(p_ride uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p private.guest_event_passes; s public.website_signups; event jsonb; meetups jsonb; own jsonb; buddy jsonb;
begin
 p:=private.lock_guest_buddy_pass(p_ride,p_token_hash);
 if p.request_id is null or not p.ever_booked then return null; end if;
 select * into s from public.website_signups where id=p.signup_id and ride_id=p_ride;
 event:=public.guest_charity_events(p_ride)->0;
 select coalesce(jsonb_agg(private.guest_meetup_json(m) order by m.departs_at,m.id),'[]') into meetups
 from private.guest_meetup_publications m where m.ride_id=p_ride and s.id is not null and private.guest_meetup_open(m);
 select jsonb_build_object('id',m.id,'status',case when s.id is not null and private.guest_meetup_open(m) then 'joined' else 'unavailable' end,
 'displayName',g.display_name,'people',g.people) into own from private.guest_meetup_rsvps g
 join private.guest_meetup_publications m on m.id=g.publication_id and m.ride_id=p_ride where g.pass_request_id=p.request_id;
 buddy:=private.guest_buddy_projection(p);
 if p.expires_at<=clock_timestamp() then return null; end if;
 return private.guest_pass_receipt(p)||jsonb_build_object('booking',jsonb_build_object(
 'status',case when s.id is null then 'removed' else 'reserved' end,'riding',coalesce(s.riding,false),'pillion',coalesce(s.pillion,false),
 'guests',coalesce(s.guests,0),'partySize',case when s.id is null then 0 else 1+s.pillion::int+s.guests end,'job',s.job),
 'eventStatus',coalesce(event->>'status','unavailable'),'event',case when event->>'status' in ('cancelled','postponed') then null else event end,
 'meetups',meetups,'meetup',own)||case when buddy is null then '{}'::jsonb else jsonb_build_object('buddy',buddy) end;
end $function$;

-- The caller takes the ride lock before any descendant. A writer erasing an
-- identity or ending a position can own the source first. Yield the transaction
-- on conflict (55P03) so the identical command can be retried.
create function private.charity_wait_pin(r uuid,u uuid,target uuid,p uuid,manager boolean)
returns void language plpgsql set search_path='' as $$
begin
 perform 1 from auth.users where id in(u,target) order by id for key share nowait;
 perform 1 from public.members where id in(u,target) order by id for share nowait;
 if manager then
  perform 1 from public.positions where ended_on is null and
   (member_id=u or covers in(select id from public.positions where member_id=u and ended_on is null))
   order by id for update nowait;
 end if;
 perform 1 from public.charity_rides where ride_id=r for share nowait;
 perform 1 from public.ride_calls where ride_id=r for share nowait;
 perform 1 from public.charity_signups where ride_id=r and member_id=target for update nowait;
 perform 1 from public.website_signups where id=(select signup_id from private.guest_event_passes where request_id=p) for update nowait;
 perform 1 from private.guest_event_passes where request_id=p for update nowait;
 perform 1 from private.charity_wait_events where ride_id=r for share nowait;
 perform 1 from private.charity_wait_members where member_id in(u,target) order by member_id for share nowait;
 perform 1 from private.charity_wait_slots where ride_id=r and member_id=target for update nowait;
 perform 1 from private.charity_wait_passes where pass_id=p for update nowait;
end $$;
create function private.charity_wait_manager(r uuid) returns boolean language sql volatile set search_path='' as $$
 -- held_positions and duty_positions use the transaction's Melbourne date.
 -- Reuse runs_charity on that date. If a lock crosses midnight, apply its
 -- identical held/duty and chapter predicates to the pinned positions today.
 with today as materialized (select private.club_date(clock_timestamp()) as day)
 select private.charity_wait_eligible(auth.uid()) and case when today.day=private.club_date() then private.runs_charity(r) else exists(
   with held as materialized (
     select id,member_id,chapter_id,role,covers from public.positions
       where ended_on is null and (acting_until is null or acting_until>=today.day)
   ), seats as (
     select h.*,not exists(select from held c where c.covers=h.id) as on_duty from held h where h.member_id=auth.uid()
   )
   select from public.rides ride left join public.chapters chapter on chapter.slug=ride.category::text cross join seats s
    where ride.id=r and ((s.on_duty and s.role in ('charity_committee','nec_chair','nec_secretary','president'))
      or ((ride.category not in ('north','west') or s.chapter_id=chapter.id) and
       (s.role in ('president','vice_president','secretary','treasurer','sergeant_at_arms','road_captain')
         or (s.on_duty and s.role='ride_committee'))))
 ) end from today;
$$;
create or replace function public.revoke_guest_event_pass(p_ride uuid,p_reference uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
 perform private.lock_ride_in_ride(p_ride);
 select request_id into p from private.guest_event_passes where ride_id=p_ride and reference=p_reference;
 perform private.charity_wait_pin(p_ride,auth.uid(),null,p,true);
 if not private.charity_wait_manager(p_ride) then raise exception 'Only the charity organisers can revoke event passes.'; end if;
 update private.guest_event_passes set revoked_at=coalesce(revoked_at,clock_timestamp()) where request_id=p;
end $$;
create function private.charity_wait_valid_pass(p private.guest_event_passes,r uuid,h text)
returns boolean language sql volatile set search_path='' as $$
 select coalesce(p.ride_id=r and private.guest_digest_equal(p.token_hash,h) and p.revoked_at is null and p.expires_at>clock_timestamp(),false);
$$;
-- Read-only preparations produce the SHA-256 of the documented ten LF-delimited atoms.
create function private.charity_wait_context(r uuid,mode text,u uuid,h text) returns jsonb
language plpgsql set search_path='' as $$
declare ride public.rides; c public.charity_rides; e private.charity_wait_events; p private.guest_event_passes;
 job text; baseline boolean; m_nonce uuid; slot_nonce uuid; pass_nonce uuid; occurrence jsonb;
begin
 if mode is null or mode not in('new','helper') or num_nonnulls(u,h)<>1 or h !~ '^[0-9a-f]{64}$' then return null; end if;
 select * into ride from public.rides where id=r;
 select * into c from public.charity_rides where ride_id=r;
 select * into e from private.charity_wait_events where ride_id=r;
 if e.ride_id is null or ride.cancelled_at is not null or clock_timestamp()>=private.charity_wait_cutoff(ride,c)
  or exists(select from public.ride_calls where ride_id=r and state<>'on') then return null; end if;
 if u is not null then
  if not private.charity_wait_eligible(u) then return null; end if;
  select nonce into m_nonce from private.charity_wait_members where member_id=u;
  if m_nonce is null then return null; end if;
  select nonce into slot_nonce from private.charity_wait_slots where ride_id=r and member_id=u;
  select s.job,(not s.riding and not s.pillion and s.guests=0 and s.job is not null)
    into job,baseline from public.charity_signups s where s.ride_id=r and s.member_id=u and s.withdrawn_at is null;
  if (mode='new' and found) or (mode='helper' and not coalesce(baseline,false)) then return null; end if;
 else
  if not c.website or not(ride.source='feed' or ride.website) or public.guest_charity_events(r)->0->>'status' is distinct from 'on'
   then return null; end if;
  select * into p from private.guest_event_passes where token_hash=h;
  if mode='new' and found then return null; end if;
  if mode='helper' then
   if not private.charity_wait_valid_pass(p,r,h) then return null; end if;
   select s.job into job from public.website_signups s where s.id=p.signup_id and s.ride_id=r and not s.riding and not s.pillion
     and s.guests=0 and s.job=any(c.jobs);
   if not found then return null; end if;
   select nonce into pass_nonce from private.charity_wait_passes where pass_id=p.request_id;
   if pass_nonce is null then return null; end if;
  end if;
 end if;
 if mode='helper' and not (job=any(c.jobs)) then return null; end if;
 if exists(select 1 from private.charity_wait_requests q where q.ride_id=r and q.state='waiting'
   and least(q.cutoff,q.horizon)>clock_timestamp() and (q.member_id=u or q.pass_id=p.request_id)) then return null; end if;
 occurrence:=jsonb_build_object('startsAt',ride.starts_at,'endsAt',ride.ends_at,'allDay',ride.all_day,'location',ride.location,'cause',c.cause);
 return jsonb_build_object('mode',mode,'occurrence',occurrence,'helperJob',job,'contextToken',private.charity_wait_digest(
  array_to_string(array['charity-place-context-v1',case when u is null then 'guest' else 'member' end,mode,r::text,
   coalesce(u::text,h),e.common_nonce::text,case when u is null then e.public_nonce::text else '-' end,
   coalesce(m_nonce::text,'-'),coalesce(slot_nonce::text,'-'),coalesce(pass_nonce::text,'-')],chr(10))));
end $$;
create function public.charity_place_wait_context(p_ride uuid,p_mode text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 perform 1 from public.rides where id=p_ride for no key update;
 perform private.charity_wait_pin(p_ride,u,u,null,false);
 return jsonb_build_object('context',private.charity_wait_context(p_ride,p_mode,u,null));
end $$;
create function public.guest_charity_place_wait_context(p_ride uuid,p_token_hash text,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
 perform 1 from public.rides where id=p_ride for no key update;
 select request_id into p from private.guest_event_passes where token_hash=p_token_hash;
 perform private.charity_wait_pin(p_ride,null,null,p,false);
 return jsonb_build_object('context',private.charity_wait_context(p_ride,p_mode,null,p_token_hash));
end $$;
create function private.charity_wait_keys(value jsonb,keys text[]) returns boolean language sql immutable set search_path='' as $$
 select case when jsonb_typeof(value)='object' then value ?& keys and value-keys='{}'::jsonb else false end;
$$;
create function private.charity_wait_intent(intent jsonb,guest boolean) returns boolean language plpgsql immutable set search_path='' as $$
declare v jsonb:=intent->'party'; occ jsonb:=intent->'occurrence'; k text;
 keys text[]:=array['riding','pillion','guests']; strings text[]:=array['guestNames','notes'];
begin
 if not private.charity_wait_keys(intent,array['mode','occurrence','contextToken','party','consent']) or intent->'consent'<>'true'::jsonb
  or coalesce(intent->>'mode','') not in ('new','helper') or coalesce(intent->>'contextToken','') !~ '^[0-9a-f]{64}$'
  or not private.charity_wait_keys(occ,array['startsAt','endsAt','allDay','location','cause']) then return false; end if;
 if jsonb_typeof(occ->'allDay')<>'boolean' or jsonb_typeof(occ->'cause')<>'string'
  or jsonb_typeof(occ->'location') not in ('string','null') or jsonb_typeof(occ->'startsAt')<>'string'
  or jsonb_typeof(occ->'endsAt') not in ('string','null') then return false; end if;
 foreach k in array array['startsAt','endsAt'] loop
  if occ->>k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$' then return false; end if;
 end loop;
 if intent->>'mode'='new' then
  if guest then strings:=strings||array['name','email','phone']; end if;
  keys:=keys||array['job']||strings;
  foreach k in array strings loop if jsonb_typeof(v->k) is distinct from 'string' then return false; end if; end loop;
  if jsonb_typeof(v->'job') not in ('null','string') then return false; end if;
 elsif v->'riding' is distinct from 'true'::jsonb then return false; end if;
 return private.charity_wait_keys(v,keys) and jsonb_typeof(v->'riding')='boolean' and jsonb_typeof(v->'pillion')='boolean'
  and jsonb_typeof(v->'guests')='number' and (v->>'guests')~'^([0-9]|10)$';
end $$;
create function private.charity_wait_occurrence_matches(actual jsonb,expected jsonb) returns boolean language plpgsql set search_path='' as $$
begin
 return actual-array['startsAt','endsAt']=expected-array['startsAt','endsAt']
   and (actual->>'startsAt')::timestamptz=(expected->>'startsAt')::timestamptz
   and (actual->>'endsAt')::timestamptz is not distinct from (expected->>'endsAt')::timestamptz;
exception when invalid_datetime_format or datetime_field_overflow then return false;
end $$;
create function private.charity_wait_join(r uuid,req uuid,intent jsonb,u uuid,h text)
returns jsonb language plpgsql set search_path='' as $$
declare ride public.rides; c public.charity_rides; p private.guest_event_passes; q private.charity_wait_requests;
 mode text:=intent->>'mode'; v jsonb:=intent->'party'; ctx jsonb; fingerprint text; address text; job text;
 t timestamptz; horizon timestamptz; places integer;
begin
 if num_nonnulls(u,h)<>1 or r is null or req is null or h !~ '^[0-9a-f]{64}$' or not private.charity_wait_intent(intent,h is not null)
  then perform private.charity_wait_fail('unavailable'); end if;
 select * into ride from public.rides where id=r for no key update;
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 if h is not null then
  perform pg_advisory_xact_lock(hashtext('website_signup'));
  select * into p from private.guest_event_passes where token_hash=h;
 end if;
 perform private.charity_wait_pin(r,u,u,p.request_id,false);
 if u is not null and not private.guest_buddy_identity(u) then perform private.charity_wait_fail('unavailable'); end if;
 if h is not null and p.request_id is not null then
  select * into p from private.guest_event_passes where token_hash=h;
  if not private.charity_wait_valid_pass(p,r,h) then perform private.charity_wait_fail('pass'); end if;
 end if;
 fingerprint:=private.charity_wait_digest(jsonb_build_array('charity-place-wait-v1',r,coalesce(u::text,h),intent)::text);
 -- A foreign key collision is a refusal. Only lock a request after its
 -- corresponding ride and owner/capability sources have been pinned.
 if exists(select from private.charity_wait_requests w where w.id=req and
   (w.ride_id<>r or w.member_id is distinct from u or w.pass_id is distinct from p.request_id)) then
  perform private.charity_wait_fail('unavailable');
 end if;
 select * into q from private.charity_wait_requests w where w.id=req and w.ride_id=r
  and w.member_id is not distinct from u and w.pass_id is not distinct from p.request_id for update nowait;
 if found then
  if q.horizon<=clock_timestamp() or q.fingerprint<>fingerprint then perform private.charity_wait_fail('unavailable'); end if;
  return case when u is not null then jsonb_build_object('requestId',req) else
    jsonb_build_object('reference',q.guest_reference,'rideId',q.ride_id,'expiresAt',q.guest_expires_at) end;
 end if;
 if exists(select 1 from private.guest_event_passes where request_id=req) then perform private.charity_wait_fail('unavailable'); end if;
 ctx:=private.charity_wait_context(r,mode,u,h);
 if ctx is null or ctx->>'contextToken'<>intent->>'contextToken' or not coalesce(private.charity_wait_occurrence_matches(intent->'occurrence',ctx->'occurrence'),false)
  then perform private.charity_wait_fail('changed'); end if;
 select * into c from public.charity_rides where ride_id=r;
 job:=ctx->>'helperJob';
 if mode='new' then
  v:=private.charity_wait_normalize(c,v,h is not null); job:=v->>'job'; address:=v->>'email';
 elsif h is not null then select private.charity_wait_address(email) into strict address from public.website_signups where id=p.signup_id; end if;
 places:=private.charity_wait_headcount(v);
 if places<=0 then perform private.charity_wait_fail('unavailable'); end if;
 if h is not null then perform private.charity_wait_intake(r,address,p.signup_id); end if;
 if c.places is null or private.charity_wait_places(r)+places<=c.places then perform private.charity_wait_fail('fits'); end if;
 t:=clock_timestamp(); horizon:=coalesce(ride.ends_at,private.ride_day_end(ride.starts_at))+interval '7 days';
 if t>=least(horizon,private.charity_wait_cutoff(ride,c)) then perform private.charity_wait_fail('changed'); end if;
 if h is not null then
  if mode='new' then
   insert into private.guest_event_passes(request_id,ride_id,token_hash,payload_hash,expires_at,origin,ever_booked)
    values(req,r,h,private.charity_wait_digest('charity-place-wait-v1:'||req),horizon,'wait',false) returning * into p;
  else update private.charity_wait_passes set nonce=gen_random_uuid() where pass_id=p.request_id; end if;
  insert into private.charity_wait_intakes(email_digest,admitted_at,origin) values(private.charity_wait_digest(address),t,mode);
 else
  insert into private.charity_wait_slots(ride_id,member_id) values(r,u)
    on conflict(ride_id,member_id) do update set nonce=gen_random_uuid();
 end if;
 insert into private.charity_wait_requests(id,ride_id,member_id,pass_id,mode,fingerprint,joined_at,horizon,cutoff,proposal,places,job,email,guest_reference,guest_expires_at)
 values(req,r,u,p.request_id,mode,fingerprint,t,horizon,private.charity_wait_cutoff(ride,c),v,places,job,address,p.reference,p.expires_at);
 return case when u is not null then jsonb_build_object('requestId',req) else private.guest_pass_receipt(p) end;
exception when unique_violation then perform private.charity_wait_fail('unavailable'); return null;
end $$;
create function public.join_charity_place_wait(p_ride uuid,p_request uuid,p_intent jsonb) returns jsonb
language sql security definer set search_path='' as $$select private.charity_wait_join(p_ride,p_request,p_intent,auth.uid(),null)$$;
create function public.join_guest_charity_place_wait(p_ride uuid,p_request uuid,p_token_hash text,p_intent jsonb) returns jsonb
language sql security definer set search_path='' as $$select private.charity_wait_join(p_ride,p_request,p_intent,null,p_token_hash)$$;

create function private.charity_wait_reason(q private.charity_wait_requests,t timestamptz) returns text
language sql stable set search_path='' as $$
 select case when q.state<>'waiting' then null when t>=q.cutoff then 'closed'
  when q.pass_id is not null and not exists(select from private.guest_event_passes where request_id=q.pass_id and ride_id=q.ride_id
    and revoked_at is null and expires_at>t) then 'pass_unavailable' end;
$$;
create function private.charity_wait_projection(q private.charity_wait_requests,t timestamptz) returns jsonb
language plpgsql stable strict set search_path='' as $$
declare why text:=private.charity_wait_reason(q,t);
begin
 if why is not null then q.state:='closed'; q.reason:=why; q.places:=null; q.job:=null; end if;
 return private.charity_wait_json(q);
end $$;
create function public.my_charity_place_wait(p_ride uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); answer jsonb; t timestamptz;
begin
 perform 1 from public.rides where id=p_ride for no key update;
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 perform private.charity_wait_pin(p_ride,u,u,null,false);
 t:=clock_timestamp();
 select jsonb_build_object('booking',(select private.charity_wait_party(s.riding,s.pillion,s.guests,s.job) from public.charity_signups s
   where s.ride_id=p_ride and s.member_id=u and s.withdrawn_at is null),
  'wait',(select private.charity_wait_projection(q,t) from private.charity_wait_requests q where q.ride_id=p_ride and q.member_id=u and q.horizon>t
   order by q.joined_at desc,q.id desc limit 1)) into answer where private.charity_wait_eligible(u);
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 return answer;
end $$;
create function public.charity_place_wait_queue(p_ride uuid,p_cursor jsonb default null,p_confirmed_cursor jsonb default null,p_check uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare answer jsonb; u uuid:=auth.uid(); t timestamptz;
 after_joined timestamptz; after_wait uuid; after_roster uuid;
 uuid_pattern constant text:='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
 timestamp_pattern constant text:='^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]+)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$';
begin
 perform 1 from public.rides where id=p_ride for no key update;
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 perform private.charity_wait_pin(p_ride,u,null,null,true);
 if not private.charity_wait_manager(p_ride) then perform private.charity_wait_fail('unavailable'); end if;
 if p_cursor is not null then
  if not private.charity_wait_keys(p_cursor,array['joinedAt','id'])
     or coalesce(p_cursor->>'id','') !~ uuid_pattern or coalesce(p_cursor->>'joinedAt','') !~ timestamp_pattern then
   perform private.charity_wait_fail('unavailable');
  end if;
  begin
   after_joined:=(p_cursor->>'joinedAt')::timestamptz;
  exception when data_exception then perform private.charity_wait_fail('unavailable');
  end;
  after_wait:=(p_cursor->>'id')::uuid;
 end if;
 if p_confirmed_cursor is not null then
  if not private.charity_wait_keys(p_confirmed_cursor,array['source','id'])
     or coalesce(p_confirmed_cursor->>'id','') !~ uuid_pattern or coalesce(p_confirmed_cursor->>'source','') not in('member','guest') then
   perform private.charity_wait_fail('unavailable');
  end if;
  after_roster:=(p_confirmed_cursor->>'id')::uuid;
 end if;
 t:=clock_timestamp();
 with waiting as materialized (
  select q.joined_at,q.id,jsonb_build_object('joinedAt',q.joined_at,'id',q.id) cursor,
   jsonb_build_object('request',private.charity_wait_json(q),'source',case when q.member_id is null then 'guest' else 'member' end,
   'label',coalesce(nullif(m.road_name,''),m.full_name,s.name,q.proposal->>'name'),'canPromote',
   c.places is null or private.charity_wait_places(p_ride)+q.places<=c.places) item
  from private.charity_wait_requests q join public.charity_rides c on c.ride_id=q.ride_id
  left join public.members m on m.id=q.member_id left join private.guest_event_passes p on p.request_id=q.pass_id
  left join public.website_signups s on s.id=p.signup_id
  where q.ride_id=p_ride and q.state='waiting' and q.horizon>t and private.charity_wait_reason(q,t) is null
   and (p_cursor is null or (q.joined_at,q.id)>(after_joined,after_wait))
  order by q.joined_at,q.id limit 26
 ), roster as not materialized (
  select 0 rank,'member' source,s.member_id id,coalesce(nullif(m.road_name,''),m.full_name) label,
    private.charity_wait_party(s.riding,s.pillion,s.guests,s.job) party from public.charity_signups s join public.members m on m.id=s.member_id
    where s.ride_id=p_ride and s.withdrawn_at is null
  union all select 1,'guest',s.id,s.name,private.charity_wait_party(s.riding,s.pillion,s.guests,s.job)
    from public.website_signups s where s.ride_id=p_ride
 ), paged as materialized (
  select rank,id,jsonb_build_object('source',source,'id',id) cursor,label,party from roster where p_confirmed_cursor is null or
    (rank,id)>(case p_confirmed_cursor->>'source' when 'member' then 0 else 1 end,after_roster)
  order by rank,id limit 26
 ), bound as (
  select q.member_id,p.request_id pass_id,p.signup_id from private.charity_wait_requests q
   left join private.guest_event_passes p on p.request_id=q.pass_id and p.ride_id=q.ride_id
   where q.ride_id=p_ride and q.id=p_check and q.horizon>t
 ), checked as (
  select case when found.id is not null then jsonb_build_object('state','present','party',found.party)
      when b.member_id is not null or b.pass_id is not null then '{"state":"absent"}'::jsonb else '{"state":"unavailable"}'::jsonb end value
  from bound b left join roster found on (found.rank=0 and found.id=b.member_id) or (found.rank=1 and found.id=b.signup_id)
 )
 select jsonb_build_object('items',coalesce((select jsonb_agg(w.item order by w.joined_at,w.id) from
    (select * from waiting order by joined_at,id limit 25) w),'[]'),
  'nextCursor',case when (select count(*) from waiting)>25 then (select cursor from waiting order by joined_at,id offset 24 limit 1) end,
  'confirmed',coalesce((select jsonb_agg(jsonb_build_object('cursor',p.cursor,'label',p.label,'party',p.party) order by p.rank,p.id)
    from (select * from paged order by rank,id limit 25) p),'[]'),
  'nextConfirmedCursor',case when (select count(*) from paged)>25 then (select cursor from paged order by rank,id offset 24 limit 1) end,
  'check',case when p_check is null then '{"state":"notRequested"}'::jsonb else coalesce((select value from checked),'{"state":"unavailable"}') end)
 into answer where private.charity_wait_manager(p_ride);
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 return answer;
end $$;

create function private.charity_wait_decide(r uuid,req uuid,version integer,operation uuid,kind text,u uuid,h text)
returns jsonb language plpgsql set search_path='' as $$
declare q private.charity_wait_requests; p private.guest_event_passes; o private.charity_wait_operations; t timestamptz; why text;
 target uuid; pass_target uuid; outcome text; c public.charity_rides; web_id uuid;
 proof text:=case when h is not null then private.charity_wait_digest(jsonb_build_array('charity-wait-withdraw-v1',r,req,operation,version,h)::text) end;
begin
 if num_nonnulls(u,h)<>1 or req is null or operation is null or version is null or version not in(1,2)
  or h !~ '^[0-9a-f]{64}$' then perform private.charity_wait_fail('unavailable'); end if;
 perform 1 from public.rides where id=r for no key update;
 if not found then perform private.charity_wait_fail('unavailable'); end if;
 select member_id,pass_id into target,pass_target from private.charity_wait_requests where id=req and ride_id=r;
 perform private.charity_wait_pin(r,u,target,pass_target,kind='promote');
 select * into p from private.guest_event_passes where request_id=pass_target;
 if h is not null and not private.charity_wait_valid_pass(p,r,h) then perform private.charity_wait_fail('pass'); end if;
 if u is not null and not private.guest_buddy_identity(u) then perform private.charity_wait_fail('unavailable'); end if;
 select * into q from private.charity_wait_requests where id=req and ride_id=r for update nowait;
 if not found or q.horizon<=clock_timestamp() or (q.member_id is not null and not private.guest_buddy_identity(q.member_id))
  or (kind='withdraw' and (q.member_id is distinct from u or (h is not null and q.pass_id is distinct from p.request_id)))
  then perform private.charity_wait_fail('unavailable'); end if;
 select * into o from private.charity_wait_operations where id=operation for update nowait;
 if found then
  if o.request_id<>req or o.version<>version or o.kind<>kind or o.actor is distinct from u or o.guest_proof is distinct from proof
   or o.pass_id is distinct from (case when h is not null then p.request_id end) then perform private.charity_wait_fail('unavailable'); end if;
  outcome:=o.outcome;
 else
  if (kind='promote' and not private.charity_wait_manager(r)) or (u is not null and not private.charity_wait_eligible(u))
   then perform private.charity_wait_fail('unavailable'); end if;
  t:=clock_timestamp(); why:=private.charity_wait_reason(q,t);
  if why is not null then perform private.charity_wait_finish(q,'closed',why); end if;
  if q.state<>'waiting' or version<>1 or why is not null then outcome:='changed';
  elsif kind='withdraw' then
   perform private.charity_wait_finish(q,'withdrawn',null); outcome:='withdrawn';
  else
   select * into c from public.charity_rides where ride_id=r;
   if c.ride_id is null or (target is not null and not private.charity_wait_eligible(target))
     or (pass_target is not null and (not private.charity_wait_valid_pass(p,r,p.token_hash)
      or (public.guest_charity_events(r)->0->>'status') is distinct from 'on'))
     or exists(select from public.ride_calls where ride_id=r and state<>'on')
     or exists(select from public.rides where id=r and cancelled_at is not null) then
    perform private.charity_wait_finish(q,'closed','closed'); outcome:='changed';
   elsif private.charity_wait_places(r)+q.places>c.places then outcome:='full';
   else
    perform private.charity_wait_finish(q,'promoted',null);
    web_id:=private.charity_wait_signup(r,target,p.signup_id,q.proposal,q.mode='helper');
    if target is null and q.mode='new' then
     insert into private.charity_wait_promoted_signups(signup_id) values(web_id);
     update private.guest_event_passes set signup_id=web_id,ever_booked=true where request_id=p.request_id;
    elsif target is not null and coalesce((select ride_changes from public.notification_prefs where member_id=target),true) then
     insert into private.push_outbox(member_id,dedupe_key,title,body,data) values(target,'charity-place-promotion:'||req,
       'Charity ride update','Open the ride to check your booking.',jsonb_build_object('kind','ride','rideId',r))
      on conflict(member_id,dedupe_key) do nothing;
    end if;
    outcome:='promoted';
   end if;
  end if;
  insert into private.charity_wait_operations(id,request_id,actor,pass_id,guest_proof,kind,version,outcome,decided_at)
    values(operation,req,u,case when h is not null then p.request_id end,proof,kind,version,outcome,t);
 end if;
 return jsonb_build_object('requestId',req,'operationId',operation,'outcome',outcome);
exception when unique_violation then perform private.charity_wait_fail('unavailable'); return null;
end $$;
create function public.withdraw_charity_place_wait(p_ride uuid,p_request uuid,p_version integer,p_operation uuid)
returns jsonb language sql security definer set search_path='' as $$select private.charity_wait_decide(p_ride,p_request,p_version,p_operation,'withdraw',auth.uid(),null)$$;
create function public.withdraw_guest_charity_place_wait(p_ride uuid,p_request uuid,p_token_hash text,p_version integer,p_operation uuid)
returns jsonb language sql security definer set search_path='' as $$select private.charity_wait_decide(p_ride,p_request,p_version,p_operation,'withdraw',null,p_token_hash)$$;
create function public.promote_charity_place_wait(p_ride uuid,p_request uuid,p_version integer,p_operation uuid)
returns jsonb language sql security definer set search_path='' as $$select private.charity_wait_decide(p_ride,p_request,p_version,p_operation,'promote',auth.uid(),null)$$;
create function public.guest_charity_pass_state_v2(p_ride uuid,p_token_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p private.guest_event_passes; booked jsonb; waiting jsonb; status text; t timestamptz;
begin
 perform 1 from public.rides where id=p_ride for update;
 select * into p from private.guest_event_passes where ride_id=p_ride and token_hash=p_token_hash;
 if not private.charity_wait_valid_pass(p,p_ride,p_token_hash) then return null; end if;
 if p.ever_booked then
  -- Erasure holds the auth parent before it may need this ride. Ordinary
  -- profile writers only invalidate descendants; the installed Buddy state
  -- function can wait for those member rows in its existing order.
  perform 1 from auth.users where id in (
    select m.host_id from private.guest_meetup_rsvps v join private.guest_meetup_publications m on m.id=v.publication_id
      where v.pass_request_id=p.request_id
    union select m.approved_by from private.guest_meetup_rsvps v join private.guest_meetup_publications m on m.id=v.publication_id
      where v.pass_request_id=p.request_id
    union select g.approved_by from private.guest_meetup_rsvps v join private.guest_meetup_recognition g on g.publication_id=v.publication_id
      where v.pass_request_id=p.request_id and g.withdrawn_at is null
    union select b.confirmed_by from private.guest_ride_buddy_requests b where b.pass_request_id=p.request_id and b.status='confirmed'
  ) order by id for key share nowait;
  booked:=public.guest_event_pass_state(p_ride,p_token_hash);
  if booked is null then return null; end if;
 else
  perform private.charity_wait_pin(p_ride,null,null,p.request_id,false);
 end if;
 select * into p from private.guest_event_passes where request_id=p.request_id;
 t:=clock_timestamp();
 if not private.charity_wait_valid_pass(p,p_ride,p_token_hash) then return null; end if;
 select private.charity_wait_projection(q,t) into waiting from private.charity_wait_requests q
  where q.ride_id=p_ride and q.pass_id=p.request_id and q.horizon>t order by q.joined_at desc,q.id desc limit 1;
 if p.ever_booked then return jsonb_build_object('kind','booking','pass',booked,'wait',waiting); end if;
 if waiting is null then return null; end if;
 status:=coalesce(public.guest_charity_events(p_ride)->0->>'status','unavailable');
 return jsonb_build_object('kind','waitingPass','receipt',private.guest_pass_receipt(p),'eventStatus',status,'wait',waiting);
end $$;

-- A per-candidate subtransaction rolls back partial source pins on contention.
-- No lock is held by the discovery query. The next scheduled call revisits
-- skipped candidates independently of club or pass activity.
create function public.sweep_charity_place_waits() returns void language plpgsql security definer set search_path='' as $$
declare candidate record; q private.charity_wait_requests; t timestamptz:=clock_timestamp(); why text;
 progress private.charity_wait_sweep_progress; scanned integer:=0;
begin
 select * into progress from private.charity_wait_sweep_progress where singleton for update skip locked;
 if not found then return; end if;
 if progress.request_through is null then
   select max(sweep_key) into progress.request_through from private.charity_wait_requests;
 end if;
 for candidate in select w.sweep_key,w.id,w.ride_id,w.member_id,w.pass_id from private.charity_wait_requests w
  left join private.guest_event_passes ep on ep.request_id=w.pass_id
  where w.sweep_key>progress.request_after and w.sweep_key<=progress.request_through
    and (w.horizon<=t or (w.state='waiting' and (w.cutoff<=t or ep.expires_at<=t or ep.revoked_at is not null)))
  order by w.sweep_key limit 100 loop
  progress.request_after:=candidate.sweep_key;
  scanned:=scanned+1;
  begin
   perform 1 from public.rides where id=candidate.ride_id for no key update nowait;
   if not found then raise lock_not_available; end if;
   perform private.charity_wait_pin(candidate.ride_id,null,candidate.member_id,candidate.pass_id,false);
   select * into q from private.charity_wait_requests where id=candidate.id for update nowait;
   if not found then raise lock_not_available; end if;
   t:=clock_timestamp(); why:=private.charity_wait_reason(q,t);
   if why is not null then perform private.charity_wait_finish(q,'closed',why); end if;
   if q.horizon<=t then
    perform 1 from private.charity_wait_operations where request_id=q.id order by id for update nowait;
    delete from private.charity_wait_requests where id=q.id;
    delete from private.guest_event_passes where request_id=q.pass_id and origin='wait' and not ever_booked and expires_at<=t;
   end if;
  exception when lock_not_available then null;
  end;
 end loop;
 if scanned<100 or progress.request_after=progress.request_through then
   progress.request_after:=0; progress.request_through:=null;
 end if;
 -- A previously redacted request may already have been removed at its horizon.
 scanned:=0;
 if progress.pass_through is null then
   select max(sweep_key) into progress.pass_through from private.charity_wait_passes;
 end if;
 for candidate in select m.sweep_key,ep.ride_id,ep.request_id from private.charity_wait_passes m
  join private.guest_event_passes ep on ep.request_id=m.pass_id
  where m.sweep_key>progress.pass_after and m.sweep_key<=progress.pass_through and not ep.ever_booked and ep.expires_at<=t
   and not exists(select from private.charity_wait_requests w where w.pass_id=ep.request_id)
  order by m.sweep_key limit 100 loop
  progress.pass_after:=candidate.sweep_key;
  scanned:=scanned+1;
  begin
   perform 1 from public.rides where id=candidate.ride_id for no key update nowait;
   perform private.charity_wait_pin(candidate.ride_id,null,null,candidate.request_id,false);
   delete from private.guest_event_passes where request_id=candidate.request_id and not ever_booked and expires_at<=clock_timestamp();
  exception when lock_not_available then null;
  end;
 end loop;
 if scanned<100 or progress.pass_after=progress.pass_through then
   progress.pass_after:=0; progress.pass_through:=null;
 end if;
 update private.charity_wait_sweep_progress set request_after=progress.request_after,request_through=progress.request_through,
  pass_after=progress.pass_after,pass_through=progress.pass_through where singleton;
 delete from private.charity_wait_intakes where id in (select id from private.charity_wait_intakes
   where admitted_at<=clock_timestamp()-interval '24 hours' order by admitted_at,id limit 200 for update skip locked);
end $$;

do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and starts_with(proname,'charity_wait_') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $$;
revoke all on function public.charity_place_wait_context(uuid,text),public.my_charity_place_wait(uuid),
 public.join_charity_place_wait(uuid,uuid,jsonb),public.charity_place_wait_queue(uuid,jsonb,jsonb,uuid),
 public.withdraw_charity_place_wait(uuid,uuid,integer,uuid),public.promote_charity_place_wait(uuid,uuid,integer,uuid),
 public.guest_charity_place_wait_context(uuid,text,text),public.join_guest_charity_place_wait(uuid,uuid,text,jsonb),
 public.withdraw_guest_charity_place_wait(uuid,uuid,text,integer,uuid),public.guest_charity_pass_state_v2(uuid,text),
 public.sweep_charity_place_waits() from public,anon,authenticated,service_role;
grant execute on function public.charity_place_wait_context(uuid,text),public.my_charity_place_wait(uuid),
 public.join_charity_place_wait(uuid,uuid,jsonb),public.charity_place_wait_queue(uuid,jsonb,jsonb,uuid),
 public.withdraw_charity_place_wait(uuid,uuid,integer,uuid),public.promote_charity_place_wait(uuid,uuid,integer,uuid) to authenticated;
grant execute on function public.guest_charity_place_wait_context(uuid,text,text),public.join_guest_charity_place_wait(uuid,uuid,text,jsonb),
 public.withdraw_guest_charity_place_wait(uuid,uuid,text,integer,uuid),public.guest_charity_pass_state_v2(uuid,text),
 public.sweep_charity_place_waits() to service_role;
commit;
