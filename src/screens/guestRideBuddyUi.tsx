import { Image } from 'expo-image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { createRecognitionImageLoader } from '../data/guestRecognitionImageLoader';
import type { GuestMeetupReview, GuestPassState } from '../domain/guestEventPass';
import type { GuestRecognition, RecognitionLink, RecognitionReview } from '../domain/guestHostRecognition';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import { guestRideBuddyDetails, readGuestRideBuddy, type GuestRideBuddyReview } from '../../supabase/functions/_shared/guestRideBuddy';
import { colors, space, type } from '../theme';
import { Body, Button, ConfirmButton, H2, Notice, Small, Toggle } from '../ui/primitives';

export type BuddyRequestIntent = { publication: string; selection: string; request: string; consent: true };
export type BuddyOfferIntent = Readonly<{ rideId: string; request: string; recognition: string | null; consent: true }>;
type Act = (work: () => Promise<void>) => Promise<void>;

/** Mounted only inside a current authorised parent. Personal sources never use the group photo operation. */
function BuddyImages({ recognition, name, context, read, label = 'Show buddy and bike photos' }: { recognition: GuestRecognition; name: string; context: string; label?: string;
  read(kind: 'portrait' | 'bike'): Promise<RecognitionLink> }) {
  const [loader] = useState(createRecognitionImageLoader);
  const [links, setLinks] = useState<Awaited<ReturnType<typeof loader.load>>>(null);
  const [shown, setShown] = useState(false), [error, setError] = useState('');
  const alive = useRef(true), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    loader.clear(); setLinks(null);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, [loader]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clear(); }; }, [clear]);
  async function show() {
    if (!alive.current) return;
    clear(); setShown(true); setError(''); loader.setVisible(true);
    try {
      const next = await loader.load(read);
      if (!next || !alive.current) return;
      setLinks(next);
      timer.current = setTimeout(() => { clear(); setError('Photo access has expired. Check the photos again.'); }, Math.max(0, next.expiresAt - Date.now()));
    } catch { if (alive.current) { clear(); setError('Photos are unavailable. Refresh the meeting details to try again.'); } }
  }
  return <View style={styles.section}>
    <Body>{recognition.description}</Body>
    {!shown ? <Button label={label} kind="secondary" onPress={show} /> : links ? <>
      <Image source={{ uri: links.portrait }} accessibilityLabel={'Portrait chosen by ' + name} contentFit="contain" cachePolicy="none"
        recyclingKey={context + ':portrait:' + links.portrait} style={styles.portrait} onError={() => { clear(); setError('Photos are unavailable. Refresh the meeting details to try again.'); }} />
      <Small>Bike to look for</Small>
      <Image source={{ uri: links.bike }} accessibilityLabel={'Bike photo chosen by ' + name} contentFit="contain" cachePolicy="none"
        recyclingKey={context + ':bike:' + links.bike} style={styles.bike} onError={() => { clear(); setError('Photos are unavailable. Refresh the meeting details to try again.'); }} />
    </> : <Small>{error || 'Checking private photos…'}</Small>}
    {shown && error ? <Button label="Check photos again" kind="secondary" onPress={show} /> : null}
  </View>;
}

export function GuestRideBuddySection({ pass, retry, request, act }: { pass: GuestPassState; retry: boolean;
  request(): Promise<void>; act: Act }) {
  const api = useGuestEventPass();
  const [consent, setConsent] = useState(false);
  const buddy = readGuestRideBuddy(pass.buddy, pass);
  const details = guestRideBuddyDetails(buddy, pass);
  if (!buddy && pass.meetup?.status === 'joined') return null;
  const canRequest = buddy && (!buddy.status || buddy.status === 'ended') && buddy.selection && buddy.publication;
  return <View style={styles.section} accessibilityLiveRegion="polite">
    <H2>{buddy?.status === 'confirmed' ? 'Your ride buddy' : 'Ride buddy'}</H2>
    {pass.meetup?.status !== 'joined' ? <Small>Join a meet-up to ask for a ride buddy.</Small> : null}
    {buddy?.status === 'requested' ? <Body>You’ve asked for a ride buddy. We’ll show their name here if it’s confirmed.</Body> : null}
    {buddy?.status === 'offered' ? <Body>Your request is waiting for organiser confirmation.</Body> : null}
    {buddy?.status === 'ended' ? <Body>This introduction has ended. You can contact the club using the email below.</Body> : null}
    {details && buddy?.status === 'confirmed' ? <>
      <Body style={type.name}>{details.hostName}</Body>
      <Body>{details.place}</Body>
      <Small>{melbourneDateShown(details.departsAt)} · {melbourneTime(details.departsAt)} Melbourne time</Small>
      <Small>A personal welcome at this meeting point. Your booking and ride declaration stay separate.</Small>
      {details.recognition ? <BuddyImages key={buddy.request + ':' + details.recognition.id} name={details.hostName} recognition={details.recognition}
        context={`buddy:${pass.reference}:${buddy.request}:${buddy.publication}:${details.recognition.id}`}
        read={kind => api.buddy.photo(pass.rideId, buddy.request, buddy.publication, details.recognition!.id, details.recognition![kind].id)} /> : null}
    </> : null}
    {canRequest ? <>
      <Body>Ask the host to welcome {pass.meetup!.displayName} at your selected meet-up.</Body>
      <Toggle label="I’m an adult asking for myself" value={consent} onChange={setConsent}
        description="The host and charity organisers may use my chosen meet-up name and party size for this introduction." />
      <Button label={retry ? 'Check or retry my request' : 'Ask for a ride buddy'} disabled={!consent} onPress={() => consent ? request() : Promise.resolve()} />
    </> : null}
    {buddy?.status === 'requested' || buddy?.status === 'offered' || buddy?.status === 'confirmed' ? <ConfirmButton
      label={buddy.status === 'confirmed' ? 'End this introduction' : 'Cancel my request'} confirmLabel={buddy.status === 'confirmed' ? 'End this introduction' : 'Cancel this request'}
      confirmNote="Your event booking and group meet-up stay unchanged. A new introduction needs a new request."
      onConfirm={() => act(() => api.buddy.cancel(pass.rideId, buddy.request))} /> : null}
  </View>;
}

