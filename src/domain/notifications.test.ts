import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenReminderEntry } from './notifications';
import {
  actingReminderPlan, ANDROID_CHANNELS, RETIRED_ANDROID_CHANNELS, DEFAULT_PREFS, completePrefs, notificationTarget, phoneNotificationState, REV_SOUND, ALERT_SOUNDS, alertSoundFromRev, alertSoundFor, ridesIndian, withAlertSound, reminderDiff, reminderPlan, showWhileOpen, soundFor, foregroundPlan, bannerLine, chatNotificationsToClear, type Reminder,
} from './notifications';
import { DEMO_DATA } from '../data/demoStory.testkit';
import type { ClubData, NotificationPrefs, Position, Ride, Rsvp } from './types';

test('only explicit direct entry or an entire opaque key reaches chosen settings', () => {
  const key = '01234567-89AB-CDEF-0123-456789ABCDEF';
  for (const value of [undefined, null, 7, '', 'bad', key+'\n', ' '+key]) {
    assert.deepEqual(notificationTarget({kind:'chosen-due',openKey:value}), {screen:'ChosenReminders',params:{entry:'invalid'}});
    assert.deepEqual(chosenReminderEntry({entry:'key',openKey:value}), {entry:'invalid'});
  }
  assert.deepEqual(notificationTarget({kind:'chosen-due',openKey:key}), {screen:'ChosenReminders',params:{entry:'key',openKey:key}});
  for (const value of [undefined, {}, {entry:'direct',openKey:key}]) assert.deepEqual(chosenReminderEntry(value), {entry:'invalid'});
  assert.deepEqual(chosenReminderEntry({entry:'direct'}), {entry:'direct'});
});
const NOW = '2026-11-05T00:00:00.000Z';
const ride = (over: Partial<Ride> = {}): Ride => ({
  id: 'r-1', title: 'West breakfast run', startsAt: '2026-11-06T21:30:00.000Z', endsAt: '2026-11-07T01:00:00.000Z',
  allDay: false, location: 'BP Ravenhall', notes: null, category: 'west', cancelledAt: null, source:'app', website:false, ...over,
});
const going = (rideId: string, answer: Rsvp['answer'] = 'going'): Rsvp => ({ rideId, memberId: 'm-me', answer, updatedAt: NOW });

