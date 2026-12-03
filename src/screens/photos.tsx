// Photos: everything members have posted in the chats you can read (never private chats), each
// ride's wall of photos, and a full-screen viewer for photos and videos.

import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { createGalleryRefresh } from '../data/galleryRefresh';
import { useChat } from '../data/chat/ChatProvider';
import type { FeedItem } from '../data/chat/chatContext';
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
import { mediaBookmarkRef } from '../domain/memberBookmarks';
import { SaveItemButton } from '../ui/SaveItemButton';
import { SavedContentStatus, useSavedContent } from '../ui/useSavedContent';

const COLUMNS = 3;
const GAP = 3;
type LoadedRideWall = { ride: Ride; chatId: string | null; media: FeedItem[] };
type SearchResult = { kind: 'latest'; page: GalleryPhotoPage } | { kind: 'walls'; page: RideAlbumPage };

function useGridCell() {
  const { width } = useWindowDimensions();
  const inner = Math.min(width, MAX_CONTENT_WIDTH) - space.lg * 2;
  return Math.floor((inner - GAP * (COLUMNS - 1)) / COLUMNS);
}

/** Photos and videos in rows of three, tap one to see it full size. */
function PhotoGrid({ items, onOpen }: { items: FeedItem[]; onOpen: (index: number) => void }) {
  const cell = useGridCell();
  const { data } = useClub();
  return (
    <View style={styles.grid}>
      {items.map((m, i) => {
        const who = data.members.find((x) => x.id === m.authorId);
        return (
          <MediaTile
            key={photoItemKey(m)}
            media={m}
            style={{ width: cell, height: cell, borderRadius: 2 }}
            onPress={() => onOpen(i)}
            label={`${m.kind === 'video' ? 'Video' : 'Photo'} from ${who ? displayName(who) : 'a former member'}, ${formatAuDate(melbourneDate(m.createdAt))}${m.gallery?.caption ? `, ${m.gallery.caption}` : ''}`}
          />
        );
      })}
    </View>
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

export function PhotosScreen({ navigation, route }: RootScreen<'Photos'>) {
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

  return (
    <Screen onRefresh={load}>
      {added ? (
        <Notice tone="ok" title="Added">
          {`${added === 1 ? 'It’s in the gallery.' : added === 2 ? 'Both are in the gallery.' : `All ${added} are in the gallery.`} Everyone in the club can see and save ${added === 1 ? 'it' : 'them'}.`}
        </Notice>
      ) : null}
      {canAddToGallery(me) ? (
        <Button label="Add photos and videos" icon="add-circle-outline" onPress={() => navigation.navigate('AddToGallery')} />
      ) : null}
      <WebsitePhotosRow onOpen={() => navigation.navigate('WebsitePhotos')} />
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
      {result ? <Small aria-live="polite">{`Showing ${result.page.items.length} of ${result.page.total} ${result.kind === 'latest' ? 'photos and videos' : 'ride albums'}.`}</Small> : null}
      {result?.kind === 'latest' ? (
        result.page.items.length === 0 ? <Notice title="No matching photos">Try fewer words or clear the filters. Photos and videos from chats you can read also appear here.</Notice>
          : <PhotoGrid items={result.page.items} onOpen={(index) => navigation.navigate('MediaViewer', { items: result.page.items, index })} />
      ) : result?.kind === 'walls' && result.page.items.length === 0 ? (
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
      {result?.page.nextCursor ? <Button label={tab === 'latest' ? 'Show older' : 'More ride albums'} kind="secondary" busy={busy} onPress={loadMore} /> : null}
    </Screen>
  );
}

export function RideWallScreen({ route, navigation }: RootScreen<'RideWall'>) {
  const chat = useChat();
  const { me, data, today } = useClub();
  const [wall, setWall] = useState<LoadedRideWall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
    void load();
    return requests.cancel;
  }, [load, requests]));
  useEffect(() => {
    if (wall) navigation.setOptions({ title: wall.ride.title });
  }, [navigation, wall]);
  return (
    <Screen onRefresh={load}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {error ? <Button label="Try again" kind="secondary" onPress={load} busy={busy} /> : null}
      {!wall && !error ? <ActivityIndicator color={colors.boneMute} /> : null}
      {wall ? (
        <>
          <Small>{formatAuDate(melbourneDate(wall.ride.startsAt))}{wall.ride.location ? ` · ${wall.ride.location}` : ''}</Small>
          {canOpenAfterRide(me, wall.ride, data, today) ? <Button label="After the ride" kind="secondary" icon="checkmark-done-outline" onPress={() => navigation.navigate('AfterRide', { rideId: wall.ride.id })} /> : null}
          {canAddToGallery(me) && wall.media.some(item => item.kind === 'photo') ? <Button label="Photo slideshow" kind="secondary" icon="play-outline" onPress={() => navigation.navigate('AlbumSlideshow', { rideId: wall.ride.id })} /> : null}
          {wall.media.length ? (
            <PhotoGrid items={wall.media} onOpen={(index) => navigation.navigate('MediaViewer', { items: wall.media, index })} />
          ) : (
            <Notice title="No photos yet">Add them here or post them in the ride’s chat and they land here.</Notice>
          )}
          {canAddToGallery(me) ? (
            <Button label="Add photos and videos" icon="add-circle-outline" onPress={() => navigation.navigate('AddToGallery', { rideId: wall.ride.id, rideTitle: wall.ride.title, rideStartsAt: wall.ride.startsAt })} />
          ) : null}
          <Button
            label="Ride chat"
            kind="secondary"
            icon="chatbubbles-outline"
            onPress={() =>
              wall.chatId
                ? navigation.navigate('Chat', { chatId: wall.chatId })
                : chat.rideChat(wall.ride.id).then((chatId) => navigation.navigate('Chat', { chatId }), (e: Error) => setError(e.message))
            }
          />
        </>
      ) : null}
    </Screen>
  );
}

function VideoPage({ item, width, height, active }: { item: FeedItem; width: number; height: number; active: boolean }) {
  const source = useMediaSource(item.path);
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

function PhotoPage({ item, width, height, onZoomed }: { item: FeedItem; width: number; height: number; onZoomed: (zoomed: boolean) => void }) {
  const source = useMediaSource(item.path);
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      {source !== null ? (
        <ZoomablePhoto width={width} height={height} onZoomed={onZoomed} accessibilityLabel={item.gallery?.caption ?? 'Photo'}>
          <Image source={asImage(source, item.path)} style={{ width, height }} contentFit="contain" />
        </ZoomablePhoto>
      ) : (
        <ActivityIndicator color={colors.boneMute} />
      )}
    </View>
  );
}

/** Save, and for a gallery item its take-down, under the viewer. */
function ViewerActions({ item, onOpenChat, onTakenDown, savedEntry }: { item: FeedItem; onOpenChat: (chatId: string) => void; onTakenDown: () => void; savedEntry?: boolean }) {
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
      await saveToPhone(source, { kind, path: item.path, createdAt: item.createdAt, id: item.id });
    } catch (e) {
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
      await chat.removeGalleryItem(item.id);
      onTakenDown();
    } catch (e) {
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
      </Row>
    </View>
  );
}

