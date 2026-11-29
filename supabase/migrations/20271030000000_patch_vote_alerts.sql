-- Patch vote alerts (docs/superpowers/specs/2026-11-29-patch-vote-alerts-design.md). A patch vote needs
-- every Home Chapter Full Member (4.9), so each one hears when it opens, and those who haven't voted
-- get one reminder an evening until it closes. Not a setting: the FNG can't be patched without them.
-- The pushes go on the Club news channel like any other club push, so send-push needs no change. They
-- never say who has or hasn't voted, or how.

-- A patch vote: the chapter's Full Members voting, unanimously, on one of its FNGs. A vote to remove a
-- board member (9.3) is also the chapter's Full Members voting about someone, but it names the seat.
create or replace function private.is_patch_vote(v public.votes)
returns boolean language sql immutable set search_path = '' as $$
  select v.electorate = 'chapter_patched' and v.subject_member_id is not null and v.subject_role is null
    and v.threshold = 'unanimous';
$$;

-- "Sun 06/12/2026 8:00 pm", Melbourne time.
create or replace function private.vote_closes(v public.votes)
returns text language sql immutable set search_path = '' as $$
  select private.club_day(v.closes_at) || ' ' || private.club_time(v.closes_at);
$$;

-- The vote opens: each elector's ballot row is written, and each hears about it, except whoever
-- opened it, who is looking at it (their reminders still come from the next evening).
create or replace function private.push_patch_vote_opened()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v public.votes%rowtype;
  who text;
begin
  select * into v from public.votes where id = new.vote_id;
  if v.id is null or not private.is_patch_vote(v) or v.closed_at is not null or new.voted_at is not null
     or new.member_id is not distinct from v.created_by then
    return new;
  end if;
  select private.short_name(m) into who from public.members m where m.id = v.subject_member_id;
  insert into private.push_outbox (member_id, dedupe_key, title, body, data)
  values (new.member_id, 'patch-vote:' || v.id, 'Your vote is needed',
    who || '’s patch vote is open. Every Full Member has to vote before ' || who || ' can be patched. Closes '
      || private.vote_closes(v) || '.',
    jsonb_build_object('kind', 'vote', 'voteId', v.id))
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end;
$$;

drop trigger if exists vote_electors_push_patch on public.vote_electors;
create trigger vote_electors_push_patch after insert on public.vote_electors
  for each row execute function private.push_patch_vote_opened();

-- Each evening: every elector still to vote on an open patch vote, from the day after it opened, while
-- they're still an approved member and the FNG is still an FNG. One a day (the Melbourne date is in the key); within 24 hours of
-- closing it's the last day.
create or replace function private.patch_vote_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Australia/Melbourne')::date;
begin
  insert into private.push_outbox (member_id, dedupe_key, title, body, data)
  select e.member_id, 'patch-vote-reminder:' || v.id || ':' || today,
    case when v.closes_at <= now() + interval '24 hours' then 'Last day to vote' else 'Still waiting on your vote' end,
    private.short_name(s) || '’s patch vote can’t go forward without your vote. Closes ' || private.vote_closes(v) || '.',
    jsonb_build_object('kind', 'vote', 'voteId', v.id)
  from public.votes v
  join public.vote_electors e on e.vote_id = v.id
  join public.members m on m.id = e.member_id
  join public.members s on s.id = v.subject_member_id
  where private.is_patch_vote(v) and v.closed_at is null and v.closes_at > now()
    and (v.opened_at at time zone 'Australia/Melbourne')::date < today
    and e.voted_at is null and m.approval = 'approved' and s.status = 'fng'
  on conflict (member_id, dedupe_key) do nothing;
end;
$$;

revoke all on function private.is_patch_vote(public.votes), private.vote_closes(public.votes),
  private.push_patch_vote_opened(), private.patch_vote_reminders() from public, anon, authenticated;

-- 08:00 UTC: 7pm Melbourne in summer, 6pm in winter. Where pg_cron exists (Supabase).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'patch-vote-reminders';
    perform cron.schedule('patch-vote-reminders', '0 8 * * *', 'select private.patch_vote_reminders()');
  end if;
end $$;
