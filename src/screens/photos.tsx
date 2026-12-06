// Photos: everything members have posted in the chats you can read (never private chats), each
// ride's wall of photos, and a full-screen viewer for photos and videos.

import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useFocusEffect } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { loadGalleryYears, type GalleryYearSource } from '../data/galleryYears';
import { useSocial } from '../data/social/SocialProvider';
import { GalleryResultCount } from '../ui/GalleryResultCount';
import { createGalleryRefresh } from '../data/galleryRefresh';
import { createGalleryListSelection, galleryListScope, observeGalleryWindowFocus } from '../data/galleryList';
import { useChat } from '../data/chat/ChatProvider';
import type { FeedItem, MediaSource } from '../data/chat/chatContext';
import { appendPhotoPage, photoItemKey } from '../data/chat/photoCursor';
import type { GalleryPhotoPage, GallerySearchOptions, RideAlbumPage } from '../data/chat/gallerySearch';
import { cleanGallerySearch } from '../domain/gallerySearch';
import { canOpenAfterRide } from '../domain/afterRide';
import { formatAuDate } from '../domain/dates';
import { canAddToGallery, removeProblem as galleryRemoveProblem } from '../domain/gallery';
import { rideLabelText } from '../domain/rideLabels';
import { displayName } from '../domain/profile';
import { melbourneDate } from '../domain/rides';
import type { Ride } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { colors, fonts, MAX_CONTENT_WIDTH, rideColors, space, type } from '../theme';
import { saveToPhone, SaveProblem } from '../data/saveMedia';
import { useSitePhotos } from '../data/sitePhotos';
import { asImage, MediaTile, useMediaSource } from '../ui/ChatBits';
import { ZoomablePhoto } from '../ui/ZoomablePhoto';
import { GallerySearchForm } from '../ui/GallerySearchForm';
import { Button, Card, Choices, ConfirmButton, Ionicons, ListRow, Notice, Row, Screen, Small } from '../ui/primitives';
import { WebsitePhotosRow } from './sitePhotos';
import { mediaBookmarkRef, type BookmarkMediaRef } from '../domain/memberBookmarks';
import { SaveItemButton } from '../ui/SaveItemButton';
import { SavedContentStatus, useSavedContent } from '../ui/useSavedContent';
import { useGalleryCurrentMedia } from '../ui/useGalleryCurrentMedia';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { useArchiveSession, type ArchiveCapture } from '../ui/useArchiveSession';
import type { OfferImageInput } from '../data/archiveRepository';

const COLUMNS = 3;
const albumWindow = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;
const GAP = 3;
type LoadedRideWall = { ride: Ride; chatId: string | null; media: FeedItem[] };
type SearchResult = { kind: 'latest'; page: GalleryPhotoPage } | { kind: 'walls'; page: RideAlbumPage };

function useGalleryScope() {
  const { mode, me, data } = useClub();
  const chat = useChat();
  return `${galleryListScope(mode, me, chat.ready, chat.blocks.map(b => b.blockedId), chat.reportedMessageIds)}:${JSON.stringify([
    data.positions, chat.list.map(c => c.conversation.id).sort(), chat.galleryRemoval.sessionKey, chat.galleryRevision,
  ])}`;
}

/** This is the screen's only vertical scroller: off-screen cells can actually unmount. */
function PhotoGrid({ items, onOpen, header, footer, onRefresh, scope, showPostedDate = false }: {
  items: FeedItem[]; onOpen: (items: FeedItem[], index: number) => void;
  header: React.ReactElement; footer?: React.ReactElement | null; onRefresh: () => Promise<void>; scope: string; showPostedDate?: boolean;
}) {
  const { width } = useWindowDimensions();
  const [available, setAvailable] = useState(Math.min(width, MAX_CONTENT_WIDTH));
  const cell = Math.max(1, Math.floor((available - space.lg * 2 - GAP * (COLUMNS - 1)) / COLUMNS));
  const { data } = useClub();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const [refreshing, setRefreshing] = useState(false);
  const selection = useMemo(() => createGalleryListSelection<FeedItem>(scope, []), [scope]);
  useLayoutEffect(() => { selection.update(scope, items); }, [selection, scope, items]);
  useLayoutEffect(() => () => selection.invalidate(), [selection]);
  useFocusEffect(useCallback(() => () => selection.invalidate(), [selection]));
  return (
    <KeyboardAvoidingView style={styles.galleryScreen} enabled={Platform.OS !== 'web'}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={headerHeight}>
      <FlatList
        data={items} numColumns={COLUMNS} keyExtractor={photoItemKey}
        style={styles.galleryList} onLayout={event => setAvailable(event.nativeEvent.layout.width)}
        contentContainerStyle={[styles.galleryContent, { paddingBottom: insets.bottom + space.xxl }]}
        columnWrapperStyle={styles.gridRow} keyboardShouldPersistTaps="handled"
        initialNumToRender={6} maxToRenderPerBatch={6} windowSize={5}
        ListHeaderComponent={<View style={styles.galleryHeader}>{header}</View>}
        ListFooterComponent={footer ? <View style={[styles.galleryFooter, !items.length && { paddingTop: 0 }]}>{footer}</View> : undefined}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.redText} colors={[colors.redBright]}
          onRefresh={() => { setRefreshing(true); void onRefresh().finally(() => setRefreshing(false)); }} />}
        renderItem={({ item: m }) => {
          const who = data.members.find((x) => x.id === m.authorId);
          const open = selection.capture(photoItemKey(m));
          const posted = formatAuDate(melbourneDate(m.createdAt));
          const tile = (
            <MediaTile
              media={m}
              style={{ width: cell, height: cell, borderRadius: 2 }}
              onPress={() => { const target = open(); if (target) onOpen(target.items, target.index); }}
              label={`${m.kind === 'video' ? 'Video' : 'Photo'} from ${who ? displayName(who) : 'a former member'}, posted ${posted}${m.gallery?.caption ? `, ${m.gallery.caption}` : ''}`}
            />
          );
          return showPostedDate ? <View style={{ width: cell }}>{tile}<Small>Posted {posted}</Small></View> : tile;
        }} />
    </KeyboardAvoidingView>
  );
}

