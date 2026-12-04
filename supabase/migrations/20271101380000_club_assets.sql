-- G04 V1. Only the technical Bus subject exists before a deliberate registration.
begin;
create function private.club_asset_whitespace() returns text language sql immutable set search_path='' as $$
  select U&' \0009\000A\000B\000C\000D\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
$$;
create function private.club_asset_trim(s text) returns text language sql immutable strict set search_path='' as $$
  select btrim(s,private.club_asset_whitespace())
$$;
create function private.club_asset_norm(s text) returns text language sql immutable strict set search_path='' as $$
  select translate(private.club_asset_trim(s),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz')
$$;
create table private.club_asset_subjects (
  id uuid primary key, source text not null check(source in ('managed','rusty_bus')),
  kind text not null check(kind in ('equipment','vehicle')), status text not null default 'active' check(status in ('active','retired')),
  label text not null check(label=private.club_asset_trim(label) and length(label) between 1 and 80),
  revision int not null default 1 check(revision>=1), created_at timestamptz not null,
  check ((source='rusty_bus')=(id='00000000-0000-4000-8000-000000000004')),
  check ((source='rusty_bus')=(private.club_asset_norm(label)='rusty bus')),
  check (source='managed' or (kind='vehicle' and status='active' and label='Rusty Bus'))
);
create unique index club_asset_label_key on private.club_asset_subjects ((private.club_asset_norm(label) collate "C"));
create unique index club_asset_external_key on private.club_asset_subjects(source) where source='rusty_bus';
insert into private.club_asset_subjects(id,source,kind,label,created_at)
values ('00000000-0000-4000-8000-000000000004','rusty_bus','vehicle','Rusty Bus',now());
create domain private.club_asset_day as date check (value between date '0001-01-01' and date '9999-12-31');
create table private.club_asset_positions (
  asset_id uuid primary key references private.club_asset_subjects check(asset_id<>'00000000-0000-4000-8000-000000000004'),
  custodian_id uuid, holder_id uuid, place text not null default 'unknown' check(place in ('unknown','member','store','recheck')),
  return_on private.club_asset_day, held boolean not null default false,
  meter_on private.club_asset_day, meter_km int check(meter_km between 0 and 2000000),
  check((place='member')=(holder_id is not null) and (place='member' or return_on is null)),
  check((meter_on is null)=(meter_km is null))
);
create table private.club_asset_offers (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references private.club_asset_positions,
  sender_id uuid, recipient_id uuid, source_place text not null, origin text not null,
  due_on private.club_asset_day, state text not null check(state in ('pending','received','declined','cancelled')),
  opened_at timestamptz not null, ended_at timestamptz,
  check(sender_id<>recipient_id),
  check((state='pending')=(ended_at is null) and (state<>'pending' or (sender_id is not null and recipient_id is not null))),
  check((origin='holder' and source_place='member') or (origin in ('store_operator','store_custodian') and source_place='store')
    or (origin='recovery_operator' and source_place in ('unknown','recheck')))
);
create unique index club_asset_pending_slot on private.club_asset_offers(asset_id) where state='pending';
create table private.club_asset_tasks (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references private.club_asset_subjects,
  kind text not null, type text not null, author_id uuid, instruction_author_id uuid,
  instruction text check(length(instruction)<=240), due_on private.club_asset_day, due_km int check(due_km between 0 and 2000000),
  state text not null, disposition text, finished_on private.club_asset_day,
  completion_note text check(length(completion_note)<=240), completion_author_id uuid,
  created_at timestamptz not null, updated_at timestamptz not null, unique(asset_id,id),
  check((kind='service' and type in ('routine','repair','inspection','other') and (due_on is not null or due_km is not null)) or
    (kind='flag' and type in ('damaged','missing_part','reading_needed','other') and instruction is null and instruction_author_id is null and due_on is null and due_km is null)),
  check((state='open' and finished_on is null and disposition is null) or
    (state='dismissed' and finished_on is null and disposition is not null and disposition in ('duplicate','entered_in_error','no_longer_needed')) or
    (kind='service' and state='done' and finished_on is not null and disposition is null) or
    (kind='flag' and state='resolved' and finished_on is not null and disposition is not null and disposition in ('checked','repaired','found'))),
  check((completion_note is null and completion_author_id is null) or
    (state='done' and asset_id='00000000-0000-4000-8000-000000000004'))
);
create index club_asset_open_tasks on private.club_asset_tasks(asset_id) where state='open';
create unique index club_asset_open_flags on private.club_asset_tasks(asset_id,author_id,type)
where state='open' and kind='flag' and author_id is not null;
create table private.club_asset_work (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references private.club_asset_positions,
  task_id uuid, kind text not null check(kind in ('routine','repair','inspection','other')),
  performed_on private.club_asset_day not null, note text check(length(note)<=240), author_id uuid,
  cost_cents int check(cost_cents between 0 and 10000000), cost_version bigint not null default 1 check(cost_version>=1), voided_at timestamptz,
  foreign key(asset_id,task_id) references private.club_asset_tasks(asset_id,id)
);
create unique index club_asset_linked_work on private.club_asset_work(task_id) where task_id is not null and voided_at is null;
create index club_asset_task_author on private.club_asset_tasks(author_id,asset_id) where author_id is not null;
create index club_asset_task_instruction_author on private.club_asset_tasks(instruction_author_id,asset_id) where instruction_author_id is not null;
create index club_asset_task_completion_author on private.club_asset_tasks(completion_author_id,asset_id) where completion_author_id is not null;
create index club_asset_work_author on private.club_asset_work(author_id,asset_id) where author_id is not null;
create table private.club_asset_events (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references private.club_asset_subjects,
  revision int not null check(revision>0), ordinal int not null check(ordinal in (0,1)), at timestamptz not null,
  action text not null check(action in ('register','rename','appoint','set_hold','retire','offer','accept','decline','cancel_offer','receive_store','identity_removed','set_meter','correct_meter','add_task','edit_task','flag','finish_task','resolve_flag','dismiss','reopen','log_work','void_work')),
  service_change jsonb,
  actor_id uuid, related_id uuid, from_id uuid, to_id uuid, from_place text check(from_place in ('unknown','store','member','recheck')),
  to_place text check(to_place in ('member','store')), origin text check(origin in ('holder','store_operator','store_custodian','recovery_operator')),
  held boolean, reason text check(reason in ('declined','by_sender','by_staff','appointment_changed','hold','storage','erasure')),
  unique(asset_id,revision,ordinal)
);
create table private.club_asset_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null, primary key(actor_id,request_id),
  target_member_id uuid, asset_id uuid, digest bytea, outcome jsonb,
  check((digest is null and target_member_id is null and outcome is null and asset_id is null) or
        (digest is not null and octet_length(digest)=32 and outcome is not null and asset_id is not null))
);
create index club_asset_receipt_target on private.club_asset_receipts(target_member_id,actor_id,request_id) where target_member_id is not null;
create index club_asset_custodian on private.club_asset_positions(custodian_id);
create index club_asset_holder on private.club_asset_positions(holder_id);
create index club_asset_sender on private.club_asset_offers(sender_id);
create index club_asset_recipient on private.club_asset_offers(recipient_id);
create index club_asset_actor on private.club_asset_events(actor_id);
create index club_asset_from on private.club_asset_events(from_id);
create index club_asset_to on private.club_asset_events(to_id);

create function private.club_asset_subject_identity() returns trigger language plpgsql set search_path='' as $$
begin
  if (old.id,old.source,old.kind,old.created_at) is distinct from (new.id,new.source,new.kind,new.created_at) then
    raise exception using errcode='23514',message='Immutable club asset identity'; end if;
  return new;
