import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { prepareUpload } from '../data/chat/media';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { createRecognitionImageLoader } from '../data/guestRecognitionImageLoader';
import type { GuestMeetup } from '../domain/guestEventPass';
import { recognitionInputProblem, type GuestRecognition, type RecognitionLink, type RecognitionReview } from '../domain/guestHostRecognition';
import { newClientRef } from '../domain/shopCart';
import { colors, space } from '../theme';
import { Body, Button, ConfirmButton, Field, H2, Notice, Small, Toggle } from '../ui/primitives';

type DraftPhoto = { request: string; uri: string; bytes: Uint8Array };
const photoError = 'Photos are unavailable. Refresh to try again.';

function RecognitionImages({ recognition, name, read, onReady }: { recognition: GuestRecognition; name: string;
 read(kind: 'portrait' | 'bike'): Promise<RecognitionLink>; onReady?(ready: boolean): void }) {
 const [loader] = useState(createRecognitionImageLoader);
 const [links, setLinks] = useState<Awaited<ReturnType<typeof loader.load>>>(null);
 const [error, setError] = useState('');
 const [shown, setShown] = useState(false);
 const ready = useRef(onReady);
 useLayoutEffect(() => { ready.current = onReady; }, [onReady]);
 const loaded = useRef(new Set<string>());
 const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
 const active = useRef(false);
 const clear = useCallback(() => {
  loader.clear(); setLinks(null); loaded.current.clear(); ready.current?.(false);
  if (timer.current) clearTimeout(timer.current);
 }, [loader]);
 const refresh = useCallback(async () => {
  clear(); setError('');
  if (!active.current || !shown) return;
  loader.setVisible(true);
  try {
   const next = await loader.load(read);
   if (!next || !active.current) return;
   setLinks(next);
   timer.current = setTimeout(() => { clear(); setError('Photo access has expired. Refresh to check it again.'); }, Math.max(0, next.expiresAt - Date.now()));
  } catch { if (active.current) { clear(); setError(photoError); } }
 }, [clear, loader, read, shown]);
 useFocusEffect(useCallback(() => () => { setShown(false); }, []));
 useFocusEffect(useCallback(() => {
  active.current = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
  void refresh();
  const subscription = AppState.addEventListener('change', state => {
   active.current = state === 'active';
   if (active.current) void refresh(); else { clear(); setShown(false); }
  });
  return () => { active.current = false; clear(); subscription.remove(); };
 }, [refresh, clear]));
 function loadedPhoto(kind: string) {
  if (!active.current || !links || links.expiresAt <= Date.now()) return;
  loaded.current.add(kind); ready.current?.(loaded.current.size === 2);
 }
 return <View style={styles.section}>
  <Body>{recognition.description}</Body>
  {!shown ? <Button label="Show host and bike photos" kind="secondary" onPress={() => setShown(true)} /> : links ? <>
   <Small>{name}</Small>
   <Image source={{ uri: links.portrait }} accessibilityLabel={'Portrait chosen by ' + name} contentFit="contain" cachePolicy="none"
    recyclingKey={recognition.id + links.portrait} style={styles.portrait} onLoad={() => loadedPhoto('portrait')}
    onError={() => { clear(); setError(photoError); }} />
   <Small>Bike to look for</Small>
   <Image source={{ uri: links.bike }} accessibilityLabel={'Bike photo chosen by ' + name} contentFit="contain" cachePolicy="none"
    recyclingKey={recognition.id + links.bike} style={styles.bike} onLoad={() => loadedPhoto('bike')}
    onError={() => { clear(); setError(photoError); }} />
  </> : <Small>{error || 'Checking private photos…'}</Small>}
  {shown && error ? <Button label="Refresh photos" kind="secondary" onPress={refresh} /> : null}
 </View>;
}

export function GuestHostRecognition({ rideId, meetup }: { rideId: string; meetup: GuestMeetup }) {
 const api = useGuestEventPass(); const r = meetup.recognition;
 const read = useCallback((kind: 'portrait' | 'bike') => api.photo(rideId, meetup.id, r!.id, r![kind].id), [api, rideId, meetup.id, r]);
 if (!r) return null;
 return <View style={styles.section}><H2>Recognise your host</H2>
  <RecognitionImages recognition={r} name={meetup.hostName} read={read} />
  <Small>Look for {meetup.hostName} and follow the meeting guidance. This is the group host, not an assigned one-to-one buddy.</Small>
 </View>;
}

