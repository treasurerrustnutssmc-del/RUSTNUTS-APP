import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useFocusEffect } from '@react-navigation/native';
import { StyleSheet, Text } from 'react-native';
import { useChat } from '../data/chat/ChatProvider';
import type { FeedItem, MediaSource } from '../data/chat/chatContext';
import type { GalleryRemovalSession } from '../data/galleryRemovalState';
import { useClub } from '../data/ClubStore';
import { useSocial } from '../data/social/SocialProvider';
import type { GalleryRemovalCursor, GalleryRemovalPage } from '../domain/galleryRemoval';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { memberProblem } from '../domain/chat';
import { formatAuDate } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { type } from '../theme';
import { GalleryRemovalBox } from '../ui/GalleryRemovalBox';
import { useGalleryCurrentMedia, useGallerySourceScope } from '../ui/useGalleryCurrentMedia';
import { Body, Button, Card, ConfirmButton, Notice, Screen, Small } from '../ui/primitives';

export function RequestGalleryRemovalScreen(props: RootScreen<'RequestGalleryRemoval'>) {
  const { me, mode } = useClub(); const chat = useChat();
  if (memberProblem(me)) return <Screen><Notice>{memberProblem(me)}</Notice></Screen>;
  return <RequestForm key={`${mode}:${me?.id}:${me?.approval}:${me?.status}:${chat.galleryRemoval.sessionKey}:${props.route.params.galleryId}`} {...props} />;
}
function RequestForm({ route, navigation }: RootScreen<'RequestGalleryRemoval'>) {
  const chat = useChat();
  const latest = useRef(chat); useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const [session, setSession] = useState<GalleryRemovalSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    // Parent providers bind the current account adapter in their layout effects first.
    void Promise.resolve().then(() => {
      if (!active) return;
      try { setSession(latest.current.galleryRemoval.open(route.params.galleryId)); }
      catch (err) { setError(err instanceof Error ? err.message : 'Open your requests again.'); }
    });
    return () => { active = false; };
  }, [route.params.galleryId]);
  return <Screen>{session ? <GalleryRemovalBox session={session} onCancel={() => navigation.goBack()}
    onHistory={() => navigation.navigate('MyGalleryRemovalRequests')} /> : error ? <Notice tone="warn">{error}</Notice> : <Small>Opening your request…</Small>}</Screen>;
}

export function MyGalleryRemovalRequestsScreen(props: RootScreen<'MyGalleryRemovalRequests'>) {
  const { mode, me } = useClub(); const chat = useChat();
  if (memberProblem(me)) return <Screen><Notice>{memberProblem(me)}</Notice></Screen>;
  return <RequestHistory key={`${mode}:${me?.id}:${me?.approval}:${me?.status}:${chat.galleryRemoval.sessionKey}`} {...props} />;
}
function RequestHistory({ navigation }: RootScreen<'MyGalleryRemovalRequests'>) {
  const chat = useChat(); const scope = useGallerySourceScope();
  const latest = useRef(chat); useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const serial = useRef(0); const pending = useRef(false);
  const [page, setPage] = useState<GalleryRemovalPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (cursor?: GalleryRemovalCursor) => {
    if (pending.current) return;
    const order = ++serial.current; pending.current = true; setLoading(true); setError(null);
    if (!cursor) setPage(null);
    try {
      const guard = latest.current.galleryRemoval.begin();
      const next = await latest.current.galleryRemoval.mine(cursor, guard); guard();
      if (order !== serial.current) return;
      setPage(old => ({ ...next, items: cursor && old ? [...old.items, ...next.items.filter(item => !old.items.some(row => row.id === item.id))] : next.items }));
    } catch (err) { if (order === serial.current) setError(err instanceof Error ? err.message : 'Requests couldn’t be loaded.'); }
    finally { if (order === serial.current) { pending.current = false; setLoading(false); } }
  }, []);
  useFocusEffect(useCallback(() => {
    pending.current = false; void load();
    return () => { serial.current++; pending.current = false; setPage(null); setError(null); };
  }, [load, scope])); // eslint-disable-line react-hooks/exhaustive-deps -- Current authority/source changes invalidate own-history responses.
  let unsettled: ReturnType<typeof chat.galleryRemoval.resume> = null;
  try { unsettled = chat.galleryRemoval.resume(); } catch { /* account transition */ }
  const waiting = unsettled?.snapshot();
  return <Screen onRefresh={() => load()}>
    {waiting ? <Button label="Check pending request" kind="secondary" onPress={() => navigation.navigate('RequestGalleryRemoval', { galleryId: waiting.targetId })} /> : null}
    {loading ? <Small aria-live="polite">Loading your requests…</Small> : null}
    {error ? <><Notice tone="warn">{error}</Notice><Button label="Retry" onPress={() => load(page?.nextCursor ?? undefined)} /></> : null}
    {page && !error && !loading && !page.items.length ? <Notice>You haven’t requested a removal.</Notice> : null}
    {page?.items.map(item => <Card key={item.id}>
      <Text style={type.name}>Gallery photo or video</Text>
      <Small>Submitted {formatAuDate(melbourneDate(item.createdAt))}</Small>
      <Text style={type.name} accessibilityLiveRegion="polite">{item.outcome === 'removed' ? 'Removed' : item.outcome === 'dismissed' ? 'Left up' : 'Waiting for the board'}</Text>
      {item.reason ? <Body>{item.reason}</Body> : null}
    </Card>)}
    {page?.nextCursor && !error ? <Button label="Older requests" kind="secondary" busy={loading} onPress={() => load(page.nextCursor!)} /> : null}
  </Screen>;
}

