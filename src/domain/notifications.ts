// Which notifications a member gets. Ride and acting reminders are set on the phone itself, so the
// club sends nothing; the rest come as pushes once the app launches (part 3b).

import { heldRows, isActing } from './acting';
import { addDays, formatAuDate } from './dates';
import { longSeatTitle, seatTitle } from './home';
import { ROLE_LABEL } from './labels';
import { displayName } from './profile';
import { melbourneDate, melbourneTime } from './rides';
import type { ClubData, NotificationPrefs, Position, Ride, RideCall, Rsvp } from './types';

export const DEFAULT_PREFS: NotificationPrefs = { rideReminders: true, rideChanges: true, newRides: false, approvals: true, revSound: true, chatMessages: true, chatTags: true };

/** Settings kept on the phone by an app from before a setting existed get that setting's default.
 *  Null (never saved) and undefined (not known) pass through. */
export function completePrefs<T extends NotificationPrefs | null | undefined>(prefs: T): T {
  return (prefs ? { ...DEFAULT_PREFS, ...prefs } : prefs) as T;
}

/**
 * Whether the phone lets the app notify: on, not decided yet (the app can ask), or blocked (only the
 * phone's settings can turn it back on). Unknown until read, and always on the web.
 */
export function phoneNotificationState(p: { granted: boolean; canAskAgain: boolean } | null): 'on' | 'ask' | 'blocked' | 'unknown' {
  if (!p) return 'unknown';
  return p.granted ? 'on' : p.canAskAgain ? 'ask' : 'blocked';
}

/** The Harley rev, bundled with the phone build (app.json, expo-notifications "sounds"). The second
 *  version: the first (v_twin_rev.wav) was mostly bass a phone speaker can't play, so what came out
 *  was its hiss and crackle. */
export const REV_SOUND = 'v_twin_rev_2.wav';

/** Android fixes a channel's sound once it exists, so a new rev sound needs new channel ids. The
 *  number goes up each time the rev changes, and the old ids join RETIRED_ANDROID_CHANNELS. */
const REV = '-rev2';

/** Channels from earlier rev sounds. The phone deletes them so they stop showing in its settings;
 *  they are never reused, since Android would bring back the old sound. */
export const RETIRED_ANDROID_CHANNELS = ['ride-reminders-rev', 'club-rev', 'chat-rev'];

/** What a notification is: a ride reminder, news from the club, a chat message, a chat tag (someone
 *  @-tagged them), or a live ride alert (safety). */
export type NotificationKind = 'reminder' | 'club' | 'chat' | 'tag' | 'live-alert';

/**
 * The Android channels the phone sets up. Android fixes a channel's sound once it exists, so the rev
 * and the plain sound are separate channels. Live ride alerts always keep the urgent sound, so an
 * emergency never sounds like a reminder.
 */
export const ANDROID_CHANNELS: { id: string; name: string; urgent: boolean; sound: string }[] = [
  { id: `ride-reminders${REV}`, name: 'Ride reminders (Harley rev)', urgent: false, sound: REV_SOUND },
  { id: 'ride-reminders', name: 'Ride reminders', urgent: false, sound: 'default' },
  { id: `club${REV}`, name: 'Club news (Harley rev)', urgent: false, sound: REV_SOUND },
  { id: 'club', name: 'Club news', urgent: false, sound: 'default' },
  { id: `chat${REV}`, name: 'Chat messages (Harley rev)', urgent: false, sound: REV_SOUND },
  { id: 'chat', name: 'Chat messages', urgent: false, sound: 'default' },
  { id: 'ride-alerts', name: 'Live ride alerts', urgent: true, sound: 'default' },
  // Chat tags ring (Jeff, 28 Nov 2026): over the screen with a long buzz and the phone's own sound,
  // so a tag never sounds like an ordinary chat message.
  { id: 'tags', name: 'Tags (someone @-tagged you)', urgent: true, sound: 'default' },
];

/** The Android channel and iPhone sound for a notification. Pushes use the same (supabase/functions/_shared/sendPush.ts). */
export function soundFor(kind: NotificationKind, revSound: boolean): { channelId: string; sound: string } {
  if (kind === 'live-alert') return { channelId: 'ride-alerts', sound: 'default' };
  if (kind === 'tag') return { channelId: 'tags', sound: 'default' };
  const base = kind === 'reminder' ? 'ride-reminders' : kind;
  return revSound ? { channelId: `${base}${REV}`, sound: REV_SOUND } : { channelId: base, sound: 'default' };
}

/** Where tapping a notification goes, from what it carries (pushes and the phone's own reminders). */
export type NotificationTarget =
  | { screen: 'Chat'; params: { chatId: string } }
  | { screen: 'RideDetail'; params: { rideId: string } }
  | { screen: 'LiveRide'; params: { rideId: string } }
  | { screen: 'RunCheckin'; params: { sessionId: string } }
  | { screen: 'Feedback'; params: undefined }
  | { screen: 'WebsitePhotos'; params: undefined }
  | { screen: 'WebsiteApp'; params: undefined }
  | { screen: 'Vote'; params: { voteId: string } }
  | { screen: 'ShopOrder'; params: { orderId: string } };

