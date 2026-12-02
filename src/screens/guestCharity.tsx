import AsyncStorage from '@react-native-async-storage/async-storage';
import { participationPending } from '../domain/rideParticipationPending';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { listParticipationEvents } from '../data/rideParticipationApi';
import type { ParticipationEvent } from '../domain/participationContract';
import { guestBookingProblem, guestEventWhen, PUBLIC_CLUB_EMAIL, type PublicGuestEvent } from '../domain/guestCharity';
import { formatAuDate } from '../domain/dates';
import { CLUB_LINK_GROUPS } from '../domain/clubLinks';
import type { RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { colors } from '../theme';
import { Body, Button, Card, Choices, Field, H2, ListRow, Notice, Screen, Small, Toggle } from '../ui/primitives';

export function useParticipationEvents(rideId?: string) {
  const { data, me } = useClub();
  const key = (me?.id ?? 'guest') + '/' + (rideId ?? '');
  const context = useRef({ data, me });
  useEffect(() => { context.current = { data, me }; }, [data, me]);
  const generation = useRef(0);
  const [result, setResult] = useState<{ key: string; events: ParticipationEvent[] | null; error: string } | null>(null);
  const refresh = useCallback(() => {
    const request = ++generation.current;
    listParticipationEvents(rideId, context.current).then(events => {
      if (generation.current === request) setResult({ key, events, error: '' });
    }).catch(() => {
      if (generation.current === request) setResult({ key, events: null, error: 'Couldn’t load ride sign-in. Check your connection and try again.' });
    });
  }, [rideId, key]);
  useFocusEffect(useCallback(() => {
    refresh();
    return () => { generation.current++; };
  }, [refresh]));
  return { events: result?.key === key ? result.events : null, error: result?.key === key ? result.error : '', retry: refresh };
}

function useGuestEvents(rideId?: string) {
  const club = useClub();
  const source = useRef(club.listGuestCharityEvents);
  useEffect(() => { source.current = club.listGuestCharityEvents; }, [club.listGuestCharityEvents]);
  const key = club.mode + '/' + (club.me?.id ?? 'guest') + '/' + (rideId ?? '');
  const generation = useRef(0);
  const [result, setResult] = useState<{ key: string; events: PublicGuestEvent[] | null; error: string } | null>(null);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    // Never leave stale booking actions enabled while rechecking publication and capacity.
    setResult(null);
    try {
      const events = await source.current(rideId);
      if (generation.current === request) setResult({ key, events, error: '' });
    } catch {
      if (generation.current === request) setResult({ key, events: null, error: 'Couldn’t check the charity events. Check your connection and try again.' });
    }
  }, [key, rideId]);
  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { generation.current++; };
  }, [refresh]));
  return { events: result?.key === key ? result.events : null, error: result?.key === key ? result.error : '', retry: refresh };
}

function GuestContact() {
  const [error, setError] = useState('');
  const website = CLUB_LINK_GROUPS.flatMap(group => group.links).find(link => link.id === 'website');
  return <>
    <Small>Questions about a booking or the day? Contact the club.</Small>
    <Button label="Email the club" kind="quiet" icon="mail-outline"
      onPress={() => openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.'))} />
    {website ? <Button label="Club website" kind="quiet" icon="globe-outline"
      onPress={() => openLink(website.url).catch(() => setError('Open ' + website.url + ' in your browser.'))} /> : null}
    {error ? <Notice>{error}</Notice> : null}
  </>;
}

const eventStatus = (event: PublicGuestEvent) => event.status === 'cancelled' ? 'Cancelled' : event.status === 'postponed' ? 'Postponed'
  : event.status === 'finished' ? 'Finished' : !event.bookingOpen ? 'Bookings closed' : event.placesLeft === 0 ? 'Bike places full' : 'Bookings open';
const noticeBody = { fontSize: 14, lineHeight: 20, color: colors.bone };

function DeviceEventPasses({ open }: { open: (rideId: string) => void }) {
  const api = useGuestEventPass();
  const [rows, setRows] = useState<{ id: string; title: string }[]>([]);
  const [error, setError] = useState('');
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current; setRows([]); setError('');
    try {
      const ids = await api.known();
      const results = await Promise.all(ids.map(async id => {
        try { const state = await api.state(id); return { id, title: state?.event?.title ?? 'Check event pass' }; }
        catch { return { id, title: 'Check event pass' }; }
      }));
      if (request === version.current) setRows(results);
    } catch { if (request === version.current) setError('Couldn’t read the passes remembered on this device. Try again.'); }
  }, [api]);
  useFocusEffect(useCallback(() => { void refresh(); return () => { version.current++; }; }, [refresh]));
  return <>
    {error ? <><Notice tone="warn">{error}</Notice><Button label="Retry remembered passes" kind="secondary" onPress={refresh} /></> : null}
    {rows.length ? <><H2>Your event passes</H2><Card>{rows.map((row, index) => <ListRow key={row.id} title={row.title}
      subtitle="Your booking and guest meet-ups" last={index === rows.length - 1} onPress={() => open(row.id)} />)}</Card></> : null}
  </>;
}