test('a ride you’re going to: a reminder 2 hours before', () => {
  assert.deepEqual(reminderPlan([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW), [
    { id: 'ride-r-1', rideId: 'r-1', at: '2026-11-06T19:30:00.000Z', title: 'Ride in 2 hours', body: 'West breakfast run · 8:30 am · BP Ravenhall',
      channelId: 'ride-reminders-rev2', sound: 'v_twin_rev_2.wav' },
  ]);
  assert.equal(reminderPlan([ride({ location: null })], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW)[0].body, 'West breakfast run · 8:30 am');
});

test('an all-day ride: 7 am Melbourne time on its first day, daylight saving or not', () => {
  const allDay = ride({ allDay: true, startsAt: '2026-11-06T13:00:00.000Z', endsAt: '2026-11-08T13:00:00.000Z', title: 'Camp weekend' });
  assert.deepEqual(reminderPlan([allDay], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW)[0], {
    id: 'ride-r-1', rideId: 'r-1', at: '2026-11-06T20:00:00.000Z', title: 'Ride today', body: 'Camp weekend · All day · BP Ravenhall',
    channelId: 'ride-reminders-rev2', sound: 'v_twin_rev_2.wav',
  });
  // Clocks go forward at 2 am on Sunday 4 October 2026.
  const dstDay = ride({ allDay: true, startsAt: '2026-10-03T14:00:00.000Z', endsAt: '2026-10-04T13:00:00.000Z' });
  assert.equal(reminderPlan([dstDay], [going('r-1')], 'm-me', DEFAULT_PREFS, '2026-10-01T00:00:00.000Z')[0].at, '2026-10-03T20:00:00.000Z');
});

test('no reminder for maybe, can’t, cancelled, past, turned off, or nobody signed in', () => {
  const none = (rides: Ride[], rsvps: Rsvp[], meId: string | null = 'm-me', prefs = DEFAULT_PREFS, now = NOW) =>
    assert.deepEqual(reminderPlan(rides, rsvps, meId, prefs, now), []);
  none([ride()], [going('r-1', 'maybe')]);
  none([ride()], [going('r-1', 'no')]);
  none([ride()], [{ ...going('r-1'), memberId: 'm-else' }]);
  none([ride({ cancelledAt: NOW })], [going('r-1')]);
  none([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, '2026-11-06T20:00:00.000Z');
  none([ride()], [going('r-1')], 'm-me', { ...DEFAULT_PREFS, rideReminders: false });
  none([ride()], [going('r-1')], null);
});

test('the soonest 30 only, so the phone never runs out of room', () => {
  const rides = Array.from({ length: 40 }, (_, i) =>
    ride({ id: `r-${i}`, startsAt: new Date(Date.parse('2026-11-06T21:30:00.000Z') + (39 - i) * 86_400_000).toISOString(), endsAt: null }));
  const plan = reminderPlan(rides, rides.map((r) => going(r.id)), 'm-me', DEFAULT_PREFS, NOW);
  assert.equal(plan.length, 30);
  assert.equal(plan[0].rideId, 'r-39', 'soonest first');
  assert.ok(plan.every((r, i) => i === 0 || r.at >= plan[i - 1].at));
});

test('what to schedule and cancel', () => {
  const r = (id: string, at: string): Reminder => ({ id, rideId: id, at, title: 't', body: 'b', channelId: 'ride-reminders', sound: 'default' });
  const plan = [r('ride-a', '2026-11-06T19:30:00.000Z'), r('ride-b', '2026-11-07T19:30:00.000Z'), r('ride-c', '2026-11-08T19:30:00.000Z')];
  const scheduled = [
    { id: 'ride-a', at: '2026-11-06T19:30:00.000Z' }, // unchanged
    { id: 'ride-b', at: '2026-11-07T18:30:00.000Z' }, // moved
    { id: 'ride-z', at: '2026-11-09T19:30:00.000Z' }, // no longer wanted
  ];
  const { add, cancel } = reminderDiff(plan, scheduled);
  assert.deepEqual(add.map((x) => x.id), ['ride-b', 'ride-c']);
  assert.deepEqual(cancel.sort(), ['ride-b', 'ride-z']);
  assert.deepEqual(reminderDiff([], scheduled).cancel.sort(), ['ride-a', 'ride-b', 'ride-z'], 'turned off: all of them go');
  const renamed = reminderDiff([r('ride-a', '2026-11-06T19:30:00.000Z')], [{ id: 'ride-a', at: '2026-11-06T19:30:00.000Z', body: 'old name' }]);
  assert.deepEqual([renamed.add.map((x) => x.id), renamed.cancel], [['ride-a'], ['ride-a']], 'a renamed ride gets the new text');
});

test('a ride called off or postponed gets no reminder; one back on does', () => {
  const call = (state: 'off' | 'postponed' | 'on') => [{ rideId: 'r-1', state, reason: '', newDay: null, calledBy: 'm-rc', calledAt: NOW }];
  assert.deepEqual(reminderPlan([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW, call('off')), []);
  assert.deepEqual(reminderPlan([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW, call('postponed')), []);
  assert.equal(reminderPlan([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW, call('on')).length, 1);
});

test('nobody has picked a sound to start with: the Harley, or the Indian rider for Indian riders', () => {
  assert.equal(DEFAULT_PREFS.alertSound, null);
  const bikes = [
    { id: 'b1', memberId: 'm-sparks', make: '  INDIAN ', model: 'Scout', year: 2021, nickname: null, isProject: false },
    { id: 'b2', memberId: 'm-me', make: 'Harley-Davidson', model: 'Fat Bob', year: 2019, nickname: null, isProject: false },
  ];
  assert.equal(ridesIndian(bikes, 'm-sparks'), true);
  assert.equal(ridesIndian(bikes, 'm-me'), false);
  assert.equal(ridesIndian(bikes, null), false);
  assert.equal(alertSoundFor(DEFAULT_PREFS, bikes, 'm-sparks'), 'indian');
  assert.equal(alertSoundFor(DEFAULT_PREFS, bikes, 'm-me'), 'harley');
  // A sound they picked always wins, the Harley included.
  assert.equal(alertSoundFor({ ...DEFAULT_PREFS, alertSound: 'harley' }, bikes, 'm-sparks'), 'harley');
  assert.equal(alertSoundFor({ ...DEFAULT_PREFS, alertSound: 'flyby' }, bikes, 'm-me'), 'flyby');
  assert.deepEqual(withAlertSound(DEFAULT_PREFS, bikes, 'm-sparks'), { ...DEFAULT_PREFS, alertSound: 'indian' });
});

test('the Harley rev is the sound unless a member picks another', () => {
  assert.equal(REV_SOUND, 'v_twin_rev_2.wav');
});

test('six alert sounds to pick from: Harley, three sports bikes, Indian rider and the phone’s own', () => {
  assert.deepEqual(ALERT_SOUNDS.map((s) => [s.value, s.file]), [
    ['harley', 'v_twin_rev_2.wav'],
    ['sportbike', 'sport_bike_rev_1.wav'],
    ['redline', 'sport_bike_redline_1.wav'],
    ['flyby', 'sport_bike_flyby_1.wav'],
    ['indian', 'indian_rider_1.wav'],
    ['plain', 'default'],
  ]);
});

test('each bike sound has its own channels; the phone’s own sound has the plain ones', () => {
  assert.deepEqual(soundFor('reminder', 'sportbike'), { channelId: 'ride-reminders-sport1', sound: 'sport_bike_rev_1.wav' });
  assert.deepEqual(soundFor('club', 'indian'), { channelId: 'club-indian1', sound: 'indian_rider_1.wav' });
  assert.deepEqual(soundFor('chat', 'sportbike'), { channelId: 'chat-sport1', sound: 'sport_bike_rev_1.wav' });
  assert.deepEqual(soundFor('reminder', 'redline'), { channelId: 'ride-reminders-redline1', sound: 'sport_bike_redline_1.wav' });
  assert.deepEqual(soundFor('club', 'flyby'), { channelId: 'club-flyby1', sound: 'sport_bike_flyby_1.wav' });
  assert.deepEqual(soundFor('chat', 'plain'), { channelId: 'chat', sound: 'default' });
  for (const s of ['sportbike', 'redline', 'flyby', 'indian'] as const) {
    assert.deepEqual(soundFor('live-alert', s), { channelId: 'ride-alerts', sound: 'default' });
    assert.deepEqual(soundFor('tag', s), { channelId: 'tags', sound: 'default' });
  }
});

test('the old Harley switch maps to a sound: on is the Harley, off the phone’s own', () => {
  assert.equal(alertSoundFromRev(true), null, 'on: not picked, so the Harley (or the Indian rider)');
  assert.equal(alertSoundFromRev(false), 'plain');
});

test('reminders and club news rev; live ride alerts always use the urgent sound', () => {
  assert.deepEqual(soundFor('reminder', 'harley'), { channelId: 'ride-reminders-rev2', sound: 'v_twin_rev_2.wav' });
  assert.deepEqual(soundFor('reminder', 'plain'), { channelId: 'ride-reminders', sound: 'default' });
  assert.deepEqual(soundFor('club', 'harley'), { channelId: 'club-rev2', sound: 'v_twin_rev_2.wav' });
  assert.deepEqual(soundFor('club', 'plain'), { channelId: 'club', sound: 'default' });
  assert.deepEqual(soundFor('live-alert', 'harley'), { channelId: 'ride-alerts', sound: 'default' });
  assert.deepEqual(soundFor('live-alert', 'plain'), { channelId: 'ride-alerts', sound: 'default' });
});

test('every channel a notification can use is one the phone sets up, with the matching sound', () => {
  const ids = new Set(ANDROID_CHANNELS.map((c) => c.id));
  assert.equal(ids.size, ANDROID_CHANNELS.length, 'no channel twice');
  for (const kind of ['reminder', 'club', 'chat', 'tag', 'live-alert'] as const) {
    for (const { value } of ALERT_SOUNDS) {
      const { channelId, sound } = soundFor(kind, value);
      assert.equal(ANDROID_CHANNELS.find((c) => c.id === channelId)?.sound, sound, `${kind} ${value}`);
    }
  }
});

test('switching the rev off moves reminders to the plain sound', () => {
  const [r] = reminderPlan([ride()], [going('r-1')], 'm-me', { ...DEFAULT_PREFS, alertSound: 'plain' }, NOW);
  assert.deepEqual([r.channelId, r.sound], ['ride-reminders', 'default']);
});

test('a reminder scheduled with the other sound is replaced; one from before the rev counts as the plain sound', () => {
  const [r] = reminderPlan([ride()], [going('r-1')], 'm-me', DEFAULT_PREFS, NOW);
  assert.deepEqual(reminderDiff([r], [{ id: r.id, at: r.at, body: r.body, sound: 'default' }]), { add: [r], cancel: [r.id] });
  assert.deepEqual(reminderDiff([r], [{ id: r.id, at: r.at, body: r.body }]), { add: [r], cancel: [r.id] });
  assert.deepEqual(reminderDiff([r], [{ id: r.id, at: r.at, body: r.body, sound: REV_SOUND }]), { add: [], cancel: [] });
  const [plain] = reminderPlan([ride()], [going('r-1')], 'm-me', { ...DEFAULT_PREFS, alertSound: 'plain' }, NOW);
  assert.deepEqual(reminderDiff([plain], [{ id: r.id, at: r.at, body: r.body }]), { add: [], cancel: [] });
});

test('settings saved on the phone before the rev get it switched on; unknown stays unknown', () => {
  const old = { rideReminders: false, rideChanges: true, newRides: true, approvals: false } as never;
  assert.deepEqual(completePrefs(old), { rideReminders: false, rideChanges: true, newRides: true, approvals: false, alertSound: null, chatMessages: true, chatTags: true });
  assert.equal(completePrefs(null), null);
  assert.equal(completePrefs(undefined), undefined);
});

test('settings saved on the phone with the old Harley switch keep that choice as a sound', () => {
  const off = { ...DEFAULT_PREFS, alertSound: undefined, revSound: false } as never;
  assert.equal(completePrefs<NotificationPrefs>(off).alertSound, 'plain');
  const on = { ...DEFAULT_PREFS, alertSound: undefined, revSound: true } as never;
  assert.equal(completePrefs<NotificationPrefs>(on).alertSound, null);
  assert.ok(!('revSound' in (completePrefs(off as never) ?? {})), 'the old switch is dropped');
});

test('chat notifications are on unless a member switches them off', () => {
  assert.equal(DEFAULT_PREFS.chatMessages, true);
});

test('chat has its own channels, so a member can quiet chat in the phone’s settings and keep ride news', () => {
  assert.deepEqual(soundFor('chat', 'harley'), { channelId: 'chat-rev2', sound: REV_SOUND });
  assert.deepEqual(soundFor('chat', 'plain'), { channelId: 'chat', sound: 'default' });
});

test('tapping a notification opens what it’s about', () => {
  assert.deepEqual(notificationTarget({ kind: 'chat', chatId: 'c1' }), { screen: 'Chat', params: { chatId: 'c1' } });
  assert.deepEqual(notificationTarget({ kind: 'ride', rideId: 'r1' }), { screen: 'RideDetail', params: { rideId: 'r1' } });
  assert.deepEqual(notificationTarget({ kind: 'ride-reminder', rideId: 'r1' }), { screen: 'RideDetail', params: { rideId: 'r1' } });
  assert.deepEqual(notificationTarget({ kind: 'live-alert', rideId: 'r1' }), { screen: 'LiveRide', params: { rideId: 'r1' } });
  // "Your photo is on the club website": the Website photos screen, where the poster can take it down.
  assert.deepEqual(notificationTarget({ kind: 'site_photo', id: 'p1' }), { screen: 'WebsitePhotos', params: undefined });
  assert.equal(notificationTarget({ kind: 'chat' }), null, 'no chat named');
  assert.equal(notificationTarget({ kind: 'chat', chatId: 7 }), null, 'not an id');
  assert.deepEqual(notificationTarget({ kind: 'feedback', feedbackId: 'f1' }), { screen: 'Feedback', params: undefined }, 'a reply: your reports');
  assert.deepEqual(notificationTarget({ kind: 'feedback-sent', feedbackId: 'f1' }), { screen: 'WebsiteApp', params: undefined }, 'a new one: the Website and app page, where App feedback lives');
  // "New shop order", for the shop runner: the order, to see what to get and send.
  assert.deepEqual(notificationTarget({ kind: 'shop-order', orderId: 'o1' }), { screen: 'ShopOrder', params: { orderId: 'o1' } });
  assert.equal(notificationTarget({ kind: 'shop-order' }), null, 'no order named');
  // Ask for an agenda item: a new one for the Secretary, an answer for the member. Both open the meeting.
  assert.deepEqual(notificationTarget({ kind: 'agenda', meetingId: 'mt1' }), { screen: 'Meeting', params: { meetingId: 'mt1' } });
  assert.equal(notificationTarget({ kind: 'agenda' }), null, 'no meeting named');
  assert.equal(notificationTarget({ kind: 'applicant' }), null, 'nothing particular to open');
  assert.equal(notificationTarget(undefined), null);
});

test('a chat message isn’t shown as a banner while that chat is on screen', () => {
  assert.equal(showWhileOpen({ kind: 'chat', chatId: 'c1' }, 'c1'), false);
  assert.equal(showWhileOpen({ kind: 'chat', chatId: 'c2' }, 'c1'), true);
  assert.equal(showWhileOpen({ kind: 'chat', chatId: 'c1' }, null), true);
  assert.equal(showWhileOpen({ kind: 'live-alert', rideId: 'r1' }, 'c1'), true);
  assert.equal(showWhileOpen(undefined, 'c1'), true);
});

test('phone notification state: on, can be asked, or blocked in the phone settings', () => {
  assert.equal(phoneNotificationState({ granted: true, canAskAgain: true }), 'on');
  assert.equal(phoneNotificationState({ granted: false, canAskAgain: true }), 'ask');
  assert.equal(phoneNotificationState({ granted: false, canAskAgain: false }), 'blocked');
  assert.equal(phoneNotificationState(null), 'unknown', 'not read yet, or the web: say nothing');
});

test('the first, harsh rev channels are retired and never reused', () => {
  // Android fixes a channel's sound once it exists, so the new rev needs new channel ids, and the
  // old ones are deleted so phones don't list them in settings.
  assert.deepEqual(RETIRED_ANDROID_CHANNELS, ['ride-reminders-rev', 'club-rev', 'chat-rev']);
  for (const id of RETIRED_ANDROID_CHANNELS) assert.ok(!ANDROID_CHANNELS.some((c) => c.id === id), id);
});

// A push that arrives while the app is open: the app shows its own banner at the top (Android's chat
// channels don't pop up over an open app), and the phone files it and plays the channel's sound (the
// bike for members who keep the rev; the phone's silent mode still rules).
const ready = { inAppBanner: true };

test('open app: a chat message shows the club banner, and the phone files it with its sound', () => {
  assert.deepEqual(foregroundPlan({ kind: 'chat', chatId: 'c2' }, 'c1', ready), {
    phone: { banner: false, list: true, sound: true },
    inApp: true,
  });
});

test('open app on that same chat: nothing at all, the message is already on screen', () => {
  assert.deepEqual(foregroundPlan({ kind: 'chat', chatId: 'c1' }, 'c1', ready), {
    phone: { banner: false, list: false, sound: false },
    inApp: false,
  });
});

test('someone saying they’re here opens the check-in, to confirm them', () => {
  assert.deepEqual(notificationTarget({ kind: 'checkin', sessionId: 's1' }), { screen: 'RunCheckin', params: { sessionId: 's1' } });
  assert.equal(notificationTarget({ kind: 'checkin' }), null, 'no check-in named');
});

test('ride news and replies get the club banner too', () => {
  for (const kind of ['ride', 'ride-reminder', 'feedback', 'site_photo', 'feedback-sent', 'ride-change', undefined]) {
    assert.equal(foregroundPlan({ kind, rideId: 'r1' }, 'c1', ready).inApp, true, String(kind));
  }
});

test('a live ride alert keeps the phone’s own urgent alert, never the club banner', () => {
  assert.deepEqual(foregroundPlan({ kind: 'live-alert', rideId: 'r1' }, 'c1', ready), {
    phone: { banner: true, list: true, sound: true },
    inApp: false,
  });
});

test('no club banner on screen (signed out, or still starting): the phone shows it as before', () => {
  assert.deepEqual(foregroundPlan({ kind: 'chat', chatId: 'c2' }, null, { inAppBanner: false }), {
    phone: { banner: true, list: true, sound: true },
    inApp: false,
  });
});

// Acting reminders ----------------------------------------------------------------------------------

const stint = (over: Partial<Position> & Pick<Position, 'id' | 'memberId' | 'role'>): Position => ({
  chapterId: 'ch-north', startedOn: '2026-11-15', endedOn: null, actingUntil: '2026-12-13', actingWhy: 'Away', ...over,
});
const smokeyPres = stint({ id: 'p-9', memberId: 'm-smokey', role: 'president', startedOn: '2025-08-16', actingUntil: null, actingWhy: null });
const jetCovers = stint({ id: 'jet-covers', memberId: 'm-jet', role: 'president', covers: 'p-9' });
const crankTre = stint({ id: 'crank-tre', memberId: 'm-crank', role: 'treasurer', actingWhy: 'No Treasurer since the ACM' });
const acting = (positions: Position[]): ClubData => ({ ...DEMO_DATA, positions });
const ACTING_NOW = '2026-11-20T00:00:00.000Z';

test('the acting person gets a reminder at 9 am Melbourne a week and a day before the until date', () => {
  const plan = actingReminderPlan('m-crank', acting([smokeyPres, crankTre]), ACTING_NOW);
  const body = 'You’re Acting Treasurer (North) until 13/12/2026.';
  assert.deepEqual(plan, [
    { id: 'acting-crank-tre-7', at: '2026-12-05T22:00:00.000Z', title: 'Acting ends in a week', body, channelId: 'club-rev2', sound: REV_SOUND },
    { id: 'acting-crank-tre-1', at: '2026-12-11T22:00:00.000Z', title: 'Acting ends tomorrow', body, channelId: 'club-rev2', sound: REV_SOUND },
  ]);
  assert.ok(plan.every((r) => r.rideId === undefined), 'not about a ride');
});

test('the covered holder hears when they take the seat back', () => {
  const plan = actingReminderPlan('m-smokey', acting([smokeyPres, jetCovers]), ACTING_NOW);
  assert.deepEqual(plan.map((r) => r.id), ['acting-jet-covers-7', 'acting-jet-covers-1']);
  assert.equal(plan[0].body, 'Jet is acting as President (North) until 13/12/2026. You take the seat back on 14/12/2026.');
  assert.equal(actingReminderPlan('m-jet', acting([smokeyPres, jetCovers]), ACTING_NOW)[0].body, 'You’re Acting President (North) until 13/12/2026.');
});

test('acting reminders skip past times, ended stints, other people and nobody signed in', () => {
  assert.deepEqual(actingReminderPlan('m-crank', acting([crankTre]), '2026-12-07T00:00:00.000Z').map((r) => r.id), ['acting-crank-tre-1']);
  assert.deepEqual(actingReminderPlan('m-crank', acting([crankTre]), '2026-12-12T00:00:00.000Z'), []);
  assert.deepEqual(actingReminderPlan('m-crank', acting([{ ...crankTre, endedOn: '2026-11-19', endedReason: 'stepped_down' }]), ACTING_NOW), []);
  assert.deepEqual(actingReminderPlan('m-jet', acting([smokeyPres, crankTre]), ACTING_NOW), []);
  assert.deepEqual(actingReminderPlan(null, acting([crankTre]), ACTING_NOW), []);
});

test('acting reminders keep 9 am in winter, and follow the rev setting', () => {
  const winter = { ...crankTre, startedOn: '2027-05-01', actingUntil: '2027-07-10' };
  assert.equal(actingReminderPlan('m-crank', acting([winter]), '2027-05-02T00:00:00.000Z')[0].at, '2027-07-02T23:00:00.000Z');
  const [plain] = actingReminderPlan('m-crank', acting([crankTre]), ACTING_NOW, { ...DEFAULT_PREFS, alertSound: 'plain' });
  assert.deepEqual([plain.channelId, plain.sound], ['club', 'default']);
});

test('the club banner shows just the new message, not the whole stack the phone gets', () => {
  const stack = 'Wes: hi\nSue: yo\nWes: Meet at the servo';
  assert.equal(bannerLine(stack, { kind: 'chat', chatId: 'c1', line: 'Wes: Meet at the servo' }), 'Wes: Meet at the servo');
  assert.equal(bannerLine('Wes: hi', { kind: 'chat', chatId: 'c1' }), 'Wes: hi', 'a push from before the stack');
  assert.equal(bannerLine('West run moved', { kind: 'ride', line: 'nope' }), 'West run moved', 'only chat');
  assert.equal(bannerLine('x', { kind: 'chat', line: '' }), 'x');
});

test('reading a chat clears that chat’s notification from the phone, and nothing else', () => {
  const shown = [
    { id: 'a', data: { kind: 'chat', chatId: 'c1' } },
    { id: 'b', data: { kind: 'chat', chatId: 'c2' } },
    { id: 'c', data: { kind: 'ride', rideId: 'c1' } },
    { id: 'd', data: null },
    { id: 'e', data: { kind: 'chat', chatId: 'c1', line: 'Wes: hi' } },
  ];
  assert.deepEqual(chatNotificationsToClear(shown, 'c1'), ['a', 'e']);
  assert.deepEqual(chatNotificationsToClear(shown, 'zz'), []);
});

test('a tag has its own loud channel with the phone’s own sound, rev or not, so it stands out from chat', () => {
  for (const s of ['harley', 'plain'] as const) assert.deepEqual(soundFor('tag', s), { channelId: 'tags', sound: 'default' });
  const tags = ANDROID_CHANNELS.find((c) => c.id === 'tags');
  assert.deepEqual(tags && { urgent: tags.urgent, sound: tags.sound }, { urgent: true, sound: 'default' });
});

test('a tag opens its chat, hides while that chat is on screen, banners its own line and clears with the chat', () => {
  assert.deepEqual(notificationTarget({ kind: 'tag', chatId: 'c1' }), { screen: 'Chat', params: { chatId: 'c1' } });
  assert.equal(showWhileOpen({ kind: 'tag', chatId: 'c1' }, 'c1'), false);
  assert.equal(showWhileOpen({ kind: 'tag', chatId: 'c1' }, 'c2'), true);
  assert.equal(bannerLine('x', { kind: 'tag', chatId: 'c1', line: 'Wes: @Tinman you in?' }), 'Wes: @Tinman you in?');
  assert.deepEqual(
    chatNotificationsToClear([{ id: 'a', data: { kind: 'tag', chatId: 'c1' } }, { id: 'b', data: { kind: 'tag', chatId: 'c2' } }], 'c1'),
    ['a'],
  );
});

test('the Tags setting is on unless switched off, and settings saved before it existed get it on', () => {
  assert.equal(DEFAULT_PREFS.chatTags, true);
  const { chatTags: _t, ...older } = DEFAULT_PREFS;
  assert.equal(completePrefs({ ...older, chatMessages: false } as typeof DEFAULT_PREFS).chatTags, true);
});
