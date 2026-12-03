-- Private chat mutes: real RPCs, RLS and push enqueue/dispatch. No unread or safety changes.
\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
set plpgsql.check_asserts = on;
do $$ begin
  assert to_regprocedure('public.set_chat_mute(uuid,text)') is not null,
    'Chat mute RPC must exist before a member can silence a conversation';
end $$;

insert into auth.users(id,email,email_confirmed_at)
select ('00000000-0000-0000-0000-0000000000' || n)::uuid, n || '@mute.test', now()
from unnest(array['a1','a2','a3','a4','a5']) n;
insert into public.members(id,chapter_id,full_name,road_name,status,approval)
select ('00000000-0000-0000-0000-0000000000' || n)::uuid,
 (select id from public.chapters where slug='west'), name, name, 'full',
 case when n='a5' then 'pending'::public.approval_state else 'approved'::public.approval_state end
from (values ('a1','Sender'),('a2','Reader'),('a3','Officer'),('a4','Other'),('a5','Pending')) v(n,name);
insert into public.positions(member_id,chapter_id,role,started_on)
values('00000000-0000-0000-0000-0000000000a3',(select id from public.chapters where slug='west'),'secretary',private.club_date());
insert into public.push_devices(token,member_id,platform)
select 'ExponentPushToken[' || id || ']',id,'android' from public.members;
insert into public.conversations(id,kind,name,created_by) values('00000000-0000-0000-0000-0000000000b1','group','Mute parent','00000000-0000-0000-0000-0000000000a3');
insert into public.conversation_members(conversation_id,member_id)
select '00000000-0000-0000-0000-0000000000b1',id from public.members where approval='approved';

create function pg_temp.reader() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000a2'::uuid $$;
create function pg_temp.club() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000b1'::uuid $$;
create function pg_temp.value_as(who uuid, stmt text) returns text language plpgsql as $$
declare result text;
begin
 perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true);
 set local role authenticated;
 execute stmt into result;
 reset role;
 perform set_config('request.jwt.claim.sub','',true);
 return result;
end $$;
create function pg_temp.try_as(who uuid, stmt text) returns text language plpgsql as $$
begin
 perform pg_temp.value_as(who,stmt);
 return null;
exception when others then return sqlerrm;
end $$;
create function pg_temp.mute(chat uuid,duration text) returns jsonb language sql as $$
 select pg_temp.value_as(pg_temp.reader(),format('select public.set_chat_mute(%L,%L)',chat,duration))::jsonb;
$$;
create function pg_temp.send(chat uuid,body text) returns uuid language plpgsql as $$
declare msg uuid;
begin
 msg:=pg_temp.value_as('00000000-0000-0000-0000-0000000000a1',
   format('select public.send_message(%L,%L,''[]''::jsonb,null)',chat,body))::uuid;
 set constraints all immediate;
 set constraints all deferred;
 return msg;
end $$;

