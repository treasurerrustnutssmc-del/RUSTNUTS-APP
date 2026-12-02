import AsyncStorage from '@react-native-async-storage/async-storage';
import { participationPending } from '../domain/rideParticipationPending';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { listParticipationEvents } from '../data/rideParticipationApi';
import type { ParticipationEvent } from '../domain/participationContract';
import { melbourneDateShown } from '../domain/rides';
import { websiteFormProblem } from '../domain/websiteSignups';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Field, H2, ListRow, Notice, Screen, Small, Toggle } from '../ui/primitives';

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

export function GuestCharityScreen({ route, navigation }: RootScreen<'GuestCharity'>) {
  const rideId = route.params?.rideId;
  const { events, error, retry } = useParticipationEvents(rideId);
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
  const previous = rideId ? <Button label="Check previous sign-in" kind="secondary"
    onPress={() => navigation.navigate('RideParticipation', { rideId })} /> : null;
  if (error) return <Screen><Notice tone="warn">{error}</Notice><Button label="Try again" onPress={retry} />{previous}{!rideId && recovery}</Screen>;
  if (events === null) return <Screen><Body>Finding the ride…</Body></Screen>;
  if (rideId) {
    const event = events.find(item => item.rideId === rideId);
    if (event) return <GuestRide key={event.rideId} event={event} onSign={() => navigation.navigate('RideParticipation', { rideId })} />;
    return <Screen><Notice title="Sign-in unavailable">This ride has no open sign-in for you. Check the invitation with the organiser.</Notice>{previous}</Screen>;
  }
  return <Screen>
    <H2>Choose your charity ride</H2>
    {recovery}
    <Body>You can book a place and sign in here without a club account.</Body>
    {events.length ? <Card>{events.map((event, index) => <ListRow key={event.rideId} last={index === events.length - 1}
      title={event.title} subtitle={[melbourneDateShown(event.startsAt), event.location].filter(Boolean).join(' · ')}
      onPress={() => navigation.push('GuestCharity', { rideId: event.rideId })} />)}</Card>
      : <Notice>No public charity ride has sign-in open at the moment.</Notice>}
  </Screen>;
}

function GuestRide({ event, onSign }: { event: ParticipationEvent; onSign: () => void }) {
  const { bookGuestPlace } = useClub();
  const [booking, setBooking] = useState(false);
  const [booked, setBooked] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [passenger, setPassenger] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  async function reserve() {
    if (sending.current) return;
    const input = { name, email, riding: true, pillion: passenger, guests: 0, guestNames: '', phone: '', job: null, notes: '' };
    const problem = websiteFormProblem(input, []);
    if (problem) { setError(problem); return; }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await bookGuestPlace(event.rideId, input);
      setName('');
      setEmail('');
      setBooked(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t confirm the booking. Check with the sign-in desk.');
    } finally { sending.current = false; setBusy(false); }
  }
  return <Screen>
    <H2>{event.title}</H2>
    <Small>{[melbourneDateShown(event.startsAt), event.location].filter(Boolean).join(' · ')}</Small>
    {booked ? <>
      <Notice title="Places booked">{passenger ? 'Your bike and passenger are on the booking list.' : 'Your place is on the booking list.'} Each person still needs their own sign-in.</Notice>
      <Button label="Continue to ride sign-in" onPress={onSign} />
    </> : booking ? <Card>
      <H2>Book a bike</H2>
      <Field label="Rider’s name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Booking email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" maxLength={200} />
      <Toggle label="Include one passenger" value={passenger} onChange={setPassenger} />
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <Button label="Book places" busy={busy} disabled={busy} onPress={reserve} />
      <Button label="Back" kind="secondary" disabled={busy} onPress={() => { setBooking(false); setError(''); }} />
    </Card> : <>
      <Body>Riders book the places on their bike. If a rider or organiser has already counted you, go straight to your own sign-in.</Body>
      <Button label="Already booked · sign in" onPress={onSign} />
      {event.guestsAllowed ? <Button label="Book a bike" kind="secondary" onPress={() => setBooking(true)} /> : null}
    </>}
  </Screen>;
}
