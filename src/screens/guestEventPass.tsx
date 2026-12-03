import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { createGuestPassReadGate } from '../data/guestPassReadGate';
import type { GuestPassState } from '../domain/guestEventPass';
import { guestEventWhen, PUBLIC_CLUB_EMAIL } from '../domain/guestCharity';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { Body, Button, Card, Choices, ConfirmButton, Field, H2, Notice, Screen, Small } from '../ui/primitives';
import { GuestHostRecognition } from './guestHostRecognition';
import { GuestFirstEventChecklist } from './guestFirstEventChecklist';

export function GuestEventPassScreen({ route, navigation }: RootScreen<'GuestEventPass'>) {
  const { rideId } = route.params;
  const api = useGuestEventPass();
  const [state, setState] = useState<GuestPassState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [people, setPeople] = useState('1');
  // Keep only a disclosure choice across the pass's periodic revalidation; no checklist facts.
  const [checklistFor, setChecklistFor] = useState<string | null>(null);
  const [gate] = useState(createGuestPassReadGate);
  const writing = useRef(false);
  const refresh = useCallback(async () => {
    const version = gate.read();
    if (version === null) return;
    setState(null); setLoaded(false); setError('');
    try {
      const next = await api.state(rideId);
      if (gate.accept(version)) { setState(next); setLoaded(true); }
    } catch {
      if (gate.accept(version)) { setLoaded(true); setError('Couldn’t check your pass. Check your connection and retry before travelling.'); }
    }
  }, [api, rideId, gate]);
  useFocusEffect(useCallback(() => {
    void refresh();
    const timer = setInterval(() => { if (!writing.current) void refresh(); }, 30000);
    const foreground = AppState.addEventListener('change', value => { if (value === 'active' && !writing.current) void refresh(); });
    return () => { gate.invalidate(); clearInterval(timer); foreground.remove(); };
  }, [refresh, gate]));
  async function change(action: () => Promise<void>) {
    if (writing.current || !gate.beginMutation()) return;
    writing.current = true; setBusy(true); setError('');
    try { await action(); gate.finishMutation(); await refresh(); }
    catch (e) { gate.finishMutation(); setState(null); setLoaded(true); setError(e instanceof Error ? e.message : 'Couldn’t save that choice. Retry your pass.'); }
    finally { writing.current = false; setBusy(false); }
  }
  return <Screen onRefresh={busy ? undefined : refresh}>
    {!loaded ? <Body>Checking your booking and meet-ups…</Body> : null}
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {loaded && !state && !error ? <Notice title="No active pass on this device">A pass belongs to the device where you booked. It may have expired, been revoked or been forgotten. Existing bookings still stand; contact the club for help.</Notice> : null}
    {state ? <>
      <H2>{state.event?.title ?? 'Event unavailable'}</H2>
      {state.event ? <><Small>{guestEventWhen(state.event)}</Small><Body>{state.event.location}</Body></> : <Notice>The organiser has not published this event for guests. Meeting details are hidden. Contact the club before travelling.</Notice>}
      {state.eventStatus !== 'on' && state.eventStatus !== 'unavailable' ? <Notice tone="warn">This event is {state.eventStatus}. New meet-ups are closed.</Notice> : null}
      <Notice title={state.booking.status === 'removed' ? 'Booking removed' : state.booking.riding ? 'Booking confirmed' : 'Helper registered'}>
        {state.booking.status === 'removed' ? 'This booking is no longer on the list. Contact the organiser.' : `${state.booking.partySize} ${state.booking.partySize === 1 ? 'person' : 'people'} on this booking${state.booking.job ? ' · Helping with ' + state.booking.job : ''}.`}
      </Notice>
      <Small>This pass is for your booking and meeting plans. Payment, ride declarations and arrival are recorded separately.</Small>
      <GuestFirstEventChecklist key={state.reference} pass={state} now={new Date().toISOString()}
        expanded={checklistFor === state.reference} onToggle={() => setChecklistFor(value => value === state.reference ? null : state.reference)}
        onDeclaration={() => navigation.navigate('RideParticipation', { rideId })}
        onContact={() => { void openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.')); }} />
      {state.booking.riding && state.booking.status === 'reserved' && state.eventStatus === 'on' && state.event?.declarationAvailable ? <Button label="Check ride declaration" kind="secondary" onPress={() => navigation.navigate('RideParticipation', { rideId })} /> : null}
      <H2>Meet before the ride</H2>
      {state.meetup ? <Notice title={state.meetup.status === 'joined' ? 'You’re meeting the group' : 'Your meet-up is unavailable'}>
        {state.meetup.status === 'joined' ? `${state.meetup.displayName} · ${state.meetup.people} ${state.meetup.people === 1 ? 'person' : 'people'}. The host sees this name and party size.` : 'The plan has changed or has been withdrawn. Contact the organiser and choose another meeting if one is available.'}
      </Notice> : null}
      {state.meetup ? <Button label="Leave this meet-up" kind="secondary" disabled={busy} onPress={() => change(() => api.join(rideId, state.meetup!.id, false, '', 0))} /> : null}
      {!state.meetups.length ? <Small>No approved guest meet-ups are available now. Your event booking is unchanged.</Small> : <>
        <Field label="Name to show the host" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
        <Choices label="People meeting from this booking" value={people} options={Array.from({ length: state.booking.partySize }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onChange={value => { if (!busy) setPeople(value); }} />
        {state.meetups.map(meetup => <Card key={meetup.id}>
          <H2>{meetup.place}</H2><Body>Meet {meetup.hostName}</Body>
          <Small>{melbourneDateShown(meetup.departsAt)} · {melbourneTime(meetup.departsAt)} Melbourne time</Small>
          {meetup.contactText ? <Body>{meetup.contactText}</Body> : null}
          {meetup.recognition ? <GuestHostRecognition rideId={rideId} meetup={meetup} /> : null}
          <Button label={state.meetup?.id === meetup.id ? 'Update my party' : state.meetup ? 'Meet this group instead' : 'Meet this group'} busy={busy} disabled={busy}
            onPress={() => change(() => api.join(rideId, meetup.id, true, name, Number(people)))} />
        </Card>)}
      </>}
      <Small>Pass expires {melbourneDateShown(state.expiresAt)} at {melbourneTime(state.expiresAt)}. Booking reference: {state.reference}</Small>
    </> : null}
    <Button label="Refresh pass" icon="refresh" kind="secondary" disabled={busy} onPress={refresh} />
    <Button label="Email the club" icon="mail-outline" kind="quiet" onPress={() => openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.'))} />
    <ConfirmButton label="Forget pass on this device" confirmLabel="Forget this pass" disabled={busy}
      confirmNote="Your booking stays on the list. This device will lose access to the pass and its meet-up choices."
      onConfirm={() => change(() => api.forget(rideId))} />
  </Screen>;
}
