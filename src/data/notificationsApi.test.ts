import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadNotificationPrefs, saveNotificationPrefs } from './notificationsApi';

function stub(rows: unknown[], error: { message: string; code?: string } | null = null, errorFor?: (args: object) => boolean) {
  const calls: { fn: string; args: unknown }[] = [];
  const client = {
    from: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error }) }) }),
    rpc: (fn: string, args: unknown) => {
      calls.push({ fn, args });
      return Promise.resolve({ error: errorFor && !errorFor(args as object) ? null : error });
    },
  };
  return { client: client as never, calls };
}

test('the saved row becomes the app’s settings; no row means the defaults', async () => {
  const row = { member_id: 'm1', ride_reminders: false, ride_changes: true, new_rides: true, approvals: false, rev_sound: false, alert_sound: 'redline', chat_messages: false, chat_tags: false, updated_at: '' };
  assert.deepEqual(await loadNotificationPrefs(stub([row]).client), {
    rideReminders: false, rideChanges: true, newRides: true, approvals: false, alertSound: 'redline', chatMessages: false, chatTags: false,
  });
  // No sound picked yet (or alert-sounds.sql not live): the old rev switch decides.
  assert.equal((await loadNotificationPrefs(stub([{ ...row, alert_sound: null }]).client))?.alertSound, 'plain');
  assert.equal((await loadNotificationPrefs(stub([{ ...row, alert_sound: null, rev_sound: true }]).client))?.alertSound, null, 'rev on: not picked');
  assert.equal((await loadNotificationPrefs(stub([{ ...row, alert_sound: 'kazoo' }]).client))?.alertSound, 'plain', 'an unknown sound: the rev switch');
  // Before the rev_sound and chat_messages columns are live, both are on.
  const { rev_sound: _rev, alert_sound: _sound, chat_messages: _chat, chat_tags: _tags, ...older } = row;
  assert.equal((await loadNotificationPrefs(stub([older]).client))?.alertSound, null);
  assert.equal((await loadNotificationPrefs(stub([older]).client))?.chatTags, true, 'before chat-tags.sql, tags are on');
  assert.equal((await loadNotificationPrefs(stub([older]).client))?.chatMessages, true);
  assert.equal(await loadNotificationPrefs(stub([]).client), null);
});

test('a failed read fails the load, so saved settings are never mistaken for the defaults', async () => {
  await assert.rejects(loadNotificationPrefs(stub([], { message: 'Failed to fetch' }).client), /fetch/);
});

const PREFS = { rideReminders: true, rideChanges: false, newRides: true, approvals: false, alertSound: 'plain' as const, chatMessages: false, chatTags: false };

test('saving sends all seven and the alert sound', async () => {
  const { client, calls } = stub([]);
  await saveNotificationPrefs(client, { ...PREFS, alertSound: 'flyby' });
  assert.deepEqual(calls, [{
    fn: 'save_notification_prefs',
    args: { p_ride_reminders: true, p_ride_changes: false, p_new_rides: true, p_approvals: false, p_rev_sound: true, p_chat_messages: false, p_chat_tags: false, p_alert_sound: 'flyby' },
  }]);
});

test('not picked yet: saved as no pick, with the rev on, so the club picks by bike', async () => {
  const { client, calls } = stub([]);
  await saveNotificationPrefs(client, { ...PREFS, alertSound: null });
  assert.deepEqual(calls.map((c) => [(c.args as { p_alert_sound: unknown }).p_alert_sound, (c.args as { p_rev_sound: boolean }).p_rev_sound]), [[null, true]]);
});

test('before alert-sounds.sql is live, saving falls back to seven, with the rev on for any bike sound', async () => {
  const missing = { message: 'Could not find the function public.save_notification_prefs(...)', code: 'PGRST202' };
  const noSound = stub([], missing, (args) => 'p_alert_sound' in args);
  await saveNotificationPrefs(noSound.client, { ...PREFS, alertSound: 'indian' });
  assert.deepEqual(noSound.calls.map((c) => Object.keys(c.args as object).length), [8, 7]);
  assert.equal((noSound.calls[1].args as { p_rev_sound: boolean }).p_rev_sound, true);
});

test('before chat-tags.sql is live, saving falls back to six settings, before chat-push.sql to five, and before rev-sound.sql to four', async () => {
  const missing = { message: 'Could not find the function public.save_notification_prefs(...)', code: 'PGRST202' };
  const noTags = stub([], missing, (args) => 'p_chat_tags' in args);
  await saveNotificationPrefs(noTags.client, PREFS);
  assert.deepEqual(noTags.calls.map((c) => Object.keys(c.args as object).length), [8, 7, 6]);
  const noChat = stub([], missing, (args) => 'p_chat_messages' in args);
  await saveNotificationPrefs(noChat.client, PREFS);
  assert.deepEqual(noChat.calls.map((c) => Object.keys(c.args as object).length), [8, 7, 6, 5]);
  const neither = stub([], missing, (args) => 'p_rev_sound' in args);
  await saveNotificationPrefs(neither.client, PREFS);
  assert.deepEqual(neither.calls.map((c) => Object.keys(c.args as object).length), [8, 7, 6, 5, 4]);
});

test('any other failure is not retried', async () => {
  const { client, calls } = stub([], { message: 'Only approved members can do that.', code: 'P0001' });
  await assert.rejects(saveNotificationPrefs(client, PREFS), /approved/);
  assert.equal(calls.length, 1);
});
