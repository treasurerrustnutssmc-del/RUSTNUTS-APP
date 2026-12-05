import AsyncStorage from '@react-native-async-storage/async-storage';
import { participationPending } from '../domain/rideParticipationPending';
import { canUseCharityRiderHome } from '../domain/charityRiderHome';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import { GuestPassRefusal } from '../data/guestEventPassApi';
import type { GuestWaitPreparation, GuestWaitView } from '../data/guestPassController';
import { listParticipationEvents } from '../data/rideParticipationApi';
import type { ParticipationEvent } from '../domain/participationContract';
import { guestBookingProblem, guestEventWhen, PUBLIC_CLUB_EMAIL, type PublicGuestEvent } from '../domain/guestCharity';
import { RIDE_FULL } from '../domain/charity';
import { CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, type CharityWaitActionResult } from '../domain/charityPlaceWait';
import type { GuestPassState } from '../domain/guestEventPass';
import { SIGNUP_EMAIL_MAX, SIGNUP_NAME_MAX } from '../domain/websiteSignups';
import { formatAuDate } from '../domain/dates';
import { CLUB_LINK_GROUPS } from '../domain/clubLinks';
import type { RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { colors } from '../theme';
import { Body, Button, Card, Choices, Field, H2, ListRow, Notice, Screen, Small, Toggle } from '../ui/primitives';
import { CharityWaitConsent, CheckPreviousWaitAction, sameWaitOccurrence, WaitMessage, waitReceiptMessage } from '../ui/CharityPlaceWait';
import { useGuestRideBuddyVisibility } from './guestRideBuddyVisibility';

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
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
      else generation.current++;
    });
    return () => { generation.current++; subscription.remove(); };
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
// The legacy form validator measures UTF-16 units. Count each supplementary character once
// for its checks, while keeping and sending the original name and email.
const signupLengthText = (value: string) => value.replace(/[\u{10000}-\u{10FFFF}]/gu, 'a');

// Recheck the clock on render and when the app comes back into use.
function observePassClock(notify: () => void) {
  const subscription = AppState.addEventListener('change', state => { if (state === 'active') notify(); });
  return () => subscription.remove();
}
const noBooking = () => null;

function DeviceEventPasses({ open }: { open: (rideId: string) => void }) {
  const api = useGuestEventPass();
  const [rows, setRows] = useState<{ id: string; title: string | null; hasMeetups: boolean }[]>([]);
  const [error, setError] = useState('');
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current; setRows([]); setError('');
    try {
      const ids = await api.known();
      const results = await Promise.all(ids.map(async id => {
        try {
          const state = await api.state(id);
          const now = Date.now();
          if (state?.event && state.booking.status === 'reserved' && Date.parse(state.expiresAt) > now) {
            return { id, title: state.event.title, hasMeetups: state.meetups.some(meetup => Date.parse(meetup.departsAt) > now) };
          }
        } catch {
          // A known device entry may need a fresh read or a recovery action.
        }
        return { id, title: null, hasMeetups: false };
      }));
      if (request === version.current) setRows(results);
    } catch { if (request === version.current) setError('Couldn’t read the passes remembered on this device. Try again.'); }
  }, [api]);
  useFocusEffect(useCallback(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
      else {
        version.current++;
        setRows([]);
      }
    });
    return () => { version.current++; subscription.remove(); };
  }, [refresh]));
  const passes = rows.flatMap(row => row.title === null ? [] : [{ ...row, title: row.title }]);
  const recovery = rows.filter(row => row.title === null);
  return <>
    {error ? <><Notice tone="warn">{error}</Notice><Button label="Retry remembered passes" kind="secondary" onPress={refresh} /></> : null}
    {passes.length ? <><H2>Your event passes</H2><Card>{passes.map((pass, index) => <ListRow key={pass.id} title={pass.title}
      subtitle={pass.hasMeetups ? 'Booking and approved meet-ups' : 'View booking'} last={index === passes.length - 1} onPress={() => open(pass.id)} />)}</Card></> : null}
    {recovery.map((pass, index) => <Button key={pass.id} kind="secondary"
      label={recovery.length === 1 ? 'Check a previous event pass' : 'Check previous event pass ' + (index + 1)}
      onPress={() => open(pass.id)} />)}
  </>;
}

