-- Per-member chat silence. Preferences never alter membership, messages or chat_reads.
-- auth.users is deliberate: account erasure retains an anonymised public.members row.
create table private.chat_mutes (
  member_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  muted_until timestamptz,
  forever boolean not null default false,
  -- Retained after off/expiry, so the next ordinary push cannot replay muted history.
  suppress_before timestamptz not null default clock_timestamp(),
  primary key(member_id, conversation_id),
  check (not forever or muted_until is null),
  check (muted_until is null or isfinite(muted_until)),
  check (isfinite(suppress_before))
);
create index chat_mutes_conversation on private.chat_mutes(conversation_id);
alter table private.chat_mutes enable row level security;
revoke all on private.chat_mutes from public, anon, authenticated;
grant select on private.chat_mutes to authenticated;
create policy chat_mutes_read on private.chat_mutes for select to authenticated
  using (member_id = (select auth.uid()) and private.can_read_chat(conversation_id));

-- One short transaction gate orders mute, deferred message enqueue and dispatch claim. A single
-- gate avoids recipient-order deadlocks when a transaction sends to several different chats.
-- push_take acquires it BEFORE outbox row locks. It deliberately ends at the dispatch hand-off:
-- a push already returned to the worker/platform cannot be recalled by changing a preference.
create function private.chat_mute_gate() returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(73921, 230);
$$;
revoke all on function private.chat_mute_gate() from public, anon, authenticated;

create function private.chat_is_muted(p_member uuid, p_chat uuid, p_at timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.chat_mutes m
    where m.member_id = p_member
      and (m.conversation_id = p_chat or m.conversation_id =
        (select c.parent_id from public.conversations c where c.id = p_chat))
      and (m.forever or m.muted_until > p_at)
  );
$$;
create function private.chat_mute_cutoff(p_member uuid, p_chat uuid, p_at timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(greatest(m.suppress_before,
    case when m.forever then p_at when m.muted_until is not null then least(m.muted_until, p_at)
      else m.suppress_before end))
  from private.chat_mutes m
  where m.member_id = p_member
    and (m.conversation_id = p_chat or m.conversation_id =
      (select c.parent_id from public.conversations c where c.id = p_chat));
$$;
revoke all on function private.chat_is_muted(uuid,uuid,timestamptz),
  private.chat_mute_cutoff(uuid,uuid,timestamptz) from public, anon, authenticated;

create function public.my_chat_mutes() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); at_time timestamptz := clock_timestamp();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_chat_user() or not exists(select 1 from auth.users where id=me) then
    raise exception 'Only approved members can do that.';
  end if;
  return jsonb_build_object('memberId',me,'serverNow',at_time,'mutes',coalesce((
    select jsonb_agg(jsonb_build_object('chatId',m.conversation_id,'mutedUntil',m.muted_until,'forever',m.forever)
      order by m.conversation_id)
    from private.chat_mutes m where m.member_id=me
      and (m.forever or m.muted_until>at_time) and private.can_read_chat(m.conversation_id)
  ),'[]'::jsonb));
end;
$$;
create function public.set_chat_mute(p_chat uuid,p_duration text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); at_time timestamptz; until_time timestamptz;
begin
  perform private.raise_chat_problem(p_chat);
  if not exists(select 1 from auth.users where id=me) then raise exception 'Only approved members can do that.'; end if;
  if p_duration is null or p_duration not in ('hour','eight_hours','week','forever','off') then
    raise exception 'Choose 1 hour, 8 hours, 1 week, until unmuted or Unmute.';
  end if;
  perform private.chat_mute_gate();
  -- Recheck after waiting: no preference metadata or writes after capability loss.
  perform private.raise_chat_problem(p_chat);
  at_time := clock_timestamp();
  if p_duration='off' and not exists(select 1 from private.chat_mutes where member_id=me and conversation_id=p_chat) then
    return public.my_chat_mutes();
  end if;
  until_time := case p_duration when 'hour' then at_time+interval '1 hour'
    when 'eight_hours' then at_time+interval '8 hours' when 'week' then at_time+interval '168 hours' end;
  insert into private.chat_mutes(member_id,conversation_id,muted_until,forever,suppress_before)
  values(me,p_chat,until_time,p_duration='forever',at_time)
  on conflict(member_id,conversation_id) do update set
    muted_until=excluded.muted_until, forever=excluded.forever,
    -- Off stops at the actual unmute time, rather than the former future deadline.
    suppress_before=greatest(private.chat_mutes.suppress_before,
      case when p_duration<>'off' or private.chat_mutes.forever then at_time
        when private.chat_mutes.muted_until is not null then least(private.chat_mutes.muted_until,at_time)
        else private.chat_mutes.suppress_before end);
  if p_duration<>'off' then
    update private.push_outbox o set status='skipped',sent_at=at_time
    where o.member_id=me and o.status in('queued','held') and o.data->>'kind' in('chat','tag')
      and (o.data->>'chatId'=p_chat::text or o.data->>'chatId' in
        (select c.id::text from public.conversations c where c.parent_id=p_chat));
  end if;
  return public.my_chat_mutes();