function ReviewVideo({ source }: { source: string }) {
  const player = useVideoPlayer(source, p => { p.loop = false; });
  return <VideoView player={player} style={styles.media} nativeControls contentFit="contain" />;
}
function ReviewMedia({ item, guard, onRetry }: { item: FeedItem; guard: GalleryGuard; onRetry: () => void }) {
  const chat = useChat(); const latest = useRef(chat); useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const [source, setSource] = useState<MediaSource | null>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => { let alive = true;
    void latest.current.mediaUrl(item.path).then(value => { guard(); if (alive) setSource(value); }).catch(err => {
      try { guard(); if (alive) setError(err instanceof Error ? err.message : 'Couldn’t load this item.'); } catch { /* stale media */ }
    }); return () => { alive = false; };
  }, [item.path, guard]);
  return error ? <><Notice tone="warn">{error}</Notice><Button label="Retry" kind="secondary" onPress={onRetry} /></> : source === null ? <Small>Loading media…</Small> :
    item.kind === 'video' && typeof source === 'string' ? <ReviewVideo source={source} /> :
      <Image source={typeof source === 'string' ? { uri: source } : source} style={styles.media} contentFit="contain" accessibilityLabel="Reported gallery photo" />;
}
export function ReviewGalleryRemovalScreen(props: RootScreen<'ReviewGalleryRemoval'>) {
  const { mode, me, data } = useClub(); const chat = useChat();
  return <ReviewGalleryRemovalContent key={JSON.stringify([mode, me?.id, me?.approval, me?.status, data.positions, chat.galleryRemoval.sessionKey, props.route.params.reportId])} {...props} />;
}
function ReviewGalleryRemovalContent({ route, navigation }: RootScreen<'ReviewGalleryRemoval'>) {
  const social = useSocial(); const chat = useChat();
  const { me, mode } = useClub();
  const latest = useRef(chat); useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const [screenGuard, setScreenGuard] = useState<GalleryGuard>(() => () => { throw new Error('Open this request again.'); });
  useFocusEffect(useCallback(() => {
    let focused = true;
    try {
      const owner = latest.current.galleryRemoval.begin();
      setScreenGuard(() => () => { owner(); if (!focused) throw new Error('Open this request again.'); });
    } catch { /* the source read shows the current access error */ }
    return () => { focused = false; };
  }, [mode, me?.id, me?.approval, me?.status])); // eslint-disable-line react-hooks/exhaustive-deps -- Each focus and owner lifetime owns its response/navigation guard.
  const source = useGalleryCurrentMedia([route.params.reportId], true);
  const [busy, setBusy] = useState(false); const pending = useRef(false); const [error, setError] = useState<string | null>(null);
  const deal = async (remove: boolean) => {
    if (pending.current) return; pending.current = true; setBusy(true); setError(null);
    try { screenGuard(); await social.resolveContentReport(route.params.reportId, remove); screenGuard(); navigation.goBack(); }
    catch (err) { try { screenGuard(); setError(err instanceof Error ? err.message : 'Couldn’t confirm that decision. Refresh the reports.'); } catch { /* account or focus changed */ } }
    finally { pending.current = false; setBusy(false); }
  };
  return <Screen onRefresh={async () => source.retry()}>
    {error || source.error ? <Notice tone="warn">{error ?? source.error}</Notice> : null}
    {source.loading ? <Small>Checking this item…</Small> : source.items[0] ? <ReviewMedia item={source.items[0]} guard={source.guard} onRetry={source.retry} /> : <Notice>This item is no longer available.</Notice>}
    {source.error ? <Button label="Retry" onPress={source.retry} /> : null}
    <ConfirmButton label="Remove it" confirmLabel="Yes, remove it" confirmNote="It leaves the gallery, and the website if it’s there."
      icon="trash-outline" disabled={busy || source.loading} onConfirm={() => deal(true)} />
    <Button label="Leave it up" kind="secondary" busy={busy} disabled={busy || source.loading} onPress={() => deal(false)} />
  </Screen>;
}
const styles = StyleSheet.create({ media: { width: '100%', height: 280 } });