type CharityHomePreference = { startsHere: boolean; onChangeHome: (enabled: boolean) => Promise<void> };

export function GuestCharityScreen({ route, navigation }: RootScreen<'GuestCharity'>) {
  return <GuestCharityContent rideId={route.params?.rideId} guideIntent={route.params?.guideIntent} navigation={navigation} />;
}

export function CharityRiderScreen({ navigation, startsHere, onChangeHome }: RootScreen<'CharityRider'> & CharityHomePreference) {
  return <GuestCharityContent navigation={navigation} homePreference={{ startsHere, onChangeHome }} />;
}

function GuestCharityContent({ navigation, rideId, guideIntent, homePreference }: {
  navigation: Pick<RootScreen<'GuestCharity'>['navigation'], 'navigate' | 'push'>;
  rideId?: string;
  guideIntent?: 'booking' | 'pass' | 'declaration';
  homePreference?: CharityHomePreference;
}) {
  const { events, error, retry } = useGuestEvents(rideId);
  const { isDemo, me, level, authEmail, loading, needsApplication, loadError } = useClub();
  const canUseCharityHome = canUseCharityRiderHome({
    level, signedIn: !!(me || authEmail), loading, needsApplication, hasLoadError: !!loadError,
  });
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [homeError, setHomeError] = useState('');
  const savingHome = useRef(false);
  async function changeHome(enabled: boolean) {
    if (!homePreference || savingHome.current) return;
    savingHome.current = true;
    setHomeError('');
    try {
      await homePreference.onChangeHome(enabled);
    } catch {
      setHomeError('Couldn’t save your starting screen. Try again.');
    } finally {
      savingHome.current = false;
    }
  }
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
  const eventTitle = events?.find(item => item.rideId === rideId)?.title;
  const guide = <Button label="Charity ride guide" icon="book-outline" kind="secondary"
    onPress={() => navigation.navigate('CharityGuide', { eventTitle })} />;
  const browse = rideId ? <Button label="Browse charity events" kind="quiet"
    onPress={() => canUseCharityHome ? navigation.navigate('CharityRider') : navigation.push('GuestCharity', {})} /> : null;
  if (rideId) {
    return <GuestRide key={JSON.stringify([rideId, isDemo, me?.id])} rideId={rideId}
      event={events?.find(item => item.rideId === rideId) ?? null} checking={!events && !error} feedError={error} refresh={retry}
      onSign={() => navigation.navigate('RideParticipation', { rideId })} onPass={() => navigation.navigate('GuestEventPass', { rideId })} browse={<>{guide}{browse}</>} />;
  }
  const homeActions = homePreference ? <>
    <Toggle label="Open here next time" description="Remember Charity Rider on this device."
      value={homePreference.startsHere} onChange={changeHome} />
    {homeError ? <Notice tone="warn">{homeError}</Notice> : null}
    <Button label="Member sign in" kind="secondary" onPress={() => navigation.navigate('SignIn')} />
    <Button label="Welcome screen" kind="quiet" onPress={() => navigation.navigate('Welcome')} />
  </> : null;
  if (error) return <Screen><H2>Charity events</H2><Notice tone="warn">{error}</Notice><Button label="Try again" onPress={retry} />
    <DeviceEventPasses open={id => navigation.navigate('GuestEventPass', { rideId: id })} />{recovery}{homeActions}{guide}<GuestContact /></Screen>;
  if (events === null) return <Screen><Body>Checking charity events…</Body>
    <DeviceEventPasses open={id => navigation.navigate('GuestEventPass', { rideId: id })} />{recovery}{homeActions}{guide}</Screen>;
  return <Screen onRefresh={retry}>
    <H2>Charity rides & events</H2>
    {guideIntent ? <Body strong>{guideIntent === 'pass' ? 'Choose your event to open your own pass.' :
      guideIntent === 'declaration' ? 'Choose your event to open its declaration when sign-in is available.' :
      'Choose the event you want to book.'}</Body> : null}
    <Body>{homePreference
      ? 'Book a bike or offer to help at an upcoming charity ride. Approved meet-ups appear in your event pass.'
      : 'Come along for a good cause. Browse the day, book your bike or offer to help — no club account needed.'}</Body>
    <DeviceEventPasses open={id => navigation.navigate('GuestEventPass', { rideId: id })} />
    {recovery}
    {events.length ? <Card>{events.map((event, index) => <ListRow key={event.rideId} lines="all" last={index === events.length - 1}
      title={event.title} subtitle={[event.cause, guestEventWhen(event), event.location, eventStatus(event)].filter(Boolean).join('\n')}
      onPress={() => {
        if (guideIntent === 'pass') navigation.navigate('GuestEventPass', { rideId: event.rideId });
        else if (guideIntent === 'declaration' && event.declarationAvailable) navigation.navigate('RideParticipation', { rideId: event.rideId });
        else navigation.push('GuestCharity', { rideId: event.rideId });
      }} />)}</Card>
      : <Notice title="No upcoming public events">There are no charity events published for guests at the moment. Check back soon or contact the club.</Notice>}
    <Button label="Refresh events" kind="quiet" icon="refresh" onPress={retry} />
    {homeActions}
    {guide}
    <GuestContact />
  </Screen>;
}

