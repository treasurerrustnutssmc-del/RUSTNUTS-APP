-- Chat labels now prefer a nonblank road name, otherwise the full name. Resolve each occurrence
-- before delivering pushes so @John Smith cannot also tag the legacy alias of John Brown.
-- Current names normalize exactly the ECMAScript whitespace used by chatMemberIdentity.ts.
-- Global short_name, notification preferences, access rules and existing error handling stay intact.
create or replace function private.chat_identity_tidy(p_name text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(coalesce(p_name, ''),
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'));
$$;
revoke all on function private.chat_identity_tidy(text) from public, anon, authenticated;

create or replace function private.chat_mention_targets(p_body text, p_chat uuid)
returns uuid[] language plpgsql volatile set search_path = '' as $$
declare
  b text := lower(coalesce(p_body, ''));
  ids uuid[];
  names text[];
  ranks int[];
  matched uuid[];
  targets uuid[] := array[]::uuid[];
  start_at int := 1;
  at int;
  i int;
  name_len int;
  best_len int;
  best_rank int;
begin
  -- Candidates are every eligible reader, not just devices or enabled notifications. An offline
  -- or blocked reader's longer name must not redirect a mention to somebody's shorter alias.
  with readers as materialized (
    select m.id,
      coalesce(nullif(private.chat_identity_tidy(m.road_name), ''), private.chat_identity_tidy(m.full_name)) as current_name,
      private.short_name(m) as legacy_name
    from public.members m where private.member_can_read_chat(m.id, p_chat)
  ), candidates as (
    select id, current_name as name, 0 as priority from readers
    union all select id, legacy_name, 1 from readers where current_name <> ''
  )
  select array_agg(id), array_agg(lower(name)), array_agg(priority) into ids, names, ranks
  from candidates where private.chat_identity_tidy(name) <> '';

  loop
    at := strpos(substr(b, start_at), '@');
    exit when at = 0;
    at := at + start_at - 1;
    best_len := 0;
    best_rank := 2;
    matched := array[]::uuid[];
    if at = 1 or substr(b, at - 1, 1) !~ '[[:alnum:]_]' then
      for i in 1..coalesce(array_length(names, 1), 0) loop
        name_len := length(names[i]);
        if substr(b, at + 1, name_len) = names[i]
          and substr(b, at + name_len + 1, 1) !~ '[[:alnum:]_]' then
          if name_len > best_len or (name_len = best_len and ranks[i] < best_rank) then
            best_len := name_len;
            best_rank := ranks[i];
            matched := array[ids[i]];
          elsif name_len = best_len and ranks[i] = best_rank then
            matched := array_append(matched, ids[i]);
          end if;
        end if;
      end loop;
    end if;
    targets := targets || matched;
    start_at := at + best_len + 1;
  end loop;
  return array(select distinct id from unnest(targets) id);
end;
$$;
revoke all on function private.chat_mention_targets(text, uuid) from public, anon, authenticated;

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
        if private.member_can_read_chat(who, c.id) then
          if tagged then
            insert into private.push_outbox (member_id, dedupe_key, title, body, data)
            values (who, 'chat:' || new.id,
              private.short_name(sender) || ' tagged ' || case when by_name or c.kind = 'direct' then 'you' else 'everyone' end
                || case when c.kind = 'direct' then '' else ' · ' || t end,
              b,
              jsonb_build_object('kind', 'tag', 'chatId', c.id, 'line', b))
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
            insert into private.push_outbox (member_id, dedupe_key, title, body, data)
            values (who, 'chat:' || new.id,
              case when n > 1 then t || ' · ' || n || ' new messages' else t end,
              case when n > 1 then stack->>'lines' else b end,
              jsonb_build_object('kind', 'chat', 'chatId', c.id, 'line', b))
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