end $$;
create trigger club_asset_subject_identity before update of id,source,kind,created_at on private.club_asset_subjects
for each row execute function private.club_asset_subject_identity();
create function private.club_asset_vehicle_only() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select from private.club_asset_subjects where id=new.asset_id and kind='vehicle') then
    raise exception using errcode='23514',message='Kilometres require a vehicle'; end if;
  return new;
end $$;
create trigger club_asset_position_vehicle before insert or update of asset_id,meter_km on private.club_asset_positions
for each row when (new.meter_km is not null) execute function private.club_asset_vehicle_only();
create trigger club_asset_task_vehicle before insert or update of asset_id,due_km on private.club_asset_tasks
for each row when (new.due_km is not null) execute function private.club_asset_vehicle_only();

create function private.club_asset_eligible(person uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from auth.users u join public.members m on m.id=u.id
    where u.id=person and not u.is_anonymous and m.approval='approved' and m.status<>'family' and m.account_deleted_on is null)
$$;
create function private.club_asset_operator_for(person uuid) returns boolean language sql stable set search_path='' as $$
  select private.club_asset_eligible(person) and (
    exists(select from private.held_positions where member_id=person and role in
      ('president','vice_president','secretary','treasurer','sergeant_at_arms','road_captain')) or
    exists(select from private.duty_positions where member_id=person and role in ('nec_chair','nec_secretary','president')))
$$;
-- Most calls share the transaction's Melbourne day and use the existing office views. A long-lived
-- read or historical receipt replay can cross midnight. Resolve that uncommon case at the new day.
create function private.club_asset_operator_on(person uuid,day date) returns boolean language sql stable set search_path='' as $$
  select case when day=private.club_date() then
    case when person=auth.uid() then private.is_any_board() else private.club_asset_operator_for(person) end
  else private.club_asset_eligible(person) and exists(
    select from public.positions p where p.member_id=person and p.ended_on is null and (p.acting_until is null or p.acting_until>=day)
    and (p.role in ('president','vice_president','secretary','treasurer','sergeant_at_arms','road_captain') or
      (p.role in ('nec_chair','nec_secretary') and not exists(select from public.positions c where c.covers=p.id
        and c.ended_on is null and (c.acting_until is null or c.acting_until>=day))))) end
$$;
create function private.club_asset_caller() returns uuid language plpgsql stable set search_path='' as $$
declare who uuid:=auth.uid();
begin
  if not private.club_asset_eligible(who) then raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  return who;
end $$;
create function private.club_asset_name(person uuid, historical boolean default false) returns text language sql stable set search_path='' as $$
  select case when person is null then case when historical then 'Former member' else 'Not recorded' end
    when not private.club_asset_eligible(person) then case when historical then 'Member' else 'Needs checking' end
    when private.blocked_between(auth.uid(),person) then 'Member'
    else (select coalesce(nullif(private.club_asset_trim(road_name),''),
      substring(private.club_asset_trim(full_name) from ('^[^'||private.club_asset_whitespace()||']+')),
      'Member') from public.members where id=person) end
$$;
create function private.club_asset_origin(p private.club_asset_positions, person uuid, op boolean) returns text language sql stable set search_path='' as $$
  select case when not private.club_asset_eligible(person) then null
    when p.place='member' and p.holder_id=person then 'holder'
    when p.place='store' and op then 'store_operator' when p.place='store' and p.custodian_id=person then 'store_custodian'
    when p.place in ('unknown','recheck') and op then 'recovery_operator' end
$$;
create function private.club_asset_can_accept(p private.club_asset_positions,o private.club_asset_offers,who uuid,day date)
returns boolean language sql stable set search_path='' as $$
 select coalesce(o.state='pending' and o.recipient_id=who and not p.held and p.place=o.source_place and
   (o.due_on is null or o.due_on>=day) and private.club_asset_eligible(who) and private.club_asset_eligible(o.sender_id)
   and not private.blocked_between(o.sender_id,who) and (p.holder_id is null or not private.blocked_between(p.holder_id,who))
   and case o.origin when 'holder' then p.holder_id=o.sender_id when 'store_custodian' then p.custodian_id=o.sender_id
     else private.club_asset_operator_on(o.sender_id,day) end,false)
$$;

create function private.club_asset_input(p_op text, b jsonb, expected int) returns void language plpgsql immutable set search_path='' as $$
declare fields text; k text; v jsonb; s text; good boolean; n numeric; dt date;
begin
  fields:=case p_op when 'register' then 'label kind' when 'rename' then 'label' when 'appoint' then 'memberId'
    when 'set_hold' then 'held' when 'retire' then '' when 'offer' then 'recipientId dueOn' when 'accept' then 'offerId'
    when 'decline' then 'offerId' when 'cancel_offer' then 'offerId' when 'receive_store' then ''
    when 'set_meter' then 'km on' when 'correct_meter' then 'km on' when 'add_task' then 'type instruction dueOn dueKm'
    when 'edit_task' then 'type instruction dueOn dueKm taskId' when 'flag' then 'type'
    when 'finish_task' then 'taskId performedOn note costCents' when 'resolve_flag' then 'taskId on reason'
    when 'dismiss' then 'taskId reason' when 'reopen' then 'taskId'
    when 'log_work' then 'type performedOn note costCents' when 'set_work_cost' then 'workId expectedCostVersion costCents'
    when 'void_work' then 'workId' end;
  if fields is null or jsonb_typeof(b) is distinct from 'object' or
    (case when p_op in ('register','set_work_cost') then expected is not null else expected is null or expected<1 end)
    or not b ?& string_to_array(fields,' ') or b-string_to_array(fields,' ')<>'{}' then
    raise exception using errcode='22023',message='INVALID'; end if;
  for k,v in select * from jsonb_each(b) loop
    s:=v#>>'{}'; good:=true;
    case
    when k in ('recipientId','memberId','workId','taskId','offerId') then
      good:=(k='memberId' and v='null') or (jsonb_typeof(v)='string' and s~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and length(s)=36);
    when k='held' then good:=jsonb_typeof(v)='boolean';
    when k in ('dueOn','on','performedOn') then
      if v='null' then good:=k='dueOn' or p_op='correct_meter';
      else
        good:=jsonb_typeof(v)='string' and length(s)=10 and s~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
        if good then begin dt:=s::date; good:=dt between date '0001-01-01' and date '9999-12-31';
          exception when datetime_field_overflow or invalid_datetime_format then good:=false; end; end if;
      end if;
    when k in ('km','dueKm','costCents','expectedCostVersion') then
      if v='null' then good:=k in ('costCents','dueKm') or p_op='correct_meter';
      elsif jsonb_typeof(v)='number' then n:=s::numeric;
        good:=trunc(n)=n and n between (case when k='expectedCostVersion' then 1 else 0 end) and
          (case k when 'costCents' then 10000000 when 'expectedCostVersion' then 9007199254740991 else 2000000 end);
      else good:=false; end if;
    when k='label' then good:=jsonb_typeof(v)='string' and length(private.club_asset_trim(s)) between 1 and 80;
    when k in ('note','instruction') then good:=jsonb_typeof(v)='string' and length(s)<=240;
    when k='kind' then good:=s in ('vehicle','equipment');
    when k='type' then good:=case when p_op='flag' then s in ('damaged','missing_part','reading_needed','other') else s in ('routine','repair','inspection','other') end;
    when k='reason' then good:=case when p_op='dismiss' then s in ('duplicate','entered_in_error','no_longer_needed') else s in ('checked','repaired','found') end;
    end case;
    if good is not true then raise exception using errcode='22023', message='INVALID'; end if;
  end loop;
  if (p_op='correct_meter' and ((b->'km'='null')<>(b->'on'='null'))) or
    (p_op in ('add_task','edit_task') and b->'dueKm'='null' and b->'dueOn'='null') then
    raise exception using errcode='22023', message='INVALID'; end if;
