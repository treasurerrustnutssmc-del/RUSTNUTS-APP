-- Patch vote alerts name the FNG again (Jeff, 29 Nov 2026: "It only needs to be hidden from the person
-- the vote is about"). The voters see the name; the FNG never learns the vote is on: they aren't on
-- their own vote, the reminders skip them outright, and club_business shows them no vote about them.
-- Replaces 20271030000100's wording. Safe to run twice.

create or replace function private.push_patch_vote_opened()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v public.votes%rowtype;
  who text;
begin
  select * into v from public.votes where id = new.vote_id;
  if v.id is null or not private.is_patch_vote(v) or v.closed_at is not null or new.voted_at is not null
     or new.member_id is not distinct from v.created_by or new.member_id = v.subject_member_id then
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
    and e.member_id <> v.subject_member_id
  on conflict (member_id, dedupe_key) do nothing;
end;
$$;

revoke all on function private.push_patch_vote_opened(), private.patch_vote_reminders() from public, anon, authenticated;
