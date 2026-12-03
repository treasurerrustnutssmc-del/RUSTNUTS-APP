import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import type { GuestPassState } from '../domain/guestEventPass';
import { guestEventWhen, PUBLIC_CLUB_EMAIL } from '../domain/guestCharity';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { Body, Button, Card, Choices, ConfirmButton, Field, H2, Notice, Screen, Small } from '../ui/primitives';
import { GuestHostRecognition } from './guestHostRecognition';
import { GuestFirstEventChecklist } from './guestFirstEventChecklist';
import { readGuestRideBuddy } from '../../supabase/functions/_shared/guestRideBuddy';
import { newClientRef } from '../domain/shopCart';
import { GuestRideBuddySection, type BuddyRequestIntent } from './guestRideBuddyUi';
import { useGuestRideBuddyVisibility } from './guestRideBuddyVisibility';

export function GuestEventPassScreen({ route, navigation }: RootScreen<'GuestEventPass'>) {
  const club = useClub();
  return <GuestPass key={`${club.isDemo}:${club.me?.id}:${club.me?.approval}:${club.me?.status}:${route.params.rideId}`} route={route} navigation={navigation} />;
}
function GuestPass({ route, navigation }: RootScreen<'GuestEventPass'>) {
  const { rideId } = route.params;
  const api = useGuestEventPass();
  const [state, setState] = useState<GuestPassState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [people, setPeople] = useState('1');
  const [retry, setRetry] = useState(false);
  const [viewVersion, setViewVersion] = useState(0);
  // Keep only a disclosure choice across the pass's periodic revalidation; no checklist facts.
  const [checklistFor, setChecklistFor] = useState<string | null>(null);
  const writing = useRef(false);
  const pending = useRef<{ reference: string; scope: string; intent: BuddyRequestIntent } | null>(null);
  const formScope = useRef('');
  const clear = useCallback(() => { setState(null); setLoaded(false); setError(''); setViewVersion(version => version + 1); }, []);
  // The visibility controller calls the latest refresh, so its stable callbacks also cover source commits.
  const session = useGuestRideBuddyVisibility(clear);
  const refresh = useCallback(async () => {
    if (writing.current || !session.current()) return;
    session.clear();
    const current = session.capture();
    try {
      const next = await api.state(rideId);
      if (!current()) return;
      if (!next || !(Date.parse(next.expiresAt) > Date.now())) { pending.current = null; setState(null); setLoaded(true); return; }
      const buddy = readGuestRideBuddy(next.buddy, next);
      const scope = buddy?.selection ? `${next.reference}:${buddy.publication}:${buddy.selection}` : '';
      if (pending.current && (pending.current.reference !== next.reference || next.meetup?.status !== 'joined' ||
        pending.current.intent.publication !== next.meetup.id || (scope && pending.current.scope !== scope) ||
        buddy?.status === 'requested' || buddy?.status === 'offered' || buddy?.status === 'confirmed')) pending.current = null;
      const selected = `${next.reference}:${next.meetup?.id}:${next.meetup?.displayName}:${next.meetup?.people}`;
      if (formScope.current !== selected) {
        formScope.current = selected; setName(next.meetup?.status === 'joined' ? next.meetup.displayName : '');
        setPeople(String(next.meetup?.status === 'joined' ? next.meetup.people : 1));
      }
      setRetry(!!pending.current);
      setState({ ...next, meetups: next.meetups.filter(meetup => Date.parse(meetup.departsAt) > Date.now()) }); setLoaded(true);
    } catch {
      if (current()) { setLoaded(true); setError('Couldn’t check your pass. Check your connection and retry before travelling.'); }
    }
  }, [api, rideId, session]);
  useLayoutEffect(() => { session.setRefresh(refresh); }, [refresh, session]);
  useEffect(() => {
    if (!state) return;
    const cutoff = Math.min(Date.parse(state.expiresAt), ...state.meetups.map(meetup => Date.parse(meetup.departsAt)));
    const timer = setTimeout(() => { session.clear(); void refresh(); }, Math.min(2_147_483_647, Math.max(0, cutoff - Date.now())));
    return () => clearTimeout(timer);
  }, [state, session, refresh]);
  const viewCurrent = session.capture();
  async function change(action: () => Promise<void>) {
    if (writing.current || !viewCurrent()) return;
    writing.current = true; session.clear(); setBusy(true);
    const current = session.capture();
    let refreshNeeded = false;
    try { await action(); writing.current = false; if (current()) await refresh(); else refreshNeeded = true; }
    catch (e) { if (current()) { setLoaded(true); setError(e instanceof Error ? e.message : 'Couldn’t save that choice. Refresh your pass to check it.'); } else refreshNeeded = true; }
    finally { writing.current = false; setBusy(false); if (refreshNeeded && session.current()) void refresh(); }
  }
  return <Screen onRefresh={busy ? undefined : refresh}>
    {!loaded ? <Body>Checking your booking and meet-ups…</Body> : null}
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {loaded && !state && !error ? <Notice title="No active pass on this device">A pass belongs to the device where you booked. It may have expired, been revoked or been forgotten. Existing bookings still stand; contact the club for help.</Notice> : null}
    {state ? <React.Fragment key={viewVersion}>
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
      <GuestRideBuddySection key={`${state.reference}:${JSON.stringify(state.buddy)}`} pass={state} retry={retry} act={change}
        request={() => change(async () => {
          const buddy = readGuestRideBuddy(state.buddy, state);
          if (!buddy?.selection || !buddy.publication) return;
          const scope = `${state.reference}:${buddy.publication}:${buddy.selection}`;
          if (pending.current?.scope !== scope) pending.current = { reference: state.reference, scope, intent: { publication: buddy.publication, selection: buddy.selection, request: newClientRef(), consent: true } };
          await api.buddy.request(rideId, pending.current.intent);
          pending.current = null;
        })} />
      <Small>Going straight to the start? See the event details above or contact the club.</Small>
      {state.meetup ? <ConfirmButton label="Leave this meet-up" confirmLabel="Leave this meet-up" disabled={busy}
        confirmNote="Any ride buddy introduction for this meet-up will end. Your event booking stays unchanged."
        onConfirm={() => change(() => api.join(rideId, state.meetup!.id, false, '', 0))} /> : null}
      {!state.meetups.length ? <Small>No approved guest meet-ups are available now. Your event booking is unchanged.</Small> : <>
        <Field label="Name to show the host" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
        <Choices label="People meeting from this booking" value={people} minChoiceHeight={48} options={Array.from({ length: state.booking.partySize }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onChange={value => { if (!busy) setPeople(value); }} />
        {state.meetups.map(meetup => <Card key={meetup.id}>
          <H2>{meetup.place}</H2><Body>Meet {meetup.hostName}</Body>
          <Small>{melbourneDateShown(meetup.departsAt)} · {melbourneTime(meetup.departsAt)} Melbourne time</Small>
          {meetup.contactText ? <Body>{meetup.contactText}</Body> : null}
          {meetup.recognition ? <GuestHostRecognition rideId={rideId} meetup={meetup} /> : null}
          {state.meetup ? <ConfirmButton label={state.meetup.id === meetup.id ? 'Update my party' : 'Meet this group instead'}
            confirmLabel={state.meetup.id === meetup.id ? 'Save my party' : 'Change my meet-up'} kind="secondary" disabled={busy}
            confirmNote="Changing your name, party size or meet-up ends any current buddy introduction. Your event booking stays unchanged."
            onConfirm={() => change(() => api.join(rideId, meetup.id, true, name, Number(people)))} /> :
            <Button label="Meet this group" disabled={busy} onPress={() => change(() => api.join(rideId, meetup.id, true, name, Number(people)))} />}
        </Card>)}
      </>}
      <Small>Pass expires {melbourneDateShown(state.expiresAt)} at {melbourneTime(state.expiresAt)}. Booking reference: {state.reference}</Small>
    </React.Fragment> : null}
    <Button label="Refresh pass" icon="refresh" kind="secondary" disabled={busy} onPress={refresh} />
    <Button label="Email the club" icon="mail-outline" kind="quiet" onPress={() => openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.'))} />
    <ConfirmButton label="Forget pass on this device" confirmLabel="Forget this pass" disabled={busy}
      confirmNote="Your booking stays on the list. This device will lose access to the pass and its meet-up choices."
      onConfirm={() => change(() => api.forget(rideId))} />
  </Screen>;
}