do $$
declare response jsonb; row jsonb; duration text; hours int;
begin
 foreach duration in array array['hour','eight_hours','week'] loop
  hours:=case duration when 'hour' then 1 when 'eight_hours' then 8 else 168 end;
  response:=pg_temp.mute(pg_temp.club(),duration);
  row:=response->'mutes'->0;
  assert response->>'memberId'=pg_temp.reader()::text,'response is bound to the caller';
  assert abs(extract(epoch from ((row->>'mutedUntil')::timestamptz-(response->>'serverNow')::timestamptz))-hours*3600)<1,
    'deadlines come from server time with the selected duration';
  assert row->>'chatId'=pg_temp.club()::text and row->>'forever'='false';
  assert not private.chat_is_muted(pg_temp.reader(),pg_temp.club(),(row->>'mutedUntil')::timestamptz)
    and private.chat_is_muted(pg_temp.reader(),pg_temp.club(),(row->>'mutedUntil')::timestamptz-interval '1 microsecond'),
    'finite mute expires exactly at the server deadline';
 end loop;
 response:=pg_temp.mute(pg_temp.club(),'forever');
 assert response->'mutes'->0->>'forever'='true' and response->'mutes'->0->>'mutedUntil' is null;
 response:=pg_temp.mute(pg_temp.club(),'off');
 assert response->'mutes'='[]'::jsonb,'off removes the active mute';
 assert pg_temp.try_as(pg_temp.reader(),format('select public.set_chat_mute(%L,''minutes'')',pg_temp.club()))
  ='Choose 1 hour, 8 hours, 1 week, until unmuted or Unmute.';
 assert pg_temp.try_as(pg_temp.reader(),format('select public.set_chat_mute(%L,null)',pg_temp.club()))
  ='Choose 1 hour, 8 hours, 1 week, until unmuted or Unmute.';
 assert pg_temp.try_as(null,format('select public.set_chat_mute(%L,''hour'')',pg_temp.club()))='Sign in first.';
 assert pg_temp.try_as('00000000-0000-0000-0000-0000000000a5',format('select public.set_chat_mute(%L,''bad'')',pg_temp.club()))
  ='Only approved members can do that.','access is checked before the duration';
 assert not has_function_privilege('anon','public.my_chat_mutes()','execute');
 assert not has_function_privilege('anon','public.set_chat_mute(uuid,text)','execute');
 assert not has_function_privilege('authenticated','private.chat_mute_cutoff(uuid,uuid,timestamp with time zone)','execute');
end $$;
\o
\echo 'Chat mute durations, caller identity and validation passed'
\o /dev/null

do $$
declare group_chat uuid; hidden uuid:=gen_random_uuid(); response jsonb;
begin
 group_chat:=pg_temp.value_as('00000000-0000-0000-0000-0000000000a3',
   format('select public.create_group_chat(''Private'',array[%L,%L]::uuid[])',pg_temp.reader(),'00000000-0000-0000-0000-0000000000a1'))::uuid;
 perform pg_temp.mute(group_chat,'forever');
 assert pg_temp.value_as(pg_temp.reader(),'select count(*) from private.chat_mutes')::int=2,'owner sees their own readable rows';
 assert pg_temp.value_as('00000000-0000-0000-0000-0000000000a3','select count(*) from private.chat_mutes')::int=0,'officers cannot inspect another member''s preferences';
 assert pg_temp.value_as('00000000-0000-0000-0000-0000000000a4','select count(*) from private.chat_mutes')::int=0;
 assert pg_temp.try_as(pg_temp.reader(),format('insert into private.chat_mutes(member_id,conversation_id) values(%L,%L)',pg_temp.reader(),hidden)) is not null;
 assert pg_temp.try_as(pg_temp.reader(),'delete from private.chat_mutes') is not null,'writes only through the caller-bound RPC';
 delete from public.conversation_members where conversation_id=group_chat and member_id=pg_temp.reader();
 response:=pg_temp.value_as(pg_temp.reader(),'select public.my_chat_mutes()')::jsonb;
 assert response->'mutes'='[]'::jsonb,'lost membership removes mute metadata from RPC';
 assert pg_temp.value_as(pg_temp.reader(),'select count(*) from private.chat_mutes')::int=1,'RLS also hides the formerly readable chat';
 assert pg_temp.try_as(pg_temp.reader(),format('select public.set_chat_mute(%L,''off'')',group_chat))='That’s a private group.';
 assert pg_temp.try_as(pg_temp.reader(),format('select public.set_chat_mute(%L,''hour'')',hidden))='No such chat.';
 delete from public.conversations where id=group_chat;
 assert not exists(select 1 from private.chat_mutes where conversation_id=group_chat),'conversation erase cascades';
end $$;

