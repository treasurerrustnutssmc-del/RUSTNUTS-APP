-- Voluntary Home Safe messages. Ordinary DMs own the content, notifications and retention.
create table private.home_safe_requests (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  declared_at timestamptz not null,
  recorded_at timestamptz not null,
  total smallint not null check (total between 1 and 5),
  primary key (owner_id, request_id)
);

create table private.home_safe_items (
  owner_id uuid not null,
  request_id uuid not null,
  ordinal smallint not null check (ordinal between 1 and 5),
  recipient_id uuid references auth.users(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  primary key (owner_id, request_id, ordinal),
  foreign key (owner_id, request_id) references private.home_safe_requests on delete cascade
);
create index home_safe_items_recipient on private.home_safe_items(recipient_id);
create index home_safe_items_chat on private.home_safe_items(conversation_id);
create index home_safe_items_message on private.home_safe_items(message_id);
alter table private.home_safe_requests enable row level security;
alter table private.home_safe_items enable row level security;
revoke all on private.home_safe_requests, private.home_safe_items from public, anon, authenticated, service_role;

-- Ordinary account erasure can nested-delete messages after a request has been removed
-- but before its queued FK cascade to items has fired. Clear its items while the key
-- still exists, including when all constraints are IMMEDIATE in a larger transaction.
create function private.clear_home_safe_request_items()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.home_safe_items where (owner_id,request_id)=(old.owner_id,old.request_id);
  return old;
end $$;
create trigger home_safe_clear_items before delete on private.home_safe_requests
for each row execute function private.clear_home_safe_request_items();
revoke all on function private.clear_home_safe_request_items() from public, anon, authenticated, service_role;

-- Separate advisory lock spaces. Colliding hashes only serialize unrelated operations.
create function private.lock_home_safe_request(p_owner uuid, p_request uuid)
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(21001, hashtext(p_owner::text || ':' || p_request::text))
$$;
create function private.lock_direct_pair(a uuid, b uuid)
returns void language sql strict set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('direct-pair:' || least(a,b)::text || ':' || greatest(a,b)::text, 0))
$$;

