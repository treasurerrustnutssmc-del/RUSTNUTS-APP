// Patch vote pop-up (docs/superpowers/specs/2026-11-29-patch-vote-alerts-design.md). A patch vote needs
// every Full Member of the FNG's chapter (4.9), so while one waits on this member it covers the app each
// time the app is opened or comes back from the background, until they vote. "Vote now" opens the vote;
// "Later" puts it away until next time. Never over the vote itself. The app's own overlay, not a phone
// dialog (the web preview can't show those).

import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { cameBack, patchVotesWaiting, popupShows } from '../domain/voteNudge';
import type { RootParams } from '../navigation/types';
import { colors, fonts, radius, space, type } from '../theme';
import { Button, IconBadge } from './primitives';

/** How often coming back to the app reads the club again, so a vote opened meanwhile pops up. */
const REFRESH_EVERY_MS = 5 * 60_000;

/** The screen that's open, kept current as the member moves around. */
function useScreenName(navigation: NavigationContainerRefWithCurrent<RootParams>) {
  const read = useCallback(() => (navigation.isReady() ? (navigation.getCurrentRoute()?.name ?? null) : null), [navigation]);
  const [screen, setScreen] = useState<string | null>(read);
  useEffect(() => {
    const t = setTimeout(() => setScreen(read()), 0);
    const off = navigation.addListener('state', () => setScreen(read()));
    return () => {
      clearTimeout(t);
      off();
    };
  }, [navigation, read]);
  return screen;
}

export function VoteNeededPopup({ navigation }: { navigation: NavigationContainerRefWithCurrent<RootParams> }) {
  const { me, data, level, refresh } = useClub();
  const insets = useSafeAreaInsets();
  const screen = useScreenName(navigation);
  // Put away for this opening of the app, by whoever put it away.
  const [dismissedBy, setDismissedBy] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());

  useEffect(() => {
    let last: string = AppState.currentState ?? 'active';
    let fetched = Date.now();
    const sub = AppState.addEventListener('change', (next) => {
      // Back from the background: it's a new opening, so it asks again. Not after Control Centre or
      // Face ID, which only pass through inactive. A vote opened (or cast on another phone) while the
      // app sat in the background shows up once the club is read again, at most every few minutes.
      if (cameBack(last, next)) {
        setDismissedBy(null);
        setNow(new Date().toISOString());
        if (Date.now() - fetched > REFRESH_EVERY_MS) {
          fetched = Date.now();
          refresh().catch(() => undefined);
        }
      }
      last = next;
    });
    return () => sub.remove();
  }, [refresh]);
  // A vote can close while the app sits open: look again each minute.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => clearInterval(t);
  }, []);

  const on = !!me && level !== 'pending' && level !== 'public';
  const waiting = useMemo(() => (on ? patchVotesWaiting(me, data, now) : []), [on, me, data, now]);
  const reachable = navigation.isReady() && !!navigation.getRootState()?.routeNames.includes('Vote');
  const shows = on && reachable && popupShows({ waiting: waiting.length, dismissed: dismissedBy === me?.id, screen });

  const heading = waiting.length === 1 ? 'Your vote is needed' : `${waiting.length} votes need you`;
  useEffect(() => {
    if (shows) AccessibilityInfo.announceForAccessibility(`${heading}. A patch vote can’t go forward until every Full Member has voted.`);
  }, [shows, heading]);

  // Android's back button means Later while it's up.
  useEffect(() => {
    if (!shows || !me) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setDismissedBy(me.id);
      return true;
    });
    return () => sub.remove();
  }, [shows, me]);

  if (!shows || !me) return null;
  const later = () => setDismissedBy(me.id);
  const open = (voteId: string) => {
    later();
    navigation.navigate('Vote', { voteId });
  };
  const first = waiting[0];

  return (
    <View style={styles.scrim} accessibilityViewIsModal>
      <View style={[styles.card, { marginTop: insets.top + space.xl, marginBottom: insets.bottom + space.xl }]}>
        <ScrollView contentContainerStyle={styles.inner} bounces={false}>
          <View style={styles.head}>
            <IconBadge icon="checkbox-outline" tone="red" />
            <Text accessibilityRole="header" style={styles.title}>
              {heading.toUpperCase()}
            </Text>
          </View>
          <Text style={styles.body}>
            {waiting.length === 1
              ? `${first.fngName}’s patch vote is open. Every Full Member has to vote before ${first.fngName} can be patched, so it can’t go forward without yours.`
              : 'These patch votes are open. Every Full Member has to vote before an FNG can be patched, so they can’t go forward without yours.'}
          </Text>
          {waiting.length === 1 ? (
            <Text style={styles.closes}>Closes {first.closes}</Text>
          ) : (
            <View style={styles.list}>
              {waiting.map((w) => (
                <Pressable
                  key={w.vote.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${w.fngName}’s patch vote, closes ${w.closes}`}
                  accessibilityHint="Opens the vote"
                  onPress={() => open(w.vote.id)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.steelHi }]}
                >
                  <Text style={styles.rowName}>{w.fngName.toUpperCase()}</Text>
                  <Text style={styles.rowCloses}>Closes {w.closes}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <Text style={styles.fine}>Your ballot is secret. Only the result is kept.</Text>
          <View style={styles.actions}>
            <Button label="Vote now" icon="arrow-forward" onPress={() => open(first.vote.id)} />
            <Button label="Later" kind="quiet" onPress={later} accessibilityLabel="Later. Asks again next time you open the app" />
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(8,7,7,0.78)',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  card: {
    backgroundColor: colors.ink2,
    borderColor: colors.lineStrong,
    borderWidth: 1,
    borderRadius: radius.md,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
    flexShrink: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
    elevation: 12,
  },
  inner: { padding: space.xl, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.xs },
  title: { ...type.h1, flexShrink: 1 },
  body: { ...type.body, color: colors.bone },
  closes: { ...type.name, color: colors.redText },
  list: { gap: space.sm },
  row: { backgroundColor: colors.steel, borderRadius: radius.sm, paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 44 },
  rowName: { ...type.name },
  rowCloses: { fontFamily: fonts.stencil, fontSize: 14, color: colors.boneMute, marginTop: 2 },
  fine: { ...type.body, fontSize: 13, lineHeight: 18, color: colors.boneMute },
  actions: { gap: space.sm, marginTop: space.sm },
});
