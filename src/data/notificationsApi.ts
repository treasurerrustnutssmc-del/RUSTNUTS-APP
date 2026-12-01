// Reading and saving the signed-in member's notification settings (live mode).

import type { SupabaseClient } from '@supabase/supabase-js';
import { ALERT_SOUNDS, alertSoundFromRev } from '../domain/notifications';
import type { AlertSound, NotificationPrefs } from '../domain/types';
import type { Database } from './database.types';
import { friendlyError } from './friendlyError';

/** Their saved settings, or null when they've never changed them (the app then uses the defaults). */
export async function loadNotificationPrefs(db: SupabaseClient<Database>): Promise<NotificationPrefs | null> {
  // RLS returns only the caller's own row.
  const { data, error } = await db.from('notification_prefs').select('*').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    rideReminders: data.ride_reminders,
    rideChanges: data.ride_changes,
    newRides: data.new_rides,
    approvals: data.approvals,
    // No sound picked (or alert-sounds.sql not live yet): the old Harley switch decides (off is the
    // phone's own sound, on is no pick), and before rev-sound.sql that's on.
    alertSound: pickedSound(data.alert_sound) ?? alertSoundFromRev(data.rev_sound ?? true),
    // Missing until chat-push.sql is live: chat is on.
    chatMessages: data.chat_messages ?? true,
    // Missing until chat-tags.sql is live: tags are on.
    chatTags: data.chat_tags ?? true,
  };
}

function pickedSound(v: string | null | undefined): AlertSound | null {
  return ALERT_SOUNDS.find((s) => s.value === v)?.value ?? null;
}

export async function saveNotificationPrefs(db: SupabaseClient<Database>, prefs: NotificationPrefs): Promise<void> {
  const four = {
    p_ride_reminders: prefs.rideReminders,
    p_ride_changes: prefs.rideChanges,
    p_new_rides: prefs.newRides,
    p_approvals: prefs.approvals,
  };
  // The old Harley switch goes too, for older builds: on for any sound but the phone's own.
  const five = { ...four, p_rev_sound: prefs.alertSound !== 'plain' };
  const six = { ...five, p_chat_messages: prefs.chatMessages };
  const seven = { ...six, p_chat_tags: prefs.chatTags };
  let { error } = await db.rpc('save_notification_prefs', { ...seven, p_alert_sound: prefs.alertSound });
  // Until alert-sounds.sql (before it chat-tags.sql, chat-push.sql and rev-sound.sql) is live there's
  // no eight-setting (or seven-, six- or five-setting) version: save what the club has room for (the
  // rest then reads back as on, and a bike sound as the Harley).
  if (error?.code === 'PGRST202') ({ error } = await db.rpc('save_notification_prefs', seven));
  if (error?.code === 'PGRST202') ({ error } = await db.rpc('save_notification_prefs', six));
  if (error?.code === 'PGRST202') ({ error } = await db.rpc('save_notification_prefs', five));
  if (error?.code === 'PGRST202') ({ error } = await db.rpc('save_notification_prefs', four));
  if (error) throw friendlyError(error);
}
