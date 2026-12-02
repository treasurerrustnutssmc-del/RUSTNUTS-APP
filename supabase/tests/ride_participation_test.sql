-- Synthetic participants and an intentionally full event. A declaration never allocates a place.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-4000-8000-000000000001','desk@example.invalid'),
 ('10000000-0000-4000-8000-000000000002','other@example.invalid');
insert into public.members(id,chapter_id,full_name,status,approval)
select u.id,c.id,'Synthetic member','full','approved' from auth.users u cross join public.chapters c
where u.id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002') and c.slug='west';
insert into public.positions(member_id,chapter_id,role)
select '10000000-0000-4000-8000-000000000001',id,'charity_committee' from public.chapters where slug='west';
insert into public.rides(id, source, starts_at, title, category,website) values
 ('20000000-0000-4000-8000-000000000001','app',now()+interval '1 day','Synthetic run','west',true),
 ('20000000-0000-4000-8000-000000000002','app',now()+interval '1 day','Private run','west',false);
insert into public.charity_rides(ride_id,cause,places,website)
select id,'Example cause',1,true from public.rides where id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002');
insert into public.charity_signups(ride_id,member_id,riding) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',true);

-- Call with the actual PostgREST role; SQL failures are caught inside the function's subtransaction.
create function pg_temp.as_role(actor text, member text, statement text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
 perform set_config('request.jwt.claim.sub',coalesce(member,''),true);
 execute format('set local role %I',actor);
 execute statement into result;
 reset role;
 return result;
exception when others then
 return jsonb_build_object('error',sqlerrm);
end $$;

do $$
declare
 manager text := '10000000-0000-4000-8000-000000000001';
 member text := '10000000-0000-4000-8000-000000000002';
 ride text := '20000000-0000-4000-8000-000000000001';
 private_ride text := '20000000-0000-4000-8000-000000000002';
 req text := '30000000-0000-4000-8000-000000000001';
 rider jsonb := '{"role":"adult_rider","ageBand":"adult","seat":null,"participantName":"Example Rider","signerName":"Example Rider","guardianRelationship":"","contact":"","acknowledgements":["risks","own_choices","own_conduct","signature"]}';
 child jsonb := '{"role":"guardian","ageBand":"under_8","seat":"sidecar","participantName":"Example Child","signerName":"Example Parent","guardianRelationship":"parent","contact":"","acknowledgements":["risks","own_choices","child_assent","guardian_permission","signature"]}';
 bad jsonb;
 desk jsonb;
 rec jsonb;
 response jsonb;
 version text;
 priv_version text;
 put text := 'select public.record_ride_participation(%L,%L,%L,%L::jsonb)';
 get text := 'select public.participation_desk(%L,null)';
 cfg text := 'select to_jsonb(true) from public.set_participation_form(%L,%L,%L,%L,''2026-12-02.2'')';
 listing text := 'select public.participation_events(%L)';
begin
 assert pg_temp.as_role('anon',null,format(listing,null))='[]';
 assert pg_temp.as_role('anon',null,format(get,ride)) ? 'error';
 assert pg_temp.as_role('authenticated',member,format(cfg,ride,null,true,'')) ? 'error';
 assert pg_temp.as_role('authenticated',member,format(get,ride)) ? 'error';
 assert pg_temp.as_role('anon',null,'select to_jsonb(r) from private.participation_records r') ? 'error';
 assert pg_temp.as_role('authenticated',member,'select to_jsonb(r) from private.participation_records r') ? 'error';
 perform pg_temp.as_role('authenticated',manager,format(cfg,ride,null,true,'Loose gravel near the turn.'));
 perform pg_temp.as_role('authenticated',manager,format(cfg,private_ride,null,true,''));
 version := pg_temp.as_role('anon',null,format(listing,ride))->0->>'version';
 priv_version := pg_temp.as_role('authenticated',member,format(listing,private_ride))->0->>'version';
 assert version is not null and priv_version is not null;
 assert pg_temp.as_role('anon',null,format(listing,private_ride))='[]';
 assert jsonb_array_length(pg_temp.as_role('authenticated',manager,format(listing,null)))=1;
 assert pg_temp.as_role('anon',null,format(put,private_ride,priv_version,req,rider)) ? 'error';
 assert pg_temp.as_role('authenticated',manager,format(cfg,ride,null,true,'Race')) ? 'error';
 desk := pg_temp.as_role('authenticated',manager,format(get,ride));
 assert desk->'records'='[]', 'Old bookings are unsigned';
 for bad in select v from (values
   (rider || '{"ageBand":"8_to_17"}'), (rider || '{"signerName":"Someone else"}'),
   (rider || '{"role":null}'),(rider || '{"role":false}'),(rider-'seat'),(rider || '{"seat":"pillion"}'),
   (rider || '{"emergencyName":"Incomplete"}'),(rider || '{"emergencyPhone":"0400000000"}'),
   (rider || '{"emergencyName":"Contact","emergencyPhone":"nope"}'),(rider || '{"emergencyPhone":42}'),
   (child || '{"bikeRegistration":"SYNTH"}'),(rider || '{"bikeRegistration":"TOO-LONG-TO-BE-A-REGO"}'),
   (rider || '{"contact":123}'),(rider || '{"acknowledgements":["signature"]}'),
   (child || '{"ageBand":"adult"}'),(child || '{"seat":"pillion"}'),(child || '{"guardianRelationship":""}'),
   (child || '{"acknowledgements":["risks","own_choices","signature","guardian_permission"]}')
 ) as invalid(v) loop
   assert pg_temp.as_role('anon',null,format(put,ride,version,req,bad)) ? 'error', bad::text;
 end loop;
 rider := rider || '{"bikeRegistration":"SYNTH","emergencyName":"Test contact","emergencyPhone":"0400 000 000"}';
 rec := pg_temp.as_role('anon',null,format(put,ride,version,req,rider));
 assert rec ? 'reference' and rec ? 'acceptedAt',rec::text;
 assert pg_temp.as_role('anon',null,format(put,ride,version,req,rider))=rec;
 assert pg_temp.as_role('anon',null,format(put,ride,version,req,child)) ? 'error';
 response := pg_temp.as_role('anon',null,format(put,ride,version,gen_random_uuid(),child));
 assert response ? 'reference',response::text;
 desk := pg_temp.as_role('authenticated',manager,format(get,ride));
 assert jsonb_array_length(desk->'records')=2;
 assert desk->'records'->1->>'emergencyName'='Test contact' and desk->'records'->1->>'bikeRegistration'='SYNTH';
 response := pg_temp.as_role('authenticated', manager,format('select public.participation_evidence(%L,%L)',ride,rec->>'reference'));
 assert jsonb_array_length(response->'sections')=4 and jsonb_array_length(response->'acknowledgements')=4;
 assert pg_temp.as_role('authenticated',member,format('select public.participation_evidence(%L,%L)',ride,rec->>'reference')) ? 'error';
 assert pg_temp.as_role('authenticated',manager,format('select public.participation_evidence(%L,%L)',private_ride,rec->>'reference')) ? 'error';
 assert pg_temp.as_role('anon',null,format('select public.participation_receipt(%L,%L,%L)',ride,version,req))=rec;
 assert pg_temp.as_role('anon',null,format('select public.participation_receipt(%L,%L,%L)',private_ride,priv_version,req)) is null;
 assert pg_temp.as_role('anon',null,format('select public.participation_receipt(%L,%L,%L)',ride,version,gen_random_uuid())) is null;
 assert not (rec ?| array['signerName','bikeRegistration','emergencyName','emergencyPhone','contact']);
 assert pg_temp.as_role('authenticated',manager,format('select to_jsonb(true) from public.set_participation_form(%L,%L,true,%L,%L)',ride,version,'','old text')) ? 'error';
 assert (select count(*)=1 from public.charity_signups where ride_id=ride::uuid);
 assert (select places_left=0 from public.public_charity_rides() where ride_id=ride::uuid);
 assert (select count(*)=0 from public.website_signups where ride_id=ride::uuid);
 assert (select body->>'version'='2026-12-02.2' from private.participation_terms t where t.version='2026-12-02.2');
 -- Individual event writes share a lock and an enforced budget. A retry returns its
 -- receipt before the quota check. Seed only synthetic records for the remaining burst.
 insert into private.participation_records(ride_id,version,request,declaration)
 select ride::uuid,version::uuid,gen_random_uuid(),rider from generate_series(1,118);
 assert (pg_temp.as_role('anon',null,format(put,ride,version,gen_random_uuid(),rider))->>'error') like 'Too many sign-ins%';
 assert pg_temp.as_role('anon',null,format(put,ride,version,req,rider))=rec;
 desk := pg_temp.as_role('authenticated',manager,format(get,ride));
 assert jsonb_array_length(desk->'records')=25 and (desk->>'more')::boolean;
 response := pg_temp.as_role('authenticated',manager,format('select public.participation_desk(%L,%L)',ride,desk->'records'->24->>'sequence'));
 assert jsonb_array_length(response->'records')=25 and (response->'records'->0->>'sequence')::int < (desk->'records'->24->>'sequence')::int;
 insert into public.ride_calls(ride_id,state) values(ride::uuid,'off');
 assert pg_temp.as_role('anon',null,format(listing,ride))='[]';
 delete from public.ride_calls where ride_id=ride::uuid;
 update public.charity_rides set website=false where ride_id=ride::uuid;
 assert pg_temp.as_role('anon',null,format(listing,ride))='[]';
 assert pg_temp.as_role('authenticated',member,format(listing,ride))->0->>'version'=version;
 update public.charity_rides set website=true where ride_id=ride::uuid;
 update public.rides set location='A different meeting point' where id=ride::uuid;
 assert pg_temp.as_role('anon',null,format(listing,ride))='[]';
 assert pg_temp.as_role('anon',null,format(put,ride,version,gen_random_uuid(),rider)) ? 'error';
 assert pg_temp.as_role('authenticated',manager,format(cfg,ride,version,false,''))='true'::jsonb;
 assert pg_temp.as_role('anon',null,format(put,ride,version,req,rider))=rec;
 assert pg_temp.as_role('anon',null,format('select public.participation_receipt(%L,%L,%L)',ride,version,req))=rec;
 update public.rides set starts_at=now()-interval '10 days' where id=ride::uuid;
 response := pg_temp.as_role('authenticated',manager,'select public.past_participation_desks(null,null)');
 assert response->'rides'->0->>'rideId'=ride, response::text;
 assert (response->'rides'->0) ?& array['title','startsAt'];
 assert not ((response->'rides'->0) ?| array['participantName','contact','reference','declaration']);
 assert pg_temp.as_role('authenticated',member,'select public.past_participation_desks(null,null)')->'rides'='[]';
 assert pg_temp.as_role('anon',null,'select public.past_participation_desks(null,null)') ? 'error';
 desk := pg_temp.as_role('authenticated',manager,format(get,ride));
 assert desk->'ride'->>'rideId'=ride and not (desk->'ride'->>'mayOpen')::boolean;
 assert jsonb_array_length(desk->'records')=25;
end $$;
rollback;
