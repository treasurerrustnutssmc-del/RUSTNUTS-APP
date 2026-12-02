-- Public guest discovery and booking: synthetic fixtures only, no declarations activated by migration.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-00000000e701','guest-hub-member@example.invalid',now()),
 ('00000000-0000-0000-0000-00000000e702','guest-hub-pending@example.invalid',now());
insert into public.members(id,chapter_id,full_name,status,approval)
select id,(select id from public.chapters where slug='west'),'Synthetic guest hub member','full',
 case when id::text like '%e702' then 'pending' else 'approved' end::public.approval_state
from auth.users where id in ('00000000-0000-0000-0000-00000000e701','00000000-0000-0000-0000-00000000e702');
insert into public.rides(id,source,website,title,starts_at,category,location,notes,all_day,cancelled_at)
select ('00000000-0000-0000-0000-00000000e71'||n)::uuid,
 case when n=3 then 'feed' else 'app' end,n<>2 and n<>3,
 'Guest hub fixture '||n,now()+interval '10 days','west','Published park','PRIVATE organiser notes',false,
 case when n=5 then now() else null end
from generate_series(1,8) n;
insert into public.charity_rides(ride_id,cause,about,closes_on,places,jobs,website,updated_by)
select ('00000000-0000-0000-0000-00000000e71'||n)::uuid,'Public cause','Public event description',
 case when n=6 then private.club_date()-1 else null end,2,array['BBQ'],n<>4,'00000000-0000-0000-0000-00000000e701'
from generate_series(1,8) n;
insert into public.ride_calls(ride_id,state,reason,called_by)
values('00000000-0000-0000-0000-00000000e717','postponed','PRIVATE postponement reason','00000000-0000-0000-0000-00000000e701'),
 ('00000000-0000-0000-0000-00000000e718','off','PRIVATE cancellation reason','00000000-0000-0000-0000-00000000e701');

create function pg_temp.events(who uuid,ride uuid default null) returns jsonb language plpgsql as $$
declare result jsonb;
begin
 perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true);
 if who is null then set local role anon; else set local role authenticated; end if;
 result:=public.guest_charity_events(ride);
 reset role;
 perform set_config('request.jwt.claim.sub','',true);
 return result;
end $$;
create function pg_temp.booking(ride uuid,email text,riding boolean default true,pillion boolean default false,job text default null)
returns text language plpgsql as $$
begin
 set local role service_role;
 perform public.guest_charity_signup(ride,'Synthetic visitor',email,'',riding,pillion,0,'',job,'');
 reset role;
 return null;
exception when others then reset role; return sqlerrm;
end $$;

do $$
declare events jsonb; event jsonb; who uuid;
begin
 events:=pg_temp.events(null);
 assert jsonb_array_length(events)=6,'both publication gates are required, without requiring a declaration';
 assert pg_temp.events(null,'00000000-0000-0000-0000-00000000e712')='[]','guessed private app IDs reveal nothing';
 assert pg_temp.events(null,'00000000-0000-0000-0000-00000000e714')='[]','charity publication is independently required';
 assert events::text not like '%PRIVATE%' and events::text not like '%@%','no private notes, call reasons or member/guest contact';
 for event in select * from jsonb_array_elements(events) loop
   assert event-array['rideId','title','startsAt','endsAt','allDay','location','cause','about','closesOn','jobs','places','placesLeft','bookingOpen','status','declarationAvailable']='{}', 'explicit public allowlist';
   assert (event->>'declarationAvailable')::boolean=false,'migration does not open declarations';
 end loop;
 foreach who in array array['00000000-0000-0000-0000-00000000e701'::uuid,'00000000-0000-0000-0000-00000000e702'::uuid] loop
   assert pg_temp.events(who)=events,'approved and pending sessions get exactly the public hub';
 end loop;
 event:=pg_temp.events(null,'00000000-0000-0000-0000-00000000e715')->0;
 assert event->>'status'='cancelled' and (event->>'bookingOpen')::boolean=false;
 event:=pg_temp.events(null,'00000000-0000-0000-0000-00000000e716')->0;
 assert event->>'status'='on' and (event->>'bookingOpen')::boolean=false,'booking deadline is independent of event status';
 event:=pg_temp.events(null,'00000000-0000-0000-0000-00000000e717')->0;
 assert event->>'status'='postponed' and (event->>'bookingOpen')::boolean=false;
 assert (pg_temp.events(null,'00000000-0000-0000-0000-00000000e718')->0->>'status')='cancelled';
