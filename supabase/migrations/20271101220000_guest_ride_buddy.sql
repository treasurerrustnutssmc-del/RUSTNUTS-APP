-- One personal introduction for a booked adult at their chosen, published meet-up.
alter table private.guest_meetup_rsvps add column selection_id uuid not null default gen_random_uuid();

create table private.guest_ride_buddy_requests (
 id uuid primary key,
 pass_request_id uuid not null references private.guest_event_passes(request_id) on delete cascade,
 ride_id uuid not null references public.rides(id) on delete cascade,
 booking_id uuid references public.website_signups(id) on delete set null,
 requested_publication_id uuid not null,
 publication_id uuid references private.guest_meetup_publications(id) on delete set null,
 selection_id uuid not null,
 host_id uuid references public.members(id) on delete set null,
 status text not null check (status in ('requested','offered','confirmed','ended')),
 requested_at timestamptz not null default clock_timestamp(),
 offered_at timestamptz,
 -- Immutable offer intent survives retirement of a photo. The nullable FK is the live pointer.
 offered_recognition_id uuid,
 recognition_id uuid references private.guest_meetup_recognition(id) on delete set null,
 confirmed_at timestamptz,
 confirmed_by uuid references public.members(id) on delete set null,
 check (publication_id is null or publication_id=requested_publication_id),
 check (recognition_id is null or recognition_id=offered_recognition_id),
 check (status='ended' or (booking_id is not null and host_id is not null and publication_id is not null)),
 check (status not in ('offered','confirmed') or offered_at is not null),
 check (status<>'confirmed' or (confirmed_at is not null and confirmed_by is not null))
);
alter table private.guest_ride_buddy_requests enable row level security;
revoke all on private.guest_ride_buddy_requests from public,anon,authenticated,service_role;
create unique index guest_buddy_active_pass on private.guest_ride_buddy_requests(pass_request_id) where status<>'ended';
create unique index guest_buddy_host_slot on private.guest_ride_buddy_requests(ride_id,host_id) where status in ('offered','confirmed');
create index guest_buddy_pass_expiry on private.guest_event_passes(expires_at);
create index guest_buddy_pass_history on private.guest_ride_buddy_requests(pass_request_id,booking_id);
create index guest_buddy_publication on private.guest_ride_buddy_requests(publication_id);
create index guest_buddy_booking on private.guest_ride_buddy_requests(booking_id);
create index guest_buddy_host on private.guest_ride_buddy_requests(host_id);
create index guest_buddy_confirmer on private.guest_ride_buddy_requests(confirmed_by);
create index guest_buddy_recognition on private.guest_ride_buddy_requests(recognition_id);

create function private.guest_buddy_rsvp_generation() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' or (new.publication_id,new.display_name,new.people,new.pass_request_id)
    is distinct from (old.publication_id,old.display_name,old.people,old.pass_request_id) then
  new.selection_id:=gen_random_uuid();
 else new.selection_id:=old.selection_id;
 end if;
 return new;
end $$;
create trigger guest_buddy_generation before insert or update of publication_id,display_name,people,pass_request_id on private.guest_meetup_rsvps
for each row execute function private.guest_buddy_rsvp_generation();

-- Account erasure keeps an anonymised member row for the club's books.
create function private.guest_buddy_identity(p_member uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.members m join auth.users a on a.id=m.id where m.id=p_member and m.account_deleted_on is null);
$$;

-- Every write, review and personal read resolves this join using the actual clock.
create view private.guest_buddy_selections with (security_invoker=true) as
 select p.ride_id,p.request_id as pass_request_id,b.id as booking_id,r.selection_id,
        m.id as publication_id,m.host_id,r.display_name,r.people
 from private.guest_event_passes p
 join public.website_signups b on b.id=p.signup_id and b.ride_id=p.ride_id
 join private.guest_meetup_rsvps r on r.pass_request_id=p.request_id
 join private.guest_meetup_publications m on m.id=r.publication_id and m.ride_id=p.ride_id
 where p.revoked_at is null and p.expires_at>clock_timestamp()
 and r.people between 1 and 1+b.pillion::int+b.guests
 and private.guest_buddy_identity(m.host_id) and private.guest_buddy_identity(m.approved_by)
 and length(private.trim_like_app(r.display_name)) between 1 and 80 and private.guest_meetup_open(m);
