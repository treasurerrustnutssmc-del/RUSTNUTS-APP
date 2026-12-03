// One explicit batch, retained above navigation until its publication result is known.
import { useIsFocused } from '@react-navigation/native';
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { pickMedia, PickProblem } from '../data/chat/media';
import { useShareInbox } from '../data/shareInbox';
import { formatAuDate } from '../domain/dates';
import { albumChoices, canAddToGallery, CLUB_LIFE, GALLERY_CONSENT_LINE, GALLERY_MAX, type Album } from '../domain/gallery';
import { galleryDraftLocked, type GalleryDraft, type GallerySession } from '../domain/gallerySubmission';
import { melbourneDate } from '../domain/rides';
import { incomingGalleryDraft, type IncomingBatch } from '../domain/shareInbox';
import { newClientRef } from '../domain/shopCart';
import { CAPTION_MAX } from '../domain/sitePhotos';
import type { RootScreen } from '../navigation/types';
import { colors } from '../theme';
import { Body, Button, Card, Field, Ionicons, ListRow, Notice, Screen, SectionTitle, Small, Toggle } from '../ui/primitives';
import { PendingShareChoice, SharedFiles } from './sharedFiles';
import { galleryUiAction } from './galleryAsync';
import { useGalleryDuplicateReview } from './galleryDuplicateReview';
import { GalleryDuplicateNotice } from '../ui/galleryDuplicateNotice';

let adds = 0;
export function AddToGalleryScreen(props: RootScreen<'AddToGallery'>) {
  const { me } = useClub();
  const { state, owner } = useShareInbox();
  const chat = useChat();
  const [visitId] = useState(() => props.route.params?.draftId ?? newClientRef());
  useLayoutEffect(() => { if (!props.route.params?.draftId) props.navigation.setParams({ draftId: visitId }); }, [props.navigation, props.route.params?.draftId, visitId]);
  if (!canAddToGallery(me)) return <Screen><Notice>Your upload is available to the original approved account.</Notice></Screen>;
  const unsettled = chat.galleryUnsettled();
  const id = unsettled?.draftId ?? props.route.params?.draftId ?? visitId;
  const batch = state.active?.batch.id === id ? state.active.batch : undefined;
  if (props.route.params?.sharedBatchId && !batch && !unsettled) return <Screen><Notice>This share is no longer open. Share the files again to start another batch.</Notice></Screen>;
  return <GalleryForm key={`${owner}:${id}`} {...props} draftId={id} retained={unsettled?.session} batch={batch} />;
}