export function GuestCharityScreen({ route, navigation }: RootScreen<'GuestCharity'>) {
  const rideId = route.params?.rideId;
  const { events, error, retry } = useGuestEvents(rideId);
  const { isDemo } = useClub();
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  useFocusEffect(useCallback(() => {
    if (rideId) return;
    let active = true;
    participationPending(AsyncStorage, isDemo ? 'demo' : 'live').then(rows => {
      if (active) setPendingIds([...new Set(rows.map(r => r.rideId))]);
    }).catch(() => { if (active) setPendingIds([]); });
    return () => { active = false; };
  }, [rideId, isDemo]));
  const recovery = pendingIds.map((id, index) => <Button key={id}
    label={pendingIds.length === 1 ? 'Check a previous sign-in on this device' : 'Check previous sign-in ' + (index + 1)}
    kind="secondary" onPress={() => navigation.navigate('RideParticipation', { rideId: id })} />);
  const previous = rideId ? <><Button label="Your event pass" kind="secondary" onPress={() => navigation.navigate('GuestEventPass', { rideId })} />
    <Button label="Check previous sign-in" kind="secondary" onPress={() => navigation.navigate('RideParticipation', { rideId })} /></> : null;
  const browse = rideId ? <Button label="Browse charity events" kind="quiet" onPress={() => navigation.push('GuestCharity', {})} /> : null;
  if (error) return <Screen><H2>Charity events</H2><Notice tone="warn">{error}</Notice><Button label="Try again" onPress={retry} />{previous}{!rideId && <DeviceEventPasses open={id => navigation.navigate('GuestEventPass', { rideId: id })} />}{!rideId && recovery}{browse}<GuestContact /></Screen>;
  if (events === null) return <Screen><Body>Checking charity events…</Body>{previous}</Screen>;
  if (rideId) {
    const event = events.find(item => item.rideId === rideId);
    if (event) return <GuestRide key={event.rideId} event={event} refresh={retry}
      onSign={() => navigation.navigate('RideParticipation', { rideId })} onPass={() => navigation.navigate('GuestEventPass', { rideId })} browse={browse} />;
    return <Screen onRefresh={retry}><Notice title="Event unavailable">This event is not currently published for guests. Check your invitation or contact the club.</Notice>{previous}{browse}<GuestContact /></Screen>;
  }
  return <Screen onRefresh={retry}>
    <H2>Charity rides & events</H2>
    <Body>Come along for a good cause. Browse the day, book your bike or offer to help — no club account needed.</Body>
    <DeviceEventPasses open={id => navigation.navigate('GuestEventPass', { rideId: id })} />
    {recovery}
    {events.length ? <Card>{events.map((event, index) => <ListRow key={event.rideId} lines="all" last={index === events.length - 1}
      title={event.title} subtitle={[event.cause, guestEventWhen(event), event.location, eventStatus(event)].filter(Boolean).join('\n')}
      onPress={() => navigation.push('GuestCharity', { rideId: event.rideId })} />)}</Card>
      : <Notice title="No upcoming public events">There are no charity events published for guests at the moment. Check back soon or contact the club.</Notice>}
    <Button label="Refresh events" kind="quiet" icon="refresh" onPress={retry} />
    <GuestContact />
  </Screen>;
}

