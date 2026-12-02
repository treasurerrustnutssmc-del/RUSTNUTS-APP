// A patch vote needs every Full Member of the FNG's chapter (4.9). "Vote now" opens the vote.
// "Later" puts the visible votes away until the next Melbourne day. The overlay waits until the
// member leaves a protected screen.

import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { liveVoteSnooze } from '../data/liveVoteSnooze';
import { createVoteSnooze } from '../data/voteSnooze';
import { melbourneDate } from '../domain/rides';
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
  const { me, data, level, mode, refresh } = useClub();
  const insets = useSafeAreaInsets();
  const screen = useScreenName(navigation);
  const [demoSnooze] = useState(createVoteSnooze);
  const store = mode === 'live' ? liveVoteSnooze : demoSnooze;
  const { owner, ready, snooze } = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const [now, setNow] = useState(() => new Date().toISOString());
  const day = melbourneDate(now);
  const memberId = me?.id ?? null;

  useEffect(() => {
    if (mode === 'demo') void demoSnooze.setOwner(memberId);
  }, [demoSnooze, memberId, mode]);
  useEffect(() => {
    void store.expire(snooze, day);
  }, [store, snooze, day]);

  useEffect(() => {
    let last: string = AppState.currentState ?? 'active';
    let fetched = Date.now();
    const sub = AppState.addEventListener('change', (next) => {
      // Coming back checks the date and refreshes votes at most every few minutes. Control Centre
      // and Face ID only pass through inactive.
      if (cameBack(last, next)) {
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

  const on = !!me && ready && owner?.id === me.id && level !== 'pending' && level !== 'public';
  const waiting = useMemo(() => (on ? patchVotesWaiting(me, data, now, snooze) : []), [on, me, data, now, snooze]);
  const reachable = navigation.isReady() && !!navigation.getRootState()?.routeNames.includes('Vote');
  const shows = reachable && popupShows({ waiting: waiting.length, screen });
  const later = useCallback(() => {
    const instant = new Date().toISOString();
    setNow(instant);
    void store.dismiss(owner, melbourneDate(instant), waiting.map(({ vote }) => vote.id));
  }, [store, owner, waiting]);

  const heading = waiting.length === 1 ? 'Your vote is needed' : `${waiting.length} votes need you`;
  useEffect(() => {
    if (shows) AccessibilityInfo.announceForAccessibility(`${heading}. A patch vote can’t go forward until every Full Member has voted.`);
  }, [shows, heading]);

  // Android's back button means Later while it's up.
  useLayoutEffect(() => {
    if (!shows) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      later();
      return true;
    });
    return () => sub.remove();
  }, [shows, later]);

  if (!shows) return null;
  const open = (voteId: string) => navigation.navigate('Vote', { voteId });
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
            <Button label="Later" kind="quiet" onPress={later} accessibilityLabel="Later. Remind me tomorrow if my vote is still needed." />
            <Text style={styles.fine}>We’ll remind you tomorrow if you still need to vote.</Text>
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
