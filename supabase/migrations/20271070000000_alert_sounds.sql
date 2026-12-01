-- Alert sounds to pick from (Jeff, 1-2 Dec 2026: "I want to add some different sounds for alerts, we
-- have my harley one"; "make the indian alert the default for anyone who puts in the app they ride an
-- indian .. of course let them change it later"). See docs/superpowers/specs/2026-12-01-alert-sounds-design.md.
--
-- notification_prefs.alert_sound is the member's pick: harley, sportbike, redline, flyby, indian or
-- plain (the phone's own sound). Null is no pick: the old Harley switch (rev_sound) off means plain;
-- otherwise the Indian rider meme for anyone with an Indian among their bikes, else the Harley. The app
-- decides the same way (alertSoundFor in src/domain/notifications.ts). push_take hands send-push the
-- decided sound as 'sound', beside 'rev' for the send-push already running. Needs
-- 20271020000100_chat_tags.sql first.

alter table public.notification_prefs add column if not exists alert_sound text
  check (alert_sound in ('harley', 'sportbike', 'redline', 'flyby', 'indian', 'plain'));

-- Older builds save the Harley switch only (the four- to seven-setting versions): off is the phone's
-- own sound; on keeps a bike sound already picked, or goes back to no pick.
create or replace function private.alert_sound_follows_rev()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.rev_sound is distinct from old.rev_sound and new.alert_sound is not distinct from old.alert_sound then
    new.alert_sound := case when new.rev_sound then nullif(old.alert_sound, 'plain') else 'plain' end;
  end if;
  return new;
end;
$$;
drop trigger if exists notification_prefs_alert_sound on public.notification_prefs;
create trigger notification_prefs_alert_sound before update on public.notification_prefs
  for each row execute function private.alert_sound_follows_rev();

-- Eight settings now: the seven, and the sound (null for no pick). The Harley switch is saved too, on
-- for any sound but the phone's own, so an older build on the same member reads something sensible.
create or replace function public.save_notification_prefs(
  p_ride_reminders boolean, p_ride_changes boolean, p_new_rides boolean, p_approvals boolean, p_rev_sound boolean,
  p_chat_messages boolean, p_chat_tags boolean, p_alert_sound text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_alert_sound is not null and p_alert_sound not in ('harley', 'sportbike', 'redline', 'flyby', 'indian', 'plain') then
    raise exception 'That sound isn''t one of the choices.';
  end if;
  insert into public.notification_prefs (member_id, ride_reminders, ride_changes, new_rides, approvals, rev_sound,
    chat_messages, chat_tags, alert_sound, updated_at)
  values (auth.uid(), p_ride_reminders, p_ride_changes, p_new_rides, p_approvals, coalesce(p_alert_sound, '') <> 'plain',
    p_chat_messages, p_chat_tags, p_alert_sound, now())
  on conflict (member_id) do update set
    ride_reminders = excluded.ride_reminders, ride_changes = excluded.ride_changes, new_rides = excluded.new_rides,
    approvals = excluded.approvals, rev_sound = excluded.rev_sound, chat_messages = excluded.chat_messages,
    chat_tags = excluded.chat_tags, alert_sound = excluded.alert_sound, updated_at = now();
end;
$$;
revoke all on function public.save_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.save_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean, text) to authenticated;

-- The sound a member's notifications play, decided as above.
create or replace function private.alert_sound_for(p_member uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.alert_sound from public.notification_prefs p where p.member_id = p_member),
    case
      when (select p.rev_sound from public.notification_prefs p where p.member_id = p_member) is false then 'plain'
      when exists (select 1 from public.bikes b where b.member_id = p_member and lower(btrim(b.make)) like 'indian%') then 'indian'
      else 'harley'
    end);
$$;
revoke all on function private.alert_sound_for(uuid) from public, anon, authenticated;

-- As before (20270301000400_rev_sound.sql), plus 'sound'.
create or replace function public.push_take(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  enabled boolean := private.push_enabled();
  taken bigint[];
begin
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
