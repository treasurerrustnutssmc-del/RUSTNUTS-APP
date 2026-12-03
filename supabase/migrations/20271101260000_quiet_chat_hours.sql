-- Optional Melbourne daily chat silence. No member-profile or notification-category changes.
create table private.quiet_chat_hours (
 member_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false,
 starts text not null default '',
 ends text not null default '',
 check ((not enabled and starts='' and ends='') or
   (starts ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and starts<>ends))
);
-- Only schedule metadata is retained, so later stacked pushes cannot replay quiet history.
-- Held outbox rows have no age limit; do not prune revisions while that remains true.
create table private.quiet_chat_hours_history (
 id bigint generated always as identity primary key,
 member_id uuid not null references auth.users(id) on delete cascade,
 starts text not null check(starts ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 ends text not null check(ends ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 active_from timestamptz not null,
 active_until timestamptz,
 check(starts<>ends), check(isfinite(active_from)),
 check(active_until is null or (isfinite(active_until) and active_until>=active_from))
);
create index quiet_chat_hours_history_owner on private.quiet_chat_hours_history(member_id,active_from);
create unique index quiet_chat_hours_history_current on private.quiet_chat_hours_history(member_id) where active_until is null;
alter table private.quiet_chat_hours enable row level security;
alter table private.quiet_chat_hours_history enable row level security;
revoke all on private.quiet_chat_hours,private.quiet_chat_hours_history from public,anon,authenticated;
revoke all on sequence private.quiet_chat_hours_history_id_seq from public,anon,authenticated;

create function private.quiet_chat_time(p_start text,p_end text,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
 select case when p_start<p_end then local_time>=p_start and local_time<p_end
   else local_time>=p_start or local_time<p_end end
 from (select to_char(p_at at time zone 'Australia/Melbourne','HH24:MI') as local_time) t;
$$;

-- A constant-offset local span either starts quiet or reaches the next daily quiet start.
-- Keep wall timestamps here: converting a nonexistent/ambiguous wall boundary to an instant
-- would invent skipped minutes or choose just one occurrence of a repeated hour.
create function private.quiet_chat_local_span(p_start text,p_end text,p_from timestamp,p_until timestamp)
returns boolean language sql immutable set search_path='' as $$
 select p_from<=p_until and (
  case when p_start<p_end then p_from::time>=p_start::time and p_from::time<p_end::time
    else p_from::time>=p_start::time or p_from::time<p_end::time end
  or p_from::date+p_start::time+
    case when p_from::time>p_start::time then interval '1 day' else interval '0 days' end<=p_until
 );
$$;

-- Melbourne has at most one UTC-offset transition within 50 hours. An ordinary span is
-- O(1); a transition span finds the actual instant in at most 38 bisections to microsecond
-- precision, then checks the two constant-offset spans. Both repeated occurrences count,
-- skipped wall minutes do not. A daily window may disappear on one spring-transition day
-- only, so every >=50-hour span still contains a complete ordinary local day.
create function private.quiet_chat_span(p_start text,p_end text,p_from timestamptz,p_until timestamptz)
returns boolean language plpgsql stable set search_path='' as $$
declare
 local_from timestamp:=p_from at time zone 'Australia/Melbourne';
 local_until timestamp:=p_until at time zone 'Australia/Melbourne';
 from_offset interval:=local_from-(p_from at time zone 'UTC');
 lower_at timestamptz:=p_from; upper_at timestamptz:=p_until; probe timestamptz;
begin
 if p_from>p_until then return false;end if;
 if p_until-p_from>=interval '50 hours' then return true;end if;
 if from_offset=local_until-(p_until at time zone 'UTC') then
  return private.quiet_chat_local_span(p_start,p_end,local_from,local_until);
 end if;
 for iteration in 1..38 loop
  exit when upper_at-lower_at<=interval '1 microsecond';
  probe:=lower_at+(upper_at-lower_at)/2;
  if (probe at time zone 'Australia/Melbourne')-(probe at time zone 'UTC')=from_offset then
   lower_at:=probe;
  else upper_at:=probe;end if;
 end loop;
 return private.quiet_chat_local_span(p_start,p_end,local_from,
   (upper_at-interval '1 microsecond') at time zone 'Australia/Melbourne')
  or private.quiet_chat_local_span(p_start,p_end,upper_at at time zone 'Australia/Melbourne',local_until);
end;
$$;

create function private.quiet_chat_suppresses(p_member uuid,p_created timestamptz,p_at timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.quiet_chat_hours h where h.member_id=p_member and h.enabled
   and private.quiet_chat_time(h.starts,h.ends,p_at))
 or exists(select 1 from private.quiet_chat_hours_history h where h.member_id=p_member
   and h.active_from<=p_at and (h.active_until is null or h.active_until>p_created)
   and private.quiet_chat_span(h.starts,h.ends,greatest(p_created,h.active_from),
     least(p_at,coalesce(h.active_until-interval '1 microsecond',p_at))));
$$;
revoke all on function private.quiet_chat_time(text,text,timestamptz),
 private.quiet_chat_local_span(text,text,timestamp,timestamp),
 private.quiet_chat_span(text,text,timestamptz,timestamptz),
 private.quiet_chat_suppresses(uuid,timestamptz,timestamptz) from public,anon,authenticated;

create function public.my_quiet_chat_hours() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); settings jsonb;
begin
 if me is null then raise exception 'Sign in first.';end if;
 if not private.is_chat_user() or not exists(select 1 from auth.users where id=me) then
  raise exception 'Only approved members can do that.';end if;
 select jsonb_build_object('enabled',h.enabled,'start',h.starts,'end',h.ends) into settings
 from private.quiet_chat_hours h where h.member_id=me;
 return jsonb_build_object('memberId',me,'serverNow',clock_timestamp(),'settings',
  coalesce(settings,jsonb_build_object('enabled',false,'start','','end','')));
end;
$$;

create function public.set_quiet_chat_hours(p_enabled boolean,p_start text,p_end text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); at_time timestamptz; previous private.quiet_chat_hours%rowtype;
begin
 perform public.my_quiet_chat_hours();
 if p_enabled is null or p_start is null or p_end is null or not (
  (not p_enabled and p_start='' and p_end='') or
  (p_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and p_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and p_start<>p_end)) then
  raise exception 'Choose different start and end times in HH:mm format (00:00 to 23:59).';
 end if;
 perform private.chat_mute_gate();
 perform public.my_quiet_chat_hours(); -- Recheck access after the shared enqueue/dispatch gate.
 at_time:=clock_timestamp();
 select * into previous from private.quiet_chat_hours where member_id=me;
 if found and previous.enabled=p_enabled and previous.starts=p_start and previous.ends=p_end then
  return public.my_quiet_chat_hours();
 end if;
 update private.quiet_chat_hours_history set active_until=at_time where member_id=me and active_until is null;
 insert into private.quiet_chat_hours(member_id,enabled,starts,ends) values(me,p_enabled,p_start,p_end)
 on conflict(member_id) do update set enabled=excluded.enabled,starts=excluded.starts,ends=excluded.ends;
 if p_enabled then
  insert into private.quiet_chat_hours_history(member_id,starts,ends,active_from) values(me,p_start,p_end,at_time);
 end if;
 update private.push_outbox o set status='skipped',sent_at=at_time
 where o.member_id=me and o.status in('queued','held') and o.data->>'kind' in('chat','tag')
  and private.quiet_chat_suppresses(me,o.created_at,at_time);
 return public.my_quiet_chat_hours();
end;
$$;
revoke all on function public.my_quiet_chat_hours(),public.set_quiet_chat_hours(boolean,text,text) from public,anon,authenticated;
grant execute on function public.my_quiet_chat_hours(),public.set_quiet_chat_hours(boolean,text,text) to authenticated;

-- push_take from migration 230 calls this while holding the same gate. Keep its queue,
-- master switch, dedupe, access and cleanup behavior; only chat/tag payloads participate.
create or replace function private.chat_push_suppressed(p_member uuid,p_data jsonb,p_created timestamptz)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare chat uuid; at_time timestamptz:=clock_timestamp();
begin
 if coalesce(p_data->>'kind','') not in('chat','tag') then return false;end if;
 begin chat:=(p_data->>'chatId')::uuid;
 exception when invalid_text_representation then return true;end;
 return chat is null or not private.member_can_read_chat(p_member,chat)
  or private.chat_is_muted(p_member,chat,at_time)
  or coalesce(p_created<=private.chat_mute_cutoff(p_member,chat,at_time),false)
  or private.quiet_chat_suppresses(p_member,p_created,at_time);
end;
$$;
revoke all on function private.chat_push_suppressed(uuid,jsonb,timestamptz) from public,anon,authenticated;

-- Existing migration 230 message/category/mention/stack logic, with the extra quiet gate.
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
      and not private.quiet_chat_suppresses(who,m.created_at,clock_timestamp())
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
          and not private.quiet_chat_suppresses(who,new.created_at,clock_timestamp())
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