export function notificationTarget(data: Record<string, unknown> | null | undefined): NotificationTarget | null {
  const id = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  const chatId = id(data?.chatId);
  const rideId = id(data?.rideId);
  const sessionId = id(data?.sessionId);
  const voteId = id(data?.voteId);
  const orderId = id(data?.orderId);
  switch (data?.kind) {
    case 'chat':
    case 'tag':
      return chatId ? { screen: 'Chat', params: { chatId } } : null;
    case 'ride':
    case 'ride-reminder':
      return rideId ? { screen: 'RideDetail', params: { rideId } } : null;
    case 'live-alert':
      return rideId ? { screen: 'LiveRide', params: { rideId } } : null;
    case 'checkin':
      // Someone tapped I'm here: the check-in, where the leader confirms them.
      return sessionId ? { screen: 'RunCheckin', params: { sessionId } } : null;
    case 'feedback':
      // A reply to (or the closing of) your own report: your reports.
      return { screen: 'Feedback', params: undefined };
    case 'site_photo':
      // "Your photo is on the club website": where the poster sees it and can take it down.
      return { screen: 'WebsitePhotos', params: undefined };
    case 'feedback-sent':
      // A new report, for the keepers: App feedback, on the Website and app page (off the Board since 21 Nov 2026).
      return { screen: 'WebsiteApp', params: undefined };
    case 'vote':
      // "Your vote is needed" on a patch vote, and its reminders: the vote, to cast it.
      return voteId ? { screen: 'Vote', params: { voteId } } : null;
    case 'shop-order':
      // "New shop order", for the shop runner: the order, to see what to get and send.
      return orderId ? { screen: 'ShopOrder', params: { orderId } } : null;
    default:
      return null;
  }
}

/** A chat message's notification, or a tag's (which is a chat message too). */
function isChatKind(kind: unknown): boolean {
  return kind === 'chat' || kind === 'tag';
}

/** Whether a notification that arrives while the app is open is shown: not a message for the chat
 *  that's on screen, which already shows it. */
export function showWhileOpen(data: Record<string, unknown> | null | undefined, viewingChatId: string | null): boolean {
  return !(isChatKind(data?.kind) && viewingChatId !== null && data?.chatId === viewingChatId);
}

/** Chat notifications stack (one per chat, holding the unread lines; see sendPush.ts), so the club's
 *  banner shows only the message that just came in, which the push carries as data.line. */
export function bannerLine(body: string, data: Record<string, unknown> | null | undefined): string {
  return isChatKind(data?.kind) && typeof data?.line === 'string' && data.line !== '' ? data.line : body;
}

/** The notifications on the phone for a chat that's just been read, to clear them as Messenger does. */
export function chatNotificationsToClear(
  shown: { id: string; data: Record<string, unknown> | null | undefined }[],
  chatId: string,
): string[] {
  return shown.filter((n) => isChatKind(n.data?.kind) && n.data?.chatId === chatId).map((n) => n.id);
}

/** What happens to a notification that arrives while the app is open: what the phone itself does with
 *  it, and whether the club's own banner shows at the top of the app. */
export interface ForegroundPlan {
  phone: { banner: boolean; list: boolean; sound: boolean };
  inApp: boolean;
}

/** Android's chat and club channels don't pop up over an open app, so while the club's banner is on
 *  screen the app shows it there, and the phone files it and plays its sound (the channel's: the bike
 *  for members who keep the rev, and quiet when the phone is on silent). Nothing for the chat that's on
 *  screen. A live ride alert keeps the phone's own urgent alert. With no banner on screen (signed out,
 *  or still starting) the phone shows it as before. */
export function foregroundPlan(
  data: Record<string, unknown> | null | undefined,
  viewingChatId: string | null,
  opts: { inAppBanner: boolean },
): ForegroundPlan {
  if (!showWhileOpen(data, viewingChatId)) return { phone: { banner: false, list: false, sound: false }, inApp: false };
  if (data?.kind === 'live-alert' || !opts.inAppBanner) return { phone: { banner: true, list: true, sound: true }, inApp: false };
  return { phone: { banner: false, list: true, sound: true }, inApp: true };
}

/** A reminder the phone should have scheduled. */
export interface Reminder {
  /** "ride-<ride id>": one per ride, so a moved ride replaces its reminder. "acting-<position id>-7" and "-1" for a stint. */
  id: string;
  /** The ride it's about; acting reminders have none. */
  rideId?: string;
  at: string;
  title: string;
  body: string;
  channelId: string;
  /** REV_SOUND or 'default'. */
  sound: string;
}

/** Phones hold 64 scheduled notifications on iPhone; leave room for everything else. */
const MAX_REMINDERS = 30;
const HOUR = 3_600_000;

/** A whole hour, Melbourne time ('7:00 am'), on a Melbourne date, daylight saving or not; null if the day skips it. */
function melbourneHour(day: string, clock: string): number | null {
  const base = Date.parse(`${day}T00:00:00Z`) - 14 * HOUR;
  for (let t = base; t < base + 28 * HOUR; t += HOUR) {
    const iso = new Date(t).toISOString();
    if (melbourneDate(iso) === day && melbourneTime(iso) === clock) return t;
  }
  return null;
}