function GalleryForm({ navigation, route, draftId, retained, batch }: RootScreen<'AddToGallery'> & { draftId: string; retained?: GallerySession; batch?: IncomingBatch }) {
  const { data, today } = useClub();
  const chat = useChat();
  const { inbox, owner } = useShareInbox();
  const passedId = route.params?.rideId;
  const [session] = useState(() => {
    const initial: GalleryDraft = batch ? incomingGalleryDraft(batch) : { rideId: passedId ?? albumChoices(data.rides, today)[0]?.id ?? null, albumChosen: true,
      caption: '', websiteOk: false, consent: false, files: [], requireRecentAlbum: false };
    return retained ?? chat.gallerySession(draftId, initial);
  });
  const state = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const { draft } = state;
  const busy = state.phase === 'staging' || state.phase === 'publishing';
  const locked = galleryDraftLocked(state);
  const [loaded, setLoaded] = useState<Album[] | null>(null);
  const [albumError, setAlbumError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [pickError, setPickError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const picked = useRef(!!passedId || !!batch || state.phase !== 'idle' || draft.files.length > 0);
  const live = useRef(true);
  const focused = useIsFocused();
  const duplicates = useGalleryDuplicateReview(session, focused && !locked && !picking);
  const focus = useRef(focused);
  useLayoutEffect(() => { focus.current = focused; }, [focused]);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    try {
      const guard = session.capture();
      void galleryUiAction(guard, () => chat.galleryAlbums(guard), list => {
        if (!current) return;
        setLoaded(list);
        if (!picked.current) session.edit({ rideId: albumChoices(list, today)[0]?.id ?? null, albumChosen: true });
      }, error => { if (current) setAlbumError(error instanceof Error ? error.message : 'Albums couldn’t be loaded. Try again.'); }).catch(() => undefined);
    } catch { /* A changing owner cannot load or restore the old form. */ }
    return () => { current = false; };
    // This read belongs to the mounted owner/draft; provider rerenders do not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey]);
  const albums = albumChoices(loaded ?? [], today);
  const passed: Album | undefined = passedId ? data.rides.find(r => r.id === passedId) ?? (route.params?.rideTitle && route.params.rideStartsAt
    ? { id: passedId, title: route.params.rideTitle, startsAt: route.params.rideStartsAt, cancelledAt: null } : undefined) : undefined;
  const shown = passed && !albums.some(r => r.id === passed.id) ? [passed, ...albums] : albums;
  const albumName = draft.rideId === null ? CLUB_LIFE : shown.find(r => r.id === draft.rideId)?.title ?? 'Selected ride';
  const choose = (rideId: string | null) => { picked.current = true; session.edit({ rideId, albumChosen: true }); };
  const pick = async (source: 'library' | 'camera') => {
    if (picking || locked) return;
    setPicking(true); setPickError(null);
    try {
      await galleryUiAction(session.capture(), () => pickMedia(source, GALLERY_MAX - draft.files.length), more => {
        if (!live.current) return;
        const current = session.snapshot().draft.files;
        session.edit({ files: [...current, ...more.map((media, i) => ({ id: newClientRef(), label: `${media.kind === 'video' ? 'Video' : 'Photo'} ${current.length + i + 1}`, media }))].slice(0, GALLERY_MAX) });
      }, error => { if (live.current) setPickError(error instanceof PickProblem ? error.message : 'That couldn’t be opened. Try another.'); });
    } catch { /* Access changed while the native picker was open. */ }
    finally { if (live.current) setPicking(false); }
  };
  const openPhotos = (count: number) => { if (batch) inbox.finish(owner, batch.id); navigation.popTo('Photos', { added: count, at: ++adds }); };
  const send = async () => {
    if (state.phase !== 'uncertain' && !duplicates.canPublish()) return;
    try {
      await galleryUiAction(session.capture(), () => session.submit(), result => {
        if (result && live.current && focus.current) openPhotos(result.count);
      });
    } catch { /* The provider retains the result; a stale form must not navigate. */ }
  };

  if (state.receipt) return <Screen>
    <Notice title="Added to the gallery">{state.receipt.count} {state.receipt.count === 1 ? 'file has' : 'files have'} been added. This upload is confirmed.</Notice>
    <PendingShareChoice />
    <Button label="View Photos" icon="images-outline" onPress={() => openPhotos(state.receipt!.count)} />
  </Screen>;

  return <Screen>
    <PendingShareChoice locked={locked} beforeReplace={() => session.discard()} />
    {state.phase === 'uncertain' ? <Notice title="Check this upload">The reply didn’t confirm the result. Keep this batch as it is and check it again. Don’t add these files as a new batch.</Notice> : null}
    <Card>
      <SectionTitle title={draft.files.length ? `${draft.files.length} picked` : 'Photos and videos'} />
      {draft.files.length ? <SharedFiles files={draft.files} statuses={state.files} locked={locked || picking} remove={id => session.edit({ files: draft.files.filter(file => file.id !== id) })} /> : <Small>Up to {GALLERY_MAX} at a time. Videos can be up to 60 seconds.</Small>}
      {!locked && draft.files.length < GALLERY_MAX ? <>
        <Button label="From your phone" kind="secondary" icon="images-outline" onPress={() => { void pick('library'); }} disabled={picking} />
        <Button label="Camera" kind="secondary" icon="camera-outline" onPress={() => { void pick('camera'); }} disabled={picking} />
      </> : null}
    </Card>
    {!locked ? <GalleryDuplicateNotice files={draft.files} report={duplicates.report} reviewed={duplicates.reviewed} onKeepAll={duplicates.keepAll} disabled={duplicates.checking || picking} unavailable={duplicates.status === 'unavailable'} /> : null}
    {!locked && duplicates.checking && draft.files.length > 0 ? <Small>Checking this selection for possible duplicates…</Small> : null}
    <SectionTitle title="Album" />
    {batch && !draft.albumChosen ? <Small>Choose one album for every file in this batch.</Small> : null}
    {albumError ? <><Notice tone="danger">{albumError}</Notice><Button kind="secondary" label="Try loading albums again" onPress={() => { setLoaded(null); setAlbumError(null); setLoadKey(n => n + 1); }} disabled={locked} /></> : loaded === null ? <Small>Loading albums…</Small> : <Card style={{ padding: 0 }}>
      {shown.map(album => <ListRow key={album.id} title={album.title} subtitle={formatAuDate(melbourneDate(album.startsAt))} checked={draft.albumChosen && draft.rideId === album.id} right={<Tick on={draft.albumChosen && draft.rideId === album.id} />} onPress={locked ? undefined : () => choose(album.id)} />)}
      <ListRow title={CLUB_LIFE} subtitle="Not from a ride" checked={draft.albumChosen && draft.rideId === null} right={<Tick on={draft.albumChosen && draft.rideId === null} />} onPress={locked ? undefined : () => choose(null)} last />
    </Card>}
    {batch?.text && !locked ? <Card><Body numberOfLines={6}>{batch.text}</Body><Button label="Use shared text as caption" kind="secondary" onPress={() => session.edit({ caption: batch.text })} /><Small>Captions can be up to {CAPTION_MAX} characters. Edit longer text below.</Small></Card> : null}
    <Card>
      <Field label="Caption (optional)" value={draft.caption} editable={!locked} onChangeText={caption => session.edit({ caption })} hint={`${draft.caption.trim().length}/${CAPTION_MAX} characters`} placeholder="Coming down off the Otways" />
      {locked ? <Small>{draft.websiteOk ? 'Website permission chosen, subject to the photo crew’s approval.' : 'For the club gallery. Website permission is off.'}</Small> : <>
        <Toggle label="OK for the website" description="The Social Media Officer or their crew check it before it goes on the club website. Captions only, never names." value={draft.websiteOk} onChange={websiteOk => session.edit({ websiteOk, consent: websiteOk ? draft.consent : false })} />
        {draft.websiteOk ? <Toggle label={GALLERY_CONSENT_LINE} value={draft.consent} onChange={consent => session.edit({ consent })} /> : null}
      </>}
    </Card>
    {pickError ? <Notice tone="danger">{pickError}</Notice> : null}
    {state.error ? <Notice tone="danger">{state.error}</Notice> : null}
    <Button label={state.phase === 'uncertain' ? 'Check this upload' : `Add ${draft.files.length || ''} to ${draft.albumChosen ? albumName : 'the gallery'}`} icon={state.phase === 'uncertain' ? 'refresh-outline' : 'cloud-upload-outline'} onPress={() => { void send(); }} busy={busy} disabled={busy || picking || (state.phase !== 'uncertain' && (!duplicates.canPublish() || !draft.files.length || !draft.albumChosen || loaded === null || !!albumError || (draft.websiteOk && !draft.consent)))} />
    {busy ? <Small>Uploading. Videos take a little longer. Nothing is added until every selected file is ready.</Small> : null}
    {busy || state.phase === 'uncertain' ? <Small>Keep the app open until this upload is confirmed.</Small> : null}
    {!locked ? <Button label={batch ? 'Discard this share' : 'Discard this batch'} kind="quiet" onPress={() => { if (session.discard()) { if (batch) inbox.finish(owner, batch.id); navigation.navigate('Tabs', { screen: 'Home' }); } }} /> : null}
  </Screen>;
}

function Tick({ on }: { on: boolean }) { return <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? colors.redBright : colors.boneMute} />; }
