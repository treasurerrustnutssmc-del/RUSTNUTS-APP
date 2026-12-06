import { useIsFocused, useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, Text } from 'react-native';
import { type } from '../theme';

export function GalleryResultCount({ message, announcementKey }: { message: string; announcementKey: string }) {
  const focused = useIsFocused();
  const navigation = useNavigation();
  const [webRegionReady, setWebRegionReady] = useState(false);

  // Mount an empty live region before inserting the first count, even for cached results.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const timer = setTimeout(() => setWebRegionReady(true), 50);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || !focused || !message) return;
    // Allow quick filter changes to settle and discard counts from a screen the rider has left.
    const timer = setTimeout(() => {
      if (navigation.isFocused() && (!AppState.currentState || AppState.currentState === 'active')) {
        AccessibilityInfo.announceForAccessibility(message);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [announcementKey, focused, message, navigation]);

  if (Platform.OS === 'web') {
    return <Text role="status" aria-live="polite" aria-atomic style={type.small}>
      {focused && webRegionReady ? message : ''}
    </Text>;
  }
  return message ? <Text style={type.small}>{message}</Text> : null;
}