function RideSwatch({ ride }: { ride: Ride }) {
  const c = rideColors[ride.category];
  return (
    <View style={[styles.swatch, { backgroundColor: c.bg }]}>
      <Text style={[styles.swatchText, { color: c.fg }]}>{rideLabelText(ride)}</Text>
    </View>
  );
}

function WallCover({ item }: { item: FeedItem | null }) {
  const shown = useMediaSource(item ? (item.kind === 'video' ? item.posterPath : item.path) : null);
  return (
    <View style={styles.cover}>
      {shown !== null ? <Image source={asImage(shown, item && (item.kind === 'video' ? item.posterPath : item.path))} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      {!item ? <Ionicons name="images-outline" size={24} color={colors.boneMute} /> : null}
    </View>
  );
}

export function PhotosScreen(props: RootScreen<'Photos'>) {
  const scope = useGalleryScope();
  if (props.route.params?.browse === 'year') return <GalleryYearsScreen key={scope} {...props} scope={scope} />;
  return <PhotosContent key={scope} {...props} scope={scope} />;
}

function GalleryYearsScreen({ navigation, route, scope }: RootScreen<'Photos'> & { scope: string }) {
  const { capture, retry } = useArchiveSession(route.key);
  const [picked, setPicked] = useState<string | null>(null);
  const { history, historyRead } = useSocial();
  const chat = useChat();
  useLayoutEffect(() => { navigation.setOptions({ title: 'Browse by year' }); }, [navigation]);
  if (!chat.ready || historyRead.phase === 'loading') return <Screen><ActivityIndicator color={colors.boneMute} /></Screen>;
  if (!capture || historyRead.phase !== 'ready') return <Screen>
    <Notice title="Gallery years unavailable">The shared dates couldn’t be checked.</Notice>
    <Button label="Try again" kind="secondary" onPress={() => { historyRead.retry(); retry(); }} />
  </Screen>;
  return <GalleryYearsContent key={capture.serial} capture={capture} history={history} scope={scope}
    picked={picked} onPick={setPicked} navigation={navigation} />;
}

function GalleryYearsContent({ capture, history, scope, picked, onPick, navigation }: {
  picked: string | null; onPick: (year: string) => void;
  capture: ArchiveCapture; history: GalleryYearSource['history']; scope: string; navigation: RootScreen<'Photos'>['navigation'];
}) {
  const chat = useChat();
  const [groups, setGroups] = useState<Map<string, FeedItem[]> | null>(null);
  const [error, setError] = useState(false);
  const [requests] = useState(() => createGalleryRefresh<Map<string, FeedItem[]>>({
    loaded: setGroups, error: problem => setError(problem !== null), busy: () => {},
  }));
  const latest = useRef({ chat, history });
  const reading = useRef<AbortController | null>(null);
  useLayoutEffect(() => { latest.current = { chat, history }; }, [chat, history]);
  const load = useCallback(() => {
    reading.current?.abort();
    const request = new AbortController();
    reading.current = request;
    const cancel = () => request.abort();
    capture.signal.addEventListener('abort', cancel, { once: true });
    setGroups(null);
    const { chat: source, history: entries } = latest.current;
    return requests.refresh(() => loadGalleryYears({
      guard: () => { capture.signal.throwIfAborted(); capture.session.guard(); },
      photos: before => source.searchPhotos({}, before),
      albums: before => source.searchAlbums({}, before),
      rides: async () => (await source.searchOptions()).rides,
      archive: (query, after, signal) => capture.session.page(query, after, signal),
      history: entries, reported: () => source.galleryReportedMessages(),
      rideForChat: id => {
        const room = source.conversation(id);
        return room ? room.rideId ?? room.parent?.rideId ?? null : undefined;
      },
    }, request.signal)).finally(() => capture.signal.removeEventListener('abort', cancel));
  }, [requests, capture]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { requests.cancel(); reading.current?.abort(); };
  }, [requests, load]));

  const years = groups ? [...groups.keys()].filter(y => y !== 'unknown').sort().reverse() : [];
  const year = picked && (picked === 'unknown' || groups?.has(picked)) ? picked : years[0] ?? 'unknown';
  const label = year === 'unknown' ? 'Unknown year' : year;
  const items = groups?.get(year) ?? [];
  const header = <>
    <Small>Browse by event year. Photos without a shared date or dated event appear under Unknown year.</Small>
    {groups ? <Choices label="Event year" value={year} onChange={onPick}
      options={[...years.map(y => ({ value: y, label: y })), { value: 'unknown', label: 'Unknown year' }]} /> : null}
    <GalleryResultCount announcementKey={scope + year}
      message={groups ? `${label}: ${items.length} ${items.length === 1 ? 'photo or video' : 'photos and videos'}.` : ''} />
    {error ? <><Notice title="Gallery years couldn’t be loaded">Try again to check all visible photos and shared dates.</Notice>
      <Button label="Try again" kind="secondary" onPress={load} /></> : !groups ? <ActivityIndicator color={colors.boneMute} /> : null}
  </>;
  return <PhotoGrid scope={scope + year} items={items} header={header} onRefresh={load} showPostedDate
    onOpen={(visible, index) => {
      if (capture.current()) navigation.navigate('MediaViewer', { currentMedia: mediaBookmarkRef(visible[index]) });
    }} />;
}

