-- Synthetic RPC cases; runs in an isolated database, never against member data.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.av_id(k text) returns uuid language sql immutable as $$select md5('availability:'||k)::uuid$$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.av_id(k),k||'@availability.example',now() from unnest(array['owner','reader','north','family','pending','fresh','introduced','legacy'])k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.av_id(k),(select id from public.chapters where slug=case when k='north' then 'north' else 'west' end),k,
case when k in ('family','introduced','legacy') then k else 'full' end::public.member_status,
case when k='pending' then 'pending' else 'approved' end::public.approval_state,case when k='fresh' then null else current_date end
from unnest(array['owner','reader','north','family','pending','fresh','introduced','legacy'])k;
create function pg_temp.av_as(who text,stmt text) returns jsonb language plpgsql as $$declare result jsonb;begin
 perform set_config('request.jwt.claim.sub',pg_temp.av_id(who)::text,true);set local role authenticated;execute stmt into result;reset role;perform set_config('request.jwt.claim.sub','',true);return result;
end$$;
create function pg_temp.av_try(who text,stmt text) returns text language plpgsql as $$begin perform pg_temp.av_as(who,stmt);return 'ok';exception when others then return sqlerrm;end$$;
create function pg_temp.av_input() returns jsonb language sql as $$select jsonb_build_object('kind','ride','note','A short ride','audience_chapter_id',(select id from public.chapters where slug='west'),'duration_hours',1)$$;
do $$declare r jsonb;who text;problem text;begin
 r:=pg_temp.av_as('owner',format('select public.member_availability_save(%L,0)',pg_temp.av_input()));
 assert r->>'owner_id'=pg_temp.av_id('owner')::text and (r->>'revision')::int=1;
 assert (r->>'expires_at')::timestamptz-(r->>'started_at')::timestamptz=interval '1 hour';
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=1;
 foreach who in array array['north','family','pending'] loop assert jsonb_array_length(pg_temp.av_as(who,'select public.member_availability_list()'))=0,who;end loop;
 foreach who in array array['introduced','legacy'] loop assert jsonb_array_length(pg_temp.av_as(who,'select public.member_availability_list()'))=1,who;end loop;
 assert pg_temp.av_try('owner',format('select public.member_availability_save(%L,0)',pg_temp.av_input()))='Your availability changed. Refresh before trying again.';
 assert pg_temp.av_try('owner',format('select public.member_availability_save(%L,1)',pg_temp.av_input()))='End your current availability before posting another note.';
 assert pg_temp.av_try('reader','select public.member_availability_end(1)')='Your availability changed. Refresh before trying again.';
 foreach who in array array['family','pending'] loop assert pg_temp.av_try(who,format('select public.member_availability_save(%L,0)',pg_temp.av_input()))='Only approved members can do that.';end loop;
 assert pg_temp.av_try('fresh',format('select public.member_availability_save(%L,0)',pg_temp.av_input()))='Agree to the club rules for chats and posts first.';
 assert not has_table_privilege('authenticated','public.member_availability','SELECT');
 assert not has_table_privilege('authenticated','public.member_availability','INSERT');
 assert not has_function_privilege('anon','public.member_availability_list()','EXECUTE');
 assert not has_function_privilege('authenticated','private.availability_member(boolean)','EXECUTE');
end$$;
do $$declare r jsonb;patch jsonb;begin
 insert into public.member_blocks values(pg_temp.av_id('owner'),pg_temp.av_id('reader'),now());
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=0;
 delete from public.member_blocks where blocker_id=pg_temp.av_id('owner');
 insert into public.member_blocks values(pg_temp.av_id('reader'),pg_temp.av_id('owner'),now());
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=0;
 delete from public.member_blocks where blocker_id=pg_temp.av_id('reader');
 update public.members set chapter_id=(select id from public.chapters where slug='north') where id=pg_temp.av_id('owner');
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=0;
 update public.members set chapter_id=(select id from public.chapters where slug='west') where id=pg_temp.av_id('owner');
 r:=pg_temp.av_as('owner','select public.member_availability_end(1)');assert (r->>'revision')::int=2 and r->>'ended_at' is not null;
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=0;
 assert jsonb_array_length(pg_temp.av_as('owner','select public.member_availability_list()'))=1;
 foreach patch in array array['{"duration_hours":25}'::jsonb,'{"duration_hours":2}'::jsonb,'{"duration_hours":null}'::jsonb,'{"duration_hours":"1"}'::jsonb,'{"kind":"location"}'::jsonb,'{"note":" "}'::jsonb,jsonb_build_object('note',repeat('🐱',161)),jsonb_build_object('audience_chapter_id',(select id from public.chapters where slug='north'))] loop
  assert pg_temp.av_try('owner',format('select public.member_availability_save(%L,2)',pg_temp.av_input()||patch))<>'ok',patch::text;
 end loop;
 assert pg_temp.av_try('owner',format('select public.member_availability_save(%L,2)',pg_temp.av_input()-'audience_chapter_id'))='Choose your chapter or the whole club.';
 r:=pg_temp.av_as('owner',format('select public.member_availability_save(%L,2)',pg_temp.av_input()||'{"audience_chapter_id":null,"duration_hours":24}'::jsonb));assert (r->>'revision')::int=3;
 assert jsonb_array_length(pg_temp.av_as('north','select public.member_availability_list()'))=1;
 assert pg_temp.av_try('owner','select public.member_availability_end(1)')='Your availability changed. Refresh before trying again.';
 update public.member_availability set started_at=now()-interval '24 hours',expires_at=now() where owner_id=pg_temp.av_id('owner');
 assert jsonb_array_length(pg_temp.av_as('north','select public.member_availability_list()'))=0;
 r:=pg_temp.av_as('owner',format('select public.member_availability_save(%L,3)',pg_temp.av_input()));assert (r->>'revision')::int=4;
 update public.members set approval='suspended' where id=pg_temp.av_id('owner');
 assert jsonb_array_length(pg_temp.av_as('reader','select public.member_availability_list()'))=0;
 assert jsonb_array_length(pg_temp.av_as('owner','select public.member_availability_list()'))=0;
 assert pg_temp.av_try('owner','select public.member_availability_end(4)')='Only approved members can do that.';
 update public.members set approval='approved' where id=pg_temp.av_id('owner');
 delete from auth.users where id=pg_temp.av_id('owner');
 assert jsonb_array_length(pg_temp.av_as('owner','select public.member_availability_list()'))=0;
 assert pg_temp.av_try('owner',format('select public.member_availability_save(%L,0)',pg_temp.av_input()))='Only approved members can do that.';
end$$;
rollback;
\echo 'Availability authority, expiry, explicit choice and stale-write cases pass'