function GuestRide({ event, onSign, onPass, refresh, browse }: { event: PublicGuestEvent; onSign: () => void; onPass: () => void; refresh: () => Promise<void>; browse: React.ReactNode }) {
  const pass = useGuestEventPass();
  const [remember, setRemember] = useState(false);
  const [storageWarning, setStorageWarning] = useState('');
  const [booking, setBooking] = useState(false);
  const [booked, setBooked] = useState<{ riding: boolean; pillion: boolean; job: string | null } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [passenger, setPassenger] = useState(false);
  const [riding, setRiding] = useState(true);
  const [job, setJob] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  async function reserve() {
    if (sending.current) return;
    const input = { name, email, riding, pillion: riding && passenger, guests: 0, guestNames: '', phone: '', job, notes: '' };
    const problem = guestBookingProblem(event, input);
    if (problem) { setError(problem); return; }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await pass.reserve(event.rideId, input, remember);
      setStorageWarning(result.storageWarning);
      setName('');
      setEmail('');
      setBooked({ riding: input.riding, pillion: input.pillion, job: input.job });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t confirm the booking. Check with the sign-in desk.');
    } finally { sending.current = false; setBusy(false); }
  }
  return <Screen onRefresh={busy ? undefined : refresh} scrollToTopKey={booked ? 'booked' : booking ? 'booking' : 'details'}>
    <H2>{event.title}</H2>
    <Body strong>{event.cause}</Body>
    <Small>{guestEventWhen(event)}</Small>
    <Body>{event.location || 'The meeting place has not been published yet. Check with the club before travelling.'}</Body>
    {event.about ? <Body>{event.about}</Body> : null}
    {!booked ? <Small>{eventStatus(event)}{event.placesLeft === null ? '' : ` · ${event.placesLeft} places on bikes available`}</Small> : null}
    {event.closesOn && event.bookingOpen ? <Small>Book by {formatAuDate(event.closesOn)} or {event.allDay ? 'the end of the first event day' : 'the ride start'}, whichever is earlier.</Small> : null}
    {event.status !== 'on' ? <Notice tone="warn"><Body style={noticeBody}>{event.status === 'cancelled' ? 'This event has been cancelled.' : event.status === 'postponed' ? 'This event has been postponed. Contact the club for the current plan.' : 'This event has finished.'} New bookings and declarations are closed.</Body></Notice> : null}
    {booked ? <>
      <Notice title={booked.riding ? 'Places booked' : 'Helper registered'}><Body style={noticeBody}>{booked.riding
        ? (booked.pillion ? 'You and your passenger are on the booking list.' : 'Your place is on the booking list.')
        : `You’re on the helper list for ${booked.job}.`} This records your booking only; it does not record a payment, a declaration or arrival.</Body></Notice>
      {booked.riding ? <Body>Each rider and passenger needs their own ride declaration. An adult completes the existing guardian form for a child.</Body> : <Body>Check in with the organiser for your helper job on the day. If you also plan to ride, contact the club about a bike place.</Body>}
      {booked.riding && event.declarationAvailable ? <Button label="Continue to ride declaration" onPress={onSign} /> : null}
      {storageWarning ? <Notice tone="warn">{storageWarning}</Notice> : null}
      <Button label="Open your event pass" kind="secondary" onPress={onPass} />
    </> : booking && event.bookingOpen ? <Card>
      <H2>{riding ? 'Book a bike' : 'Offer to help'}</H2>
      <Field label={riding ? 'Rider’s name' : 'Your name'} value={name} onChangeText={setName} maxLength={80} editable={!busy} />
      <Field label="Booking email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" maxLength={200} editable={!busy} />
      {riding ? <Toggle label="Include one passenger" value={passenger} onChange={v => { if (!busy) setPassenger(v); }} /> : null}
      {event.jobs.length ? <Choices label={riding ? 'Also help on the day (optional)' : 'Choose a helper job'}
        options={[...(riding ? [{ value: '', label: 'Just riding' }] : []), ...event.jobs.map(j => ({ value: j, label: j }))]}
        value={job ?? (riding ? '' : null)} onChange={v => { if (!busy) setJob(v || null); }} /> : null}
      <Small>Your name and email go to the people running this event. To change a booking, email the club; another submission will not replace it.</Small>
      {pass.canRemember ? <><Toggle label="Remember this ride on this device" value={remember} onChange={value => { if (!busy) setRemember(value); }} />
        <Small>Use this only on your own device. Anyone who can open this app on the device can see this pass.</Small></>
        : <Small>Your pass stays in this session. Keep it open to return to your booking and guest meet-ups.</Small>}
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <Button label={riding ? 'Book places' : 'Register to help'} busy={busy} disabled={busy} onPress={reserve} />
      <Button label="Back to event" kind="secondary" disabled={busy} onPress={() => { setBooking(false); setError(''); }} />
    </Card> : <>
      {event.status === 'on' ? <Body>Riders book themselves and an optional passenger. If a rider or organiser has already counted you, complete your own declaration without booking again.</Body> : null}
      {event.bookingOpen && event.placesLeft !== 0 ? <Button label="Book a bike" onPress={() => { setRiding(true); setJob(null); setBooking(true); }} /> : null}
      {event.bookingOpen && event.jobs.length > 0 ? <Button label="Offer to help" kind="secondary" onPress={() => { setRiding(false); setPassenger(false); setJob(null); setBooking(true); }} /> : null}
      {event.status === 'on' && !event.bookingOpen ? <Notice>New bookings have closed. If you already have a place, check your declaration below.</Notice> : null}
      {event.status === 'on' && event.placesLeft === 0 && event.bookingOpen ? <Notice><Body style={noticeBody}>All places on bikes are taken.{event.jobs.length ? ' You can still offer to help on the day.' : ' Contact the club about availability.'}</Body></Notice> : null}
      {event.declarationAvailable ? <Button label="Already booked · ride declaration" kind="secondary" onPress={onSign} /> : null}
    </>}
    {event.status === 'on' && !event.declarationAvailable ? <Notice title="Ride declaration not open"><Body style={noticeBody}>You can browse the event{event.bookingOpen ? ' and make a booking' : ''} independently. Check back for the declaration or ask the organiser at the ride desk.</Body></Notice> : null}
    <Button label="Check previous sign-in" kind="quiet" disabled={busy} onPress={onSign} />
    {!booked ? <Button label="Your event pass" kind="secondary" disabled={busy} onPress={onPass} /> : null}
    <GuestContact />
    {busy ? null : browse}
  </Screen>;
}