function PhotosContent({ navigation, route, scope }: RootScreen<'Photos'> & { scope: string }) {
  const chat = useChat();
  const { me, data } = useClub();
  const added = route.params?.added;
  const [tab, setTab] = useState<'latest' | 'walls'>('latest');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [options, setOptions] = useState<GallerySearchOptions | null>(null);
  const [photoDraft, setPhotoDraft] = useState(() => cleanGallerySearch({}));
  const [albumDraft, setAlbumDraft] = useState(() => cleanGallerySearch({}));
  const [photoSearch, setPhotoSearch] = useState(() => cleanGallerySearch({}));
  const [albumSearch, setAlbumSearch] = useState(() => cleanGallerySearch({}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Chat's context changes as messages arrive. Keep current reads without making every change
  // restart the focus effect. Back from adding, taking down or chatting always gets a fresh page.
  const chatRef = useRef(chat);
  useEffect(() => { chatRef.current = chat; }, [chat]);
  const [requests] = useState(() => createGalleryRefresh<{ result: SearchResult; options: GallerySearchOptions }>(
    {
      loaded: (loaded) => {
        setResult(loaded.result);
        setOptions(loaded.options);
      },
      error: (e) => setError(e === null ? null : e instanceof Error ? e.message : 'Photos couldn’t be loaded. Try again.'),
      busy: setBusy,
    },
  ));
  const load = useCallback(() => requests.refresh(async () => {
    const source = chatRef.current;
    const searchOptions = source.searchOptions();
    if (tab === 'latest') {
      const [page, available] = await Promise.all([source.searchPhotos(photoSearch), searchOptions]);
      return { result: { kind: 'latest' as const, page }, options: available };
    }
    const [page, available] = await Promise.all([source.searchAlbums(albumSearch), searchOptions]);
    return { result: { kind: 'walls' as const, page }, options: available };
  }), [requests, tab, photoSearch, albumSearch]);
  useFocusEffect(useCallback(() => {
    setResult(null);
    if (!me?.id) {
      setOptions(null); setError('Sign in to view photos.'); setBusy(false);
      return requests.cancel;
    }
    void load();
    return () => { requests.cancel(); setResult(null); setOptions(null); };
  }, [load, requests, me?.id]));

  const apply = (clear = false) => {
    requests.cancel();
    setResult(null);
    if (tab === 'latest') {
      const next = cleanGallerySearch(clear ? {} : photoDraft);
      setPhotoDraft(next); setPhotoSearch(next);
    } else {
      const next = cleanGallerySearch(clear ? {} : albumDraft);
      setAlbumDraft(next); setAlbumSearch(next);
    }
  };

  const loadMore = async () => {
    if (!result || busy) return;
    if (result.kind === 'latest' && result.page.nextCursor) {
      const before = result.page.nextCursor;
      await requests.run(() => chatRef.current.searchPhotos(photoSearch, before), (older) => {
        setResult((now) => now?.kind === 'latest' ? { kind: 'latest', page: { ...older, items: appendPhotoPage(now.page.items, older.items) } } : now);
      });
    } else if (result.kind === 'walls' && result.page.nextCursor) {
      const before = result.page.nextCursor;
      await requests.run(() => chatRef.current.searchAlbums(albumSearch, before), (older) => {
        setResult((now) => now?.kind === 'walls' ? { kind: 'walls', page: { ...older,
          items: [...now.page.items, ...older.items.filter((album) => !now.page.items.some((existing) => existing.ride.id === album.ride.id))] } } : now);
      });
    }
  };

  const activeSearch = tab === 'latest' ? photoSearch : albumSearch;
  const searchYear = activeSearch.year ? ` for ${activeSearch.year}` : '';
  const header = <>
      <Button label="Browse by year" accessibilityLabel="Browse by year" kind="secondary" icon="calendar-outline"
        onPress={() => navigation.push('Photos', { browse: 'year' })} />
      {added ? (
        <Notice tone="ok" title="Added">
          {`${added === 1 ? 'It’s in the gallery.' : added === 2 ? 'Both are in the gallery.' : `All ${added} are in the gallery.`} Everyone in the club can see and save ${added === 1 ? 'it' : 'them'}.`}
        </Notice>
      ) : null}
      {canAddToGallery(me) ? (
        <Button label="Add photos and videos" icon="add-circle-outline" onPress={() => navigation.navigate('AddToGallery')} />
      ) : null}
      {canAddToGallery(me) && !['session-only', 'empty', 'acknowledged'].includes(chat.galleryRecovery.state.status) &&
        (chat.galleryRecovery.state.status !== 'discarded' || chat.galleryRecovery.state.pending) ?
        <ListRow title={chat.galleryRecovery.state.status === 'confirmed' ? 'Upload confirmed' : chat.galleryRecovery.state.status === 'discarded' ? 'Upload cleanup pending' : 'Saved upload on this phone'}
          subtitle={chat.galleryRecovery.state.status === 'confirmed' ? 'View the result and finish any phone cleanup' : 'Open to resume, check its result or deal with a saved batch'}
          onPress={() => navigation.navigate('AddToGallery', chat.galleryRecovery.state.pending ? { draftId: chat.galleryRecovery.state.pending.draftId } : undefined)} /> : null}
      <WebsitePhotosRow onOpen={() => navigation.navigate('WebsitePhotos')} />
      {canAddToGallery(me) ? <ListRow title="My removal requests" subtitle="See what the board decided" onPress={() => navigation.navigate('MyGalleryRemovalRequests')} /> : null}
      <Choices
        options={[
          { value: 'latest', label: 'Latest' },
          { value: 'walls', label: 'Ride albums' },
        ]}
        value={tab}
        onChange={(next) => { if (next === tab) return; requests.cancel(); setResult(null); setTab(next); }}
      />
      <GallerySearchForm key={tab} mode={tab === 'latest' ? 'photos' : 'albums'}
        value={tab === 'latest' ? photoDraft : albumDraft} onChange={tab === 'latest' ? setPhotoDraft : setAlbumDraft}
        onSearch={() => apply()} onClear={() => apply(true)} busy={busy} options={options} members={data.members} />
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {error ? <Button label="Try again" kind="secondary" onPress={load} busy={busy} /> : null}
      {!result && !error ? <ActivityIndicator color={colors.boneMute} /> : null}
      <GalleryResultCount announcementKey={JSON.stringify([tab, activeSearch])}
        message={result ? `Showing ${result.page.items.length} of ${result.page.total} ${result.kind === 'latest' ? 'photos and videos' : 'ride albums'}${searchYear}.` : ''} />
      {result?.kind === 'latest' && result.page.items.length === 0 ? <Notice title="No matching photos">Try fewer words or clear the filters. Photos and videos from chats you can read also appear here.</Notice> : null}
    </>;
  const older = result?.page.nextCursor ? <Button label={tab === 'latest' ? 'Show older' : 'More ride albums'} kind="secondary" busy={busy} onPress={loadMore} /> : null;
  if (tab === 'latest') return <PhotoGrid key={JSON.stringify(photoSearch)} scope={`${scope}:${JSON.stringify(photoSearch)}`}
    items={result?.kind === 'latest' ? result.page.items : []} header={header} footer={older} onRefresh={load}
    onOpen={(items, index) => navigation.navigate('MediaViewer', { items, index })} />;
  return (
    <Screen onRefresh={load}>
      {header}
      {result?.kind === 'walls' && result.page.items.length === 0 ? (
        <Notice title="No matching ride albums">Try another ride name or year, or clear the filters. Past rides can have an empty album ready for photos.</Notice>
      ) : result?.kind === 'walls' ? (
        <Card style={{ padding: 0 }}>
          {result.page.items.map((w, i) => (
            <ListRow
              key={w.ride.id}
              last={i === result.page.items.length - 1}
              left={<WallCover item={w.cover} />}
              title={w.ride.title}
              subtitle={
                <View style={{ gap: 6 }}>
                  <Small>{formatAuDate(melbourneDate(w.ride.startsAt))} · {w.count ? `${w.count} ${w.count === 1 ? 'photo or video' : 'photos and videos'}` : 'No photos yet'}</Small>
                  <RideSwatch ride={w.ride} />
                </View>
              }
              onPress={() => navigation.navigate('RideWall', { rideId: w.ride.id })}
            />
          ))}
        </Card>
      ) : null}
      {older}
    </Screen>
  );
}

export function RideWallScreen(props: RootScreen<'RideWall'>) {
  const scope = `${useGalleryScope()}:${props.route.params.rideId}`;
  return <RideWallContent key={scope} {...props} scope={scope} />;
}

function RideWallContent({ route, navigation, scope }: RootScreen<'RideWall'> & { scope: string }) {
  const chat = useChat();
  const { me, data, today, savedAt, loading, loadError, refreshError } = useClub();
  const [wall, setWall] = useState<LoadedRideWall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actions] = useState(() => createGalleryListSelection<FeedItem>(scope, []));
  const chatRef = useRef(chat);
  useEffect(() => { chatRef.current = chat; }, [chat]);
  const [requests] = useState(() => createGalleryRefresh<LoadedRideWall>(
    {
      loaded: setWall,
      error: (e) => setError(e === null ? null : e instanceof Error ? e.message : 'This ride’s photos couldn’t be loaded. Try again.'),
      busy: setBusy,
    },
  ));
  const load = useCallback(() => requests.refresh(
    () => chatRef.current.rideWall(route.params.rideId),
  ), [requests, route.params.rideId]);
  useFocusEffect(useCallback(() => {
    setWall(null);
    void load();
    return () => { requests.cancel(); actions.invalidate(); setWall(null); };
  }, [load, requests, actions]));
  useEffect(() => {
    if (wall) navigation.setOptions({ title: wall.ride.title });
  }, [navigation, wall]);
  const currentActions = actions.guard();
  const header = <>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {error ? <Button label="Try again" kind="secondary" onPress={load} busy={busy} /> : null}
      {!wall && !error ? <ActivityIndicator color={colors.boneMute} /> : null}
      {wall ? (
        <>
          <Small>{formatAuDate(melbourneDate(wall.ride.startsAt))}{wall.ride.location ? ` · ${wall.ride.location}` : ''}</Small>
          {canOpenAfterRide(me, wall.ride, data, today) ? <Button label="After the ride" kind="secondary" icon="checkmark-done-outline" onPress={() => navigation.navigate('AfterRide', { rideId: wall.ride.id })} /> : null}
          {canAddToGallery(me) && wall.ride.id === route.params.rideId ? <Button label="Event timeline" kind="quiet" icon="time-outline"
            onPress={() => { if (currentActions()) navigation.navigate('ArchiveTimeline', { kind: 'ride', id: wall.ride.id }); }} /> : null}
          {canAddToGallery(me) && wall.media.some(item => item.kind === 'photo') ? <Button label="Photo slideshow" kind="secondary" icon="play-outline" onPress={() => navigation.navigate('AlbumSlideshow', { rideId: wall.ride.id })} /> : null}
          {canAddToGallery(me) && canAddToGallery(data.members.find(person => person.id === me?.id) ?? null)
            && chat.ready && !loading && !loadError && !refreshError && !savedAt && wall.ride.id === route.params.rideId
            && wall.media.some(item => item.kind === 'photo' || item.kind === 'video')
            ? <AlbumExportEntry rideId={wall.ride.id} navigation={navigation} /> : null}
          {!wall.media.length ? (
            <Notice title="No photos yet">Add them here or post them in the ride’s chat and they land here.</Notice>
          ) : null}
        </>
      ) : null}
    </>;
  const footer = wall ? <>
          {canAddToGallery(me) ? (
            <Button label="Add photos and videos" icon="add-circle-outline" onPress={() => navigation.navigate('AddToGallery', { rideId: wall.ride.id, rideTitle: wall.ride.title, rideStartsAt: wall.ride.startsAt })} />
          ) : null}
          <Button
            label="Ride chat"
            kind="secondary"
            icon="chatbubbles-outline"
            onPress={() => {
              if (!currentActions()) return;
              if (wall.chatId) navigation.navigate('Chat', { chatId: wall.chatId });
              else void chat.rideChat(wall.ride.id).then((chatId) => { if (currentActions()) navigation.navigate('Chat', { chatId }); }, (e: Error) => { if (currentActions()) setError(e.message); });
            }}
          />
    </> : null;
  return <PhotoGrid scope={scope} items={wall?.media ?? []} header={header} footer={footer} onRefresh={load}
    onOpen={(items, index) => navigation.navigate('MediaViewer', { items, index })} />;
}

function AlbumExportEntry({ rideId, navigation }: { rideId: string; navigation: RootScreen<'RideWall'>['navigation'] }) {
  const { beginAlbumExport } = useChat();
  const [open, setOpen] = useState<(() => void) | null>(null);
  const lifetime = useRef(0);
  useLayoutEffect(() => () => { lifetime.current++; }, [rideId, navigation, beginAlbumExport]);
  useFocusEffect(useCallback(() => {
    const web = Platform.OS === 'web' && typeof document !== 'undefined' ? document : null;
    const visible = () => navigation.isFocused() && (albumWindow?.focused() ?? true) && AppState.currentState === 'active' && (!web || web.visibilityState === 'visible');
    const bind = () => {
      const epoch = ++lifetime.current;
      if (!visible()) { setOpen(null); return; }
      const guard = () => { if (epoch !== lifetime.current || !visible()) throw new Error('Album unavailable'); };
      try {
        // Capture session and content now. This local operation starts no reads and obtains no bytes.
        const source = beginAlbumExport(rideId, guard);
        setOpen(() => () => {
          try { guard(); source.guard(); } catch { return; }
          navigation.navigate('AlbumExport', { rideId });
        });
      } catch { setOpen(null); }
    };
    bind();
    const state = AppState.addEventListener('change', bind);
    const offWindow = albumWindow?.subscribe(bind);
    web?.addEventListener('visibilitychange', bind);
    return () => {
      lifetime.current++; state?.remove(); offWindow?.();
      web?.removeEventListener('visibilitychange', bind);
    };
  }, [beginAlbumExport, navigation, rideId]));
  return open ? <Button label="Export album" kind="secondary" icon="archive-outline" onPress={open} /> : null;
}

function VideoPage({ item, width, height, active, signed }: { item: FeedItem; width: number; height: number; active: boolean; signed?: MediaSource }) {
  const ordinary = useMediaSource(signed === undefined ? item.path : null);
  const source = signed ?? ordinary;
  const player = useVideoPlayer(typeof source === 'string' ? source : null, (p) => {
    p.loop = false;
  });
  useEffect(() => {
    if (!active) player.pause();
  }, [active, player]);
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      {source ? (
        <VideoView player={player} style={{ width, height }} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} />
      ) : (
        <ActivityIndicator color={colors.boneMute} />
      )}
    </View>
  );
}