end $$;

-- Called after the request, identities and subject are locked and authorization/revision have been checked.
create function private.club_asset_reopenable(t private.club_asset_tasks) returns boolean language sql stable set search_path='' as $$
  select t.state<>'open' and not exists(select from private.club_asset_work w where w.asset_id=t.asset_id and w.task_id=t.id and w.voided_at is null)
    and (t.kind<>'flag' or not exists(select from private.club_asset_tasks f where f.asset_id=t.asset_id
      and f.kind='flag' and f.state='open' and f.author_id=t.author_id and f.type=t.type))
$$;
create function private.club_asset_service(s private.club_asset_subjects,p private.club_asset_positions,op text,b jsonb,
  who uuid,stamp timestamptz,day date) returns jsonb language plpgsql volatile set search_path='' as $$
declare t private.club_asset_tasks; w private.club_asset_work; child uuid; reopen_id uuid; change jsonb; code text;
  reading_day date:=(b->>'on')::date; reading_km int:=(b->>'km')::numeric::int;
  due_day date:=(b->>'dueOn')::date; due_km_value int:=(b->>'dueKm')::numeric::int;
  performed date:=(b->>'performedOn')::date; cents int:=(b->>'costCents')::numeric::int;
  instruction_text text:=nullif(b->>'instruction',''); note_text text:=nullif(b->>'note','');
  disposition_text text:=b->>'reason'; newrev int;
begin
  if b?'taskId' then select * into t from private.club_asset_tasks where asset_id=s.id and id=(b->>'taskId')::uuid; end if;
  if b?'workId' then select * into w from private.club_asset_work where asset_id=s.id and id=(b->>'workId')::uuid; end if;
  code:=case
    when op in ('set_meter','correct_meter') and (s.kind<>'vehicle' or p.asset_id is null) then 'STATE'
    when op in ('set_meter','correct_meter') and reading_day>day then 'INVALID'
    when op in ('set_meter','correct_meter') and (p.meter_on,p.meter_km) is not distinct from (reading_day,reading_km) then 'STATE'
    when op='set_meter' and (reading_day<p.meter_on or reading_km<p.meter_km) then 'STATE'
    when op='flag' and exists(select from private.club_asset_tasks where asset_id=s.id and kind='flag' and state='open' and author_id=who and type=b->>'type') then 'STATE'
    when op in ('add_task','edit_task') and due_km_value is not null and s.kind<>'vehicle' then 'INVALID'
    when b?'taskId' and t.id is null then 'STATE'
    when op='reopen' and not private.club_asset_reopenable(t) then 'STATE'
    when op in ('edit_task','finish_task','resolve_flag','dismiss') and t.state<>'open' then 'STATE'
    when op in ('edit_task','finish_task') and t.kind<>'service' then 'STATE'
    when op='edit_task' and (t.type,t.instruction,t.due_on,t.due_km) is not distinct from (b->>'type',instruction_text,due_day,due_km_value) then 'STATE'
    when op='resolve_flag' and t.kind<>'flag' then 'STATE'
    when op='resolve_flag' and reading_day>day then 'INVALID'
    when op='finish_task' and exists(select from private.club_asset_work where task_id=t.id and voided_at is null) then 'STATE'
    when performed>day then 'INVALID'
    when b?'workId' and (w.id is null or w.voided_at is not null) then 'STATE'
    when op='set_work_cost' and w.cost_version<>(b->>'expectedCostVersion')::numeric then 'STALE'
    when op='set_work_cost' and (w.cost_cents is not distinct from cents or w.cost_version>=9007199254740991) then 'STATE'
    when op='void_work' and w.task_id is not null and not exists(select from private.club_asset_tasks where id=w.task_id and asset_id=s.id and kind='service' and state='done') then 'STATE'
  end;
  if code is not null then return jsonb_build_object('ok',false,'code',code); end if;
  if op='set_work_cost' then
    update private.club_asset_work set cost_version=cost_version+1,cost_cents=cents where id=w.id;
    return jsonb_build_object('ok',true,'assetId',s.id,'workId',w.id,'costVersion',w.cost_version+1);
  end if;
  newrev:=s.revision+1;
  case op
    when 'set_meter','correct_meter' then
      update private.club_asset_positions set meter_on=reading_day,meter_km=reading_km where asset_id=s.id;
      change:=jsonb_build_object('kind','reading','fromOn',p.meter_on,'fromKm',p.meter_km,'toOn',reading_day,'toKm',reading_km);
    when 'flag' then
      insert into private.club_asset_tasks(asset_id,kind,type,author_id,state,created_at,updated_at)
      values(s.id,'flag',b->>'type',who,'open',stamp,stamp) returning id into child;
      change:=jsonb_build_object('kind','flag','type',b->>'type');
    when 'add_task','edit_task' then
      if op='add_task' then
        insert into private.club_asset_tasks(asset_id,kind,type,author_id,instruction,instruction_author_id,due_on,due_km,state,created_at,updated_at)
        values(s.id,'service',b->>'type',who,instruction_text,case when instruction_text is not null then who end,due_day,due_km_value,'open',stamp,stamp)
        returning id into child;
      else
        child:=t.id;
        update private.club_asset_tasks set type=b->>'type',instruction=instruction_text,
          instruction_author_id=case when instruction_text is null then null when t.instruction=instruction_text then t.instruction_author_id else who end,
          due_on=due_day,due_km=due_km_value,updated_at=stamp where id=t.id;
      end if;
      change:=jsonb_build_object('kind','schedule','fromOn',t.due_on,'fromKm',t.due_km,'toOn',due_day,'toKm',due_km_value);
    when 'finish_task','log_work' then
      if op='finish_task' then
        child:=t.id;
        update private.club_asset_tasks set state='done',finished_on=performed,updated_at=stamp,
          completion_note=case when s.source='rusty_bus' then note_text end,
          completion_author_id=case when s.source='rusty_bus' and note_text is not null then who end where id=t.id;
        change:=jsonb_build_object('kind','decision','on',performed,'reason','service_done');
      end if;
      if s.source='managed' then
        insert into private.club_asset_work(asset_id,task_id,kind,performed_on,note,author_id,cost_cents)
        values(s.id,t.id,coalesce(t.type,b->>'type'),performed,note_text,who,cents) returning id into w.id;
        if op='log_work' then child:=w.id;change:=jsonb_build_object('kind','work','on',performed,'reason','logged');end if;
      end if;
    when 'resolve_flag','dismiss' then
      child:=t.id;
      update private.club_asset_tasks set state=case when op='resolve_flag' then 'resolved' else 'dismissed' end,
        finished_on=reading_day,disposition=disposition_text,updated_at=stamp where id=t.id;
      change:=jsonb_build_object('kind','decision','on',coalesce(reading_day,day),'reason',disposition_text);
    when 'reopen' then
      child:=t.id;reopen_id:=t.id;change:=jsonb_build_object('kind','decision','on',day,'reason','corrected');
    when 'void_work' then
      child:=w.id; reopen_id:=w.task_id;
      update private.club_asset_work set voided_at=stamp where id=w.id;
      change:=jsonb_build_object('kind','work','on',w.performed_on,'reason','voided');
  end case;
  update private.club_asset_subjects set revision=newrev where id=s.id;
  insert into private.club_asset_events(asset_id,revision,ordinal,at,action,actor_id,related_id,service_change)
    values(s.id,newrev,0,stamp,op,who,child,change);
  if reopen_id is not null then
    update private.club_asset_tasks set state='open',finished_on=null,disposition=null,completion_note=null,completion_author_id=null,updated_at=stamp
      where id=reopen_id and asset_id=s.id;
    if op='void_work' then insert into private.club_asset_events(asset_id,revision,ordinal,at,action,actor_id,related_id,service_change)
      values(s.id,newrev,1,stamp,'reopen',who,reopen_id,jsonb_build_object('kind','decision','on',day,'reason','corrected')); end if;
  end if;
  return jsonb_build_object('ok',true,'assetId',s.id,'revision',newrev);