export function MediaViewerScreen(props: RootScreen<'MediaViewer'>) {
  return props.route.params.saved ? <SavedMediaViewer key={`${props.route.params.saved.kind}:${props.route.params.saved.targetId}`} {...props} /> : <MediaViewerContent {...props} initialItems={props.route.params.items ?? []} />;
}

function SavedMediaViewer(props: RootScreen<'MediaViewer'>) {
  const item = props.route.params.saved!;
  const state = useSavedContent(item);
  if (!state.value || (state.value.kind !== 'gallery_media' && state.value.kind !== 'chat_media'))
    return <SavedContentStatus state={state} item={item} onClose={() => props.navigation.goBack()} />;
  return <MediaViewerContent {...props} initialItems={[state.value.media]} />;
}

function MediaViewerContent({ route, navigation, initialItems }: RootScreen<'MediaViewer'> & { initialItems: FeedItem[] }) {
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
          item.kind === 'video' ? (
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  swatch: { alignSelf: 'flex-start', maxWidth: '100%', flexShrink: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  swatchText: { fontFamily: fonts.stencil, fontSize: 11.5, letterSpacing: 0.4, textTransform: 'uppercase' },
  cover: { width: 56, height: 56, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.steel, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, height: 64 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewerBottom: { minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: space.lg },
  caption: { fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: colors.bone, textAlign: 'center' },
});
