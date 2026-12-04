// Tapping a notification opens what it's about: the chat for a chat message, the ride for ride news
// and reminders, the live ride for a live ride alert. Works when the tap opened the app too.

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { notificationTarget } from '../domain/notifications';
import type { RootParams } from '../navigation/types';
import { useChosenReminderSource } from './chosenRemindersContext';

// A tap is opened once, even if the screens are rebuilt (someone signs in again) and ask again.
const opened = new Set<string>();
// When each tap happened (as far as the app knows: from when it started). A tap made while signed
// out is stale by the time someone signs in, so it's dropped after a few minutes.
const tappedAt = new Map<string, number>();
const FRESH_MS = 5 * 60_000;
function noteTap(r: Notifications.NotificationResponse | null) {
  const id = r?.notification.request.identifier;
  if (id && !tappedAt.has(id)) tappedAt.set(id, Date.now());
}
if (Platform.OS !== 'web') {
  noteTap(Notifications.getLastNotificationResponse());
  Notifications.addNotificationResponseReceivedListener(noteTap);
}

function TapListener() {
  const navigation = useNavigation<NativeStackNavigationProp<RootParams>>();
  const response = Notifications.useLastNotificationResponse();
  const source = useChosenReminderSource();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (opened.has(id)) return;
    noteTap(response);
    const target = notificationTarget(response.notification.request.content.data);
    const consume = () => {
      if (opened.has(id)) return;
      // A navigation listener may still hold this response after Expo has received the next tap.
      // Clearing acts on the native last response, so consume only the still-current default action.
      const latest = Notifications.getLastNotificationResponse();
      if (latest?.notification.request.identifier !== id || latest.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const destination = notificationTarget(latest.notification.request.content.data);
      if (destination?.screen === 'ChosenReminders' && (!source || source.demo || !source.current() ||
        !navigation.getState()?.routeNames.includes('ChosenReminders'))) return;
      opened.add(id);
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
      const stale = Date.now() - tappedAt.get(id)! > FRESH_MS;
      if (destination?.screen === 'ChosenReminders') navigation.navigate('ChosenReminders',stale ? {entry:'invalid'} : destination.params);
      else if (!stale && destination) navigation.navigate(destination.screen, destination.params as never);
    };
    consume();
    if (target?.screen === 'ChosenReminders' && !opened.has(id)) return navigation.addListener('state', consume);
  }, [response, navigation, source]);
  return null;
}

/** Renders nothing. Put it inside the signed-in member's screens. */
export function NotificationTaps() {
  return Platform.OS === 'web' ? null : <TapListener />;
}
