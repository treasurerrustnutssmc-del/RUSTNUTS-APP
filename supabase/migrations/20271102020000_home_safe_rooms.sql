-- Home Safe can post once to either existing shared room alongside up to five direct messages.
alter table private.home_safe_requests drop constraint home_safe_requests_total_check,
  add check (total between 1 and 7);
alter table private.home_safe_items drop constraint home_safe_items_ordinal_check,
  add check (ordinal between 1 and 7),
  add column room_kind text check (room_kind in ('club','family')),
  add check (room_kind is null or recipient_id is null);

create or replace function private.home_safe_result(me uuid,k uuid)
returns jsonb language sql stable set search_path = '' as $$
  with items as (
    select i.*, m.removed_at,
      (i.message_id is null or (m.author_id=me and m.conversation_id=i.conversation_id))
      and case when i.room_kind is not null then
        c.id is not null and c.kind::text=i.room_kind and private.can_read_chat(c.id)
      else
        coalesce(private.home_safe_target_ok(me,i.recipient_id),false)
        and (i.conversation_id is null or (c.kind='direct' and private.can_read_chat(c.id)
          and exists(select from public.conversation_members cm
            where cm.conversation_id=c.id and cm.member_id=i.recipient_id)))
      end as visible
    from private.home_safe_items i
    left join public.conversations c on c.id=i.conversation_id
    left join public.messages m on m.id=i.message_id
    where (i.owner_id,i.request_id)=(me,k)
  ), projection as (
    select bool_or(room_kind is not null) as has_rooms,
      jsonb_agg(jsonb_build_object(
        'recipient_id',case when visible then recipient_id end,
        'conversation_id',case when visible then conversation_id end,
        'message_id',case when visible and removed_at is null then message_id end,
        'outcome',case when not visible then 'unavailable'
          when message_id is null or conversation_id is null or removed_at is not null then 'removed'
          else 'saved' end)
        || case when visible and room_kind is not null then jsonb_build_object('room_kind',room_kind)
           else '{}'::jsonb end order by ordinal) as items
    from items
  )
  select jsonb_build_object('request_id',r.request_id,'declared_at',private.home_safe_utc(r.declared_at),
    'recorded_at',private.home_safe_utc(r.recorded_at),'total',r.total,'items',p.items)
    || case when p.has_rooms then '{"version":2}'::jsonb else '{}'::jsonb end
  from private.home_safe_requests r cross join projection p where (r.owner_id,r.request_id)=(me,k)
$$;

