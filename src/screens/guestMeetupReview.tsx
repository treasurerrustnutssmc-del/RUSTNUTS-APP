import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { readGuestRideBuddyReview, type GuestRideBuddyReview } from '../../supabase/functions/_shared/guestRideBuddy';
import { MemberRideBuddyRequest, type BuddyOfferIntent } from './guestRideBuddyUi';
import { useGuestRideBuddyVisibility } from './guestRideBuddyVisibility';

const publicationScope = (row: GuestMeetupReview) => JSON.stringify([row.id, row.offerId, row.hostId, row.hostName, row.place, row.departsAt, row.contactText, row.status]);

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
  const [editorParents, setEditorParents] = useState<GuestMeetupReview[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [recognitions, setRecognitions] = useState<RecognitionReview[]>([]);
  const [photosFailed, setPhotosFailed] = useState(false);
  const [buddies, setBuddies] = useState<GuestRideBuddyReview[]>([]);
  const [buddiesFailed, setBuddiesFailed] = useState(false);
  const [pendingOffers, setPendingOffers] = useState<Record<string, { scope: string; intent: BuddyOfferIntent }>>({});
  const [offers, setOffers] = useState<RideInOffer[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hostName, setHostName] = useState('');
  const [contact, setContact] = useState('');
  const [reference, setReference] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [viewVersion, setViewVersion] = useState(0);
  const [attendees, setAttendees] = useState<Record<string, { displayName: string; people: number }[]>>({});
  const writing = useRef(false);
  const attendeeReads = useRef(new Map<string, number>());
  const proposal = useRef<{ key: string; id: string } | null>(null);
  const latest = useRef(club);
  useLayoutEffect(() => { latest.current = club; }, [club]);
  const clear = useCallback((reason: 'refresh' | 'invalidate') => {
    setRows(null); setRecognitions([]); setPhotosFailed(false); setBuddies([]); setBuddiesFailed(false);
    setOffers([]); setAttendees({}); setError(''); setNotice(''); setNow(Date.now()); setViewVersion(version => version + 1);
    if (reason === 'invalidate') { setEditorParents([]); setEditorVersion(version => version + 1); }
  }, [setNotice]);
  const session = useGuestRideBuddyVisibility(clear);
  const refresh = useCallback(async () => {
    if (writing.current || !session.current()) return;
    session.revalidate();
    const accepts = session.capture(), current = latest.current;
    const selected = current.data.rides.find(r => r.id === rideId);
    if (!selected || !isApprovedMember(current.me)) return;
    try {
      const buddyRead = Promise.resolve().then(() => api.buddy.review(rideId)).then(result => ({ rows: result, failed: false }), () => ({ rows: [], failed: true }));
      const result = await loadGuestMeetupReviewParts(() => api.review(rideId), () => listRideIns(current.isDemo, { data: current.data, me: current.me, ride: selected }), () => api.recognition.review(rideId));
      if (!accepts()) return;
      setRows(result.reviews); setOffers(result.meetings); setRecognitions(result.pictures); setPhotosFailed(result.photosFailed); setNow(Date.now());
      setEditorParents(result.reviews.filter(row => row.hostId === current.me!.id && row.status !== 'unavailable' && Date.parse(row.departsAt) > Date.now()));
      setPendingOffers(previous => Object.fromEntries(Object.entries(previous).filter(([, pending]) => result.reviews.some(row =>
        row.hostId === current.me!.id && row.status === 'approved' && Date.parse(row.departsAt) > Date.now() && publicationScope(row) === pending.scope))));
      // Optional review failure or delay must not hold up ordinary meet-up management.
      void buddyRead.then(optional => {
        if (!accepts()) return;
        const valid = Array.isArray(optional.rows);
        const parsed = valid ? optional.rows.flatMap(row => { const value = readGuestRideBuddyReview(row); return value ? [value] : []; }) : [];
        setBuddies(parsed);
        if (valid && !optional.failed && parsed.length === optional.rows.length) setPendingOffers(previous => Object.fromEntries(Object.entries(previous).filter(([request]) => parsed.some(row => row.request === request && row.status === 'requested'))));
        setBuddiesFailed(optional.failed || !valid); setNow(Date.now());
      });
    } catch (e) { if (accepts()) { setEditorParents([]); setError(e instanceof Error ? e.message : 'Couldn’t load guest meet-ups. Try again.'); } }
  }, [api, rideId, session]);
  useLayoutEffect(() => { session.setRefresh(refresh); }, [refresh, session]);
  useEffect(() => {
    const departures = (rows ?? editorParents).map(row => Date.parse(row.departsAt)).filter(time => time > Date.now());
    if (!departures.length) return;
    const timer = setTimeout(() => { session.clear(); void refresh(); }, Math.min(2_147_483_647, Math.max(0, Math.min(...departures) - Date.now())));
    return () => clearTimeout(timer);
  }, [rows, editorParents, session, refresh]);
  const viewCurrent = session.capture();
  async function act(work: () => Promise<void>) {
    if (writing.current || !viewCurrent()) return;
    writing.current = true; session.clear(); setBusy(true);
    const current = session.capture();
    let refreshNeeded = false;
    try { await work(); writing.current = false; if (current()) await refresh(); else refreshNeeded = true; }
    catch (e) { if (current()) setError(e instanceof Error ? e.message : 'Couldn’t save the change. Refresh and try again.'); else refreshNeeded = true; }
    finally { writing.current = false; setBusy(false); if (refreshNeeded && session.current()) void refresh(); }
  }
  if (!ride || !isApprovedMember(club.me)) return <Screen><Notice>Guest meet-up review is unavailable.</Notice></Screen>;
  const organiser = runsCharity(club.me, ride, club.data);
  const ownOffer = offers.find(o => o.hostId === club.me!.id && !o.cancelledAt && Date.parse(o.departsAt) > now);
  return <Screen onRefresh={busy ? undefined : refresh}>
    <H2>Welcome event guests</H2><Body strong>{ride.title}</Body>
    <Small>Your member meet-up stays private until you offer the details below and a charity organiser approves them. Guests see only the approved host name, place, departure and contact guidance.</Small>
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {photosFailed ? <Notice tone="warn">Guest photos could not be checked. You can still manage meet-up details and guest parties. Refresh to retry photos.</Notice> : null}
    {buddiesFailed ? <Notice tone="warn">Ride buddy requests could not be checked. Meet-up details and group RSVPs are still available. Refresh to retry.</Notice> : null}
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
    {(rows ?? editorParents).filter(row => organiser || row.hostId === club.me!.id).map(row => <Card key={editorVersion + ':' + publicationScope(row)}>
      <React.Fragment key={viewVersion}>{rows ? <>
      <H2>{row.place}</H2><Body>{row.hostName}</Body><Small>{melbourneDateShown(row.departsAt)} · {melbourneTime(row.departsAt)} Melbourne time</Small>
      {row.contactText ? <Body>{row.contactText}</Body> : null}
      <Small>{row.status === 'pending' ? 'Waiting for organiser approval' : row.status === 'approved' ? 'Approved for booked guests' : 'Unavailable to guests'}</Small>
      {recognitions.filter(r => r.publicationId === row.id).map(r => <RecognitionReviewCard key={r.id} row={r} name={row.hostName} organiser={organiser} disabled={busy} act={act} />)}
      {organiser && row.status === 'pending' ? <Button label="Approve these exact details" disabled={busy} onPress={() => act(() => api.approve(rideId, row.id))} /> : null}
      {row.status !== 'unavailable' ? <ConfirmButton label="Withdraw guest meet-up" confirmLabel="Withdraw this meet-up" disabled={busy}
        confirmNote="Guests will lose these meeting details. Their event bookings stay unchanged." onConfirm={() => act(() => api.withdraw(rideId, row.id))} /> : null}
      <Button label="Show guest parties" kind="secondary" disabled={busy} onPress={async () => {
        if (!viewCurrent()) return;
        const visible = session.capture();
        const read = (attendeeReads.current.get(row.id) ?? 0) + 1;
        attendeeReads.current.set(row.id, read);
        const isCurrent = () => visible() && attendeeReads.current.get(row.id) === read;
        setAttendees(old => { const next = { ...old }; delete next[row.id]; return next; });
        try { const result = await api.attendees(rideId, row.id); if (isCurrent()) setAttendees(old => ({ ...old, [row.id]: result })); }
        catch (e) { if (isCurrent()) {
          setAttendees(old => { const next = { ...old }; delete next[row.id]; return next; });
          setError(e instanceof Error ? e.message : 'Couldn’t load guest parties.');
        } }
      }} />
      {attendees[row.id] ? attendees[row.id].length ? attendees[row.id].map((party, index) => <Body key={index}>{party.displayName} · {party.people} {party.people === 1 ? 'person' : 'people'}</Body>) : <Small>No guest parties are joining this meet-up.</Small> : null}
      {row.status === 'approved' && Date.parse(row.departsAt) > now ? buddies.filter(buddy => buddy.publication === row.id).map(buddy => <MemberRideBuddyRequest
        key={`${buddy.request}:${buddy.status}:${buddy.recognition ?? ''}`} rideId={rideId} row={buddy} publication={row}
        organiser={organiser} host={row.hostId === club.me!.id} act={act}
        pendingOffer={pendingOffers[buddy.request]?.scope === publicationScope(row) ? pendingOffers[buddy.request].intent : undefined}
        offer={recognition => act(async () => {
          const scope = publicationScope(row), previous = pendingOffers[buddy.request];
          const intent: BuddyOfferIntent = previous?.scope === scope ? previous.intent : { rideId, request: buddy.request, recognition, consent: true };
          setPendingOffers(saved => ({ ...saved, [buddy.request]: { scope, intent } }));
          await api.buddy.offer(intent.rideId, intent.request, intent.recognition, intent.consent);
          setPendingOffers(saved => { if (saved[buddy.request]?.intent !== intent) return saved; const next = { ...saved }; delete next[buddy.request]; return next; });
        })}
        recognition={recognitions.find(photo => photo.publicationId === row.id && photo.status === 'approved' && (!buddy.recognition || photo.id === buddy.recognition))}
        slotTaken={buddies.some(other => other.request !== buddy.request && other.status !== 'requested' && rows.some(parent => parent.id === other.publication && parent.hostId === row.hostId && parent.status === 'approved' && Date.parse(parent.departsAt) > now))} />) : null}
      </> : null}</React.Fragment>
      {editorParents.some(parent => publicationScope(parent) === publicationScope(row)) ? <HostRecognitionEditor key="editor" publication={row.id} disabled={busy} onSaved={refresh} /> : null}
    </Card>)}
    <Button label="Refresh guest meet-ups" kind="secondary" disabled={busy} onPress={refresh} />
    {organiser ? <Card><H2>Revoke a lost guest pass</H2>
      <Small>Ask for the reference shown on the guest’s pass. Revoking closes a pending waiting-list request and removes pass access and meet-up attendance. An existing helper job or a booking already confirmed from the waiting list stays booked.</Small>
      <Field label="Pass reference" value={reference} onChangeText={setReference} autoCapitalize="none" maxLength={36} editable={!busy} />
      <ConfirmButton label="Revoke event pass" confirmLabel="Revoke this pass" disabled={busy || !/^[0-9a-f-]{36}$/i.test(reference.trim())}
        onConfirm={() => act(async () => { await api.revoke(rideId, reference.trim()); setNotice('Any matching event pass has been revoked.'); setReference(''); })} />
    </Card> : null}
  </Screen>;
}