end $$;

create function private.club_asset_apply_v1(p_request uuid,p_op text,p_asset uuid,p_expected int,p_input jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set datestyle='ISO, YMD' as $$
declare
  who uuid:=auth.uid(); named uuid; old_target uuid; prior_sender uuid; ids uuid[]; locked uuid[]:='{}'; person uuid;
  s private.club_asset_subjects; p private.club_asset_positions; o private.club_asset_offers; receipt private.club_asset_receipts;
  stamp timestamptz; day date; board boolean; staff boolean; allowed boolean; original text; reason text; code text; label_text text;
  payload bytea; canonical_input jsonb; answer jsonb; common jsonb; newrev int; key bigint; offer_id uuid; old_custodian uuid; to_person uuid;
  place_before text; place_after text; old_holder uuid; cancellation text;
begin
  if who is null then raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  if p_request is null or p_asset is null then raise exception using errcode='22023',message='INVALID'; end if;
  perform private.club_asset_input(p_op,p_input,p_expected);
  perform pg_advisory_xact_lock(hashtextextended('g04:request:'||who||':'||p_request,0));
  named:=(case p_op when 'appoint' then p_input->>'memberId' when 'offer' then p_input->>'recipientId' end)::uuid;
  offer_id:=(p_input->>'offerId')::uuid;
  select target_member_id into old_target from private.club_asset_receipts where actor_id=who and request_id=p_request;
  if p_op='accept' then select sender_id into prior_sender from private.club_asset_offers
    where id=offer_id and asset_id=p_asset and state='pending'; end if;
  ids:=array[who,named,old_target,prior_sender];
  for person in select u.id from auth.users u where u.id=any(ids) order by u.id for key share loop
    locked:=array_append(locked,person);
  end loop;
  perform m.id from public.members m where m.id=any(ids) order by m.id for share;
  perform pg_advisory_xact_lock(hashtextextended('g04:asset:'||p_asset,0));
  select * into s from private.club_asset_subjects where id=p_asset for update;
  if p_op in ('register','rename') then
    label_text:=private.club_asset_trim(p_input->>'label');
    for key in select distinct hashtextextended('g04:label:'||private.club_asset_norm(l),0)
      from unnest(array[label_text,s.label]) as t(l) where l is not null order by 1 loop perform pg_advisory_xact_lock(key); end loop;
  end if;
  select * into receipt from private.club_asset_receipts where actor_id=who and request_id=p_request for update;
  stamp:=clock_timestamp(); day:=private.club_date(stamp);
  if not (who=any(locked)) or not private.club_asset_eligible(who) then raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  common:=jsonb_build_object('v',1,'requestId',p_request,'op',p_op);
  -- All admitted numeric fields are bounded V1 integers. JSONB text otherwise preserves display scale.
  select p_input || coalesce(jsonb_object_agg(f.key,f.value::numeric::bigint),'{}'::jsonb)
    into canonical_input from jsonb_each(p_input) f where jsonb_typeof(f.value)='number';
  payload:=sha256(convert_to(jsonb_build_array(1,p_op,p_asset,p_expected,canonical_input)::text,'UTF8'));
  if receipt.actor_id is not null then
    if receipt.digest is null or (receipt.outcome->>'op'='set_work_cost' and not private.club_asset_operator_on(who,day)) then return '{"v":1,"settled":true}'; end if;
    if payload<>receipt.digest then return common||'{"ok":false,"code":"KEY_REUSED"}'; end if;
    if exists(select from private.club_asset_subjects where id=receipt.asset_id and status='retired') and not private.club_asset_operator_on(who,day)
      then return '{"v":1,"settled":true}'; end if;
    return receipt.outcome;
  end if;
  if named is not null and (not(named=any(locked)) or not exists(select from auth.users where id=named and not is_anonymous)) then
    insert into private.club_asset_receipts(actor_id,request_id) values(who,p_request); return '{"v":1,"settled":true}';
  end if;
  if day<>private.club_date() then code:='DAY_CHANGED';
  else
    board:=private.is_any_board();
    select * into p from private.club_asset_positions where asset_id=p_asset;
    select * into o from private.club_asset_offers where asset_id=p_asset and state='pending';
    staff:=board or coalesce(p.custodian_id=who,false);
    original:=private.club_asset_origin(p,who,board);
    allowed:=case
      when p_op='register' then board
      when s.id is null or (s.status='retired' and not board) then false
      when s.source='rusty_bus' and p_op not in ('add_task','edit_task','flag','finish_task','resolve_flag','dismiss','reopen') then false
      when p_op='flag' then true
      when p_op in ('dismiss','reopen','correct_meter','set_work_cost','void_work') then board
      when p_op in ('set_meter','correct_meter','add_task','edit_task','flag','finish_task','resolve_flag','dismiss','reopen','log_work','set_work_cost','void_work') then staff
      when p_op in ('rename','appoint','set_hold','retire') then board
      when p_op='receive_store' then staff when p_op='offer' then original is not null
      when p_op in ('accept','decline') then o.recipient_id=who
      when p_op='cancel_offer' then staff or o.sender_id=who else false end;
    code:=case
      when allowed is not true then 'UNAVAILABLE'
      when p_op in ('finish_task','log_work') and p_input->>'costCents' is not null and (not board or s.source='rusty_bus') then 'UNAVAILABLE'
      when p_op='register' and (s.id is not null or p_asset='00000000-0000-4000-8000-000000000004') then 'STATE'
      when p_op<>'register' and s.status<>'active' then 'STATE'
      when p_op not in ('register','set_work_cost') and p_expected<>s.revision then 'STALE'
      when p_op in ('register','rename') and exists(select from private.club_asset_subjects a where a.id<>p_asset
        and private.club_asset_norm(a.label) collate "C"=private.club_asset_norm(label_text) collate "C") then 'LABEL_TAKEN'
      when p_op='rename' and s.label=label_text then 'STATE'
      when p_op='appoint' and named is not null and (not private.club_asset_eligible(named) or private.blocked_between(who,named)) then 'UNAVAILABLE'
      when p_op='appoint' and p.custodian_id is not distinct from named then 'STATE'
      when p_op='set_hold' and p.held=(p_input->>'held')::boolean then 'STATE'
      when p_op='retire' and (p.place<>'store' or p.held or o.id is not null or exists(select from private.club_asset_tasks where asset_id=p_asset and state='open')) then 'STATE'
      when p_op='receive_store' and p.place='store' then 'STATE'
      when p_op='offer' and (not private.club_asset_eligible(named) or private.blocked_between(who,named) or private.blocked_between(p.holder_id,named)) then 'UNAVAILABLE'
      when p_op='offer' and (named=who or named=p.holder_id or p.held or o.id is not null) then 'STATE'
      when p_op='offer' and (p_input->>'dueOn')::date<day then 'INVALID'
      when p_op in ('accept','decline','cancel_offer') and o.id is distinct from offer_id then 'STATE'
      when p_op='accept' and (o.sender_id is distinct from prior_sender or not private.club_asset_can_accept(p,o,who,day)) then 'STATE'
      end;
  end if;
  if code is not null then answer:=common||jsonb_build_object('ok',false,'code',code);
  elsif p_op in ('set_meter','correct_meter','add_task','edit_task','flag','finish_task','resolve_flag','dismiss','reopen','log_work','set_work_cost','void_work') then
    answer:=common||private.club_asset_service(s,p,p_op,p_input,who,stamp,day);
  else
    newrev:=coalesce(s.revision,0)+1;
    case p_op
    when 'register' then
      insert into private.club_asset_subjects(id,source,kind,label,created_at) values(p_asset,'managed',p_input->>'kind',label_text,stamp);
      insert into private.club_asset_positions(asset_id) values(p_asset);
    when 'rename' then update private.club_asset_subjects set label=label_text where id=p_asset;
    when 'appoint' then
      old_custodian:=p.custodian_id; to_person:=named;
      update private.club_asset_positions set custodian_id=named where asset_id=p_asset;
      if o.origin='store_custodian' and o.sender_id=p.custodian_id then cancellation:='appointment_changed'; end if;
    when 'set_hold' then
      update private.club_asset_positions set held=(p_input->>'held')::boolean where asset_id=p_asset;
      if o.id is not null and (p_input->>'held')::boolean then cancellation:='hold'; end if;
    when 'retire' then
      update private.club_asset_subjects set status='retired' where id=p_asset;
      update private.club_asset_positions set custodian_id=null where asset_id=p_asset;
    when 'offer' then
      insert into private.club_asset_offers(asset_id,sender_id,recipient_id,source_place,origin,due_on,state,opened_at)
      values(p_asset,who,named,p.place,original,(p_input->>'dueOn')::date,'pending',stamp) returning id into offer_id;
      to_person:=named;
    when 'accept','receive_store' then
      old_holder:=p.holder_id; place_before:=p.place;
      if p_op='accept' then place_after:='member'; to_person:=who;
        update private.club_asset_offers set state='received',ended_at=stamp where id=o.id;
      else place_after:='store'; if o.id is not null then cancellation:='storage'; end if; end if;
      update private.club_asset_positions set place=place_after,holder_id=to_person,return_on=case when p_op='accept' then o.due_on end where asset_id=p_asset;
    when 'decline','cancel_offer' then
      reason:=case when p_op='decline' then 'declined' when who=o.sender_id then 'by_sender' else 'by_staff' end;
      update private.club_asset_offers set state=case when p_op='decline' then 'declined' else 'cancelled' end,ended_at=stamp where id=o.id;
    end case;
    if p_op<>'register' then update private.club_asset_subjects set revision=newrev where id=p_asset; end if;
    insert into private.club_asset_events(asset_id,revision,ordinal,at,action,actor_id,related_id,from_id,to_id,from_place,to_place,origin,held,reason)
    values(p_asset,newrev,0,stamp,p_op,who,offer_id,coalesce(old_custodian,old_holder),to_person,place_before,place_after,
      case when p_op='offer' then original end,(p_input->>'held')::boolean,reason);
    if cancellation is not null then
      update private.club_asset_offers set state='cancelled',ended_at=stamp where id=o.id;
      insert into private.club_asset_events(asset_id,revision,ordinal,at,action,actor_id,related_id,reason)
      values(p_asset,newrev,1,stamp,'cancel_offer',who,o.id,cancellation);
    end if;
    answer:=common||jsonb_build_object('ok',true,'assetId',p_asset,'revision',newrev);
  end if;
  insert into private.club_asset_receipts(actor_id,request_id,target_member_id,asset_id,digest,outcome)
  values(who,p_request,named,p_asset,payload,answer);
  return answer;
end $$;

create function private.club_asset_erase() returns trigger language plpgsql security definer set search_path='' as $$
declare a uuid; removed_offer uuid; rev int; stamp timestamptz:=clock_timestamp(); affected uuid[]:='{}';
begin
  for a in
    select asset_id from (
      select asset_id from private.club_asset_positions where custodian_id=old.id or holder_id=old.id
      union select asset_id from private.club_asset_offers where sender_id=old.id or recipient_id=old.id
      union select asset_id from private.club_asset_events where actor_id=old.id or from_id=old.id or to_id=old.id
      union select asset_id from private.club_asset_tasks where author_id=old.id or instruction_author_id=old.id or completion_author_id=old.id
      union select asset_id from private.club_asset_work where author_id=old.id) as refs order by asset_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('g04:asset:'||a,0));
    perform id from private.club_asset_subjects where id=a for update;
    affected:=array_append(affected,a);
  end loop;
  -- Finish the entire ordered union before deleting even the first actor-owned receipt.
  perform r.request_id from private.club_asset_receipts r where r.actor_id=old.id or r.target_member_id=old.id
    order by r.actor_id,r.request_id for update;
  delete from private.club_asset_receipts where actor_id=old.id;
  update private.club_asset_receipts set target_member_id=null,digest=null,outcome=null,asset_id=null where target_member_id=old.id;
  foreach a in array affected loop
    update private.club_asset_offers set state='cancelled',ended_at=stamp where asset_id=a and state='pending'
      and old.id in (sender_id,recipient_id) returning id into removed_offer;
    update private.club_asset_offers set sender_id=nullif(sender_id,old.id),recipient_id=nullif(recipient_id,old.id)
      where asset_id=a and old.id in (sender_id,recipient_id);
    update private.club_asset_positions set custodian_id=nullif(custodian_id,old.id), holder_id=nullif(holder_id,old.id),
      place=case when holder_id=old.id then 'recheck' else place end,return_on=case when holder_id=old.id then null else return_on end
      where asset_id=a and old.id in (custodian_id,holder_id);
    update private.club_asset_events set actor_id=nullif(actor_id,old.id),from_id=nullif(from_id,old.id),to_id=nullif(to_id,old.id)
      where asset_id=a and old.id in (actor_id,from_id,to_id);
    update private.club_asset_tasks set author_id=nullif(author_id,old.id),instruction_author_id=nullif(instruction_author_id,old.id),
      completion_author_id=nullif(completion_author_id,old.id),instruction=case when instruction_author_id=old.id then null else instruction end,
      completion_note=case when completion_author_id=old.id then null else completion_note end
      where asset_id=a and old.id in (author_id,instruction_author_id,completion_author_id);
    update private.club_asset_work set author_id=null,note=null where asset_id=a and author_id=old.id;
    update private.club_asset_subjects set revision=revision+1 where id=a returning revision into rev;
    insert into private.club_asset_events(asset_id,revision,ordinal,at,action) values(a,rev,0,stamp,'identity_removed');
    if removed_offer is not null then insert into private.club_asset_events(asset_id,revision,ordinal,at,action,related_id,reason)
      values(a,rev,1,stamp,'cancel_offer',removed_offer,'erasure'); end if;
  end loop;
  return old;