function PhotoPage({
  item,
  width,
  height,
  onZoomed,
  signed,
  review,
}: {
  item: FeedItem;
  width: number;
  height: number;
  onZoomed: (zoomed: boolean) => void;
  signed?: MediaSource;
  review?: { onLoad(): void; onError(): void };
}) {
  const ordinary = useMediaSource(signed === undefined ? item.path : null);
  const source = signed ?? ordinary;
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      {source !== null ? (
        <ZoomablePhoto
          width={width}
          height={height}
          onZoomed={onZoomed}
          accessibilityLabel={item.gallery?.caption ?? 'Photo'}
        >
          <Image
            source={asImage(source, review ? undefined : item.path)}
            style={{ width, height }}
            contentFit="contain"
            {...(review && { cachePolicy: 'none' as const, onLoad: review.onLoad, onError: review.onError })}
          />
        </ZoomablePhoto>
      ) : (
        <ActivityIndicator color={colors.boneMute} />
      )}
    </View>
  );
}

type ReviewedImage = { uri: string; release(): void };
const activeReviewFiles = new Set<string>();
async function prepareReviewImage(input: OfferImageInput, signal: AbortSignal): Promise<ReviewedImage> {
  signal.throwIfAborted();
  if (Platform.OS === 'web') {
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    for (let piece = await input.read(); piece; piece = await input.read()) pieces.push(Uint8Array.from(piece));
    signal.throwIfAborted();
    const uri = URL.createObjectURL(new Blob(pieces, { type: input.contentType || 'application/octet-stream' }));
    return { uri, release: () => URL.revokeObjectURL(uri) };
  }
  const { Directory, File, FileMode, Paths } = await import('expo-file-system');
  const { randomUUID } = await import('expo-crypto');
  signal.throwIfAborted();
  const dir = new Directory(Paths.cache, 'archive-original-review');
  dir.create({ idempotent: true });
  const root = dir.uri.replace(/\/+$/, '') + '/';
  const pattern =
    /^review-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(?:jpg|png|webp|img)$/;
  for (const old of dir.list()) {
    if (old instanceof File && pattern.test(old.name) && old.uri === root + old.name && !activeReviewFiles.has(old.uri))
      old.delete();
  }
  const extensions: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const name = 'review-' + randomUUID() + '.' + (extensions[input.contentType ?? ''] ?? 'img');
  const file = new File(dir, name);
  if (!pattern.test(name) || file.uri !== root + name) throw new Error();
  file.create({ overwrite: false });
  activeReviewFiles.add(file.uri);
  const release = () => {
    activeReviewFiles.delete(file.uri);
    if (file.exists) file.delete();
  };
  try {
    const handle = file.open(FileMode.WriteOnly);
    try {
      for (let piece = await input.read(); piece; piece = await input.read()) {
        signal.throwIfAborted();
        await handle.writeBytes(piece);
      }
    } finally {
      handle.close();
    }
    signal.throwIfAborted();
    if (file.size !== input.bytes) throw new Error();
    return { uri: file.uri, release };
  } catch (error) {
    release();
    throw error;
  }
}

