-- Synthetic ordinary chat + Home Safe receipts. Safe to rerun; no delivery worker.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
set local timezone = 'Pacific/Honolulu';

create function pg_temp.person(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.person(i), 'homesafe-'||i||'@example.invalid', now() from generate_series(1,8) i;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.person(i), c.id, 'Synthetic '||i, 'full', 'approved', current_date
from generate_series(1,8) i, public.chapters c where c.slug='west';

-- Execute the actual RPC as the authenticated client. Restore role and claim after each call.
create function pg_temp.as_member(who uuid, command text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub',who::text,true);
  set local role authenticated;
  execute command into result;
  reset role;
  perform set_config('request.jwt.claim.sub','',true);
  return result;
end $$;
create function pg_temp.send(who uuid, k uuid, targets uuid[], t timestamptz) returns jsonb language sql as $$
  select pg_temp.as_member(who,format('select public.send_home_safe(%L,%L::uuid[],%L::timestamptz)',k,targets,t))
$$;
create function pg_temp.receipt(who uuid,k uuid) returns jsonb language sql as $$
  select pg_temp.as_member(who,format('select public.home_safe_receipt(%L)',k))
$$;
create function pg_temp.refused(who uuid,k uuid,targets uuid[],t timestamptz,reason text) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.send(who,k,targets,t);
  exception when raise_exception then
    assert sqlerrm=reason, format('Expected %s, got %s',reason,sqlerrm);
    return;
  end;
  raise exception 'Unexpected success, expected %',reason;
end $$;

-- A room is one destination regardless of its membership. Use the authenticated RPCs
-- and the ordinary messages themselves to verify ordering, deduplication and rollback.
savepoint room_fixture;
create function pg_temp.send_rooms(who uuid,k uuid,people uuid[],rooms text[],t timestamptz)
returns jsonb language sql as $$
  select pg_temp.as_member(who,format('select public.send_home_safe_v2(%L,%L::uuid[],%L::text[],%L::timestamptz)',k,people,rooms,t))
$$;
do $$
declare
  a uuid:=pg_temp.person(1); b uuid:=pg_temp.person(2); k uuid:=gen_random_uuid();
  direct_key uuid:=gen_random_uuid(); room_key uuid:=gen_random_uuid();
  t timestamptz:=date_trunc('milliseconds',clock_timestamp()); both_rooms text[]:=array['family','club'];
  ids uuid[]:=array[b,pg_temp.person(3),pg_temp.person(4),pg_temp.person(5),pg_temp.person(6)];
  receipt jsonb; item jsonb; legacy jsonb; room_only jsonb; invalid text[]; original_count int;
begin
  assert to_regprocedure('public.send_home_safe_v2(uuid,uuid[],text[],timestamptz)') is not null,
    'Home Safe must accept rooms and individuals in the same send';
  assert not has_function_privilege('anon','public.send_home_safe_v2(uuid,uuid[],text[],timestamptz)','EXECUTE');
  legacy:=pg_temp.send(a,direct_key,array[b],t);
  assert pg_temp.send_rooms(a,direct_key,array[b],'{}',t)=legacy and not legacy?'version';
  receipt:=pg_temp.send_rooms(a,k,ids,both_rooms,t);
  assert receipt->'version'='2'::jsonb and receipt->'total'='7'::jsonb;
  assert jsonb_array_length(receipt->'items')=7;
  assert receipt#>>'{items,0,recipient_id}'=b::text and receipt#>>'{items,5,room_kind}'='club'
    and receipt#>>'{items,6,room_kind}'='family';
  for item in select value from jsonb_array_elements(receipt->'items') where value?'room_kind' loop
    assert item->>'outcome'='saved' and item->'recipient_id'='null'::jsonb;
    assert exists(select from public.messages m join public.conversations c on c.id=m.conversation_id
      where c.id=(item->>'conversation_id')::uuid and c.kind::text=item->>'room_kind'
        and m.id=(item->>'message_id')::uuid and m.body=private.home_safe_body(t) and m.author_id=a);
  end loop;
  assert pg_temp.send_rooms(a,k,ids,array['club','family'],t)=receipt and pg_temp.receipt(a,k)=receipt;
  assert pg_temp.receipt(b,k) is null;
  assert (select count(*) from public.messages where author_id=a)=8;
  begin
    perform pg_temp.send_rooms(a,k,ids,array['club'],t);
    raise exception 'Changed rooms replayed';
  exception when raise_exception then assert sqlerrm='This check-in request was already used for different details.'; end;
  room_only:=pg_temp.send_rooms(a,room_key,'{}',array['family'],t);
  assert room_only->'total'='1'::jsonb and room_only#>>'{items,0,room_kind}'='family';
  -- One invalid destination invalidates everything, including the ordinary room message.
  select count(*) into original_count from public.messages where author_id=a;
  perform pg_temp.as_member(b,format('select to_jsonb(public.set_block(%L,true)::text)',a));
  begin
    perform pg_temp.send_rooms(a,gen_random_uuid(),array[b],both_rooms,t);
    raise exception 'Blocked recipient accepted';
  exception when raise_exception then assert sqlerrm='Your recipients changed. Review who you’re messaging.'; end;
  foreach invalid slice 1 in array array[['group','club'],['club','club'],['club',null]] loop
    begin
      perform pg_temp.send_rooms(a,gen_random_uuid(),'{}',invalid,t);
      raise exception 'Invalid room accepted';
    exception when raise_exception then assert sqlerrm='Choose Whole club or Family chat once each.'; end;
  end loop;
  update public.members set posting_rules_accepted_on=null where id=a;
  begin
    perform pg_temp.send_rooms(a,gen_random_uuid(),'{}',both_rooms,t);
    raise exception 'Room send ignored posting rules';
  exception when raise_exception then assert sqlerrm='Agree to the club rules for chats and posts first.'; end;
  update public.members set status='family',posting_rules_accepted_on=current_date where id=a;
  begin
    perform pg_temp.send_rooms(a,gen_random_uuid(),'{}',array['family'],t);
    raise exception 'Room send expanded sender eligibility';
  exception when raise_exception then assert sqlerrm='Only approved members can do that.'; end;
  update public.members set status='full' where id=a;
  begin
    perform pg_temp.send_rooms(a,gen_random_uuid(),'{}',both_rooms,t-interval '31 minutes');
    raise exception 'Expired room send accepted';
  exception when raise_exception then assert sqlerrm='This check-in is too old to send. Check your chats before starting again.'; end;
  assert (select count(*) from public.messages where author_id=a)=original_count;
  delete from public.messages where id=(room_only#>>'{items,0,message_id}')::uuid;
  assert pg_temp.receipt(a,room_key)#>'{items,0}'=(room_only#>'{items,0}')||'{"outcome":"removed","message_id":null}'::jsonb;
  delete from public.conversations where kind='family';
  assert pg_temp.receipt(a,room_key)#>'{items,0}'='{"recipient_id":null,"conversation_id":null,"message_id":null,"outcome":"unavailable"}'::jsonb
    and pg_temp.receipt(a,room_key)->'version'='2'::jsonb;
  k:=gen_random_uuid();
  begin
    perform pg_temp.send_rooms(a,k,array[pg_temp.person(7)],both_rooms,t);
    raise exception 'Missing room accepted';
  exception when raise_exception then assert sqlerrm='That chat is unavailable. Review where you’re sending.'; end;
  assert pg_temp.receipt(a,k) is null and not exists(select from public.conversations c
    where c.direct_key=a::text||':'||pg_temp.person(7)::text);
end $$;
rollback to savepoint room_fixture;

-- A historical ordinary direct_key may exist with an incomplete or unexpected membership.
-- Put the malformed DM last so rejecting it must undo the first recipient's successful work.
savepoint membership_fixture;
do $$
declare
  sender uuid := pg_temp.person(4); first_target uuid := pg_temp.person(5);
  last_target uuid := pg_temp.person(6); outsider uuid := pg_temp.person(7);
  k uuid := gen_random_uuid(); t timestamptz := clock_timestamp(); chat uuid; result jsonb;
  changed constant text := 'Your recipients changed. Review who you’re messaging.';
begin
  set constraints all immediate;
  insert into public.push_devices(token,member_id,platform) select
    'ExponentPushToken[home-safe-pair-'||id||']',id,'android' from unnest(array[first_target,last_target,outsider]) id;
  chat := (pg_temp.as_member(sender,format('select to_jsonb(public.open_direct_chat(%L))',last_target))#>>'{}')::uuid;
  delete from public.conversation_members where conversation_id=chat and member_id=last_target;
  perform pg_temp.refused(sender,k,array[last_target,first_target],t,changed);
  insert into public.conversation_members(conversation_id,member_id) values(chat,outsider);
  perform pg_temp.refused(sender,k,array[last_target,first_target],t,changed);
  insert into public.conversation_members(conversation_id,member_id) values(chat,last_target);
  perform pg_temp.refused(sender,k,array[last_target,first_target],t,changed);

  assert pg_temp.receipt(sender,k) is null;
  assert not exists(select from private.home_safe_items where owner_id=sender and request_id=k);
  assert not exists(select from public.messages where author_id=sender);
  assert not exists(select from public.chat_reads where member_id=sender);
  assert not exists(select from public.conversations where direct_key=sender::text||':'||first_target::text);
  assert not exists(select from private.push_outbox where member_id in (first_target,last_target,outsider));

  -- The same unconsumed key now succeeds with exactly the intended two direct-chat audiences.
  delete from public.conversation_members where conversation_id=chat and member_id=outsider;
  result := pg_temp.send(sender,k,array[last_target,first_target],t);
  assert result#>>'{items,0,outcome}'='saved' and result#>>'{items,1,outcome}'='saved';
  assert (select count(*) from private.push_outbox where member_id in (first_target,last_target))=2;
  assert not exists(select from private.push_outbox where member_id=outsider);
end $$;
rollback to savepoint membership_fixture;

do $$
declare a uuid := pg_temp.person(1); b uuid := pg_temp.person(2); c uuid := pg_temp.person(3);
  k uuid := gen_random_uuid(); t timestamptz := date_trunc('millisecond',clock_timestamp());
  receipt jsonb; item jsonb; m uuid; chat uuid; observed text;
begin
  assert pg_temp.receipt(a,k) is null, 'check does not send';
  insert into public.push_devices(token,member_id,platform)
    select 'ExponentPushToken[home-safe-'||i||']',pg_temp.person(i),'android' from generate_series(1,4) i;
  insert into public.push_devices(token,member_id,platform) values('ExponentPushToken[home-safe-second-device]',b,'android');
  receipt := pg_temp.send(a,k,array[c,b],t + interval '123 microseconds');
  assert receipt->>'request_id'=k::text and (receipt->>'declared_at')::timestamptz=t
    and (receipt->>'recorded_at')::timestamptz between t-interval '1 second' and clock_timestamp()
    and receipt->'total'='2'::jsonb and jsonb_array_length(receipt->'items')=2;
  assert receipt#>>'{items,0,recipient_id}'=b::text and receipt#>>'{items,1,recipient_id}'=c::text;
  for item in select value from jsonb_array_elements(receipt->'items') loop
    assert item->>'outcome'='saved';
    assert (select count(*) from public.conversation_members where conversation_id=(item->>'conversation_id')::uuid)=2;
    assert (select body from public.messages where id=(item->>'message_id')::uuid)=
      E'I''m home safe.\nChecked in at '||to_char(t at time zone 'Australia/Melbourne','HH24:MI "on" DD/MM/YYYY')||' (Melbourne time).';
  end loop;
  select encode(fingerprint,'hex') into observed from private.home_safe_requests where owner_id=a and request_id=k;
  assert observed=encode(sha256(convert_to('[1,["'||b||'","'||c||'"],"'||
    to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')||'"]','UTF8')),'hex');
  assert pg_temp.send(a,k,array[b,c],t)=receipt;
  assert pg_temp.receipt(a,k)=receipt and pg_temp.receipt(b,k) is null;
  perform pg_temp.refused(a,k,array[b],t,'This check-in request was already used for different details.');
  perform pg_temp.refused(a,k,array[b,c],t-interval '1 millisecond','This check-in request was already used for different details.');
  set constraints all immediate;
  assert (select count(*) from private.push_outbox o join public.messages m on o.dedupe_key='chat:'||m.id where m.author_id=a)=2;
  assert (select bool_and(o.member_id in (b,c) and o.status='held') from private.push_outbox o
    join public.messages m on o.dedupe_key='chat:'||m.id where m.author_id=a);
  perform pg_temp.as_member(c,'select to_jsonb(public.save_notification_prefs(true,true,false,true,true,false)::text)');
  item := pg_temp.send(a,gen_random_uuid(),array[c],t)#>'{items,0}';
  assert not exists(select from private.push_outbox where dedupe_key='chat:'||(item->>'message_id'));
  perform pg_temp.as_member(c,format('select to_jsonb(public.set_block(%L,true)::text)',a));
  assert pg_temp.send(a,k,array[b,c],t)#>'{items,1}'='{"recipient_id":null,"conversation_id":null,"message_id":null,"outcome":"unavailable"}'::jsonb;
  perform pg_temp.refused(a,gen_random_uuid(),array[c],t,'Your recipients changed. Review who you’re messaging.');
  perform pg_temp.as_member(c,format('select to_jsonb(public.set_block(%L,false)::text)',a));
  item := receipt#>'{items,0}'; m := (item->>'message_id')::uuid; chat := (item->>'conversation_id')::uuid;
  update public.messages set body='An ordinary edit' where id=m;
  assert pg_temp.receipt(a,k)=receipt;
  delete from public.conversation_members where conversation_id=chat and member_id=b;
  assert pg_temp.receipt(a,k)#>'{items,0}'='{"recipient_id":null,"conversation_id":null,"message_id":null,"outcome":"unavailable"}'::jsonb;
  insert into public.conversation_members(conversation_id,member_id) values(chat,b);
  perform pg_temp.as_member(a,format('select to_jsonb(public.remove_message(%L)::text)',m));
  assert pg_temp.receipt(a,k)#>'{items,0}'=item||'{"message_id":null,"outcome":"removed"}'::jsonb;
  delete from public.messages where id=m;
  assert pg_temp.send(a,k,array[b,c],t)#>'{items,0}'=item||'{"message_id":null,"outcome":"removed"}'::jsonb;
  insert into public.messages(id,conversation_id,author_id,body) values(m,chat,a,'Synthetic replacement row');
  assert pg_temp.receipt(a,k)#>'{items,0}'=item||'{"message_id":null,"outcome":"removed"}'::jsonb;
  delete from public.conversations where id=chat;
  perform pg_temp.as_member(a,format('select to_jsonb(public.open_direct_chat(%L))',b));
  assert pg_temp.receipt(a,k)#>'{items,0}'=item||'{"conversation_id":null,"message_id":null,"outcome":"removed"}'::jsonb;
  assert pg_temp.send(b,k,array[a],t)->>'request_id'=k::text, 'owner namespace';
  perform pg_temp.as_member(b,'select to_jsonb(public.delete_my_account()::text)');
  assert exists(select from public.members where id=b) and not exists(select from auth.users where id=b);
  -- Real erasure leaves a protected Former member row but nulls its historical auth identity.
  assert not exists(select from private.home_safe_requests where owner_id=b);
  assert pg_temp.send(a,k,array[b,c],t)#>'{items,0}'='{"recipient_id":null,"conversation_id":null,"message_id":null,"outcome":"unavailable"}'::jsonb;
  perform pg_temp.refused(a,gen_random_uuid(),array[b],t,'Your recipients changed. Review who you’re messaging.');
  perform pg_temp.refused(b,k,array[a],t,'Your account or access changed.');
end $$;
-- Shape, inclusive time boundaries, schema/grants, and current owner/recipient rules.
do $$
declare
  a uuid:=pg_temp.person(1); c uuid:=pg_temp.person(3); d uuid:=pg_temp.person(4);
  k uuid:=gen_random_uuid(); future uuid:=pg_temp.person(90); t timestamptz:=clock_timestamp();
  ids uuid[]:=array[c,d,pg_temp.person(5),pg_temp.person(6),pg_temp.person(7)];
  n int; first jsonb; old_time timestamptz:='2026-06-30T14:00:00.000Z';
  old_payload text; role_name text; fn regprocedure;
  changed constant text:='Your recipients changed. Review who you’re messaging.';
  count_problem constant text:='Choose 1 to 5 members.';
begin
  for role_name in select unnest(array['anon','authenticated']) loop
    assert not has_any_column_privilege(role_name,'private.home_safe_requests','SELECT,INSERT,UPDATE,REFERENCES')
      and not has_any_column_privilege(role_name,'private.home_safe_items','SELECT,INSERT,UPDATE,REFERENCES');
    assert not has_table_privilege(role_name,'private.home_safe_requests','DELETE,TRUNCATE')
      and not has_table_privilege(role_name,'private.home_safe_items','DELETE,TRUNCATE');
    for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace='private'::regnamespace
      and (p.proname like '%home_safe%' or p.proname='lock_direct_pair') loop
      assert not has_function_privilege(role_name,fn,'EXECUTE'), fn::text;
    end loop;
    assert has_function_privilege(role_name,'public.send_home_safe(uuid,uuid[],timestamptz)','EXECUTE')=(role_name='authenticated');
    assert has_function_privilege(role_name,'public.home_safe_receipt(uuid)','EXECUTE')=(role_name='authenticated');
  end loop;
  begin
    set local role anon;
    perform public.home_safe_receipt(k);
    raise exception 'Anon could check a private receipt';
  exception when insufficient_privilege then null;
  end;
  assert (select bool_and(relrowsecurity) from pg_class where oid in
    ('private.home_safe_requests'::regclass,'private.home_safe_items'::regclass));
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attnum>0 and not attisdropped
    and attrelid='private.home_safe_requests'::regclass)=array['owner_id','request_id','fingerprint','declared_at','recorded_at','total'];
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attnum>0 and not attisdropped
    and attrelid='private.home_safe_items'::regclass)=array['owner_id','request_id','ordinal','recipient_id','conversation_id','message_id','room_kind'];
  perform pg_temp.refused(null,k,ids,t,'Sign in first.');
  perform pg_temp.refused(a,null,ids,t,'This check-in request is invalid.');
  perform pg_temp.refused(a,k,null,t,count_problem);
  perform pg_temp.refused(a,k,'{}',t,count_problem);
  perform pg_temp.refused(a,k,array_append(ids,pg_temp.person(8)),t,count_problem);
  perform pg_temp.refused(a,k,array[null::uuid],t,count_problem);
  perform pg_temp.refused(a,k,array[[c,d]],t,count_problem);
  perform pg_temp.refused(a,k,array[c,c],t,'Choose each member only once.');
  perform pg_temp.refused(a,k,array[a],t,changed);
  perform pg_temp.refused(a,k,array[future],t,changed);
  -- A separate approved synthetic roster entry without an auth row cannot receive a batch either.
  insert into public.members(id,chapter_id,full_name,status,approval)
  select future,id,'Synthetic roster only','full','approved' from public.chapters where slug='west';
  perform pg_temp.refused(a,k,array[future],t,changed);
  perform pg_temp.refused(a,k,ids,null,'The check-in time is invalid.');
  perform pg_temp.refused(a,k,ids,'infinity','The check-in time is invalid.');
  perform pg_temp.refused(a,k,ids,t-interval '31 minutes','This check-in is too old to send. Check your chats before starting again.');
  perform pg_temp.refused(a,k,ids,t+interval '3 minutes','The check-in time is ahead of the server. Check your phone’s clock.');
  perform private.home_safe_time_check(t-interval '30 minutes',t);
  perform private.home_safe_time_check(t+interval '2 minutes',t);
  assert private.home_safe_body('2026-12-03T00:00:00.000123+11:00')=
    E'I''m home safe.\nChecked in at 00:00 on 03/12/2026 (Melbourne time).';
  assert private.home_safe_body(old_time)=E'I''m home safe.\nChecked in at 00:00 on 01/07/2026 (Melbourne time).';
  first:=pg_temp.send(a,k,ids,t);
  assert first->'total'='5'::jsonb and jsonb_array_length(first->'items')=5;
  -- Age an already committed fixture receipt, preserving its exact canonical tuple.
  old_payload:='[1,'||array_to_json(ids)::text||',"2026-06-30T14:00:00.000Z"]';
  update private.home_safe_requests set declared_at=old_time,recorded_at=old_time,
    fingerprint=sha256(convert_to(old_payload,'UTF8')) where owner_id=a and request_id=k;
  assert pg_temp.send(a,k,ids,old_time)#>'{items}'=first->'items';
  -- Typed PostgreSQL inputs can share printed year digits while denoting different eras.
  perform pg_temp.refused(a,k,ids,'2026-06-30 14:00:00+00 BC','This check-in request was already used for different details.');
  assert pg_temp.receipt(a,k)#>'{items}'=first->'items';
  update public.members set posting_rules_accepted_on=null where id=a;
  assert pg_temp.send(a,k,ids,old_time)#>'{items}'=first->'items';
  perform pg_temp.refused(a,gen_random_uuid(),array[d],t-interval '31 minutes','This check-in is too old to send. Check your chats before starting again.');
  perform pg_temp.refused(a,gen_random_uuid(),array[d],t,'Agree to the club rules for chats and posts first.');
  update public.members set posting_rules_accepted_on=current_date where id=a;
  for n in 1..4 loop
    update public.members set
      approval=(case n when 3 then 'pending' when 4 then 'suspended' else 'approved' end)::public.approval_state,
      status=(case n when 1 then 'family' when 2 then 'introduced' else 'full' end)::public.member_status where id=d;
    perform pg_temp.refused(a,gen_random_uuid(),array[c,d],t,changed);
    assert pg_temp.receipt(a,k)#>>'{items,1,outcome}'='unavailable';
    perform pg_temp.refused(d,k,array[c],t,case when n=2 then 'Private chats open up once you’re an FNG.' else 'Only approved members can do that.' end);
    begin
      perform pg_temp.receipt(d,k);
      raise exception 'Owner access loss failed';
    exception when raise_exception then
      assert sqlerrm=(case when n=2 then 'Private chats open up once you’re an FNG.' else 'Only approved members can do that.' end);
    end;
  end loop;
  update public.members set approval='approved',status='full' where id=d;
  perform pg_temp.as_member(a,format('select to_jsonb(public.set_block(%L,true)::text)',d));
  perform pg_temp.refused(a,gen_random_uuid(),array[c,d],t,changed);
  -- The ordinary retained reported message survives author erasure while their private keys go.
  perform pg_temp.as_member(c,format('select to_jsonb(public.report_message(%L,%L))',first#>>'{items,0,message_id}','Synthetic review'));
  perform pg_temp.as_member(a,'select to_jsonb(public.delete_my_account()::text)');
  assert not exists(select from private.home_safe_requests where owner_id=a);
  assert (select count(*) from public.messages where author_id=a)=1;
  assert exists(select from public.messages where id=(first#>>'{items,0,message_id}')::uuid);
end $$;
rollback;
\echo 'PASS Home Safe ordinary messages, grants, exact retries and historical references'