end $$;
create trigger club_asset_erase before delete on auth.users for each row execute function private.club_asset_erase();

create function private.club_asset_detail_row(a uuid,who uuid,day date,board boolean) returns jsonb
language plpgsql stable set search_path='' set datestyle='ISO, YMD' as $$
declare s private.club_asset_subjects; p private.club_asset_positions; o private.club_asset_offers; staff boolean; holder boolean;
  pending_role text; allowed_return boolean; held_return date; proposal jsonb; actions text[]:='{}'; streams text[]; mine boolean; lead text;
  holder_label text; meter jsonb; km int; meter_day date; flags int; due int; missing int; open_tasks int; managed boolean;
begin
  select * into s from private.club_asset_subjects where id=a;
  if not found or (s.status='retired' and not board) then return null; end if;
  managed:=s.source='managed';
  select * into p from private.club_asset_positions where asset_id=a;
  select * into o from private.club_asset_offers where asset_id=a and state='pending';
  staff:=board or coalesce(p.custodian_id=who,false); holder:=coalesce(p.holder_id=who,false);
  pending_role:=case when who=o.sender_id then 'sender' when who=o.recipient_id then 'recipient' else 'none' end;
  allowed_return:=managed and (staff or holder); if allowed_return then held_return:=p.return_on; end if;
  if o.id is not null and (staff or pending_role<>'none') then
    proposal:=jsonb_build_object('id',o.id,'recipientLabel',private.club_asset_name(o.recipient_id),'dueOn',o.due_on);
  end if;
  if managed then km:=p.meter_km; meter_day:=p.meter_on;
    holder_label:=case p.place when 'store' then 'Club storage' when 'recheck' then 'Needs checking' else private.club_asset_name(p.holder_id) end;
  else
    select b.km,b.read_on into km,meter_day from public.bus_km b where struck_at is null and private.is_approved_member()
      order by read_on desc,km desc,logged_at desc,id desc limit 1;
  end if;
  if km between 0 and 2000000 and meter_day between date '0001-01-01' and date '9999-12-31' then
    meter:=jsonb_build_object('km',km,'on',meter_day); else km:=null; end if;
  select count(*),count(*) filter(where kind='flag'),
    count(*) filter(where kind='service' and (due_on<=day or due_km<=km)),
    count(*) filter(where kind='service' and (due_on is null or due_on>day) and due_km is not null and km is null)
    into open_tasks,flags,due,missing from private.club_asset_tasks where asset_id=a and state='open';
  mine:=s.status='active' and (holder or coalesce(p.custodian_id=who,false) or pending_role='recipient');
  lead:=case when flags>0 then 'flag' when p.held then 'hold'
    when p.place in ('unknown','recheck') or (p.place='member' and not private.club_asset_eligible(p.holder_id)) then 'custody_check'
    when managed and not private.club_asset_eligible(p.custodian_id) then 'custodian_check'
    when held_return<day then 'return_overdue' when held_return=day then 'return_today'
    when due>0 then 'service_due' when missing>0 then 'reading_needed' end;
  if managed and s.status='active' then
    if board then actions:=array['rename','appoint','set_hold'];
      if p.place='store' and not p.held and o.id is null and open_tasks=0 then actions:=actions||array['retire']; end if;
    end if;
    if private.club_asset_origin(p,who,board) is not null and not p.held and o.id is null then actions:=actions||array['offer']; end if;
    if private.club_asset_can_accept(p,o,who,day) then actions:=actions||array['accept']; end if;
    if pending_role='recipient' then actions:=actions||array['decline']; end if;
    if o.id is not null and (staff or pending_role='sender') then actions:=actions||array['cancel_offer']; end if;
    if staff and p.place<>'store' then actions:=actions||array['receive_store']; end if;
  end if;
  if s.status='active' then
    if staff and managed and s.kind='vehicle' then actions:=array_append(actions,'set_meter');
      if board then actions:=array_append(actions,'correct_meter');end if;
    end if;
    if staff then
      actions:=array_append(actions,'add_task');
      if open_tasks>flags then actions:=array_append(actions,'edit_task'); end if;
    end if;
    actions:=array_append(actions,'flag');
    if staff and open_tasks>flags then actions:=array_append(actions,'finish_task');end if;
    if staff and flags>0 then actions:=array_append(actions,'resolve_flag'); end if;
    if board and open_tasks>0 then actions:=array_append(actions,'dismiss');end if;
    if board and exists(select from private.club_asset_tasks t where t.asset_id=a and private.club_asset_reopenable(t)) then
      actions:=array_append(actions,'reopen');end if;
    if managed and staff then actions:=array_append(actions,'log_work');end if;
    if managed and board and exists(select from private.club_asset_work where asset_id=a and voided_at is null) then
      actions:=actions||array['set_work_cost','void_work'];end if;
  end if;
  streams:=case when managed and staff then array['open','closed','work','custody']
    when not managed and board then array['open','closed','decisions'] else array['open'] end;
  return jsonb_build_object('id',s.id,'source',s.source,'kind',s.kind,'label',s.label,'revision',s.revision,'status',s.status,
    'custodianLabel',case when managed then private.club_asset_name(p.custodian_id) end,'holderLabel',holder_label,'mine',mine,
    'canReadHeldReturn',allowed_return,'attention',lead is not null,'leadCue',lead,
    'viewer',jsonb_build_object('operator',board,'staff',staff,'holder',holder,'pendingRole',pending_role),
    'place',p.place,'held',p.held,'returnOn',held_return,'meter',meter,'pending',proposal,'actions',actions,'streams',streams,
    'openFlags',flags,'dueServices',due,'needsReading',missing);