function GuestRide({ rideId, event, checking, feedError, onSign, onPass, refresh, browse }: {
  rideId: string; event: PublicGuestEvent | null; checking: boolean; feedError: string;
  onSign: () => void; onPass: () => void; refresh: () => Promise<void>; browse: React.ReactNode;
}) {
  const pass = useGuestEventPass();
  const [remember, setRemember] = useState(false);
  const [form, setForm] = useState<'riding' | 'helper' | null>(null);
  const [booked, setBooked] = useState<GuestPassState | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [passenger, setPassenger] = useState(false);
  const [job, setJob] = useState<string | null>(null);
  const [localPass, setLocalPass] = useState<'checking' | 'yes' | 'no' | 'failed'>('checking');
  const [preparation, setPreparation] = useState<GuestWaitPreparation | null>(null);
  const prepared = useRef<GuestWaitPreparation | null>(null);
  const [message, setMessage] = useState('');
  const [passProblem, setPassProblem] = useState('');
  const [lateFull, setLateFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const observedEvent = useRef(event);
  const previousPass = useRef(pass);
  const dropPreparation = useCallback(() => {
    if (prepared.current) pass.discardWaitPreparation(rideId, prepared.current.handle);
    prepared.current = null; setPreparation(null);
  }, [pass, rideId]);
  const clear = useCallback(() => {
    dropPreparation(); setBooked(null); setLocalPass('checking'); setPassProblem('');
  }, [dropPreparation]);
  const session = useGuestRideBuddyVisibility(clear, false);
  const refreshPass = useCallback(async () => {
    if (!session.current() || sending.current) return;
    session.revalidate();
    const active = session.capture();
    try {
      const known = (await pass.known()).includes(rideId);
      if (!active()) return;
      setLocalPass(known ? 'yes' : 'no');
      if (!known) return;
      try {
        const state = await pass.state(rideId);
        if (active()) setBooked(state?.rideId === rideId && Date.parse(state.expiresAt) > Date.now() ? state : null);
      } catch { if (active()) setPassProblem('Couldn’t check your event pass. Open your pass or try again.'); }
    } catch { if (active()) setLocalPass('failed'); }
  }, [pass, rideId, session]);
  useLayoutEffect(() => { session.setRefresh(refreshPass); }, [session, refreshPass]);
  useLayoutEffect(() => {
    if (previousPass.current !== pass) {
      const former = previousPass.current;
      if (prepared.current) former.discardWaitPreparation(rideId, prepared.current.handle);
      previousPass.current = pass;
      setForm(null); setName(''); setEmail(''); setJob(null);
      setPassenger(false); setRemember(false); setLateFull(false); setMessage('');
    }
    session.clear();
    queueMicrotask(() => { if (session.current()) void refreshPass(); });
  }, [pass, refreshPass, rideId, session]);
  useLayoutEffect(() => {
    if (observedEvent.current !== event) {
      observedEvent.current = event;
      dropPreparation();
    }
  }, [dropPreparation, event]);
  const current = session.capture();
  const eventCurrent = () => current() && observedEvent.current === event && !!event?.bookingOpen && event.status === 'on';
  const attempt = pass.ordinaryBookingPending(rideId);
  const riding = form === 'riding';
  const input = { name, email, riding, pillion: riding && passenger, guests: 0, guestNames: '', phone: '', job, notes: '' };
  const problem = event ? guestBookingProblem(event, { ...input, name: signupLengthText(name), email: signupLengthText(email) }) : null;
  const entries = pass.pendingActions(rideId);
  const offerWait = !!form && !attempt && !entries.length && localPass === 'no' && (problem === RIDE_FULL || lateFull);
  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    if (!eventCurrent() || busy || attempt) return;
    setMessage(''); setLateFull(false); setter(value);
  };
  function openForm(next: 'riding' | 'helper') {
    if (!eventCurrent() || sending.current || localPass !== 'no') return;
    setForm(next); setJob(null); setPassenger(false); setMessage('');
  }
  async function prepare() {
    if (!event || !eventCurrent() || sending.current || attempt) return;
    if (problem && problem !== RIDE_FULL) { setMessage(problem); return; }
    sending.current = true; setBusy(true); dropPreparation(); setMessage('');
    try {
      const result = await pass.beginWait(rideId, 'new', eventCurrent);
      if (result.status === 'ready') {
        if (eventCurrent() && result.view.mode === 'new' && sameWaitOccurrence(result.view.occurrence, event)) {
          prepared.current = result.view; setPreparation(result.view); return;
        }
        pass.discardWaitPreparation(rideId, result.view.handle);
      }
      if (eventCurrent() && result.status !== 'superseded') {
        setMessage('Couldn’t check these event details. Refresh the event and try again.');
      }
    } finally { sending.current = false; setBusy(false); if (!current() && session.current()) void refreshPass(); }
  }
  async function runWait(send: () => Promise<CharityWaitActionResult<GuestWaitView>>) {
    if (!current() || sending.current) return;
    sending.current = true; setBusy(true); setMessage(''); setPreparation(null);
    prepared.current = null;
    let prepareAgain = false;
    try {
      const result = await send();
      if (!current()) return;
      if (result.status === 'checked') {
        setLocalPass('yes');
        setForm(null); setName(''); setEmail('');
        if (result.storageWarning) setMessage(result.storageWarning);
        else onPass();
      }
      else if (result.status === 'receiptOnly') { setLocalPass('yes'); setMessage(waitReceiptMessage(result.outcome)); }
      else if (result.status === 'unknown') setMessage('Couldn’t confirm the result. Check your previous action.');
      else if (result.status === 'refused') {
        setMessage(result.message);
        if (result.message === CHARITY_WAIT_FITS) { setLateFull(false); void refresh(); }
        prepareAgain = result.message === CHARITY_WAIT_CHANGED || result.message === CHARITY_WAIT_UNAVAILABLE;
      }
    } finally {
      sending.current = false; setBusy(false);
      if (prepareAgain && eventCurrent()) void prepare();
      else if (!current() && session.current()) void refreshPass();
    }
  }
  async function reserve(retry = false) {
    if (!current() || sending.current || (retry ? !pass.ordinaryBookingPending(rideId) : !eventCurrent() || pass.ordinaryBookingPending(rideId))) return;
    if (!retry && problem) { setMessage(problem); return; }
    sending.current = true; setBusy(true); setMessage(''); dropPreparation();
    let checkPass = false;
    try {
      const result = await (retry ? pass.retryOrdinaryBooking(rideId, current) : pass.reserve(rideId, input, remember));
      checkPass = true;
      if (!current()) return;
      setLocalPass('yes');
      setName(''); setEmail('');
      if (result.storageWarning) setMessage(result.storageWarning);
    } catch (error) {
      if (!current()) return;
      if (error instanceof Error && error.message === RIDE_FULL) {
        setLateFull(true); setLocalPass('no'); setMessage(RIDE_FULL);
      } else if (error instanceof GuestPassRefusal) {
        setMessage(error.message);
      } else {
        setMessage(pass.ordinaryBookingPending(rideId) ? 'Couldn’t confirm the booking. Check your pass or retry the same booking.' :
          error instanceof Error ? error.message : 'Couldn’t check your booking. Open your event pass.');
      }
    } finally {
      sending.current = false; setBusy(false);
      if (session.current() && (checkPass || !current())) await refreshPass();
    }
  }
  const refreshEvent = async () => { await Promise.all([refreshPass(), refresh()]); };
  const bookForm = form && event?.bookingOpen && localPass === 'no' && !entries.length && !attempt;
  const activeBooking = useSyncExternalStore(observePassClock,
    () => booked?.booking.status === 'reserved' && Date.parse(booked.expiresAt) > Date.now() ? booked : null,
    noBooking);
  return <Screen onRefresh={busy ? undefined : refreshEvent} scrollToTopKey={activeBooking ? 'booked' : form ? 'booking' : 'details'}>
    {event ? <>
      <H2>{event.title}</H2>
      <Body strong>{event.cause}</Body>
      <Small>{guestEventWhen(event)}</Small>
      <Body>{event.location || 'The meeting place has not been published yet. Check with the club before travelling.'}</Body>
      {event.about ? <Body>{event.about}</Body> : null}
      {!activeBooking ? <Small>{eventStatus(event)}{event.placesLeft === null ? '' : ' · ' + event.placesLeft + ' places on bikes available'}</Small> : null}
      {event.closesOn && event.bookingOpen ? <Small>{'Book by ' + formatAuDate(event.closesOn) + (event.allDay ? ' or the end of the first event day' : ' or the ride start') + ', whichever is earlier.'}</Small> : null}
      {event.status !== 'on' ? <Notice tone="warn"><Body style={noticeBody}>{event.status === 'cancelled' ? 'This event has been cancelled.' : event.status === 'postponed' ? 'This event has been postponed. Contact the club for the current plan.' : 'This event has finished.'} New bookings and declarations are closed.</Body></Notice> : null}
    </> : checking ? <Body>Checking charity events…</Body> : feedError ?
      <><WaitMessage message={feedError} /><Button label="Try again" onPress={refreshEvent} /></> :
      <Notice title="Event unavailable">Check your invitation or contact the club for current details.</Notice>}

    {activeBooking ? <>
      <Notice title={activeBooking.booking.riding ? 'Places booked' : 'Helper registered'}>
        {activeBooking.booking.riding ? 'Your party is on the booking list.' : 'You’re on the helper list for ' + activeBooking.booking.job + '.'}
      </Notice>
      {activeBooking.booking.riding && activeBooking.eventStatus === 'on' && activeBooking.event?.declarationAvailable ?
        <Button label="Continue to ride declaration" onPress={() => {
          if (!current()) return;
          if (Date.parse(activeBooking.expiresAt) > Date.now()) onSign();
          else void refreshPass();
        }} /> : null}
    </> : bookForm ? <Card>
      <H2>{riding ? 'Book a bike' : 'Offer to help'}</H2>
      <Field label={riding ? 'Rider’s name' : 'Your name'} value={name}
        onChangeText={value => edit(setName)(Array.from(value).slice(0, SIGNUP_NAME_MAX).join(''))} editable={!busy} />
      <Field label="Booking email" value={email} onChangeText={value => edit(setEmail)(Array.from(value).slice(0, SIGNUP_EMAIL_MAX).join(''))}
        keyboardType="email-address" autoCapitalize="none" editable={!busy} />
      {riding ? <Toggle label="Include one passenger" value={passenger} onChange={edit(setPassenger)} /> : null}
      {event.jobs.length ? <Choices label={riding ? 'Also help on the day (optional)' : 'Choose a helper job'}
        options={[...(riding ? [{ value: '', label: 'Just riding' }] : []), ...event.jobs.map(j => ({ value: j, label: j }))]}
        value={job ?? (riding ? '' : null)} onChange={value => edit(setJob)(value || null)} /> : null}
      <Small>Your name and email go to the people running this event. Email the club to change a booking.</Small>
      {pass.canRemember ? <><Toggle label="Remember this ride on this device" value={remember} onChange={edit(setRemember)} />
        <Small>Use this only on your own device. Anyone who can open this app on the device can see this pass.</Small></>
        : <Small>Your pass stays in this session.</Small>}
      {!offerWait || problem !== RIDE_FULL ? <Button label={riding ? 'Book places' : 'Register to help'} busy={busy} onPress={() => reserve()} /> : null}
      {offerWait && (preparation ?
        <CharityWaitConsent key={JSON.stringify([preparation.handle, input, remember])} preparation={preparation} party={input} guest
          busy={busy} current={eventCurrent} submit={() => runWait(() => pass.submitWait(rideId, preparation.handle, input, true, remember, eventCurrent))} /> :
        <Button label="Review waiting-list request" kind="secondary" busy={busy} onPress={prepare} />)}
      <Button label="Back to event" kind="secondary" disabled={busy} onPress={() => {
        if (!eventCurrent()) return;
        dropPreparation(); setForm(null); setMessage('');
      }} />
    </Card> : !attempt && localPass === 'no' && !entries.length && event ? <>
      {event.bookingOpen ? <Button label={event.placesLeft === 0 ? 'Join the waiting list' : 'Book a bike'} onPress={() => openForm('riding')} /> : null}
      {event.bookingOpen && event.jobs.length > 0 ? <Button label="Offer to help" kind="secondary" onPress={() => openForm('helper')} /> : null}
      {event.status === 'on' && event.placesLeft === 0 && event.bookingOpen ? <Notice>All places on bikes are taken.</Notice> : null}
      {event.declarationAvailable ? <Button label="Already booked · ride declaration" kind="secondary" onPress={() => {
        if (current() && observedEvent.current === event) onSign();
      }} /> : null}
      <Small>Already helping and want to ride? Open your helper’s event pass or email the club if you can’t access it.</Small>
    </> : null}
    <WaitMessage message={message} />
    <WaitMessage message={passProblem} />
    {attempt ? <Button label="Retry the same booking" kind="secondary" busy={busy} onPress={() => reserve(true)} /> : null}
    <CheckPreviousWaitAction entries={entries} busy={busy} retry={handle => { void runWait(() => pass.retryPending(rideId, handle, current)); }} />
    {localPass === 'failed' ? <Button label="Retry checking this device for a pass" onPress={refreshPass} /> : null}
    <Button label={activeBooking ? 'Open your event pass' : 'Your event pass'} kind="secondary" disabled={busy} onPress={onPass} />
    <Button label="Check previous sign-in" kind="quiet" disabled={busy} onPress={onSign} />
    <GuestContact />
    {busy ? null : browse}
  </Screen>;
}
