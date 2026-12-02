import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { listRideIns } from '../data/rideInTogether';
import { isApprovedMember } from '../domain/access';
import { runsCharity } from '../domain/charity';
import type { GuestMeetupReview } from '../domain/guestEventPass';
import type { RideInOffer } from '../domain/rideInTogether';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import { newClientRef } from '../domain/shopCart';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, ConfirmButton, Field, H2, Notice, Screen, Small } from '../ui/primitives';
import type { RecognitionReview } from '../domain/guestHostRecognition';
import { HostRecognitionEditor, RecognitionReviewCard } from './guestHostRecognition';
import { loadGuestMeetupReviewParts } from '../data/guestMeetupReviewLoad';

export function GuestMeetupReviewScreen({ route }: RootScreen<'GuestMeetupReview'>) {
  const club = useClub();
  const ride = club.data.rides.find(r => r.id === route.params.rideId);
  const organiser = !!ride && runsCharity(club.me, ride, club.data);
  return <MeetupReview key={`${club.isDemo}:${club.me?.id}:${club.me?.approval}:${club.me?.status}:${organiser}:${route.params.rideId}`} rideId={route.params.rideId} />;
}
function MeetupReview({ rideId }: { rideId: string }) {
  const club = useClub(); const api = useGuestEventPass();
  const ride = club.data.rides.find(r => r.id === rideId);
  const [rows, setRows] = useState<GuestMeetupReview[] | null>(null);
  const [recognitions, setRecognitions] = useState<RecognitionReview[]>([]);
  const [photosFailed, setPhotosFailed] = useState(false);
  const [offers, setOffers] = useState<RideInOffer[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hostName, setHostName] = useState('');
  const [contact, setContact] = useState('');
  const [reference, setReference] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [attendees, setAttendees] = useState<Record<string, { displayName: string; people: number }[]>>({});
  const request = useRef(0); const writing = useRef(false);
  const attendeeReads = useRef(new Map<string, number>());
  const proposal = useRef<{ key: string; id: string } | null>(null);
  const latest = useRef(club);
  useLayoutEffect(() => { latest.current = club; }, [club]);
  const refresh = useCallback(async () => {
    if (writing.current) return;
    const version = ++request.current; const current = latest.current;
    setRows(null); setRecognitions([]); setPhotosFailed(false); setOffers([]); setAttendees({}); setError(''); setNow(Date.now());
    const selected = current.data.rides.find(r => r.id === rideId);
    if (!selected || !isApprovedMember(current.me)) return;
    try {
      const result = await loadGuestMeetupReviewParts(() => api.review(rideId), () => listRideIns(current.isDemo, { data: current.data, me: current.me, ride: selected }), () => api.recognition.review(rideId));
      if (version === request.current) { setRows(result.reviews); setOffers(result.meetings); setRecognitions(result.pictures); setPhotosFailed(result.photosFailed); }
    } catch (e) { if (version === request.current) setError(e instanceof Error ? e.message : 'Couldn’t load guest meet-ups. Try again.'); }
  }, [api, rideId, setAttendees, setError]);
  useFocusEffect(useCallback(() => { void refresh(); return () => { request.current++; }; }, [refresh]));
  async function act(work: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true; request.current++; setBusy(true); setError(''); setNotice(''); setAttendees({});
    try { await work(); writing.current = false; await refresh(); }
    catch (e) { request.current++; setRows(null); setAttendees({}); setError(e instanceof Error ? e.message : 'Couldn’t save the change. Refresh and try again.'); }
    finally { writing.current = false; setBusy(false); }
  }
  if (!ride || !isApprovedMember(club.me)) return <Screen><Notice>Guest meet-up review is unavailable.</Notice></Screen>;
  const organiser = runsCharity(club.me, ride, club.data);
  const ownOffer = offers.find(o => o.hostId === club.me!.id && !o.cancelledAt && Date.parse(o.departsAt) > now);
  return <Screen onRefresh={busy ? undefined : refresh}>
    <H2>Welcome event guests</H2><Body strong>{ride.title}</Body>
    <Small>Your member meet-up stays private until you offer the details below and a charity organiser approves them. Guests see only the approved host name, place, departure and contact guidance.</Small>
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {photosFailed ? <Notice tone="warn">Guest photos could not be checked. You can still manage meet-up details and guest parties. Refresh to retry photos.</Notice> : null}
    {notice ? <Notice>{notice}</Notice> : null}
    {rows === null && !error ? <Body>Checking meet-ups…</Body> : null}
    {ownOffer && rows !== null ? <Card>
      <H2>Offer your meet-up to guests</H2>
      <Body>{ownOffer.place}</Body><Small>{melbourneDateShown(ownOffer.departsAt)} · {melbourneTime(ownOffer.departsAt)} Melbourne time</Small>
      <Field label="Host name guests may see" value={hostName} onChangeText={setHostName} maxLength={80} editable={!busy} />
      <Field label="Contact or meeting guidance (optional)" value={contact} onChangeText={setContact} maxLength={200} multiline editable={!busy} />
      <Small>Use a public meeting place. Enter only contact details you choose to share with booked guests. A new version replaces the previous guest offer and needs another approval.</Small>
      <Button label="Send for organiser approval" disabled={busy} busy={busy} onPress={() => act(async () => {
        const details = JSON.stringify([ownOffer.id, ownOffer.place, ownOffer.departsAt, hostName.trim(), contact.trim()]);
        if (proposal.current?.key !== details) proposal.current = { key: details, id: newClientRef() };
        await api.propose(rideId, ownOffer, proposal.current.id, hostName, contact);
      })} />
    </Card> : rows !== null && !organiser ? <Notice>Offer a meet-up in Ride in together first, then return here to welcome event guests.</Notice> : null}
    {rows?.length === 0 ? <Notice>No guest meet-ups have been offered for review yet.</Notice> : null}
    {rows?.filter(row => organiser || row.hostId === club.me!.id).map(row => <Card key={row.id}>
      <H2>{row.place}</H2><Body>{row.hostName}</Body><Small>{melbourneDateShown(row.departsAt)} · {melbourneTime(row.departsAt)} Melbourne time</Small>
      {row.contactText ? <Body>{row.contactText}</Body> : null}
      <Small>{row.status === 'pending' ? 'Waiting for organiser approval' : row.status === 'approved' ? 'Approved for booked guests' : 'Unavailable to guests'}</Small>
      {recognitions.filter(r => r.publicationId === row.id).map(r => <RecognitionReviewCard key={r.id} row={r} name={row.hostName} organiser={organiser} disabled={busy} act={act} />)}
      {organiser && row.status === 'pending' ? <Button label="Approve these exact details" disabled={busy} onPress={() => act(() => api.approve(rideId, row.id))} /> : null}
      {row.status !== 'unavailable' ? <ConfirmButton label="Withdraw guest meet-up" confirmLabel="Withdraw this meet-up" disabled={busy}
        confirmNote="Guests will lose these meeting details. Their event bookings stay unchanged." onConfirm={() => act(() => api.withdraw(rideId, row.id))} /> : null}
      <Button label="Show guest parties" kind="secondary" disabled={busy} onPress={async () => {
        const version = request.current;
        const read = (attendeeReads.current.get(row.id) ?? 0) + 1;
        attendeeReads.current.set(row.id, read);
        const isCurrent = () => version === request.current && attendeeReads.current.get(row.id) === read;
        setAttendees(old => { const next = { ...old }; delete next[row.id]; return next; });
        try { const result = await api.attendees(rideId, row.id); if (isCurrent()) setAttendees(old => ({ ...old, [row.id]: result })); }
        catch (e) { if (isCurrent()) {
          setAttendees(old => { const next = { ...old }; delete next[row.id]; return next; });
          setError(e instanceof Error ? e.message : 'Couldn’t load guest parties.');
        } }
      }} />
      {attendees[row.id] ? attendees[row.id].length ? attendees[row.id].map((party, index) => <Body key={index}>{party.displayName} · {party.people} {party.people === 1 ? 'person' : 'people'}</Body>) : <Small>No guest parties are joining this meet-up.</Small> : null}
      {row.hostId === club.me!.id && row.status !== 'unavailable' ? <HostRecognitionEditor publication={row.id} disabled={busy} onSaved={refresh} /> : null}
    </Card>)}
    <Button label="Refresh guest meet-ups" kind="secondary" disabled={busy} onPress={refresh} />
    {organiser ? <Card><H2>Revoke a lost guest pass</H2><Small>Ask for the booking reference shown on the guest’s pass. Revoking it removes access and meet-up attendance; the event booking stays on the list.</Small>
      <Field label="Booking reference" value={reference} onChangeText={setReference} autoCapitalize="none" maxLength={36} editable={!busy} />
      <ConfirmButton label="Revoke event pass" confirmLabel="Revoke this pass" disabled={busy || !/^[0-9a-f-]{36}$/i.test(reference.trim())}
        onConfirm={() => act(async () => { await api.revoke(rideId, reference.trim()); setNotice('Any matching event pass has been revoked.'); setReference(''); })} />
    </Card> : null}
  </Screen>;
}