do $$
declare topic uuid; before_count int; msg uuid; before_reads jsonb; after_reads jsonb; response jsonb;
begin
 topic:=pg_temp.value_as('00000000-0000-0000-0000-0000000000a1',format('select public.start_topic(%L,''Muted topic'')',pg_temp.club()))::uuid;
 perform pg_temp.mute(pg_temp.club(),'off');
 perform pg_temp.send(pg_temp.club(),'Before parent mute');
 perform pg_temp.send(topic,'Before topic mute');
 update private.push_outbox set status='queued' where member_id=pg_temp.reader() and data->>'chatId'=pg_temp.club()::text;
 update private.push_outbox set status='held' where member_id=pg_temp.reader() and data->>'chatId'=topic::text;
 select count(*) into before_count from public.messages;
 select coalesce(jsonb_agg(r),'[]') into before_reads from public.chat_reads r where member_id=pg_temp.reader();
 perform pg_temp.mute(pg_temp.club(),'forever');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and data->>'chatId' in(pg_temp.club()::text,topic::text) and status in('queued','held')),
   'mute cancels both queued and held alerts, including topics';
 msg:=pg_temp.send(pg_temp.club(),'Muted ordinary message');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg),'ordinary enqueue is silent';
 msg:=pg_temp.send(topic,'@Reader @everyone muted tag');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg),'named and everyone tags in inherited mute are silent';
 assert exists(select 1 from private.push_outbox where member_id='00000000-0000-0000-0000-0000000000a4' and dedupe_key='chat:'||msg),'other members still hear the same message';
 assert (select count(*) from public.messages)=before_count+2,'all messages are preserved';
 assert pg_temp.value_as(pg_temp.reader(),format('select count(*) from public.messages where id=%L',msg))::int=1,'muted messages remain readable';
 select coalesce(jsonb_agg(r),'[]') into after_reads from public.chat_reads r where member_id=pg_temp.reader();
 assert before_reads=after_reads,'muting never marks messages read';
 perform pg_temp.mute(pg_temp.club(),'off');
 msg:=pg_temp.send(topic,'Inherited history stays quiet');
 assert (select body from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg)='Sender: Inherited history stays quiet',
   'parent unmute alone prevents topic history replay even without a topic preference';
 perform pg_temp.mute(pg_temp.club(),'forever');
 perform pg_temp.mute(topic,'forever');
 perform pg_temp.mute(pg_temp.club(),'off');
 msg:=pg_temp.send(pg_temp.club(),'Parent is audible');
 assert exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg);
 msg:=pg_temp.send(topic,'Topic remains silent');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg),'independent topic mute survives parent unmute';
 perform pg_temp.mute(topic,'off');
 msg:=pg_temp.send(topic,'Only fresh topic line');
 assert (select body from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg)='Sender: Only fresh topic line',
   'unmute never replays muted history in a notification stack';
end $$;
\o
\echo 'Private ownership, lost access, messages, tags, parent/topic inheritance and unread preservation passed'
\o /dev/null