type OfferRef = Extract<import('../domain/archiveMaterial').ArchiveRef, { scope: 'offer' }>;
type ReviewDisplay = { source: ReviewedImage; verify(): Promise<void>; active(): boolean; cancel(): void };
export function ArchiveOriginalReview({
  capture,
  offer,
  caption,
  onReviewed,
  onFailed,
  onCancel,
}: {
  capture: ArchiveCapture;
  offer: OfferRef;
  caption: string | null;
  onReviewed(): void;
  onFailed(): void;
  onCancel(): void;
}) {
  const read = useGalleryCurrentMedia([offer.galleryId]);
  const item = read.items.find(
    (row) => row.id === offer.galleryId && row.kind === 'photo' && row.gallery?.caption === caption,
  );
  const available = !!item && !read.loading && !read.error;
  const { width, height } = useWindowDimensions();
  const [display, setDisplay] = useState<ReviewDisplay | null>(null);
  const [decoded, setDecoded] = useState<ReviewDisplay | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef({ guard: read.guard, onFailed });
  useLayoutEffect(() => {
    latest.current = { guard: read.guard, onFailed };
  });
  const failed = !!read.error || (!read.loading && !item);
  useLayoutEffect(() => {
    if (!available) {
      if (failed && capture.current()) latest.current.onFailed();
      return;
    }
    const operation = new AbortController(),
      signal = operation.signal;
    // Capture the ordinary lookup guard that supplied this gallery row. Its authority cannot be renewed.
    const guard = latest.current.guard;
    const cancel = () => operation.abort();
    stop.current = cancel;
    const active = () => !signal.aborted && capture.current();
    const check = () => {
      if (!active()) throw new Error();
      guard();
    };
    let image: ReviewedImage | undefined;
    const release = () => {
      const owned = image;
      image = undefined;
      try {
        owned?.release();
      } catch {
        /* The next review sweeps interrupted private cache files. */
      }
    };
    capture.signal.addEventListener('abort', cancel);
    signal.addEventListener('abort', release);
    void (async () => {
      check();
      const proof = await capture.session.openFigure(offer, signal);
      check();
      if (!proof) throw new Error();
      const verifyOriginal = await capture.session.readOfferOriginal(proof, signal, async (input) => {
        check();
        image = await prepareReviewImage(input, signal);
        check();
      });
      check();
      if (!image) throw new Error();
      setDisplay({
        source: image,
        active,
        cancel,
        verify: async () => {
          check();
          await verifyOriginal();
          check();
        },
      });
    })().catch(() => {
      release();
      if (active()) {
        cancel();
        latest.current.onFailed();
      }
    });
    return () => {
      cancel();
      release();
      stop.current = null;
      capture.signal.removeEventListener('abort', cancel);
    };
  }, [available, failed, capture, offer]);
  const visible = available && display?.active() ? display : null;
  function fail(current: ReviewDisplay) {
    if (current.active()) {
      current.cancel();
      onFailed();
    }
  }
  async function accept(current: ReviewDisplay, returning: boolean) {
    if (!current.active() || (returning && decoded !== current)) return;
    try {
      await current.verify();
      if (!current.active()) return;
      if (returning) {
        current.cancel();
        onReviewed();
      } else setDecoded(current);
    } catch {
      fail(current);
    }
  }
  const close = useCallback(() => {
    stop.current?.();
    onCancel();
  }, [onCancel]);
  useLayoutEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!capture.current()) return false;
      close();
      return true;
    });
    return () => back.remove();
  }, [capture, close]);
  return (
    <Screen>
      {visible && item ? (
        <PhotoPage
          item={item}
          width={Math.max(1, Math.min(width, MAX_CONTENT_WIDTH) - space.lg * 2)}
          height={Math.max(100, height * 0.62)}
          onZoomed={() => {}}
          signed={visible.source.uri}
          review={{
            onLoad: () => {
              void accept(visible, false);
            },
            onError: () => fail(visible),
          }}
        />
      ) : (
        <Small>Opening the original photograph…</Small>
      )}
      <Button
        label="Return to photo offer"
        disabled={!visible || decoded !== visible}
        onPress={() => {
          if (visible) void accept(visible, true);
        }}
      />
      <Button label="Cancel original review" kind="quiet" onPress={close} />
    </Screen>
  );
}