end $$;

-- A synthetic enabled form is readable only through readiness, not the declaration/warnings.
insert into private.participation_forms(ride_id,terms_version,enabled,title,starts_at,location,warnings,opened_by)
select id,'2026-12-02.2',true,title,starts_at,location,'PRIVATE form warning','00000000-0000-0000-0000-00000000e701'
from public.rides where id in ('00000000-0000-0000-0000-00000000e711','00000000-0000-0000-0000-00000000e712','00000000-0000-0000-0000-00000000e716');
do $$
declare r uuid; problem text;
begin
 assert (pg_temp.events(null,'00000000-0000-0000-0000-00000000e711')->0->>'declarationAvailable')::boolean;
 assert (pg_temp.events(null,'00000000-0000-0000-0000-00000000e716')->0->>'declarationAvailable')::boolean,'closed booking does not close declaration';
 assert pg_temp.events(null,'00000000-0000-0000-0000-00000000e712')='[]';
 assert pg_temp.events(null)::text not like '%PRIVATE%';
 assert not has_function_privilege('anon','public.guest_charity_signup(uuid,text,text,text,boolean,boolean,integer,text,text,text)','execute');
 assert not has_function_privilege('authenticated','public.guest_charity_signup(uuid,text,text,text,boolean,boolean,integer,text,text,text)','execute');
 assert has_function_privilege('service_role','public.guest_charity_signup(uuid,text,text,text,boolean,boolean,integer,text,text,text)','execute');
 foreach r in array array['00000000-0000-0000-0000-00000000e712'::uuid,'00000000-0000-0000-0000-00000000e714'::uuid,'00000000-0000-0000-0000-00000000e715'::uuid,'00000000-0000-0000-0000-00000000e717'::uuid,'00000000-0000-0000-0000-00000000e718'::uuid] loop
   assert pg_temp.booking(r,'refused@example.invalid')='This ride isn’t taking sign-ups from the website.','strict service wrapper blocks stale and forged event selection';
 end loop;
 assert pg_temp.booking('00000000-0000-0000-0000-00000000e716','closed@example.invalid')='Sign-ups have closed.';
 r:='00000000-0000-0000-0000-00000000e711';
 problem:=pg_temp.booking(r,'rider@example.invalid',true,true);
 assert problem is null,coalesce(problem,'booking with passenger');
 assert (pg_temp.events(null,r)->0->>'placesLeft')::integer=0;
 assert pg_temp.booking(r,'overflow@example.invalid')='The ride’s full.';
 assert pg_temp.booking(r,'helper@example.invalid',false,false,'BBQ') is null,'helper still welcome with bikes full';
 assert pg_temp.booking(r,'bad-job@example.invalid',false,false,'Not offered')='That job isn’t on the list.';
 assert pg_temp.booking(r,'rider@example.invalid')='That email is already on the list for this ride. To change it, email the club.';
 assert (select count(*) from public.website_signups where ride_id=r)=2,'duplicate refuses rather than overwriting';
 assert (select count(*) from private.participation_records where ride_id=r)=0,'booking is not a declaration';
 update public.rides set website=false where id=r;
 assert pg_temp.events(null,r)='[]' and pg_temp.booking(r,'withdrawn@example.invalid')='This ride isn’t taking sign-ups from the website.','withdrawal fails closed';
 assert exists(select 1 from public.public_charity_rides() where ride_id=r),'legacy website discovery stays compatible';
end $$;
rollback;
\echo 'Public guest charity privacy, statuses, declarations, booking and compatibility passed'