end;
$$;
revoke all on function public.my_chat_mutes(),public.set_chat_mute(uuid,text) from public,anon,authenticated;
grant execute on function public.my_chat_mutes(),public.set_chat_mute(uuid,text) to authenticated;

-- Only chat/tag payloads participate. Malformed chat payloads fail closed, while ride safety and
-- every other notification keep the existing dispatch behaviour.
create function private.chat_push_suppressed(p_member uuid,p_data jsonb,p_created timestamptz)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare chat uuid; at_time timestamptz := clock_timestamp();
begin
  if coalesce(p_data->>'kind','') not in ('chat','tag') then return false; end if;
  begin chat := (p_data->>'chatId')::uuid;
  exception when invalid_text_representation then return true; end;
  return chat is null or not private.member_can_read_chat(p_member,chat)
    or private.chat_is_muted(p_member,chat,at_time)
    or coalesce(p_created <= private.chat_mute_cutoff(p_member,chat,at_time),false);
end;
$$;
revoke all on function private.chat_push_suppressed(uuid,jsonb,timestamptz) from public,anon,authenticated;

-- Existing stacking and mention resolution, with the per-member mute boundary.
create or replace function private.chat_push_stack(who uuid, msg public.messages, c public.conversations)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  since timestamptz;
  n int;
  lines text[];
begin
  select greatest(
      (select r.read_at from public.chat_reads r where r.conversation_id = c.id and r.member_id = who),
      (select max(m.created_at) from public.messages m where m.conversation_id = c.id and m.author_id = who),
      msg.created_at - interval '1 day',
      private.chat_mute_cutoff(who, c.id, clock_timestamp()))
  into since;
  -- No upper bound on time: a message saved a moment before another but written down after it still
  -- shows everything, so whichever push reaches the phone last is complete.
  with unread as (
    select m as msg, a as author, m.created_at, m.id
    from public.messages m
    join public.members a on a.id = m.author_id
    where m.conversation_id = c.id
      and m.removed_at is null
      and m.author_id <> who
      and m.created_at > since
      and not private.blocked_between(m.author_id, who)
  ), latest as (
    select u.*, row_number() over (order by u.created_at desc, u.id desc) as back from unread u
  )
  select (select count(*) from unread),
         array_agg(private.chat_push_body(l.msg, c, l.author) order by l.created_at, l.id)
  into n, lines
  from latest l where l.back <= 5;
  -- Phones take about 4 KB a push: keep the words under 1.5 KB, dropping the oldest lines first.
  while coalesce(array_length(lines, 1), 0) > 1 and octet_length(array_to_string(lines, E'\n')) > 1500 loop
    lines := lines[2:];
  end loop;
  return jsonb_build_object('count', coalesce(n, 0), 'lines', array_to_string(lines, E'\n'));
end;
$$;
revoke all on function private.chat_push_stack(uuid, public.messages, public.conversations) from public, anon, authenticated;

create or replace function private.push_chat_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.conversations%rowtype;
  -- Whose people hear it: the chat itself, or a topic's chat.
  g public.conversations%rowtype;
  sender public.members%rowtype;
  t text;
  b text;
  who uuid;
  stack jsonb;
  n int;
  everyone boolean;
  named_members uuid[];
  by_name boolean;
  tagged boolean;