revoke all on private.guest_buddy_selections from public,anon,authenticated,service_role;

create function private.guest_buddy_current(b private.guest_ride_buddy_requests) returns boolean
language sql volatile set search_path='' as $$
 select b.status<>'ended' and exists(select 1 from private.guest_buddy_selections s
 where (s.pass_request_id,s.ride_id,s.booking_id,s.selection_id,s.publication_id,s.host_id)=
       (b.pass_request_id,b.ride_id,b.booking_id,b.selection_id,b.publication_id,b.host_id))
 and (b.status<>'confirmed' or private.guest_buddy_identity(b.confirmed_by));
$$;

create function private.guest_buddy_photo(p_publication uuid,p_recognition uuid) returns uuid
language sql volatile set search_path='' as $$
 select g.id from private.guest_meetup_recognition g where g.id=p_recognition and g.publication_id=p_publication
 and private.guest_buddy_identity(g.approved_by) and g.approved_at is not null and private.guest_recognition_current(g) for share of g;
$$;

-- The caller locks the ride first. Share locks conflict with direct source updates as
-- well as deletions. Lock ancestors before FK children, and identities in UUID order.
create function private.lock_guest_buddy_sources(p_ride uuid,p_passes uuid[],p_actor uuid) returns void
language plpgsql set search_path='' as $$
declare pubs uuid[]; bookings uuid[]; actors uuid[];
begin
 select array_agg(r.publication_id) into pubs from private.guest_meetup_rsvps r where r.pass_request_id=any(p_passes);
 select array_agg(p.signup_id) into bookings from private.guest_event_passes p where p.ride_id=p_ride and p.request_id=any(p_passes);
 select array_agg(id) into actors from (
  select p_actor id union select m.host_id from private.guest_meetup_publications m where m.id=any(pubs)
  union select m.approved_by from private.guest_meetup_publications m where m.id=any(pubs)
  union select g.approved_by from private.guest_meetup_recognition g where g.publication_id=any(pubs) and g.withdrawn_at is null
  union select b.confirmed_by from private.guest_ride_buddy_requests b where b.pass_request_id=any(p_passes) and b.status='confirmed'
 ) identities;
 -- Auth erasure owns this parent before ending positions and anonymising the
 -- member. Take it first so those two descendant locks cannot be inverted.
 perform 1 from auth.users where id=any(actors) order by id for key share;
 perform 1 from public.members where id=any(actors) order by id for share;
 -- Ending a position or installing an acting cover can remove organiser authority.
 -- FOR UPDATE also conflicts with the covering position's FK KEY SHARE.
 if p_actor is not null then
  perform 1 from public.positions where ended_on is null and
   (member_id=p_actor or covers in(select id from public.positions where member_id=p_actor and ended_on is null))
   order by id for update;
 end if;
 perform 1 from public.charity_rides where ride_id=p_ride for share;
 perform 1 from public.ride_calls where ride_id=p_ride for share;
 perform 1 from private.ride_in_offers where id in(select offer_id from private.guest_meetup_publications where id=any(pubs)) order by id for share;
 perform 1 from private.guest_meetup_publications where id=any(pubs) order by id for share;
 perform 1 from public.website_signups where id=any(bookings) order by id for share;
 perform 1 from private.guest_event_passes where request_id=any(p_passes) order by request_id for share;
 perform 1 from private.guest_meetup_rsvps where pass_request_id=any(p_passes) order by pass_request_id for share;
 -- Wait for the exact optional photo version before the caller rechecks the
 -- booking's current lifetime. A check made before this wait can expire in it.
 perform 1 from private.guest_meetup_recognition where id in (
  select recognition_id from private.guest_ride_buddy_requests where pass_request_id=any(p_passes) and status<>'ended'
 ) order by id for share;
end $$;

-- A cheap capability check avoids locking an unrelated ride for an invalid token.
create function private.lock_guest_buddy_pass(p_ride uuid,p_token_hash text) returns private.guest_event_passes
language plpgsql set search_path='' as $$
declare p private.guest_event_passes;
begin
 p:=private.guest_pass_find(p_ride,p_token_hash);
 if p.request_id is null then return null; end if;
 perform 1 from public.rides where id=p_ride for update;
 perform private.lock_guest_buddy_sources(p_ride,array[p.request_id],null);
 return private.guest_pass_find(p_ride,p_token_hash);
