-- Polls in the chats, with locked answers (Jeff, 29 Nov 2026: "can we add the ability to create polls
-- inside the chats where the options cant be changed or added too?").
-- See docs/superpowers/specs/2026-11-29-chat-polls-design.md. Casual chat polls only: the club's formal
-- votes (votes, vote_electors, vote_ballots) are separate and untouched.
--
-- A poll is a message ("📊 " and the question, so pushes, the chat list, reports and older app builds
-- read it) with a poll row, its answers and its votes. Members only read these tables; the only ways in
-- are start_poll, vote_poll and end_poll. Triggers refuse any change to the question, the one-or-many
-- setting or an answer, and any answer added after the poll was made, even from the database's owner.
-- Needs 20270980000100_chat_topics.sql (can_moderate for topics) first.

create table if not exists public.message_polls (
  message_id uuid primary key references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  question text not null check (char_length(question) between 1 and 200),
  multi boolean not null default false,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.members (id) on delete set null
);

create table if not exists public.message_poll_options (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.message_polls (message_id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  position int not null check (position between 0 and 9),
  label text not null check (char_length(label) between 1 and 80),
  unique (message_id, position)
);

create table if not exists public.message_poll_votes (
  message_id uuid not null references public.message_polls (message_id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  option_id uuid not null references public.message_poll_options (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (option_id, member_id)
);
create index if not exists message_poll_votes_by_poll on public.message_poll_votes (message_id, member_id);
create index if not exists message_poll_options_by_chat on public.message_poll_options (conversation_id);
create index if not exists message_poll_votes_by_chat on public.message_poll_votes (conversation_id);
create index if not exists message_polls_by_chat on public.message_polls (conversation_id);
create index if not exists message_poll_votes_by_member on public.message_poll_votes (member_id);
create index if not exists message_polls_by_closer on public.message_polls (closed_by);

-- Read only, and only by whoever reads the chat.
alter table public.message_polls enable row level security;
alter table public.message_poll_options enable row level security;
alter table public.message_poll_votes enable row level security;
revoke all on public.message_polls, public.message_poll_options, public.message_poll_votes from public, anon, authenticated;
grant select on public.message_polls, public.message_poll_options, public.message_poll_votes to authenticated;
drop policy if exists message_polls_read on public.message_polls;
create policy message_polls_read on public.message_polls for select to authenticated
  using ((select private.can_read_chat(conversation_id)));
drop policy if exists message_poll_options_read on public.message_poll_options;
create policy message_poll_options_read on public.message_poll_options for select to authenticated
  using ((select private.can_read_chat(conversation_id)));
drop policy if exists message_poll_votes_read on public.message_poll_votes;
create policy message_poll_votes_read on public.message_poll_votes for select to authenticated
  using ((select private.can_read_chat(conversation_id)));

-- The locks. Only the end (closed_at, closed_by, once) may change on a poll.
create or replace function private.lock_poll()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.question is distinct from old.question or new.multi is distinct from old.multi
     or new.message_id is distinct from old.message_id or new.conversation_id is distinct from old.conversation_id
     or new.created_at is distinct from old.created_at then
    raise exception 'A poll’s question and answers can’t be changed.';
  end if;
  -- Whoever ended it can lose their account (closed_by goes to null); nothing else about an end changes.
  if old.closed_at is not null and (new.closed_at is distinct from old.closed_at
                                    or (new.closed_by is distinct from old.closed_by and new.closed_by is not null)) then
    raise exception 'An ended poll can’t be reopened.';
  end if;
  return new;
end;
$$;
drop trigger if exists lock_poll on public.message_polls;
create trigger lock_poll before update on public.message_polls
  for each row execute function private.lock_poll();

-- Answers never change, and only go in while their poll is being made (the same transaction: now() is
-- when it began).
create or replace function private.lock_poll_options()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then raise exception 'A poll’s question and answers can’t be changed.'; end if;
  if not exists (select 1 from public.message_polls p where p.message_id = new.message_id and p.created_at = now()) then
    raise exception 'A poll’s answers can’t be added to.';
  end if;
  return new;
end;
$$;
drop trigger if exists lock_poll_options on public.message_poll_options;
create trigger lock_poll_options before insert or update on public.message_poll_options
  for each row execute function private.lock_poll_options();

-- Nor is an answer taken out, except with its whole poll (when the poll's message goes).
create or replace function private.keep_poll_options()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.message_polls p where p.message_id = old.message_id) then
    raise exception 'A poll’s question and answers can’t be changed.';
  end if;
  return old;
end;
$$;
drop trigger if exists keep_poll_options on public.message_poll_options;
create trigger keep_poll_options before delete on public.message_poll_options
  for each row execute function private.keep_poll_options();

-- Removing a poll's message takes the poll and its votes with it.
create or replace function private.poll_message_removed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.message_polls where message_id = new.id;
  return null;
end;
$$;
drop trigger if exists poll_message_removed on public.messages;
create trigger poll_message_removed after update of removed_at on public.messages
  for each row when (new.removed_at is not null and old.removed_at is null)
  execute function private.poll_message_removed();

-- Delete my account forgets a member's doings (private.forget_member): their poll votes go too.
create or replace function private.forget_poll_votes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.message_poll_votes where member_id = new.id;
  return null;
end;
$$;
drop trigger if exists forget_poll_votes on public.members;
create trigger forget_poll_votes after update of account_deleted_on on public.members
  for each row when (new.account_deleted_on is not null and old.account_deleted_on is null)
  execute function private.forget_poll_votes();

-- Starts a poll in a chat: the question, 2 to 10 answers, and whether members can pick more than one.
-- Whoever can post in the chat (send_message's rules). The app checks the same, with the same words
-- (src/domain/chatPolls.ts). Returns the poll's message id.
create or replace function public.start_poll(p_chat uuid, p_question text, p_options text[], p_multi boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.conversations%rowtype;
  other uuid;
  question text := btrim(coalesce(p_question, ''), E' \t\r\n');
  answers text[] := '{}';
  a text;
  msg uuid;
  i int;
begin
  perform private.raise_chat_problem(p_chat);
  select * into c from public.conversations where id = p_chat;
  if c.kind = 'direct' then
    select member_id into other from public.conversation_members where conversation_id = p_chat and member_id <> me;
    if other is not null and private.blocked_between(me, other) then raise exception 'You can’t message them.'; end if;
  end if;
  if question = '' then raise exception 'Ask a question.'; end if;
  if char_length(question) > 200 then raise exception 'Keep the question under 200 characters.'; end if;
  if coalesce(cardinality(p_options), 0) < 2 then raise exception 'Give at least two answers.'; end if;
  if cardinality(p_options) > 10 then raise exception 'Up to 10 answers.'; end if;
  foreach a in array p_options loop
    a := btrim(coalesce(a, ''), E' \t\r\n');
    if a = '' then raise exception 'An answer can’t be blank.'; end if;
    if char_length(a) > 80 then raise exception 'Keep each answer under 80 characters.'; end if;
    if lower(a) = any (select lower(x) from unnest(answers) x) then raise exception 'Two answers are the same.'; end if;
    answers := answers || a;
  end loop;

  -- The message goes in as any message does: closed topics, the club rules and the push follow.
  msg := public.send_message(p_chat, '📊 ' || question, '[]'::jsonb, null);
  insert into public.message_polls (message_id, conversation_id, question, multi)
  values (msg, p_chat, question, coalesce(p_multi, false));
  for i in 1 .. cardinality(answers) loop
    insert into public.message_poll_options (message_id, conversation_id, position, label)
    values (msg, p_chat, i - 1, answers[i]);
  end loop;
  return msg;
end;
$$;

-- A poll's message, checked the way every vote and end is: it's a message, you read its chat, it's
-- still there, it's a poll.
create or replace function private.poll_for(p_message uuid)
returns public.message_polls language plpgsql stable security definer set search_path = '' as $$
declare
  m public.messages%rowtype;
  p public.message_polls%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  select * into m from public.messages where id = p_message;
  if not found then raise exception 'No such message.'; end if;
  perform private.raise_chat_problem(m.conversation_id);
  if m.removed_at is not null then raise exception 'That message was removed.'; end if;
  select * into p from public.message_polls where message_id = p_message;
  if not found then raise exception 'That message isn’t a poll.'; end if;
  return p;
end;
$$;

-- Sets my whole choice on a poll at once: the answers I pick (one at most on a one-answer poll), or none
-- to take my vote back. Anyone who reads the chat, while it hasn't ended.
create or replace function public.vote_poll(p_message uuid, p_options uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.message_polls%rowtype := private.poll_for(p_message);
  picks uuid[] := array(select distinct x from unnest(coalesce(p_options, '{}'::uuid[])) x);
begin
  -- One change to a poll at a time, so two quick taps can't leave two answers on a one-answer poll.
  select * into p from public.message_polls where message_id = p_message for update;
  if p.closed_at is not null then raise exception 'This poll has ended.'; end if;
  if exists (select 1 from unnest(picks) x
             where x is null or not exists (select 1 from public.message_poll_options o where o.id = x and o.message_id = p_message)) then
    raise exception 'That answer isn’t in this poll.';
  end if;
  if not p.multi and cardinality(picks) > 1 then raise exception 'Pick one answer.'; end if;
  delete from public.message_poll_votes where message_id = p_message and member_id = me and option_id <> all (picks);
  insert into public.message_poll_votes (message_id, conversation_id, option_id, member_id)
  select p_message, p.conversation_id, x, me from unnest(picks) x
  on conflict (option_id, member_id) do nothing;
  -- Phones hear about it the way they hear about reactions.
  update public.messages set updated_at = clock_timestamp() where id = p_message;
end;
$$;

-- Ends a poll: whoever started it, or whoever moderates the chat. Its results stay; it takes no more votes.
create or replace function public.end_poll(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.message_polls%rowtype := private.poll_for(p_message);
begin
  select * into p from public.message_polls where message_id = p_message for update;
  if (select author_id from public.messages where id = p_message) <> auth.uid()
     and not private.can_moderate(p.conversation_id) then
    raise exception 'Only whoever started the poll, or a moderator, can end it.';
  end if;
  if p.closed_at is not null then raise exception 'This poll has already ended.'; end if;
  update public.message_polls set closed_at = now(), closed_by = auth.uid() where message_id = p_message;
  update public.messages set updated_at = clock_timestamp() where id = p_message;
end;
$$;

revoke all on function public.start_poll(uuid, text, text[], boolean), public.vote_poll(uuid, uuid[]), public.end_poll(uuid)
  from public, anon;
grant execute on function public.start_poll(uuid, text, text[], boolean), public.vote_poll(uuid, uuid[]), public.end_poll(uuid)
  to authenticated;
revoke all on function private.lock_poll(), private.lock_poll_options(), private.keep_poll_options(), private.forget_poll_votes(), private.poll_message_removed(), private.poll_for(uuid)
  from public, anon, authenticated;