export function MemberRideBuddyRequest({ rideId, row, publication, recognition, organiser, host, slotTaken, pendingOffer, offer, act }: {
  rideId: string; row: GuestRideBuddyReview; publication: GuestMeetupReview; recognition?: RecognitionReview;
  organiser: boolean; host: boolean; slotTaken: boolean; pendingOffer?: BuddyOfferIntent; offer(recognition: string | null): Promise<void>; act: Act;
}) {
  const api = useGuestEventPass();
  const [consent, setConsent] = useState(false), [includePhotos, setIncludePhotos] = useState(false);
  const offeredPhoto = row.recognition && recognition?.id === row.recognition ? recognition : undefined;
  const retryUnavailable = !!pendingOffer?.recognition && recognition?.id !== pendingOffer.recognition;
  return <View style={styles.request} accessibilityLiveRegion="polite">
    <H2>{row.status === 'confirmed' ? 'Confirmed introduction' : 'Ride buddy request'}</H2>
    <Body style={type.name}>{row.displayName}</Body><Small>{row.people} {row.people === 1 ? 'person' : 'people'} meeting the group</Small>
    {row.status === 'requested' ? <>
      <Body>This adult has asked the host for a personal welcome.</Body>
      {host ? <>
        <Small>The guest will see {publication.hostName}, {publication.place} and the departure above if an organiser confirms your offer.</Small>
        {pendingOffer ? <>
          <Body>The reply to your offer was not confirmed. Retrying keeps the same welcome and your adult consent.</Body>
          <Small>{pendingOffer.recognition ? 'Your saved offer includes the approved photos you chose.' : 'Your saved offer is a name-only welcome.'}</Small>
          {retryUnavailable ? <Notice tone="warn">The photos from your saved offer are unavailable. Refresh to check again, or close this request.</Notice> : null}
          <Button label="Check or retry my offer" accessibilityLabel={'Check or retry the offer for ' + row.displayName} disabled={slotTaken || retryUnavailable}
            onPress={() => !slotTaken && !retryUnavailable ? offer(pendingOffer.recognition) : Promise.resolve()} />
        </> : <>
        <Toggle label="I’m an adult offering this welcome" value={consent} onChange={setConsent}
          description="I agree to welcome this guest personally at this meeting point." />
        {recognition ? <Toggle label="Include my approved photos" value={includePhotos} onChange={setIncludePhotos}
          description={'Share this approved portrait, bike photo and description with this guest: ' + recognition.description} /> : <Small>Name-only welcome. You can offer without photos.</Small>}
        <Button label="Offer to meet this guest" accessibilityLabel={'Offer to meet ' + row.displayName} disabled={!consent || slotTaken}
          onPress={() => consent && !slotTaken ? offer(includePhotos ? recognition!.id : null) : Promise.resolve()} />
        </>}
        {slotTaken ? <Small>You already have an offered or confirmed introduction for this event. End it before offering another.</Small> : null}
      </> : <Small>The host must offer before you can confirm this introduction.</Small>}
    </> : <>
      <Body>{row.status === 'offered' ? 'Waiting for organiser confirmation.' : 'The guest can now see the confirmed welcome on their pass.'}</Body>
      {row.recognition ? offeredPhoto ? <Small>Includes the offered photos: {offeredPhoto.description}</Small> : <Notice tone="warn">The offered photos could not be checked. Refresh before confirming.</Notice> : <Small>Name-only welcome. No personal photos are included.</Small>}
      {offeredPhoto ? <BuddyImages key={row.request + ':' + offeredPhoto.id} label="Show the offered photos" name={publication.hostName}
        recognition={offeredPhoto} context={`buddy-offer:${row.request}:${row.publication}:${offeredPhoto.id}`}
        read={kind => api.recognition.photo(row.publication, offeredPhoto.id, offeredPhoto[kind].id)} /> : null}
      {organiser && row.status === 'offered' ? <Button label="Confirm this introduction" disabled={!!row.recognition && !offeredPhoto}
        accessibilityLabel={'Confirm the introduction for ' + row.displayName}
        onPress={() => !row.recognition || offeredPhoto ? act(() => api.buddy.confirm(rideId, row.request, row.recognition ?? null)) : Promise.resolve()} /> : null}
    </>}
    <ConfirmButton label={row.status === 'requested' ? host ? 'Decline this request' : 'Close this request' : row.status === 'offered' ? host ? 'Withdraw this offer' : 'Close this request' : 'End this introduction'}
      confirmLabel="End this introduction" confirmNote="The guest’s booking and group meet-up stay unchanged. A fresh introduction needs another request."
      accessibilityLabel={'End the introduction for ' + row.displayName} confirmAccessibilityLabel={'End the introduction for ' + row.displayName}
      onConfirm={() => act(() => api.buddy.end(rideId, row.request))} />
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  request: { gap: space.md, paddingTop: space.lg, borderTopWidth: 1, borderTopColor: colors.line },
  portrait: { width: '100%', height: 280, backgroundColor: colors.ink },
  bike: { width: '100%', height: 200, backgroundColor: colors.ink },
});