function GalleryViewerPage({ item, width, height, active, onZoomed, guard }: {
  item: FeedItem; width: number; height: number; active: boolean; onZoomed: (zoomed: boolean) => void; guard: GalleryGuard;
}) {
  const chat = useChat(); const latest = useRef(chat);
  useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ attempt: number; source: MediaSource | null; error: string | null } | null>(null);
  useEffect(() => {
    let mounted = true;
    void Promise.resolve().then(async () => {
      guard(); const source = await latest.current.mediaUrl(item.path); guard();
      if (mounted) setResult({ attempt: retry, source, error: null });
    }).catch(error => {
      try { guard(); if (mounted) setResult({ attempt: retry, source: null, error: error instanceof Error ? error.message : 'Couldn’t load this item. Try again.' }); } catch { /* stale media */ }
    });
    return () => { mounted = false; };
  }, [item.path, guard, retry]);
  const current = result?.attempt === retry ? result : null;
  if (!current?.source) return <View style={{ width, height, justifyContent: 'center', padding: space.lg }}>
    {current?.error ? <><Notice tone="warn">{current.error}</Notice><Button label="Retry" kind="secondary" onPress={() => setRetry(n => n + 1)} /></> : <ActivityIndicator color={colors.boneMute} />}
  </View>;
  return item.kind === 'video' ? <VideoPage item={item} width={width} height={height} active={active} signed={current.source} /> :
    <PhotoPage item={item} width={width} height={height} onZoomed={onZoomed} signed={current.source} />;
}