end $$;

create function private.club_asset_detail_v1(p_asset uuid,p_read uuid) returns jsonb
language plpgsql stable security definer set search_path='' set datestyle='ISO, YMD' as $$
declare who uuid:=private.club_asset_caller(); day date:=private.club_date(statement_timestamp());
begin
  if p_asset is null or p_read is null then raise exception using errcode='22023',message='INVALID'; end if;
  return jsonb_build_object('v',1,'assetId',p_asset,'read',p_read,'day',day,'asset',private.club_asset_detail_row(p_asset,who,day,private.club_asset_operator_on(who,day)));
end $$;

create function private.club_asset_event_view(e private.club_asset_events) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('tag','event','id',e.id,'at',to_char(e.at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'revision',e.revision,'ordinal',e.ordinal,'action',e.action,'relatedId',e.related_id,
    'actorLabel',case when e.action='identity_removed' or e.reason='erasure' then null else private.club_asset_name(e.actor_id,true) end,
    'change',case when e.service_change is not null then e.service_change when e.action='appoint' then jsonb_build_object('kind','assignment',
      'fromLabel',case when e.from_id is not null then private.club_asset_name(e.from_id,true) end,
      'toLabel',case when e.to_id is not null then private.club_asset_name(e.to_id,true) end)
    when e.action='offer' then jsonb_build_object('kind','offer','origin',e.origin,'recipientLabel',private.club_asset_name(e.to_id,true))
    when e.action='set_hold' then jsonb_build_object('kind','hold','held',e.held)
    when e.action in ('accept','receive_store') then jsonb_build_object('kind','position','fromPlace',e.from_place,'toPlace',e.to_place,
      'fromLabel',case when e.from_id is not null then private.club_asset_name(e.from_id,true) end,
      'toLabel',case when e.to_id is not null then private.club_asset_name(e.to_id,true) end)
    when e.action in ('decline','cancel_offer') then jsonb_build_object('kind','cancel','reason',e.reason)
    else '{"kind":"none"}'::jsonb end)
$$;

create function private.club_asset_fields(row_data jsonb, fields text) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_agg(row_data->k order by i) from unnest(string_to_array(fields,' ')) with ordinality t(k,i)
$$;
create function private.club_asset_tuple(r jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare c jsonb:=r->'change'; fields text;
begin
  if r?'source' then return private.club_asset_fields(r,'id source kind label revision status custodianLabel holderLabel mine canReadHeldReturn attention leadCue'); end if;
  case r->>'tag'
    when 'task' then return private.club_asset_fields(r,'tag id kind type state dueOn dueKm cue finishedOn disposition instruction completionNote');
    when 'work' then return private.club_asset_fields(r,'tag id taskId kind performedOn note voided')||jsonb_build_array(
      case when r#>>'{cost,visibility}'='operator' then private.club_asset_fields(r->'cost','visibility cents costVersion') else '["hidden"]'::jsonb end);
    when 'event' then fields:=case c->>'kind' when 'none' then 'kind' when 'assignment' then 'kind fromLabel toLabel'
      when 'position' then 'kind fromPlace toPlace fromLabel toLabel' when 'offer' then 'kind origin recipientLabel'
      when 'hold' then 'kind held' when 'cancel' then 'kind reason'
      when 'reading' then 'kind fromOn fromKm toOn toKm' when 'schedule' then 'kind fromOn fromKm toOn toKm'
      when 'flag' then 'kind type' when 'decision' then 'kind on reason' when 'work' then 'kind on reason' end;
      return private.club_asset_fields(r,'tag id action at revision ordinal actorLabel relatedId')||jsonb_build_array(private.club_asset_fields(c,fields));
    else return private.club_asset_fields(r,'id label');
  end case;
end $$;
create function private.club_asset_cursor(parts jsonb) returns text language sql immutable strict set search_path='' as $$
  -- Cursor strings are exclusively UUIDs, fixed protocol tokens or hexadecimal digests.
  select translate(encode(convert_to(replace(parts::text,', ',','),'UTF8'),'base64'),E'+/=\n\r','-_')
$$;
create function private.club_asset_page_result(endpoint text,scope_args jsonb,capabilities jsonb,extra jsonb,day date,
  who uuid,p_read uuid,p_cursor text,p_limit int,rows_data jsonb,event_stream boolean default false) returns jsonb
language plpgsql immutable set search_path='' set datestyle='ISO, YMD' as $$
declare identity_hash text; prefix jsonb; fingerprint text; boundary jsonb; row_key jsonb; decoded jsonb; tail jsonb; i int;
  r jsonb; last_key jsonb; next_cursor text; items jsonb:='[]'; tuple_hash_rows jsonb; uid_pattern constant text:='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
begin
  if p_read is null or p_limit is null or p_limit not between 1 and 50 then raise exception using errcode='22023',message='INVALID'; end if;
  identity_hash:=encode(sha256(convert_to(replace(jsonb_build_array('live',who)::text,', ',','),'UTF8')),'hex');
  prefix:=jsonb_build_array(1,endpoint,p_read,identity_hash)||scope_args;
  select coalesce(jsonb_agg(private.club_asset_tuple(v) order by n),'[]') into tuple_hash_rows from jsonb_array_elements(rows_data) with ordinality as t(v,n);
  fingerprint:=encode(sha256(convert_to((jsonb_build_array(endpoint,day,identity_hash)||scope_args||capabilities||jsonb_build_array(tuple_hash_rows))::text,'UTF8')),'hex');
  if p_cursor is not null then
    begin
      if length(p_cursor)>1024 or p_cursor!~'^[A-Za-z0-9_-]+$' then raise invalid_parameter_value; end if;
      decoded:=convert_from(decode(translate(p_cursor,'-_','+/')||repeat('=',(4-length(p_cursor)%4)%4),'base64'),'UTF8')::jsonb;
      if jsonb_typeof(decoded)<>'array' or (decoded->0)::text<>'1' or private.club_asset_cursor(decoded)<>p_cursor then raise invalid_parameter_value; end if;
      i:=jsonb_array_length(prefix);
      if jsonb_array_length(decoded)<>i+(case when endpoint='assets' then 3 else 2 end) then raise invalid_parameter_value; end if;
      for n in 0..i-1 loop if decoded->n is distinct from prefix->n then raise invalid_parameter_value; end if; end loop;
      if jsonb_typeof(decoded->i)<>'string' or decoded->>i!~'^[0-9a-f]{64}$' then raise invalid_parameter_value; end if;
      tail:=decoded->(i+1);
      if endpoint='assets' then
        if tail::text not in ('0','1') or jsonb_typeof(decoded->(i+2))<>'string' or decoded->>(i+2)!~uid_pattern or
          ((tail='0')<>(decoded->>(i+2)='00000000-0000-4000-8000-000000000004')) then raise invalid_parameter_value; end if;
        boundary:=jsonb_build_array(tail,decoded->(i+2));
      elsif endpoint='people' then
        if jsonb_typeof(tail)<>'string' or (tail#>>'{}')!~uid_pattern then raise invalid_parameter_value; end if;
        boundary:=jsonb_build_array(tail);
      else
        if jsonb_typeof(tail)<>'array' then raise invalid_parameter_value; end if;
        if event_stream then
          if jsonb_array_length(tail)<>2 or (tail->0)::text!~'^[1-9][0-9]*$' or (tail->>0)::numeric>9007199254740991
            or (tail->1)::text not in ('0','1') then raise invalid_parameter_value; end if;
        elsif jsonb_array_length(tail)<>1 or jsonb_typeof(tail->0)<>'string' or (tail->>0)!~uid_pattern then raise invalid_parameter_value; end if;
        boundary:=tail;
      end if;
    exception when data_exception then raise exception using errcode='22023',message='INVALID'; end;
    if decoded->>i<>fingerprint then raise exception using errcode='40001',message='VIEW_CHANGED',detail='VIEW_CHANGED'; end if;
  end if;
  for r in select value from jsonb_array_elements(rows_data) loop
    row_key:=case when endpoint='assets' then jsonb_build_array(case when r->>'source'='rusty_bus' then 0 else 1 end,r->'id')
      when event_stream then jsonb_build_array(r->'revision',r->'ordinal') else jsonb_build_array(r->'id') end;
    if boundary is not null and (case when event_stream then row_key>=boundary else row_key<=boundary end) then continue; end if;
    if jsonb_array_length(items)=p_limit then
      next_cursor:=private.club_asset_cursor(prefix||jsonb_build_array(fingerprint)||case when endpoint='records' then jsonb_build_array(last_key) else last_key end);
      exit;
    end if;
    items:=items||jsonb_build_array(r); last_key:=row_key;
  end loop;
  return extra||jsonb_build_object('v',1,'read',p_read,'after',p_cursor,'day',day,'view',fingerprint,'items',items,'nextCursor',next_cursor);
end $$;

create function private.club_assets_page_v1(p_filter text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path='' set datestyle='ISO, YMD' as $$
declare who uuid:=private.club_asset_caller(); day date:=private.club_date(statement_timestamp()); board boolean:=private.club_asset_operator_on(who,day); rows_data jsonb;
begin
  if p_filter is null or p_filter not in ('all','mine','retired','attention') then raise exception using errcode='22023',message='INVALID'; end if;
  if p_filter='retired' and not board then raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  with visible as materialized (
    select s.id,s.source,private.club_asset_detail_row(s.id,who,day,board) as d from private.club_asset_subjects s
    where (s.status='retired')=(p_filter='retired')
  ) select coalesce(jsonb_agg(d-array['viewer','place','held','returnOn','meter','pending','actions','streams','openFlags','dueServices','needsReading']
    order by (source='managed'),id),'[]') into rows_data from visible where d is not null and
    (p_filter<>'mine' or (d->>'mine')::boolean) and (p_filter<>'attention' or (d->>'attention')::boolean);
  return private.club_asset_page_result('assets',jsonb_build_array(p_filter),jsonb_build_array(board,board),
    jsonb_build_object('filter',p_filter,'canAdd',board,'canReadRetired',board),day,who,p_read,p_cursor,p_limit,rows_data);
end $$;

create function private.club_asset_people_v1(p_asset uuid,p_purpose text,p_query text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path='' set datestyle='ISO, YMD' as $$
declare who uuid:=private.club_asset_caller(); day date:=private.club_date(statement_timestamp()); d jsonb; normalized text:=private.club_asset_norm(p_query);
  query_hash text; rows_data jsonb; p private.club_asset_positions;
begin
  if p_asset is null or p_purpose is null or p_purpose not in ('custodian','handover') or normalized is null or length(normalized)>80 then
    raise exception using errcode='22023',message='INVALID'; end if;
  d:=private.club_asset_detail_row(p_asset,who,day,private.club_asset_operator_on(who,day));
  if d is null or not(d->'actions' ? case p_purpose when 'custodian' then 'appoint' else 'offer' end) then
    raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  select * into p from private.club_asset_positions where asset_id=p_asset;
  query_hash:=encode(sha256(convert_to(normalized,'UTF8')),'hex');
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'label',private.club_asset_name(m.id)) order by m.id),'[]')
    into rows_data from public.members m where private.club_asset_eligible(m.id) and not private.blocked_between(who,m.id)
    and (case when p_purpose='custodian' then m.id is distinct from p.custodian_id
      else m.id<>who and m.id is distinct from p.holder_id and not private.blocked_between(p.holder_id,m.id) end)
    and strpos(private.club_asset_norm(private.club_asset_name(m.id)),normalized)>0;
  return private.club_asset_page_result('people',jsonb_build_array(p_asset,p_purpose,query_hash),jsonb_build_array(d->'revision'),
    jsonb_build_object('assetId',p_asset,'purpose',p_purpose,'queryHash',query_hash,'assetRevision',d->'revision'),day,who,p_read,p_cursor,p_limit,rows_data);
end $$;
create function private.club_asset_records_v1(p_asset uuid,p_stream text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path='' set datestyle='ISO, YMD' as $$
declare who uuid:=private.club_asset_caller(); day date:=private.club_date(statement_timestamp()); d jsonb; rows_data jsonb; staff boolean; km int; board boolean:=private.club_asset_operator_on(who,day);
begin
  if p_asset is null or p_stream is null or p_stream not in ('open','closed','work','custody','decisions') then
    raise exception using errcode='22023',message='INVALID'; end if;
  d:=private.club_asset_detail_row(p_asset,who,day,board);
  if d is null or not(d->'streams'?p_stream) then raise exception using errcode='42501',message='UNAVAILABLE'; end if;
  staff:=(d#>>'{viewer,staff}')::boolean; km:=(d#>>'{meter,km}')::int;
  if p_stream in ('decisions','custody') then
    select jsonb_agg(private.club_asset_event_view(e) order by e.revision desc,e.ordinal desc) into rows_data
    from private.club_asset_events e where asset_id=p_asset and (p_stream='custody' or e.action in ('add_task','edit_task','flag','finish_task','resolve_flag','dismiss','reopen'));
  elsif p_stream='work' then
    select jsonb_agg(jsonb_build_object('tag','work','id',id,'taskId',task_id,'kind',kind,'performedOn',performed_on,
      'note',note,'voided',voided_at is not null,'cost',case when board then jsonb_build_object('visibility','operator','cents',cost_cents,'costVersion',cost_version)
      else '{"visibility":"hidden"}'::jsonb end) order by id) into rows_data from private.club_asset_work where asset_id=p_asset;
  else
    select jsonb_agg(jsonb_build_object('tag','task','id',id,'kind',kind,'type',type,'state',state,'dueOn',due_on,'dueKm',due_km,
      'finishedOn',finished_on,'disposition',disposition,'instruction',case when staff then instruction end,
      'completionNote',case when staff then completion_note end,'cue',case when state='open' and kind='service' then
        case when due_on<=day or due_km<=km then 'due' when due_km is not null and km is null then 'needs_reading' else 'scheduled' end end)
      order by id) into rows_data from private.club_asset_tasks where asset_id=p_asset and (state='open')=(p_stream='open');
  end if;
  return private.club_asset_page_result('records',jsonb_build_array(p_asset,p_stream),jsonb_build_array(d->'revision'),
    jsonb_build_object('assetId',p_asset,'stream',p_stream,'assetRevision',d->'revision'),day,who,p_read,p_cursor,p_limit,
    coalesce(rows_data,'[]'),p_stream in ('custody','decisions'));
end $$;

-- Revoke the entire private surface, including inherited default grants on functions.
do $acl$ declare obj regclass; routine regprocedure; begin
  foreach obj in array array['private.club_asset_subjects'::regclass,'private.club_asset_positions'::regclass,
    'private.club_asset_offers'::regclass,'private.club_asset_events'::regclass,'private.club_asset_tasks'::regclass,
    'private.club_asset_work'::regclass,'private.club_asset_receipts'::regclass] loop
    execute format('alter table %s enable row level security',obj);
    execute format('revoke all on %s from public,anon,authenticated,service_role',obj);
  end loop;
  for routine in select p.oid::regprocedure from pg_proc p where p.pronamespace='private'::regnamespace
    and starts_with(p.proname,'club_asset') loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',routine);
  end loop;
end $acl$;

create function public.club_assets_page_v1(p_filter text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb language sql stable
security invoker set search_path='' as $$ select private.club_assets_page_v1(p_filter,p_read,p_cursor,p_limit) $$;
revoke all on function public.club_assets_page_v1(text,uuid,text,int) from public,anon,authenticated,service_role;
grant execute on function public.club_assets_page_v1(text,uuid,text,int), private.club_assets_page_v1(text,uuid,text,int) to authenticated;

create function public.club_asset_detail_v1(p_asset uuid,p_read uuid) returns jsonb language sql stable
security invoker set search_path='' as $$ select private.club_asset_detail_v1(p_asset,p_read) $$;
revoke all on function public.club_asset_detail_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.club_asset_detail_v1(uuid,uuid), private.club_asset_detail_v1(uuid,uuid) to authenticated;

create function public.club_asset_records_v1(p_asset uuid,p_stream text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb language sql stable
security invoker set search_path='' as $$ select private.club_asset_records_v1(p_asset,p_stream,p_read,p_cursor,p_limit) $$;
revoke all on function public.club_asset_records_v1(uuid,text,uuid,text,int) from public,anon,authenticated,service_role;
grant execute on function public.club_asset_records_v1(uuid,text,uuid,text,int), private.club_asset_records_v1(uuid,text,uuid,text,int) to authenticated;

create function public.club_asset_people_v1(p_asset uuid,p_purpose text,p_query text,p_read uuid,p_cursor text default null,p_limit int default 20) returns jsonb language sql stable
security invoker set search_path='' as $$ select private.club_asset_people_v1(p_asset,p_purpose,p_query,p_read,p_cursor,p_limit) $$;
revoke all on function public.club_asset_people_v1(uuid,text,text,uuid,text,int) from public,anon,authenticated,service_role;
grant execute on function public.club_asset_people_v1(uuid,text,text,uuid,text,int), private.club_asset_people_v1(uuid,text,text,uuid,text,int) to authenticated;

create function public.club_asset_apply_v1(p_request uuid,p_op text,p_asset uuid,p_expected int,p_input jsonb) returns jsonb language sql volatile
security invoker set search_path='' as $$ select private.club_asset_apply_v1(p_request,p_op,p_asset,p_expected,p_input) $$;
revoke all on function public.club_asset_apply_v1(uuid,text,uuid,int,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.club_asset_apply_v1(uuid,text,uuid,int,jsonb), private.club_asset_apply_v1(uuid,text,uuid,int,jsonb) to authenticated;

commit;