/** 7:00 am Melbourne time on the day an instant falls on (Melbourne), daylight saving or not. */
function sevenAm(startsAt: string): number {
  return melbourneHour(melbourneDate(startsAt), '7:00 am') ?? Date.parse(startsAt) + 7 * HOUR;
}

/** Reminders for rides this member is going to: 2 hours before, or 7 am on an all-day ride's first day. */
export function reminderPlan(
  rides: Ride[],
  rsvps: Rsvp[],
  meId: string | null,
  prefs: NotificationPrefs,
  now: string,
  calls: RideCall[] = [],
): Reminder[] {
  if (!meId || !prefs.rideReminders) return [];
  // A ride called off or postponed has no reminder until it's back on.
  const called = new Set(calls.filter((c) => c.state !== 'on').map((c) => c.rideId));
  const goingTo = new Set(rsvps.filter((r) => r.memberId === meId && r.answer === 'going').map((r) => r.rideId));
  const nowMs = Date.parse(now);
  const { channelId, sound } = soundFor('reminder', prefs.revSound);
  return rides
    .filter((r) => goingTo.has(r.id) && !r.cancelledAt && !called.has(r.id))
    .map((r): Reminder => {
      const at = r.allDay ? sevenAm(r.startsAt) : Date.parse(r.startsAt) - 2 * HOUR;
      const when = r.allDay ? 'All day' : melbourneTime(r.startsAt);
      return {
        id: `ride-${r.id}`,
        rideId: r.id,
        at: new Date(at).toISOString(),
        title: r.allDay ? 'Ride today' : 'Ride in 2 hours',
        body: [r.title, when, r.location?.trim()].filter(Boolean).join(' · '),
        channelId,
        sound,
      };
    })
    .filter((r) => Date.parse(r.at) > nowMs)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, MAX_REMINDERS);
}

/** The two acting reminders: a week and a day before the until date, at 9 am Melbourne time. */
const ACTING_REMINDERS: { days: number; title: string }[] = [
  { days: 7, title: 'Acting ends in a week' },
  { days: 1, title: 'Acting ends tomorrow' },
];

/**
 * Reminders for a stint ending: the acting person's own ("You’re Acting Treasurer (North) until
 * 13/12/2026.") and, for a cover, the away holder's ("Jet is acting as President (North) until
 * 13/12/2026. You take the seat back on 14/12/2026."). Board members see the Board tab's line
 * instead. Past times are left out. Expects settled data.
 */
export function actingReminderPlan(meId: string | null, data: ClubData, now: string, prefs: NotificationPrefs = DEFAULT_PREFS): Reminder[] {
  if (!meId) return [];
  const held = heldRows(data.positions);
  const nowMs = Date.parse(now);
  const { channelId, sound } = soundFor('club', prefs.revSound);
  const bodyFor = (stint: Position): string | null => {
    if (stint.memberId === meId) return `You’re ${longSeatTitle(stint, data.chapters)}.`;
    const seat = stint.covers ? held.find((p) => p.id === stint.covers && p.memberId === meId) : undefined;
    if (!seat) return null;
    const standIn = data.members.find((m) => m.id === stint.memberId);
    const back = formatAuDate(addDays(stint.actingUntil!, 1));
    return `${standIn ? displayName(standIn) : 'Someone'} is acting as ${seatTitle(seat, data.chapters, ROLE_LABEL)} until ${formatAuDate(stint.actingUntil)}. You take the seat back on ${back}.`;
  };
  return held
    .filter(isActing)
    .flatMap((stint) => {
      const body = bodyFor(stint);
      if (!body) return [];
      return ACTING_REMINDERS.flatMap(({ days, title }): Reminder[] => {
        const at = melbourneHour(addDays(stint.actingUntil!, -days), '9:00 am');
        return at === null ? [] : [{ id: `acting-${stint.id}-${days}`, at: new Date(at).toISOString(), title, body, channelId, sound }];
      });
    })
    .filter((r) => Date.parse(r.at) > nowMs)
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** What the phone should schedule and cancel to match the plan. A reminder whose time, text or sound
 *  changed is both. (A scheduled one with no text recorded is compared on time alone, and one with no
 *  sound recorded was set before the rev, so it has the plain sound.) */
export function reminderDiff(
  plan: Reminder[],
  scheduled: { id: string; at: string; body?: string; sound?: string }[],
): { add: Reminder[]; cancel: string[] } {
  const wanted = new Map(plan.map((r) => [r.id, r]));
  const same = (s: { at: string; body?: string; sound?: string }, r: Reminder | undefined) =>
    !!r && r.at === s.at && (s.body === undefined || s.body === r.body) && (s.sound ?? 'default') === r.sound;
  const cancel = scheduled.filter((s) => !same(s, wanted.get(s.id))).map((s) => s.id);
  const keep = new Set(scheduled.filter((s) => same(s, wanted.get(s.id))).map((s) => s.id));
  return { add: plan.filter((r) => !keep.has(r.id)), cancel };
}