end $$;

create function private.guest_buddy_projection(p private.guest_event_passes) returns jsonb
language plpgsql set search_path='' as $$
declare s private.guest_buddy_selections; b private.guest_ride_buddy_requests; scope jsonb:='{}'; photo uuid;
begin
 if not exists(select 1 from public.website_signups where id=p.signup_id and ride_id=p.ride_id)
 or public.guest_charity_events(p.ride_id)->0->>'status' is distinct from 'on' then return null; end if;
 select * into s from private.guest_buddy_selections where pass_request_id=p.request_id;
 if found then scope:=jsonb_build_object('selection',s.selection_id,'publication',s.publication_id); end if;
 select * into b from private.guest_ride_buddy_requests x where x.pass_request_id=p.request_id and x.booking_id=p.signup_id
 and x.ride_id=p.ride_id order by (x.status<>'ended') desc,x.requested_at desc,x.id limit 1;
 if b.id is null then return nullif(scope,'{}'); end if;
 if not private.guest_buddy_current(b) then return scope||'{"status":"ended"}'::jsonb; end if;
 if b.status='confirmed' then photo:=private.guest_buddy_photo(b.publication_id,b.recognition_id); end if;
 return scope||jsonb_strip_nulls(jsonb_build_object('request',b.id,'status',b.status,'recognition',photo));
end $$;

create or replace function public.guest_event_pass_state(p_ride uuid,p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare p private.guest_event_passes; s public.website_signups; event jsonb; meetups jsonb; own jsonb; buddy jsonb;
begin
 p:=private.lock_guest_buddy_pass(p_ride,p_token_hash);
 if p.request_id is null then return null; end if;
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
end $$;

create function public.request_guest_ride_buddy(p_ride uuid,p_token_hash text,p_publication uuid,p_selection uuid,p_request uuid,p_consent boolean)
returns void language plpgsql security definer set search_path='' as $$
declare p private.guest_event_passes; b private.guest_ride_buddy_requests;
begin
 p:=private.lock_guest_buddy_pass(p_ride,p_token_hash);
 if p_consent is not true or p_request is null or p_selection is null or p_publication is null or
 not exists(select 1 from public.website_signups where id=p.signup_id and ride_id=p_ride) then raise exception 'This introduction is unavailable.'; end if;
 select * into b from private.guest_ride_buddy_requests where id=p_request;
 if found then
  if (b.pass_request_id,b.ride_id,b.booking_id,b.requested_publication_id,b.selection_id)
   is distinct from (p.request_id,p_ride,p.signup_id,p_publication,p_selection) then raise exception 'This introduction is unavailable.'; end if;
  return;
 end if;
 update private.guest_ride_buddy_requests x set status='ended' where x.pass_request_id=p.request_id and x.status<>'ended' and not private.guest_buddy_current(x);
 insert into private.guest_ride_buddy_requests(id,pass_request_id,ride_id,booking_id,requested_publication_id,publication_id,selection_id,host_id,status)
 select p_request,s.pass_request_id,s.ride_id,s.booking_id,s.publication_id,s.publication_id,s.selection_id,s.host_id,'requested'
 from private.guest_buddy_selections s where s.pass_request_id=p.request_id and s.publication_id=p_publication and s.selection_id=p_selection;
 if not found then raise exception 'This introduction is unavailable.'; end if;
exception when unique_violation then raise exception 'This introduction is unavailable.';
end $$;

create function public.cancel_guest_ride_buddy(p_ride uuid,p_token_hash text,p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p private.guest_event_passes;
begin
 p:=private.lock_guest_buddy_pass(p_ride,p_token_hash);
 update private.guest_ride_buddy_requests set status='ended' where id=p_request and pass_request_id=p.request_id and booking_id=p.signup_id
 and ride_id=p_ride and exists(select 1 from public.website_signups where id=p.signup_id and ride_id=p_ride);
 if not found then raise exception 'This introduction is unavailable.'; end if;
end $$;

create function private.lock_guest_buddy_member_request(p_ride uuid,p_request uuid) returns private.guest_ride_buddy_requests
language plpgsql set search_path='' as $$
declare b private.guest_ride_buddy_requests;
begin
 if not private.is_approved_member() or not private.guest_buddy_identity(auth.uid()) then raise exception 'This introduction is unavailable.'; end if;
 perform 1 from public.rides where id=p_ride for update;
 select * into b from private.guest_ride_buddy_requests where id=p_request and ride_id=p_ride and status<>'ended';
 if not found then raise exception 'This introduction is unavailable.'; end if;
 perform private.lock_guest_buddy_sources(p_ride,array[b.pass_request_id],auth.uid());
 select * into b from private.guest_ride_buddy_requests where id=p_request and ride_id=p_ride;
 if not private.is_approved_member() or not private.guest_buddy_identity(auth.uid()) or not private.guest_buddy_current(b)
 or not (b.host_id=auth.uid() or private.runs_charity(p_ride)) then raise exception 'This introduction is unavailable.'; end if;
 return b;
end $$;

create function public.guest_ride_buddy_review(p_ride uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare passes uuid[]; actor uuid:=auth.uid();
begin
 if not private.is_approved_member() or not private.guest_buddy_identity(auth.uid()) then return '[]'; end if;
 perform 1 from public.rides where id=p_ride for update;
 select array_agg(pass_request_id) into passes from private.guest_ride_buddy_requests
 where ride_id=p_ride and status<>'ended' and (host_id=actor or private.runs_charity(p_ride));
 if passes is null then return '[]'; end if;
 perform private.lock_guest_buddy_sources(p_ride,passes,actor);
 if not private.is_approved_member() or not private.guest_buddy_identity(auth.uid()) then return '[]'; end if;
 return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('request',b.id,'publication',b.publication_id,
 'status',b.status,'displayName',s.display_name,'people',s.people,'recognition',private.guest_buddy_photo(b.publication_id,b.recognition_id)))
 order by b.requested_at,b.id) from private.guest_ride_buddy_requests b join private.guest_buddy_selections s
 on s.pass_request_id=b.pass_request_id and s.selection_id=b.selection_id
 where b.ride_id=p_ride and b.pass_request_id=any(passes) and private.guest_buddy_current(b)
 and (b.host_id=actor or private.runs_charity(p_ride))),'[]');