create function public.send_home_safe_v2(p_request uuid,p_recipients uuid[],p_rooms text[],p_declared_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  targets uuid[];
  rooms text[];
  room text;
  participants uuid[];
  locked_auth int;
  locked_members int;
  declared timestamptz := date_trunc('milliseconds',p_declared_at);
  recorded timestamptz;
  payload_hash bytea;
  previous_hash bytea;
  previous_declared timestamptz;
  recipient uuid;
  chat uuid;
  msg uuid;
  position smallint := 0;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_request is null then raise exception 'This check-in request is invalid.'; end if;
  if p_rooms is null or cardinality(p_rooms) > 2 or array_ndims(p_rooms) > 1
     or exists(select from unnest(p_rooms) r where r is null or r not in ('club','family'))
     or (select count(distinct r) from unnest(p_rooms) r) <> cardinality(p_rooms) then
    raise exception 'Choose Whole club or Family chat once each.';
  end if;
  select coalesce(array_agg(r order by r collate "C"),'{}') into rooms from unnest(p_rooms) r;
  if p_recipients is null or cardinality(p_recipients) > 5
     or cardinality(p_recipients) + cardinality(rooms) = 0 or array_ndims(p_recipients) > 1
     or exists(select from unnest(p_recipients) id where id is null) then
    raise exception 'Choose 1 to 5 members.';
  end if;
  select coalesce(array_agg(distinct id order by id),'{}') into targets from unnest(p_recipients) id;
  if cardinality(targets) <> cardinality(p_recipients) then raise exception 'Choose each member only once.'; end if;
  if declared is null or not isfinite(declared) then raise exception 'The check-in time is invalid.'; end if;
  -- UUID JSON contains no escaped text. array_to_json has the same compact bytes as JSON.stringify.
  -- No rooms retains Build 10's exact fingerprint, including for pre-migration requests.
  payload_hash := sha256(convert_to(
    case when cardinality(rooms)=0 then '[1,'||array_to_json(targets)::text
         else '[2,'||array_to_json(targets)::text||','||array_to_json(rooms)::text end
      ||',"'||private.home_safe_utc(declared)||'"]','UTF8'));
  participants := array_append(targets,me);
  perform id from auth.users where id=any(participants) order by id for key share;
  get diagnostics locked_auth = row_count;
  perform private.lock_home_safe_request(me,p_request);
  select fingerprint,declared_at into previous_hash,previous_declared
  from private.home_safe_requests where owner_id=me and request_id=p_request;
  if found then
    perform id from public.members where id=me for share;
    perform private.require_home_safe_owner(me);
    -- A typed PostgreSQL instant can use a BC era with the same formatted year digits.
    if previous_hash <> payload_hash or previous_declared <> declared then
      raise exception 'This check-in request was already used for different details.';
    end if;
    return private.home_safe_result(me,p_request);
  end if;

  perform id from public.members where id=any(participants) order by id for share;
  get diagnostics locked_members = row_count;
  foreach recipient in array targets loop
    perform private.lock_direct_pair(me,recipient);
  end loop;
  perform private.require_home_safe_owner(me);
  -- Match the demo's refusal precedence when both the time and audience/posting rules changed.
  perform private.home_safe_time_check(declared,clock_timestamp());
  if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.'; end if;
  if locked_auth <> cardinality(participants) or locked_members <> cardinality(participants)
     or exists(select from unnest(targets) id where not private.home_safe_target_ok(me,id)) then
    raise exception 'Your recipients changed. Review who you’re messaging.';
  end if;

  recorded := clock_timestamp();
  perform private.home_safe_time_check(declared,recorded);
  insert into private.home_safe_requests(owner_id,request_id,fingerprint,declared_at,recorded_at,total)
  values(me,p_request,payload_hash,declared,recorded,cardinality(targets)+cardinality(rooms));
  foreach recipient in array targets loop
    chat := public.open_direct_chat(recipient);
    -- The opener reuses an existing direct_key without repairing its membership.
    if array(select cm.member_id from public.conversation_members cm
             join public.conversations c on c.id=cm.conversation_id
             where c.id=chat and c.kind='direct' order by cm.member_id)
       <> array[least(me,recipient),greatest(me,recipient)] then
      perform private.raise_chat_problem(chat); -- Preserve ordinary refusal when the caller cannot read it.
      raise exception 'Your recipients changed. Review who you’re messaging.';
    end if;
    msg := public.send_message(chat,private.home_safe_body(declared),'[]'::jsonb,null);
    position := position + 1;
    insert into private.home_safe_items(owner_id,request_id,ordinal,recipient_id,conversation_id,message_id)
    values(me,p_request,position,recipient,chat,msg);
  end loop;
  foreach room in array rooms loop
    -- Each permitted kind has a unique index and contains only the ordinary shared room.
    select c.id into chat from public.conversations c where c.kind=room::public.chat_kind for share;
    if not found or not private.can_read_chat(chat) then
      raise exception 'That chat is unavailable. Review where you’re sending.';
    end if;
    msg := public.send_message(chat,private.home_safe_body(declared),'[]'::jsonb,null);
    position := position + 1;
    insert into private.home_safe_items(owner_id,request_id,ordinal,room_kind,conversation_id,message_id)
    values(me,p_request,position,room,chat,msg);
  end loop;
  -- Ordinary chat can itself wait for a unique direct_key or chat_reads row.
  perform private.home_safe_time_check(declared,clock_timestamp());
  return private.home_safe_result(me,p_request);
end $$;

-- Keep the old signature and grants. Both paths share one request lock, comparison and transaction.
create or replace function public.send_home_safe(p_request uuid,p_recipients uuid[],p_declared_at timestamptz)
returns jsonb language sql security definer set search_path = '' as $$
  select public.send_home_safe_v2(p_request,p_recipients,'{}'::text[],p_declared_at)
$$;
revoke all on function public.send_home_safe_v2(uuid,uuid[],text[],timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.send_home_safe_v2(uuid,uuid[],text[],timestamptz) to authenticated;