do $$
declare msg uuid; response jsonb; safety_id bigint; held_id bigint; queued_id bigint;
begin
 -- Expiry must also retain a cutoff. Seed past server time instead of sleeping an hour.
 perform pg_temp.mute(pg_temp.club(),'hour');
 msg:=pg_temp.send(pg_temp.club(),'During expired mute');
 update public.messages set created_at=clock_timestamp()-interval '2 minutes' where conversation_id=pg_temp.club();
 update private.chat_mutes set muted_until=clock_timestamp()-interval '1 minute',suppress_before=clock_timestamp()-interval '3 minutes'
  where member_id=pg_temp.reader() and conversation_id=pg_temp.club();
 assert (pg_temp.value_as(pg_temp.reader(),'select public.my_chat_mutes()')::jsonb)->'mutes'='[]'::jsonb;
 msg:=pg_temp.send(pg_temp.club(),'After automatic expiry');
 assert (select body from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg)='Sender: After automatic expiry';
 perform pg_temp.mute(pg_temp.club(),'off');
 msg:=pg_temp.send(pg_temp.club(),'Second audible line');
 assert (select body from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg)=E'Sender: After automatic expiry\nSender: Second audible line',
  'unmuting an already expired preference does not suppress newly audible history';
 -- Queue dispatch independently rechecks legacy/prepared work (not only the enqueue trigger).
 perform pg_temp.mute(pg_temp.club(),'forever');
 insert into private.app_settings(key,value) values('push_enabled','true') on conflict(key) do update set value='true';
 update private.push_outbox set status='skipped' where status in('queued','held');
 insert into private.push_outbox(member_id,dedupe_key,title,body,data) values
  (pg_temp.reader(),'mute-recheck-chat','Chat','old',jsonb_build_object('kind','chat','chatId',pg_temp.club())) returning id into queued_id;
 insert into private.push_outbox(member_id,dedupe_key,title,body,data,status) values
  (pg_temp.reader(),'mute-recheck-tag','Tag','old',jsonb_build_object('kind','tag','chatId',pg_temp.club()),'held') returning id into held_id;
 insert into private.push_outbox(member_id,dedupe_key,title,body,data) values
  (pg_temp.reader(),'mute-safety','Ride emergency','Safety',jsonb_build_object('kind','emergency','chatId',pg_temp.club())) returning id into safety_id;
 response:=public.push_take(1000);
 assert (select status from private.push_outbox where id=queued_id)='skipped','queued chat is rechecked before claim';
 assert (select status from private.push_outbox where id=held_id)='skipped','held tags are cancelled on recheck';
 assert jsonb_array_length(response->'messages')=1 and (response->'messages'->0->>'id')::bigint=safety_id,'ride safety dispatch is untouched';
 assert response->'messages'->0->>'sound'='harley','existing sound contract remains intact';
 perform pg_temp.mute(pg_temp.club(),'off');
 insert into private.push_outbox(member_id,dedupe_key,title,body,data,created_at) values
  (pg_temp.reader(),'mute-old-requeued','Chat','old',jsonb_build_object('kind','tag','chatId',pg_temp.club()),clock_timestamp()-interval '1 day');
 response:=public.push_take(1000);
 assert jsonb_array_length(response->'messages')=0,'old muted rows cannot replay even after unmute';
 -- Existing global notification settings continue applying after unmute.
 insert into public.notification_prefs(member_id,chat_messages,chat_tags) values(pg_temp.reader(),false,false)
 on conflict(member_id) do update set chat_messages=false,chat_tags=false;
 msg:=pg_temp.send(pg_temp.club(),'@Reader global settings still win');
 assert not exists(select 1 from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg);
end $$;

do $$
declare msg uuid;
begin
 update public.notification_prefs set chat_messages=true,chat_tags=true where member_id=pg_temp.reader();
 perform pg_temp.mute(pg_temp.club(),'forever');
 perform pg_temp.mute(pg_temp.club(),'off');
 msg:=pg_temp.send(pg_temp.club(),'Fresh after unmute in the same transaction');
 perform public.push_take(1000);
 assert (select status from private.push_outbox where member_id=pg_temp.reader() and dedupe_key='chat:'||msg)='sending',
  'dispatch uses message time, not a transaction-start timestamp from before unmute';
end $$;

do $$
begin
 perform pg_temp.mute(pg_temp.club(),'forever');
 update public.members set approval='declined' where id=pg_temp.reader();
 assert pg_temp.value_as(pg_temp.reader(),'select count(*) from private.chat_mutes')::int=0,'suspension hides preferences';
 assert pg_temp.try_as(pg_temp.reader(),'select public.my_chat_mutes()')='Only approved members can do that.';
 delete from auth.users where id=pg_temp.reader();
 assert not exists(select 1 from private.chat_mutes where member_id=pg_temp.reader()),'account deletion erases retained preferences despite anonymised member row';
 assert pg_temp.try_as(pg_temp.reader(),'select public.my_chat_mutes()')='Only approved members can do that.','old caller identity cannot read after erasure';
end $$;
\o
\echo 'CHAT MUTE CHECKS PASSED: expiry, dispatch, safety/global compatibility and account erasure'