/** Save, and for a gallery item its take-down, under the viewer. */
function ViewerActions({ item, onOpenChat, onTakenDown, onRequestRemoval, onArchive, guard = () => {}, savedEntry }: { item: FeedItem; onOpenChat: (chatId: string) => void; onTakenDown: () => void; onRequestRemoval: (id: string) => void; onArchive: (id: string) => void; guard?: GalleryGuard; savedEntry?: boolean }) {
  const chat = useChat();
  const { me, data } = useClub();
  const { crew } = useSitePhotos();
  const source = useMediaSource(item.path);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const kind = item.kind === 'video' ? 'video' : 'photo';
  const save = async () => {
    if (source === null) return;
    setBusy(true);
    setNote(null);
    try {
      guard();
      const fresh = item.gallery ? await chat.lookupMedia({ kind: 'gallery_media', targetId: item.id }) : item;
      guard(); if (!fresh) throw new Error('This item is no longer available.');
      const url = item.gallery ? await chat.mediaUrl(fresh.path) : source; guard();
      await saveToPhone(url, { kind, path: fresh.path, createdAt: fresh.createdAt, id: fresh.id }, guard);
    } catch (e) {
      try { guard(); } catch { return; }
      setNote(e instanceof SaveProblem ? e.message : 'That one couldn’t be saved. Try again.');
    }
    setBusy(false);
  };
  const canTakeDown =
    !!item.gallery &&
    galleryRemoveProblem(me, data.positions, crew, {
      id: item.id, uploadedBy: item.authorId, rideId: item.gallery.rideId, kind, path: item.path, posterPath: item.posterPath,
      width: item.width, height: item.height, durationMs: item.durationMs, caption: item.gallery.caption, websiteOk: false,
      websiteDeclinedAt: null, onWebsite: false, createdAt: item.createdAt, removedAt: null,
    }) === null;
  const takeDown = async () => {
    try {
      guard();
      await chat.removeGalleryItem(item.id);
      guard();
      onTakenDown();
    } catch (e) {
      try { guard(); } catch { return; }
      setNote((e as Error).message);
    }
  };
  return (
    <View style={styles.viewerBottom}>
      {item.gallery?.caption ? <Text style={styles.caption} numberOfLines={2}>{item.gallery.caption}</Text> : null}
      {note ? <Small style={{ color: colors.danger, textAlign: 'center' }}>{note}</Small> : null}
      <Row style={{ gap: space.sm, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Button
          label="Save to phone"
          kind="quiet"
          icon="download-outline"
          busy={busy}
          disabled={busy || source === null}
          onPress={save}
          accessibilityLabel={item.kind === 'video' ? 'Save this video to your phone' : 'Save this photo to your phone'}
        />
        <SaveItemButton item={mediaBookmarkRef(item)} refreshOnFocus={!savedEntry} />
        {item.gallery && item.kind === 'photo' && me?.id === item.authorId && canAddToGallery(me) ? <Button label="Archive details" kind="quiet" icon="time-outline"
          onPress={() => { try { guard(); onArchive(item.id); } catch { /* retired gallery */ } }} /> : null}
        {item.conversationId ? (
          <Button label="Open the chat" kind="quiet" icon="chatbubbles-outline" onPress={() => onOpenChat(item.conversationId as string)} />
        ) : null}
        {canTakeDown ? (
          <ConfirmButton
            label="Take down"
            confirmLabel="Yes, take it down"
            kind="quiet"
            icon="trash-outline"
            confirmNote="It leaves the gallery, and the website if it’s there."
            onConfirm={takeDown}
          />
        ) : null}
        {item.gallery && me?.id !== item.authorId && canAddToGallery(me) ? <Button label="Request removal" kind="quiet" icon="flag-outline"
          onPress={() => { try { guard(); onRequestRemoval(item.id); } catch { /* stale viewer */ } }} /> : null}
      </Row>
    </View>
  );
}

export function MediaViewerScreen(props: RootScreen<'MediaViewer'>) {
  return props.route.params.saved ? <SavedMediaViewer key={`${props.route.params.saved.kind}:${props.route.params.saved.targetId}`} {...props} /> :
    props.route.params.currentMedia ? <MediaRefViewer key={JSON.stringify(props.route.params.currentMedia)} {...props} mediaRef={props.route.params.currentMedia} /> :
    props.route.params.galleryId ? <MediaRefViewer key={props.route.params.galleryId} {...props} mediaRef={{ kind: 'gallery_media', targetId: props.route.params.galleryId }} /> :
    props.route.params.items?.some(item => item.gallery) ? <CurrentGalleryViewer {...props} initialItems={props.route.params.items} /> :
      <MediaViewerContent {...props} initialItems={props.route.params.items ?? []} />;
}

function MediaRefViewer(props: RootScreen<'MediaViewer'> & { mediaRef: BookmarkMediaRef }) {
  const { kind, targetId } = props.mediaRef;
  const read = useGalleryCurrentMedia([targetId], false, kind);
  const item = read.items.find(row => row.id === targetId && mediaBookmarkRef(row).kind === kind);
  if (read.loading || read.error || !item) return <Screen>
    {read.loading ? <Small>Checking this item…</Small> : read.error ? <><Notice tone="warn">{read.error}</Notice><Button label="Retry" onPress={read.retry} /></> :
      <Notice>This item is no longer available.</Notice>}
    <Button label="Close" kind="quiet" onPress={() => props.navigation.goBack()} />
  </Screen>;
  return <MediaViewerContent {...props} initialItems={[item]} guard={read.guard} />;
}

function CurrentGalleryViewer(props: RootScreen<'MediaViewer'> & { initialItems: FeedItem[] }) {
  const read = useGalleryCurrentMedia(props.initialItems.filter(item => item.gallery).map(item => item.id));
  if (read.loading || read.error) return <Screen><Button label="Close" kind="quiet" onPress={() => props.navigation.goBack()} />
    {read.error ? <><Notice tone="warn">{read.error}</Notice><Button label="Retry" onPress={read.retry} /></> : <Small>Checking this item…</Small>}</Screen>;
  const items = props.initialItems.flatMap(item => item.gallery ? read.items.filter(fresh => fresh.id === item.id) : [item]);
  if (!items.length) return <Screen><Notice>This item is no longer available.</Notice><Button label="Close" onPress={() => props.navigation.goBack()} /></Screen>;
  const selected = props.initialItems[props.route.params.index ?? 0];
  const index = Math.max(0, items.findIndex(item => photoItemKey(item) === photoItemKey(selected)));
  return <MediaViewerContent {...props} route={{ ...props.route, params: { ...props.route.params, index } }} initialItems={items} guard={read.guard} />;
}

function SavedMediaViewer(props: RootScreen<'MediaViewer'>) {
  const item = props.route.params.saved!;
  const state = useSavedContent(item);
  if (!state.value || (state.value.kind !== 'gallery_media' && state.value.kind !== 'chat_media'))
    return <SavedContentStatus state={state} item={item} onClose={() => props.navigation.goBack()} />;
  return state.value.kind === 'gallery_media' ? <CurrentGalleryViewer {...props} initialItems={[state.value.media]} /> : <MediaViewerContent {...props} initialItems={[state.value.media]} />;
}

function MediaViewerContent({ route, navigation, initialItems, guard }: RootScreen<'MediaViewer'> & { initialItems: FeedItem[]; guard?: GalleryGuard }) {
  const [items, setItems] = useState(initialItems);
  const { data } = useClub();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(route.params.index ?? 0);
  const [actionsHeight, setActionsHeight] = useState(140);
  // While a photo is zoomed, a drag moves about the photo instead of swiping to the next one.
  const [zoomed, setZoomed] = useState(false);
  const current = items[index];
  // Family chat: Family know people by the chat's names (data.chatPeople), not the directory.
  const who = current ? [...data.members, ...(data.chatPeople ?? [])].find((m) => m.id === current.authorId) : undefined;
  const pageHeight = Math.max(80, height - insets.top - insets.bottom - 64 - actionsHeight);
  return (
    <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.viewerTop}>
        <View style={{ flex: 1 }}>
          <Text style={type.name} numberOfLines={1}>{who ? displayName(who) : 'Former member'}</Text>
          {current ? <Small>{formatAuDate(melbourneDate(current.createdAt))} · {index + 1} of {items.length}</Small> : null}
        </View>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close" style={styles.close} hitSlop={8}>
          <Ionicons name="close" size={26} color={colors.bone} />
        </Pressable>
      </View>
      <FlatList
        data={items}
        horizontal
        pagingEnabled
        scrollEnabled={!zoomed}
        initialScrollIndex={route.params.index ?? 0}
        style={{ flex: 1 }}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        keyExtractor={photoItemKey}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        onScroll={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / width);
          if (i !== index && i >= 0 && i < items.length) setIndex(i);
        }}
        scrollEventThrottle={64}
        renderItem={({ item, index: i }) =>
          item.gallery && guard ? <GalleryViewerPage item={item} width={width} height={pageHeight} active={i === index} onZoomed={setZoomed} guard={guard} /> : item.kind === 'video' ? (
            <VideoPage item={item} width={width} height={pageHeight} active={i === index} />
          ) : (
            <PhotoPage item={item} width={width} height={pageHeight} onZoomed={setZoomed} />
          )
        }
      />
      {current ? (
        <View onLayout={event => setActionsHeight(event.nativeEvent.layout.height)}><ViewerActions
          key={photoItemKey(current)}
          item={current}
          savedEntry={!!route.params.saved}
          guard={guard}
          onRequestRemoval={galleryId => navigation.navigate('RequestGalleryRemoval', { galleryId })}
          onArchive={galleryId => navigation.navigate('ArchivePhoto', { galleryId })}
          onOpenChat={(chatId) => navigation.popTo('Chat', { chatId })}
          onTakenDown={() => {
            const left = items.filter((m) => photoItemKey(m) !== photoItemKey(current));
            if (!left.length) return navigation.goBack();
            setItems(left);
            setIndex(Math.min(index, left.length - 1));
          }}
        /></View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  galleryScreen: { flex: 1, backgroundColor: colors.ink },
  galleryList: { flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  galleryContent: { paddingTop: space.lg, paddingHorizontal: space.lg },
  galleryHeader: { gap: space.lg, paddingBottom: space.lg },
  galleryFooter: { gap: space.lg, paddingTop: space.lg },
  gridRow: { gap: GAP, marginBottom: GAP },
  swatch: { alignSelf: 'flex-start', maxWidth: '100%', flexShrink: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  swatchText: { fontFamily: fonts.stencil, fontSize: 11.5, letterSpacing: 0.4, textTransform: 'uppercase' },
  cover: { width: 56, height: 56, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.steel, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, height: 64 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewerBottom: { minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: space.lg },
  caption: { fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: colors.bone, textAlign: 'center' },
});
