// The Notifications section on Me. Ride reminders work now (the phone sets them itself); the rest
// are pushes from the club, which start when the app launches, so members can choose ahead of time.

import * as Notifications from 'expo-notifications';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootParams } from '../navigation/types';
import { quietChatHoursOwnerProblem } from '../domain/quietChatHours';
import { ReminderEntryLink } from '../data/chosenRemindersContext';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { useClub } from '../data/ClubStore';
import { setIntroAnswer } from '../data/notifyIntro';
import { playAlertSound } from '../data/alertSoundPreview';
import { ALERT_SOUNDS, alertSoundFor, DEFAULT_PREFS, phoneNotificationState } from '../domain/notifications';
import type { AlertSound, NotificationPrefs } from '../domain/types';
import { space } from '../theme';
import { Body, Button, Card, Choices, Notice, SectionTitle, Small, Stack, Toggle } from '../ui/primitives';

/** The phone's own notification permission, read again whenever the app comes back to the front. */
function usePhonePermission() {
  const [state, setState] = useState<ReturnType<typeof phoneNotificationState>>('unknown');
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let live = true;
    const read = () =>
      Notifications.getPermissionsAsync().then(
        (p) => live && setState(phoneNotificationState(p)),
        () => undefined,
      );
    read();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  // Asks even after an earlier no (while the phone still lets it). A yes counts as turning
  // notifications on, so the reminders sync and this phone signs up for pushes.
  const ask = () =>
    Notifications.requestPermissionsAsync().then(
      (p) => {
        setState(phoneNotificationState(p));
        return setIntroAnswer(p.granted ? 'on' : 'later');
      },
      () => undefined,
    );
  return { state, ask };
}

export function NotificationSettings() {
  const navigation = useNavigation<NavigationProp<RootParams>>();
  const phone = usePhonePermission();
  const { data, me, level, saveNotificationPrefs } = useClub();
  const saved = data.notificationPrefs ?? DEFAULT_PREFS;
  // Shows the change straight away, and goes back if it doesn't save.
  const [shown, setShown] = useState<NotificationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the latest change decides what's shown, so two quick taps don't flicker.
  const latest = useRef(0);
  const prefs = shown ?? saved;
  const board = level === 'board' || level === 'national';

  // The sound playing now: the member's pick, else the Indian rider for Indian riders, else the Harley.
  const sound = alertSoundFor(prefs, data.bikes, me?.id ?? null);
  const pickedForThem = prefs.alertSound === null && sound === 'indian';

  const change = <K extends keyof NotificationPrefs>(key: K) => (value: NotificationPrefs[K]) => {
    if (!saveNotificationPrefs) return;
    const next = { ...prefs, [key]: value };
    const ticket = ++latest.current;
    setShown(next);
    setError(null);
    saveNotificationPrefs(next)
      .then(() => ticket === latest.current && setShown(null))
      .catch((e) => {
        if (ticket !== latest.current) return;
        setShown(null);
        setError(`Couldn’t change that: ${(e as Error).message}`);
      });
  };
  const changeSound = change('alertSound');
  const pickSound = (value: AlertSound) => {
    playAlertSound(value);
    // Tapping the sound they already have, without having picked it, only plays it: picking would
    // stop the Indian rider default following their bikes.
    if (prefs.alertSound === null && value === sound) return;
    changeSound(value);
  };

  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Notifications" />
      <ReminderEntryLink>{current => <Button label="Personal reminders" kind="secondary" onPress={() => {
        if (current() && navigation.isFocused()) navigation.navigate('ChosenReminders', {entry:'direct'});
      }}/>}</ReminderEntryLink>
      {!quietChatHoursOwnerProblem(me) ? <Card>
        <Button label="Quiet chat hours" kind="secondary" icon="moon-outline" onPress={() => navigation.navigate('QuietChatHours')} />
        <Small>Optional daily quiet time for chat messages and tags. Your messages stay in the app.</Small>
      </Card> : null}
      <Card>
        {phone.state === 'blocked' ? (
          <>
            <Notice tone="warn" title="Notifications are off on this phone">
              Nothing below will reach you, reminders included, until you turn them on for Rustnuts in the phone’s settings.
            </Notice>
            <Button label="Open phone settings" kind="secondary" icon="settings-outline" onPress={() => Linking.openSettings().catch(() => undefined)} />
          </>
        ) : phone.state === 'ask' ? (
          <>
            <Notice tone="warn" title="Notifications aren’t on yet">
              Nothing below will reach you until you allow notifications.
            </Notice>
            <Button label="Allow notifications" kind="secondary" icon="notifications-outline" onPress={phone.ask} />
          </>
        ) : null}
        <Toggle
          label="Ride reminders"
          description="Before rides you’re going to: 2 hours before, or 7 am on all-day rides."
          value={prefs.rideReminders}
          onChange={change('rideReminders')}
        />
        <Toggle
          label="Ride changes"
          description="When a ride you’re going to changes time or is cancelled."
          value={prefs.rideChanges}
          onChange={change('rideChanges')}
        />
        <Toggle
          label="New rides"
          description="When a ride is added in your colours."
          value={prefs.newRides}
          onChange={change('newRides')}
        />
        {board ? (
          <Toggle
            label="Waiting for approval"
            description="When someone in your chapter is waiting for approval."
            value={prefs.approvals}
            onChange={change('approvals')}
          />
        ) : null}
        <Toggle
          label="Chat messages"
          description="New messages in your chats, unless you’ve just had that chat open."
          value={prefs.chatMessages}
          onChange={change('chatMessages')}
        />
        <Toggle
          label="Tags"
          description="When someone tags you, or @everyone, in a chat. It rings like an alert, even with chat messages off."
          value={prefs.chatTags}
          onChange={change('chatTags')}
        />
        <Stack gap={space.xs}>
          <Body strong>Alert sound</Body>
          <Small>What club notifications sound like. Tap one to hear it. Live ride alerts and tags keep their own alarm.</Small>
          <Choices options={ALERT_SOUNDS.map(({ value, label }) => ({ value, label }))} value={sound} onChange={pickSound} />
          {pickedForThem ? <Small>Picked for you because you ride an Indian. Change it any time.</Small> : null}
          {sound !== 'plain' ? (
            <Button label="Play it again" kind="secondary" icon="volume-high-outline" onPress={() => playAlertSound(sound)} />
          ) : null}
        </Stack>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </Card>
    </Stack>
  );
}
