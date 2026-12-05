import React, { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { loadChapterAchievements } from '../data/chapterAchievementsLive';
import { useAppMode } from '../data/reviewMode';
import { canSeeChapterAchievements, groupChapterAchievements, type ChapterAchievement } from '../domain/chapterAchievements';
import { formatAuDate } from '../domain/dates';
import { displayName } from '../domain/profile';
import type { RootScreen } from '../navigation/types';
import { colors, space } from '../theme';
import { Body, Button, Card, H1, H2, Notice, Screen, SectionTitle, Small } from '../ui/primitives';

type LoadState =
  | { key: string; phase: 'error' }
  | { key: string; phase: 'ready'; result: Awaited<ReturnType<typeof loadChapterAchievements>> };

function CollectibleArtwork({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <Image source={{ uri }} style={styles.artwork} contentFit="contain" cachePolicy="none"
    accessible={false} onError={() => setFailed(true)} />;
}

function CollectibleRow({ item, art, last }: { item: ChapterAchievement; art?: string; last: boolean }) {
  return (
    <View style={[styles.row, !last && styles.rule]}>
      {art ? <CollectibleArtwork key={art} uri={art} /> : null}
      <View style={styles.copy}>
        <H2>{item.title}</H2>
        {item.description ? <Body>{item.description}</Body> : null}
        <Small>{item.earnedOn ? `Earned ${formatAuDate(item.earnedOn)}` : 'Available to earn'}</Small>
      </View>
    </View>
  );
}

export function ChapterAchievementsScreen({ route }: RootScreen<'ChapterAchievements'>) {
  const { me, data } = useClub();
  const mode = useAppMode();
  const focused = useIsFocused();
  const memberId = route.params.memberId;
  const member = data.members.find(({ id }) => id === memberId);
  const allowed = !!member && canSeeChapterAchievements(me, member, data.positions);
  const [load, setLoad] = useState<LoadState>();
  const [retry, setRetry] = useState(0);
  const requestKey = `${mode}:${me?.id}:${memberId}:${retry}`;

  useEffect(() => {
    if (!focused || !allowed || mode !== 'live') return;
    const request = new AbortController();
    void loadChapterAchievements(memberId, request.signal).then(
      (result) => { if (!request.signal.aborted) setLoad({ key: requestKey, phase: 'ready', result }); },
      () => { if (!request.signal.aborted) setLoad({ key: requestKey, phase: 'error' }); },
    );
    return () => request.abort();
  }, [allowed, focused, memberId, mode, requestKey]);

  if (!member || !allowed) {
    return <Screen><Notice title="Collection unavailable">This member’s collection can’t be shown.</Notice></Screen>;
  }

  const current = load?.key === requestKey ? load : undefined;
  const ownCard = memberId === me?.id;
  const groups = current?.phase === 'ready' ? groupChapterAchievements(current.result.items, data.chapters, member.chapterId) : [];

  return (
    <Screen>
      <H1>{ownCard ? 'My collection' : displayName(member)}</H1>
      {mode === 'loading' || mode === 'live' && !current ? (
        <View accessibilityLiveRegion="polite"><Small>Loading chapter achievements…</Small></View>
      ) : mode === 'live' && current?.phase === 'error' ? (
        <>
          <Notice tone="warn" title="Couldn’t load the collection">Check your connection and try again.</Notice>
          <Button label="Try again" kind="secondary" onPress={() => setRetry(attempt => attempt + 1)} />
        </>
      ) : mode !== 'live' || groups.length === 0 ? (
        <Notice title={ownCard ? 'No chapter achievements yet' : 'No earned chapter achievements yet'} />
      ) : current?.phase === 'ready' && groups.map((group) => (
        <React.Fragment key={group.chapterId}>
          <SectionTitle title={group.chapterName} />
          <Card style={styles.group}>
            {group.items.map((item, index) => (
              <CollectibleRow key={item.id} item={item} last={index === group.items.length - 1}
                art={item.artworkPath ? current.result.artwork.get(item.artworkPath) : undefined} />
            ))}
          </Card>
        </React.Fragment>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { padding: 0, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.lg },
  rule: { borderBottomWidth: 1, borderBottomColor: colors.line },
  artwork: { width: 56, height: 56 },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
});