begin
  begin
    if new.removed_at is not null then return null; end if;
    perform private.chat_mute_gate();
    select * into c from public.conversations where id = new.conversation_id;
    g := c;
    if c.kind = 'topic' then select * into g from public.conversations where id = c.parent_id; end if;
    select * into sender from public.members where id = new.author_id;
    t := private.chat_push_title(c, sender);
    b := private.chat_push_body(new, c, sender);
    everyone := private.tags_name(new.body, 'everyone');
    named_members := private.chat_mention_targets(new.body, c.id);
    for who, by_name, tagged in
      select x.member_id, x.by_name, x.tags_on and (x.by_name or everyone)
      from (
        select distinct d.member_id,
          m.id = any(named_members) as by_name,
          coalesce(p.chat_tags, true) as tags_on,
          coalesce(p.chat_messages, true) as chat_on
        from public.push_devices d
        join public.members m on m.id = d.member_id
        left join public.notification_prefs p on p.member_id = d.member_id
        where d.member_id <> new.author_id
          and (g.kind not in ('direct', 'group') or exists (
            select 1 from public.conversation_members cm where cm.conversation_id = g.id and cm.member_id = d.member_id))
          and not private.blocked_between(new.author_id, d.member_id)
      ) x
      -- Chat notifications off: only a tag gets through, unless Tags is off too.
      where x.chat_on or (x.tags_on and (x.by_name or everyone))
    loop
      begin
        if private.member_can_read_chat(who, c.id)
          and not private.chat_is_muted(who, c.id, clock_timestamp())
          and new.created_at > coalesce(private.chat_mute_cutoff(who,c.id,clock_timestamp()),
            '-infinity'::timestamptz) then
          if tagged then
            insert into private.push_outbox (member_id, dedupe_key, title, body, data, created_at)
            values (who, 'chat:' || new.id,
              private.short_name(sender) || ' tagged ' || case when by_name or c.kind = 'direct' then 'you' else 'everyone' end
                || case when c.kind = 'direct' then '' else ' · ' || t end,
              b,
              jsonb_build_object('kind', 'tag', 'chatId', c.id, 'line', b), new.created_at)
            on conflict (member_id, dedupe_key) do nothing;
          else
            begin
              stack := private.chat_push_stack(who, new, c);
              n := coalesce((stack->>'count')::int, 0);
            exception when others then
              -- No stack is no reason to miss the message: it goes on its own, as before.
              raise warning 'chat notification stack for message % to % not worked out: %', new.id, who, sqlerrm;
              n := 0;
            end;
            insert into private.push_outbox (member_id, dedupe_key, title, body, data, created_at)
            values (who, 'chat:' || new.id,
              case when n > 1 then t || ' · ' || n || ' new messages' else t end,
              case when n > 1 then stack->>'lines' else b end,
              jsonb_build_object('kind', 'chat', 'chatId', c.id, 'line', b), new.created_at)
            on conflict (member_id, dedupe_key) do nothing;
          end if;
        end if;
      exception when others then
        -- One member's problem doesn't cost everyone else the notification.
        raise warning 'chat notification for message % to % not written: %', new.id, who, sqlerrm;
      end;
    end loop;
  exception when others then
    raise warning 'chat notification for message % not written: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

-- Existing sounds and master hold remain intact.
create or replace function public.push_take(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  enabled boolean := private.push_enabled();
  taken bigint[];
begin
  perform private.chat_mute_gate();
  -- Recheck queued AND held chat work, including rows prepared before this migration.
  update private.push_outbox o set status='skipped',sent_at=clock_timestamp()
  where o.status in ('queued','held')
    and private.chat_push_suppressed(o.member_id,o.data,o.created_at);
  -- A run that died after claiming rows (a timeout, a failed hand-back): count them as failed.
  update private.push_outbox set status = 'failed', sent_at = now()
  where status = 'sending' and created_at < now() - interval '10 minutes';
  if not enabled then
    update private.push_outbox set status = 'held' where status = 'queued';
    return jsonb_build_object('enabled', false, 'messages', '[]'::jsonb);
  end if;
  select array_agg(id) into taken from (
    select id from private.push_outbox where status = 'queued' order by id limit p_limit for update skip locked
  ) q;
  if taken is null then return jsonb_build_object('enabled', true, 'messages', '[]'::jsonb); end if;
  update private.push_outbox o set status = 'skipped', sent_at = now()
  where o.id = any (taken) and not exists (select 1 from public.push_devices d where d.member_id = o.member_id);
  update private.push_outbox set status = 'sending' where id = any (taken) and status = 'queued';
  return jsonb_build_object('enabled', true, 'messages', coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'body', o.body, 'data', o.data,
      'tokens', (select jsonb_agg(d.token order by d.token) from public.push_devices d where d.member_id = o.member_id),
      'rev', coalesce((select p.rev_sound from public.notification_prefs p where p.member_id = o.member_id), true),
      'sound', private.alert_sound_for(o.member_id))
      order by o.id)
    from private.push_outbox o where o.id = any (taken) and o.status = 'sending'), '[]'::jsonb));
end;
$$;
revoke all on function public.push_take(int) from public, anon, authenticated;
grant execute on function public.push_take(int) to service_role;