end $$;

create function public.offer_guest_ride_buddy(p_ride uuid,p_request uuid,p_recognition uuid,p_consent boolean) returns void
language plpgsql security definer set search_path='' as $$
declare b private.guest_ride_buddy_requests; effective uuid;
begin
 b:=private.lock_guest_buddy_member_request(p_ride,p_request);
 effective:=private.guest_buddy_photo(b.publication_id,p_recognition);
 if b.host_id<>auth.uid() or b.status<>'requested' or p_consent is not true
 or p_recognition is distinct from effective or not private.guest_buddy_current(b) then raise exception 'This introduction is unavailable.'; end if;
 update private.guest_ride_buddy_requests x set status='ended' where x.ride_id=p_ride and x.host_id=b.host_id
 and x.status in ('offered','confirmed') and not private.guest_buddy_current(x);
 update private.guest_ride_buddy_requests set status='offered',offered_at=clock_timestamp(),
 offered_recognition_id=p_recognition,recognition_id=p_recognition where id=b.id and status='requested';
 if not found then raise exception 'This introduction is unavailable.'; end if;
exception when unique_violation then raise exception 'This introduction is unavailable.';
end $$;

create function public.confirm_guest_ride_buddy(p_ride uuid,p_request uuid,p_expected_recognition uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b private.guest_ride_buddy_requests; effective uuid;
begin
 b:=private.lock_guest_buddy_member_request(p_ride,p_request);
 effective:=private.guest_buddy_photo(b.publication_id,b.recognition_id);
 if not private.runs_charity(p_ride) or b.status<>'offered' or effective is distinct from p_expected_recognition then
  raise exception 'This introduction is unavailable.';
 end if;
 update private.guest_ride_buddy_requests set status='confirmed',recognition_id=effective,confirmed_at=clock_timestamp(),confirmed_by=auth.uid()
 where id=b.id and status='offered';
 if not found then raise exception 'This introduction is unavailable.'; end if;
end $$;

create function public.end_guest_ride_buddy(p_ride uuid,p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b private.guest_ride_buddy_requests;
begin
 b:=private.lock_guest_buddy_member_request(p_ride,p_request);
 update private.guest_ride_buddy_requests set status='ended' where id=b.id;
end $$;

create function public.guest_ride_buddy_media(p_ride uuid,p_token_hash text,p_request uuid,p_publication uuid,p_recognition uuid,p_media uuid)
returns text language plpgsql security definer set search_path='' as $$
declare p private.guest_event_passes; path text;
begin
 p:=private.lock_guest_buddy_pass(p_ride,p_token_hash);
 select m.path into path from private.guest_ride_buddy_requests b
 join private.guest_meetup_recognition g on g.id=b.recognition_id and g.publication_id=b.publication_id
 join private.guest_meetup_media m on m.id in (g.portrait_id,g.bike_id) and m.publication_id=g.publication_id
 where b.id=p_request and b.pass_request_id=p.request_id and b.booking_id=p.signup_id and b.ride_id=p_ride and b.status='confirmed'
 and private.guest_buddy_current(b) and b.publication_id=p_publication and b.offered_recognition_id=p_recognition
 and g.id=p_recognition and private.guest_buddy_photo(p_publication,p_recognition)=g.id and m.id=p_media;
 if path is null then raise exception 'This introduction is unavailable.'; end if;
 return path;
end $$;

-- Parent deletion keeps the request UUID consumed for the life of the pass.
create function private.guest_buddy_parent_removed() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.booking_id is null or new.host_id is null or new.publication_id is null
 or (new.status='confirmed' and new.confirmed_by is null) then new.status:='ended'; end if;
 return new;
end $$;
create trigger guest_buddy_parent_removed before update of booking_id,host_id,publication_id,confirmed_by
on private.guest_ride_buddy_requests for each row execute function private.guest_buddy_parent_removed();

-- Real account erasure marks the retained member as forgotten. Losing only an
-- office does not erase a decision. Losing the photo approver removes only the
-- personal photo pointer, so an otherwise eligible welcome can continue.
create function private.guest_buddy_forget_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update private.guest_ride_buddy_requests b set status='ended'
 where b.status<>'ended' and (b.host_id=old.id or b.confirmed_by=old.id or
  b.publication_id in(select id from private.guest_meetup_publications where approved_by=old.id));
 update private.guest_ride_buddy_requests b set recognition_id=null
 where b.recognition_id in(select id from private.guest_meetup_recognition where approved_by=old.id);
 return null;
end $$;
create trigger guest_buddy_identity_erased after update of account_deleted_on on public.members
for each row when (old.account_deleted_on is null and new.account_deleted_on is not null) execute function private.guest_buddy_forget_identity();

-- Only the affected source scope is reconciled. Trigger paths never take a ride
-- lock while holding a member/booking/RSVP row. The RPC takes its source locks
-- before touching an introduction, so a concurrent source writer can finish.
create function private.guest_buddy_invalidate() returns trigger
language plpgsql security definer set search_path='' as $$
declare ride uuid; target_ride uuid; pass uuid; pub uuid; booking uuid; host uuid; force_end boolean:=false;
begin
 case tg_table_name
 when 'guest_meetup_rsvps' then
  pass:=old.pass_request_id;
  if tg_op='UPDATE' and new.selection_id=old.selection_id then return null; end if;
  force_end:=true;
 when 'guest_event_passes' then
  pass:=old.request_id;
  -- Consent is tied to this booking and capability lifetime. Keep the party's
  -- RSVP, but make a reassigned or renewed pass require a fresh explicit choice,
  -- including a reassignment through NULL and back to the original booking.
  if (old.signup_id,old.ride_id,old.token_hash)
     is distinct from (new.signup_id,new.ride_id,new.token_hash)
     or (old.expires_at<=clock_timestamp() and new.expires_at>clock_timestamp()) then
   update private.guest_meetup_rsvps set selection_id=gen_random_uuid() where pass_request_id=pass;
  end if;
  force_end:=old.expires_at<=clock_timestamp() or (old.signup_id,old.ride_id,old.token_hash)
    is distinct from (new.signup_id,new.ride_id,new.token_hash);
 when 'guest_meetup_publications' then
  pub:=old.id;
  force_end:=(old.ride_id,old.offer_id,old.host_id,old.place,old.host_name,old.departs_at,old.approved_at,old.approved_by)
   is distinct from (new.ride_id,new.offer_id,new.host_id,new.place,new.host_name,new.departs_at,new.approved_at,new.approved_by);
 when 'ride_in_offers' then
  update private.guest_ride_buddy_requests b set status='ended' where b.status<>'ended'
  and b.publication_id in(select id from private.guest_meetup_publications where offer_id=old.id)
  and not private.guest_buddy_current(b);
  return null;
 when 'website_signups' then booking:=old.id;
 when 'members' then host:=old.id;
 when 'rides' then ride:=old.id;
 when 'charity_rides' then
  ride:=old.ride_id;
  if tg_op='UPDATE' then target_ride:=new.ride_id; end if;
 when 'ride_calls' then
  if tg_op<>'INSERT' then ride:=old.ride_id; end if;
  if tg_op<>'DELETE' then target_ride:=new.ride_id; end if;
 end case;
 update private.guest_ride_buddy_requests b set status='ended' where b.status<>'ended'
 and (b.ride_id in (ride,target_ride) or b.pass_request_id=pass or b.publication_id=pub or b.booking_id=booking or b.host_id=host)
 and (force_end or not private.guest_buddy_current(b));
 return null;
end $$;
create trigger guest_buddy_rsvp_change after update or delete on private.guest_meetup_rsvps for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_pass_change after update of signup_id,ride_id,token_hash,expires_at,revoked_at on private.guest_event_passes for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_publication_change after update on private.guest_meetup_publications for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_offer_change after update on private.ride_in_offers for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_booking_change after update of ride_id,pillion,guests on public.website_signups for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_host_change after update of approval,status on public.members for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_event_change after update on public.rides for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_charity_change after update or delete on public.charity_rides for each row execute function private.guest_buddy_invalidate();
create trigger guest_buddy_call_change after insert or update or delete on public.ride_calls for each row execute function private.guest_buddy_invalidate();

-- Preserve the installed media sweep exactly, adding a bounded batch to its
-- existing service-only entry point. No new timer or hosted action.
alter function public.sweep_guest_meetup_media() set schema private;
revoke all on function private.sweep_guest_meetup_media() from public,anon,authenticated,service_role;
create function public.sweep_guest_meetup_media() returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.sweep_guest_meetup_media();
 delete from private.guest_ride_buddy_requests b where b.id in (
  select x.id from private.guest_ride_buddy_requests x join private.guest_event_passes p on p.request_id=x.pass_request_id
  where p.expires_at<=clock_timestamp() order by p.expires_at,x.id limit 500 for update of x skip locked);
end $$;

revoke all on function private.guest_buddy_identity(uuid),private.guest_buddy_forget_identity(),private.guest_buddy_rsvp_generation(),private.guest_buddy_current(private.guest_ride_buddy_requests),
 private.guest_buddy_photo(uuid,uuid),private.lock_guest_buddy_sources(uuid,uuid[],uuid),private.lock_guest_buddy_pass(uuid,text),
 private.guest_buddy_projection(private.guest_event_passes),private.lock_guest_buddy_member_request(uuid,uuid),
 private.guest_buddy_parent_removed(),private.guest_buddy_invalidate() from public,anon,authenticated,service_role;
revoke all on function public.request_guest_ride_buddy(uuid,text,uuid,uuid,uuid,boolean),public.cancel_guest_ride_buddy(uuid,text,uuid),
 public.guest_ride_buddy_media(uuid,text,uuid,uuid,uuid,uuid),public.sweep_guest_meetup_media(),
 public.guest_ride_buddy_review(uuid),public.offer_guest_ride_buddy(uuid,uuid,uuid,boolean),
 public.confirm_guest_ride_buddy(uuid,uuid,uuid),public.end_guest_ride_buddy(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.request_guest_ride_buddy(uuid,text,uuid,uuid,uuid,boolean),public.cancel_guest_ride_buddy(uuid,text,uuid),
 public.guest_ride_buddy_media(uuid,text,uuid,uuid,uuid,uuid),public.sweep_guest_meetup_media() to service_role;
grant execute on function public.guest_ride_buddy_review(uuid),public.offer_guest_ride_buddy(uuid,uuid,uuid,boolean),
 public.confirm_guest_ride_buddy(uuid,uuid,uuid),public.end_guest_ride_buddy(uuid,uuid) to authenticated;
