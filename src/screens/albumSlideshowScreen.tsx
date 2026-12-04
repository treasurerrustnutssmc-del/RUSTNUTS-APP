import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { Asset } from 'expo-asset';
import React, { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ALBUM_SLIDESHOW_PLAY_MS, createAlbumSlideshow, createAlbumSlideshowLifetime, type AlbumSlideshowSource } from '../data/albumSlideshow';
import { createAlbumSlideshowWebMedia } from '../data/albumSlideshowWebMedia';
import { useChat } from '../data/chat/chatContext';
import { useClub } from '../data/clubContext';
import { demoSession } from '../data/reviewMode';
import { supabase } from '../data/supabase';
import { memberProblem } from '../domain/chat';
import { formatAuDate } from '../domain/dates';
import { displayName } from '../domain/profile';
import { melbourneDate } from '../domain/rides';
import { colors, space, type } from '../theme';
import { Body, Button, Notice, Row, Screen, Small } from '../ui/primitives';

export interface AlbumSlideshowScreenProps { rideId: string; onBack(): void }

export function AlbumSlideshowScreen({ rideId, onBack }: AlbumSlideshowScreenProps) {
  const club = useClub();
  const chat = useChat();
  const focused = useIsFocused();
  const { height } = useWindowDimensions();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [authEpoch, setAuthEpoch] = useState(0);
  const [loaded, setLoaded] = useState<{ source: AlbumSlideshowSource; key: string } | null>(null);
  const [lifetime] = useState(createAlbumSlideshowLifetime);
  const ownerId = club.me?.id ?? null;
  const member = club.data.members.find(person => person.id === ownerId) ?? null;
  const allowed = !!ownerId && !memberProblem(club.me) && !memberProblem(member) && !club.loading &&
    !club.loadError && !club.refreshError && !club.savedAt && chat.ready;
  const demoKey = club.isDemo ? demoSession.now().toISOString() : null;

  // The whole provider identity includes known block/report/removal changes. Never render the
  // old image during the effect gap when those records, the account or its access changes.
  const source = useMemo<AlbumSlideshowSource>(() => {
    const value: AlbumSlideshowSource = {
      current: () => lifetime.current(value) && allowed && focused && active,
      owner: async () => {
        if (club.isDemo) return true;
        const { data, error } = await supabase().auth.getSession();
        return !error && !!ownerId && data.session?.user.id === ownerId;
      },
      page: (before: Parameters<typeof chat.searchPhotos>[1]) => chat.searchPhotos({ rideId }, before),
      lookup: chat.lookupMedia,
      url: chat.mediaUrl,
      image: Platform.OS === 'web' ? createAlbumSlideshowWebMedia(media => typeof media === 'string' ? media : Asset.fromModule(media).uri) : undefined,
    };
    return value;
    // Club data/auth epochs invalidate even when the boolean permission remains true.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, rideId, allowed, focused, active, ownerId, club.isDemo, club.data, club.me, authEpoch, demoKey, lifetime]);
  const read = useMemo(() => createAlbumSlideshow(rideId, source), [rideId, source]);
  const state = useSyncExternalStore(read.subscribe, read.snapshot, read.snapshot);
  const photoKey = state.photo ? `${state.photo.item.gallery ? 'gallery' : 'chat'}:${state.photo.item.id}:${state.photo.expiresAt}` : null;
  const imageReady = loaded?.source === source && loaded?.key === photoKey;

  useLayoutEffect(() => {
    lifetime.activate(source, read.invalidate);
    return () => lifetime.clear(source);
  }, [source, read, lifetime]);
  useEffect(() => {
    if (allowed && focused && active) void read.loadPage();
    return read.invalidate;
  }, [read, allowed, focused, active]);
  useEffect(() => {
    const change = (value: boolean) => {
      lifetime.clear();
      setActive(value);
      setAuthEpoch(epoch => epoch + 1);
    };
    const stateChange = AppState.addEventListener('change', value => change(value === 'active'));
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => change(false)) : null;
    const focus = Platform.OS === 'android' ? AppState.addEventListener('focus', () => change(AppState.currentState === 'active')) : null;
    return () => { stateChange.remove(); blur?.remove(); focus?.remove(); };
  }, [lifetime]);
  useEffect(() => {
    if (club.isDemo) return;
    const { data: { subscription } } = supabase().auth.onAuthStateChange(() => {
      lifetime.clear();
      setAuthEpoch(epoch => epoch + 1);
    });
    return () => subscription.unsubscribe();
  }, [club.isDemo, lifetime]);
  useEffect(() => {
    if (!state.photo) return;
    const remaining = Math.max(0, state.photo.expiresAt - Date.now());
    const timer = setTimeout(() => { void read.tick(); }, state.playing && imageReady ? Math.min(ALBUM_SLIDESHOW_PLAY_MS, remaining) : remaining);
    return () => clearTimeout(timer);
  }, [read, state.photo, state.playing, imageReady]);

  if (!focused || !active) return null;
  if (!allowed) return <Screen>
    <Notice title="Slideshow unavailable">Connect with a current approved club account to view this ride’s photos.</Notice>
    <Button label="Refresh club records" onPress={() => { void club.refresh(); }} />
    <Button label="Back to album" kind="secondary" onPress={onBack} />
  </Screen>;

  const photo = read.visible();
  const who = photo ? club.data.members.find(person => person.id === photo.item.authorId) : null;
  const busy = state.phase === 'loading';
  return <Screen>
    <Small>Photos on this album page. Videos stay in the album.</Small>
    <View style={[styles.frame, { height: Math.max(180, Math.min(420, height * 0.45)) }]}>
      {photo ? <Image key={photoKey}
        source={typeof photo.source === 'string' ? { uri: photo.source } : photo.source}
        style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="none" transition={0} autoplay={false}
        accessibilityLabel={photo.item.gallery?.caption || 'Ride album photo'} onLoad={() => { if (photoKey) setLoaded({ source, key: photoKey }); }}
        onError={() => read.imageFailed()} />
        : busy ? <ActivityIndicator color={colors.boneMute} accessibilityLabel="Checking the next photo" />
          : <Body>{state.phase === 'empty' ? 'No photos on this page' : 'Photo unavailable'}</Body>}
    </View>
    {state.refs.length ? <Text style={[type.name, styles.center]} accessibilityLiveRegion="polite">
      {`Photo ${state.index + 1} of ${state.refs.length} on this page`}
    </Text> : null}
    {photo ? <View style={styles.details}>
      <Small style={styles.center}>{who ? displayName(who) : 'Former member'} · {formatAuDate(melbourneDate(photo.item.createdAt))}</Small>
      {photo.item.gallery?.caption ? <Body style={styles.center}>{photo.item.gallery.caption}</Body> : null}
    </View> : null}
    {state.error ? <Notice tone="warn">{state.error}</Notice> : null}
    {state.phase === 'empty' ? <Notice title="No photos on this page">This page may contain only videos. Try an older page or return to the album.</Notice> : null}
    {state.refs.length ? <>
      <Row style={styles.controls}>
        <Button label="Previous" kind="secondary" icon="chevron-back" style={styles.control} disabled={busy || state.index === 0} onPress={() => { void read.move(-1); }} />
        <Button label="Next" kind="secondary" icon="chevron-forward" style={styles.control} disabled={busy || state.index >= state.refs.length - 1} onPress={() => { void read.move(1); }} />
      </Row>
      <Button label={state.playing ? 'Pause' : 'Play · 8 seconds'} icon={state.playing ? 'pause' : 'play'}
        disabled={!state.playing && (!photo || !imageReady || state.index >= state.refs.length - 1)} onPress={state.playing ? read.pause : read.play} />
      {!busy && state.index === state.refs.length - 1 ? <Small style={styles.center}>End of this page.</Small> : null}
    </> : null}
    {state.error ? <Button label="Try again" kind="secondary" onPress={() => { void read.retry(); }} /> : null}
    {state.nextCursor ? <Button label="Older album page" kind="secondary" disabled={busy} onPress={() => { void read.older(); }} /> : null}
    <Button label={state.cursor ? 'Return to latest page' : 'Refresh album page'} kind="quiet" icon="refresh" disabled={busy} onPress={() => { void read.loadPage(); }} />
    <Button label="Back to album" kind="quiet" onPress={onBack} />
  </Screen>;
}

const styles = StyleSheet.create({
  frame: { backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  center: { textAlign: 'center' },
  details: { gap: space.sm },
  controls: { gap: space.sm, flexWrap: 'wrap' },
  control: { flexGrow: 1, flexBasis: 140 },
});