-- Preserve the ordinary block RPC's rules, including Family access and the existing target check.
create or replace function public.set_block(p_member uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform id from auth.users where id in (me,p_member) order by id for key share;
  perform id from public.members where id in (me,p_member) order by id for share;
  perform private.lock_direct_pair(me,p_member);
  if not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  if not exists (select 1 from public.members where id = p_member) then raise exception 'That member no longer exists.'; end if;
  if p_member = me then raise exception 'You can’t block yourself.'; end if;
  if p_blocked then
    insert into public.member_blocks (blocker_id,blocked_id) values (me,p_member) on conflict do nothing;
  else
    delete from public.member_blocks where blocker_id=me and blocked_id=p_member;
  end if;
end $$;

create function private.require_home_safe_owner(me uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not exists (select from auth.users where id=me) then raise exception 'Your account or access changed.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if exists(select from public.members where id=me and status='introduced') then
    raise exception 'Private chats open up once you’re an FNG.';
  end if;
end $$;

create function private.home_safe_time_check(declared timestamptz, current_instant timestamptz)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if declared > current_instant + interval '2 minutes' then
    raise exception 'The check-in time is ahead of the server. Check your phone’s clock.';
  end if;
  if current_instant > declared + interval '30 minutes' then
    raise exception 'This check-in is too old to send. Check your chats before starting again.';
  end if;
end $$;

create function private.home_safe_utc(t timestamptz)
returns text language sql stable strict set search_path = '' as $$
  select to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;
create function private.home_safe_body(t timestamptz)
returns text language sql stable strict set search_path = '' as $$
  select E'I''m home safe.\nChecked in at ' ||
    to_char(t at time zone 'Australia/Melbourne','HH24:MI "on" DD/MM/YYYY') || ' (Melbourne time).'
$$;

-- Both the send preflight and latest receipt projection use the ordinary direct-audience rules.
create function private.home_safe_target_ok(me uuid, target uuid)
returns boolean language sql stable set search_path = '' as $$
  select target <> me and exists(
    select from auth.users u join public.members m on m.id=u.id
    where u.id=target and m.approval='approved' and m.status not in ('introduced','family')
  ) and not private.blocked_between(me,target)
$$;

create function private.home_safe_result(me uuid, k uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('request_id',r.request_id,'declared_at',private.home_safe_utc(r.declared_at),
    'recorded_at',private.home_safe_utc(r.recorded_at),'total',r.total,'items',(
      select jsonb_agg(jsonb_build_object(
        'recipient_id',case when visible then i.recipient_id end,
        'conversation_id',case when visible then i.conversation_id end,
        'message_id',case when visible and m.removed_at is null then i.message_id end,
        'outcome',case when not visible then 'unavailable'
          when i.message_id is null or i.conversation_id is null or m.removed_at is not null then 'removed'
          else 'saved' end) order by i.ordinal)
      from private.home_safe_items i
      left join public.messages m on m.id=i.message_id
      cross join lateral (select coalesce(private.home_safe_target_ok(me,i.recipient_id),false)
        and (i.conversation_id is null or (
          private.can_read_chat(i.conversation_id)
          and exists(select from public.conversations c join public.conversation_members cm on cm.conversation_id=c.id
            where c.id=i.conversation_id and c.kind='direct' and cm.member_id=i.recipient_id)))
        and (i.message_id is null or (m.author_id=me and m.conversation_id=i.conversation_id)) as visible) access
      where (i.owner_id,i.request_id)=(r.owner_id,r.request_id)
    )) from private.home_safe_requests r where (r.owner_id,r.request_id)=(me,k)
$$;

create function public.home_safe_receipt(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_request is null then raise exception 'This check-in request is invalid.'; end if;
  perform id from auth.users where id=me for key share;
  perform private.lock_home_safe_request(me,p_request);
  perform id from public.members where id=me for share;
  perform private.require_home_safe_owner(me);
  return private.home_safe_result(me,p_request);
end $$;

create function public.send_home_safe(p_request uuid,p_recipients uuid[],p_declared_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  targets uuid[];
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
  if coalesce(cardinality(p_recipients),0) not between 1 and 5 or array_ndims(p_recipients) <> 1
     or exists(select from unnest(p_recipients) id where id is null) then
    raise exception 'Choose 1 to 5 members.';
  end if;
  select array_agg(distinct id order by id) into targets from unnest(p_recipients) id;
  if cardinality(targets) <> cardinality(p_recipients) then raise exception 'Choose each member only once.'; end if;
  if declared is null or not isfinite(declared) then raise exception 'The check-in time is invalid.'; end if;
  -- UUID JSON contains no escaped text. array_to_json has the same compact bytes as JSON.stringify.
  payload_hash := sha256(convert_to('[1,'||array_to_json(targets)::text||',"'||private.home_safe_utc(declared)||'"]','UTF8'));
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
  values(me,p_request,payload_hash,declared,recorded,cardinality(targets));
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
  -- Ordinary chat can itself wait for a unique direct_key or chat_reads row.
  perform private.home_safe_time_check(declared,clock_timestamp());
  return private.home_safe_result(me,p_request);
end $$;

revoke all on function private.lock_home_safe_request(uuid,uuid), private.lock_direct_pair(uuid,uuid),
  private.require_home_safe_owner(uuid), private.home_safe_target_ok(uuid,uuid),
  private.home_safe_time_check(timestamptz,timestamptz), private.home_safe_utc(timestamptz),
  private.home_safe_body(timestamptz), private.home_safe_result(uuid,uuid),
  public.home_safe_receipt(uuid), public.send_home_safe(uuid,uuid[],timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.home_safe_receipt(uuid), public.send_home_safe(uuid,uuid[],timestamptz) to authenticated;