export function HostRecognitionEditor({ publication, disabled, onSaved }: { publication: string; disabled: boolean; onSaved(): Promise<void> }) {
 const api = useGuestEventPass();
 const [portrait, setPortrait] = useState<DraftPhoto | null>(null), [bike, setBike] = useState<DraftPhoto | null>(null);
 const [description, setDescription] = useState(''), [consent, setConsent] = useState(false);
 const [busy, setBusy] = useState(false), [error, setError] = useState('');
 const alive = useRef(true), working = useRef(false), proposal = useRef<{ key: string; id: string } | null>(null);
 useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
 async function choose(kind: 'portrait' | 'bike') {
  if (working.current || disabled) return;
  working.current = true; setBusy(true); setError('');
  try {
   const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1, exif: false });
   if (picked.canceled || !picked.assets[0]) return;
   const a = picked.assets[0];
   const { file } = await prepareUpload({ uri: a.uri, kind: 'photo', width: a.width, height: a.height, durationMs: null, fileSize: a.fileSize ?? null, mimeType: a.mimeType ?? null });
   if (alive.current) {
    const next = { request: newClientRef(), uri: a.uri, bytes: new Uint8Array(file.bytes) };
    if (kind === 'portrait') setPortrait(next); else setBike(next);
    setConsent(false);
   }
  } catch { if (alive.current) setError('Couldn’t prepare that photo. Choose another image and try again.'); }
  finally { working.current = false; if (alive.current) setBusy(false); }
 }
 async function submit() {
  if (working.current || disabled) return;
  const problem = recognitionInputProblem(portrait?.request ?? null, bike?.request ?? null, description, consent);
  if (problem) { setError(problem); return; }
  working.current = true; setBusy(true); setError('');
  const key = JSON.stringify([publication, portrait!.request, bike!.request, description.trim()]);
  if (proposal.current?.key !== key) proposal.current = { key, id: newClientRef() };
  const request = proposal.current.id;
  try {
   const p = await api.recognition.prepare(publication, portrait!.request, 'portrait', portrait!.bytes);
   if (!alive.current) return;
   const b = await api.recognition.prepare(publication, bike!.request, 'bike', bike!.bytes);
   if (!alive.current) return;
   await api.recognition.propose(publication, request, p.id, b.id, description, consent);
   if (alive.current) {
    setPortrait(null); setBike(null); setDescription(''); setConsent(false);
    await onSaved();
   }
  } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : 'Couldn’t send these photos. Keep your selection and retry.'); }
  finally { working.current = false; if (alive.current) setBusy(false); }
 }
 return <View style={styles.section}>
  <H2>Add photos so guests can find you</H2>
  <Small>Choose a portrait and the bike you will bring. Keep number plates, home addresses and other people out of view. These photos are for booked guests at this meet-up.</Small>
  {portrait ? <Image source={{ uri: portrait.uri }} accessibilityLabel="Your selected portrait" contentFit="contain" cachePolicy="none" style={styles.portrait} /> : null}
  <Button label={portrait ? 'Replace portrait' : 'Choose portrait'} kind="secondary" disabled={busy || disabled} onPress={() => choose('portrait')} />
  {portrait ? <Button label="Remove selected portrait" kind="quiet" disabled={busy || disabled} onPress={() => { setPortrait(null); setConsent(false); }} /> : null}
  {bike ? <Image source={{ uri: bike.uri }} accessibilityLabel="Your selected bike photo" contentFit="contain" cachePolicy="none" style={styles.bike} /> : null}
  <Button label={bike ? 'Replace bike photo' : 'Choose bike photo'} kind="secondary" disabled={busy || disabled} onPress={() => choose('bike')} />
  {bike ? <Button label="Remove selected bike photo" kind="quiet" disabled={busy || disabled} onPress={() => { setBike(null); setConsent(false); }} /> : null}
  <Field label="Bike description" value={description} maxLength={120} editable={!busy && !disabled} onChangeText={value => { setDescription(value); setConsent(false); }} />
  <Toggle label="Share these photos with booked guests" description="I choose to share these photos and this bike description with people booked for this event so they can recognise me at this meet-up."
   value={consent} onChange={value => { if (!busy && !disabled) setConsent(value); }} />
  <Small>Sending uploads a private copy for organiser approval. Replacing approved photos hides the old pair until the new pair is approved. Your meet-up and its guest list stay unchanged.</Small>
  {error ? <Notice tone="warn">{error}</Notice> : null}
  <Button label="Send photos for organiser approval" disabled={busy || disabled || !portrait || !bike || !consent} busy={busy} onPress={submit} />
 </View>;
}

export function RecognitionReviewCard({ row, name, organiser, disabled, act }: { row: RecognitionReview; name: string; organiser: boolean;
 disabled: boolean; act(work: () => Promise<void>): Promise<void> }) {
 const api = useGuestEventPass(); const [seen, setSeen] = useState(false);
 const read = useCallback((kind: 'portrait' | 'bike') => api.recognition.photo(row.publicationId, row.id, row[kind].id), [api, row]);
 if (row.status === 'unavailable') return <Small>These guest photos are unavailable.</Small>;
 return <View style={styles.section}>
  <H2>Photos for booked guests</H2><Small>{row.status === 'pending' ? 'Waiting for organiser approval' : 'Approved for booked guests'}</Small>
  <RecognitionImages recognition={row} name={name} read={read} onReady={setSeen} />
  {organiser && row.status === 'pending' ? <>
   <Small>Check both photos before approving. The images and bike description shown here are the exact version guests will see.</Small>
   <Button label="Approve these details and photos" disabled={disabled || !seen} onPress={() => act(() => api.recognition.approve(row.publicationId, row.id))} />
  </> : null}
  <ConfirmButton label="Remove guest photos" confirmLabel="Remove these guest photos" disabled={disabled}
   confirmNote="Guests lose access to new photo links. Copies already downloaded cannot be recalled. The meet-up and its guest list stay unchanged."
   onConfirm={() => act(() => api.recognition.withdraw(row.publicationId, row.id))} />
 </View>;
}
const styles = StyleSheet.create({
 section: { gap: space.sm, marginTop: space.md },
 portrait: { width: '100%', height: 216, backgroundColor: colors.ink },
 bike: { width: '100%', height: 190, backgroundColor: colors.ink },
});
