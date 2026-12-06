import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { useGuestEventPass } from '../data/GuestEventPassProvider';
import type { GuestWaitPreparation, GuestWaitView } from '../data/guestPassController';
import { CHARITY_WAIT_CHANGED, CHARITY_WAIT_FITS, CHARITY_WAIT_UNAVAILABLE, helperOnly, type CharityWaitActionResult, type CharityWaitUpgrade } from '../domain/charityPlaceWait';
import type { GuestPassState } from '../domain/guestEventPass';
import { guestEventWhen, PUBLIC_CLUB_EMAIL } from '../domain/guestCharity';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { Body, Button, Card, Choices, ConfirmButton, Field, H2, Notice, Screen, Small, Toggle } from '../ui/primitives';
import { bikePlaceText, CharityWaitConsent, CheckPreviousWaitAction, ConfirmCharityWait, sameWaitOccurrence, WaitMessage, waitReceiptMessage } from '../ui/CharityPlaceWait';
import { GuestHostRecognition } from './guestHostRecognition';
import { GuestFirstEventChecklist } from './guestFirstEventChecklist';
import { readGuestRideBuddy } from '../../supabase/functions/_shared/guestRideBuddy';
import { newClientRef } from '../domain/shopCart';
import { GuestRideBuddySection, type BuddyRequestIntent } from './guestRideBuddyUi';
import { useGuestRideBuddyVisibility } from './guestRideBuddyVisibility';

type HelperPreparation = GuestWaitPreparation & { reference: string; expiresAt: string };
function upgradePass(view: GuestWaitView | null) {
  if (view?.kind !== 'booking' || view.wait?.state === 'waiting') return null;
  const pass = view.pass;
  return pass.booking.status === 'reserved' && helperOnly(pass.booking) && pass.event?.bookingOpen &&
    pass.event.status === 'on' && Date.parse(pass.expiresAt) > Date.now() ? pass : null;
}

export function GuestEventPassScreen({ route, navigation }: RootScreen<'GuestEventPass'>) {
  const club = useClub();
  return <GuestPass key={`${club.isDemo}:${club.me?.id}:${club.me?.approval}:${club.me?.status}:${route.params.rideId}`} route={route} navigation={navigation} />;
}
function GuestPass({ route, navigation }: RootScreen<'GuestEventPass'>) {
  const { rideId } = route.params;
  const api = useGuestEventPass();
  const [state, setState] = useState<GuestPassState | null>(null);
  const [waitView, setWaitView] = useState<GuestWaitView | null>(null);
  const [waitError, setWaitError] = useState('');
  const [lastWaitCheck, setLastWaitCheck] = useState<string | null>(null);
  const [waitMessage, setWaitMessage] = useState('');
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [pillion, setPillion] = useState(false);
  const [preparation, setPreparation] = useState<HelperPreparation | null>(null);
  const prepared = useRef<HelperPreparation | null>(null);
  const discardPreparation = useCallback(() => {
    if (prepared.current) api.discardWaitPreparation(rideId, prepared.current.handle);
    prepared.current = null;
    setPreparation(null);
  }, [api, rideId]);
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
  const clear = useCallback((reason: 'refresh' | 'invalidate') => {
    setState(null); setWaitView(null); setWaitError('');
    if (reason === 'invalidate') { setLastWaitCheck(null); discardPreparation(); setUpgradeOpen(false); setWaitMessage(''); }
    setLoaded(false); setError(''); setViewVersion(version => version + 1);
  }, [discardPreparation]);
  // The visibility controller calls the latest refresh, so its stable callbacks also cover source commits.
  const session = useGuestRideBuddyVisibility(clear);
  const install = useCallback((next: GuestPassState | null) => {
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
  }, []);
  const installChecked = useCallback((view: GuestWaitView) => {
    setLastWaitCheck(view.wait?.state === 'waiting' ? new Date(Date.now()).toISOString() : null);
    setWaitView(view);
    install(view.kind === 'booking' ? view.pass : null);
  }, [install]);
  const refresh = useCallback(async () => {
    if (writing.current || !session.current()) return;
    session.revalidate();
    const current = session.capture();
    try {
      const next = await api.stateV2(rideId, current);
      if (!current() || next.status === 'superseded') return;
      const form = prepared.current;
      if (form) {
        const pass = next.status === 'ready' ? upgradePass(next.view) : null;
        if (!pass?.event || pass.reference !== form.reference || pass.expiresAt !== form.expiresAt ||
          pass.booking.job !== form.helperJob || !sameWaitOccurrence(form.occurrence, pass.event) ||
          pass.event.placesLeft === null || 1 + Number(pillion) <= pass.event.placesLeft) discardPreparation();
      }
      if (next.status === 'ready') {
        installChecked(next.view);
      } else if (next.status === 'failed') {
        // A fresh legacy booking read independently preserves the existing booking path.
        const booking = await api.state(rideId);
        if (!current()) return;
        if (booking) install(booking);
        else setLoaded(true);
        setWaitError('Couldn’t check waiting-list details. Check your connection and try again.');
      } else {
        setLastWaitCheck(null);
        install(null);
      }
    } catch {
      if (current()) { discardPreparation(); setLoaded(true); setWaitError('Couldn’t check your pass. Check your connection and retry before travelling.'); }
    }
  }, [api, discardPreparation, install, installChecked, pillion, rideId, session]);
  useLayoutEffect(() => { session.setRefresh(refresh); }, [refresh, session]);
  useLayoutEffect(() => {
    pending.current = null; formScope.current = '';
    session.clear();
    queueMicrotask(() => { if (session.current()) session.show(); });
  }, [api, session]);
  const expiry = state?.expiresAt ?? (waitView?.kind === 'waitingPass' ? waitView.receipt.expiresAt : preparation?.expiresAt);
  useEffect(() => {
    if (!expiry) return;
    const cutoff = Math.min(Date.parse(expiry), ...(state?.meetups.map(meetup => Date.parse(meetup.departsAt)) ?? []));
    const timer = setTimeout(() => { session.clear(); void refresh(); }, Math.min(2_147_483_647, Math.max(0, cutoff - Date.now())));
    return () => clearTimeout(timer);
  }, [expiry, state, session, refresh]);
  const active = session.capture();
  const viewCurrent = () => active() && (!expiry || Date.parse(expiry) > Date.now());
  async function change(action: () => Promise<void>) {
    if (writing.current || !viewCurrent()) return;
    writing.current = true; session.clear(); setBusy(true);
    const current = session.capture();
    let refreshNeeded = false;
    try { await action(); writing.current = false; if (current()) await refresh(); else refreshNeeded = true; }
    catch (e) { if (current()) { setLoaded(true); setError(e instanceof Error ? e.message : 'Couldn’t save that choice. Refresh your pass to check it.'); } else refreshNeeded = true; }
    finally { writing.current = false; setBusy(false); if (refreshNeeded && session.current()) void refresh(); }
  }
  const upgrade: CharityWaitUpgrade = { riding: true, pillion, guests: 0 };
  const event = state?.event;
  const fits = !!event && (event.placesLeft === null || 1 + Number(pillion) <= event.placesLeft);
  const entries = api.pendingActions(rideId);
  const canUpgrade = !!upgradePass(waitView) && !entries.length;
  async function prepare() {
    if (!canUpgrade || !event || fits || !viewCurrent() || writing.current) return;
    writing.current = true; setBusy(true); discardPreparation(); setWaitMessage('');
    try {
      const visit = session.captureVisit();
      const result = await api.beginWait(rideId, 'helper', () => visit() && !!expiry && Date.parse(expiry) > Date.now());
      if (!viewCurrent() || result.status === 'superseded') return;
      if (result.status === 'ready' && result.view.mode === 'helper' && result.view.helperJob === state?.booking.job &&
        state && sameWaitOccurrence(result.view.occurrence, event)) {
        prepared.current = { ...result.view, reference: state.reference, expiresAt: state.expiresAt };
        setPreparation(prepared.current);
      }
      else {
        if (result.status === 'ready') api.discardWaitPreparation(rideId, result.view.handle);
        setWaitMessage('Couldn’t verify this helper booking for an upgrade. Refresh your pass or email the club.');
      }
    } finally {
      writing.current = false; setBusy(false);
      if (!viewCurrent() && session.current()) void refresh();
    }
  }
  async function waitAction(send: () => Promise<CharityWaitActionResult<GuestWaitView>>) {
    if (!viewCurrent() || writing.current) return;
    writing.current = true; setBusy(true); setWaitMessage(''); prepared.current = null; setPreparation(null);
    setState(null); setWaitView(null); setLoaded(false); setUpgradeOpen(false);
    let refreshNeeded = false;
    try {
      const result = await send();
      if (!viewCurrent()) return;
      if (result.status === 'checked') {
        installChecked(result.current); setWaitError('');
        if (result.storageWarning) setWaitMessage(result.storageWarning);
      } else if (result.status === 'receiptOnly') {
        setWaitMessage(waitReceiptMessage(result.outcome));
        refreshNeeded = true;
      } else if (result.status === 'refused') {
        setWaitMessage(result.message === CHARITY_WAIT_FITS ? 'A place is available. Check your pass or email the club to change your booking.' :
          result.message === CHARITY_WAIT_CHANGED || result.message === CHARITY_WAIT_UNAVAILABLE ?
            result.message + ' Review the request again to give fresh consent.' : result.message);
        refreshNeeded = true;
      } else if (result.status === 'unknown') {
        setWaitMessage('Couldn’t confirm the result. Check your previous action.');
        refreshNeeded = true;
      }
    } finally {
      writing.current = false; setBusy(false);
      if (session.current() && (refreshNeeded || !viewCurrent())) void refresh();
    }
  }
  const wait = waitView?.wait;
  const terminalWaitingPass = waitView?.kind === 'waitingPass' && (wait?.state === 'withdrawn' || wait?.state === 'closed');
  const booked = state?.booking.status === 'reserved';
  const checkedTime = lastWaitCheck ? <Small>{'Last checked ' + melbourneDateShown(lastWaitCheck) + ' at ' +
    melbourneTime(lastWaitCheck) + ' Melbourne time'}</Small> : null;
  const refreshLabel = waitError ? 'Try again' : 'Refresh pass';
  const refreshButton = <Button label={refreshLabel} accessibilityLabel={refreshLabel} icon="refresh" kind="secondary"
    disabled={busy || !loaded} onPress={refresh} />;
  return <Screen onRefresh={busy ? undefined : refresh}>
    {!loaded ? <Body>Checking your event pass…</Body> : null}
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {waitError ? <>
      <WaitMessage message={waitError} />
      {checkedTime}
      {refreshButton}
    </> : null}
    <WaitMessage message={waitMessage} />
    <CheckPreviousWaitAction entries={entries} busy={busy} retry={handle => {
      void waitAction(() => api.retryPending(rideId, handle, viewCurrent));
    }} />
    {loaded && !state && !waitView && !error && !waitError && !entries.length ?
      <Notice title="No active pass on this device">The pass may have expired, been revoked or been forgotten. Contact the club for help with an existing booking or helper job.</Notice> : null}
    {wait?.state === 'waiting' ? <Card key={wait.selection}>
      <H2>{waitView?.kind === 'booking' && booked ? 'Helper job booked · waiting for bike places' :
        'On the waiting list · no bike places booked'}</H2>
      <Small>{bikePlaceText(wait.places)}{wait.job ? ' · Helping with ' + wait.job : ''}</Small>
      <Small>Check this pass for an update. We won’t send an automatic email or text.</Small>
      {checkedTime}
      {refreshButton}
      <ConfirmCharityWait label="Withdraw waiting-list request" confirmLabel="Yes, withdraw request"
        description={waitView?.kind === 'booking' && booked ? 'Your helper job stays booked.' : 'Your request for these places will be removed.'}
        disabled={busy || entries.length > 0} confirm={() => waitAction(() => api.withdrawWait(rideId, wait.selection, viewCurrent))} />
    </Card> : null}
    {terminalWaitingPass ? <Notice title={wait?.state === 'closed' ? 'Waiting-list request closed' : 'Waiting-list request withdrawn'}>
      There are no bike places booked through this pass.
    </Notice> : null}
    {waitView?.kind === 'waitingPass' ? <Small>{'Pass expires ' + melbourneDateShown(waitView.receipt.expiresAt) + ' at ' +
      melbourneTime(waitView.receipt.expiresAt) + '. Pass reference: ' + waitView.receipt.reference}</Small> : null}
    {terminalWaitingPass && !entries.length ? <Button label="Start a new booking" kind="secondary" disabled={busy} onPress={() => {
      void change(async () => {
        await api.forget(rideId);
        if (session.current()) navigation.navigate('GuestCharity', { rideId });
      });
    }} /> : null}
    {state ? <React.Fragment key={viewVersion}>
      <H2>{state.event?.title ?? 'Event unavailable'}</H2>
      {state.event ? <><Small>{guestEventWhen(state.event)}</Small><Body>{state.event.location}</Body></> : <Notice>The organiser has not published this event for guests. Meeting details are hidden. Contact the club before travelling.</Notice>}
      {state.eventStatus !== 'on' && state.eventStatus !== 'unavailable' ? <Notice tone="warn">This event is {state.eventStatus}. New meet-ups are closed.</Notice> : null}
      <Notice title={state.booking.status === 'removed' ? 'Booking removed' : state.booking.riding ? 'Booking confirmed' : 'Helper registered'}>
        {state.booking.status === 'removed' ? 'This booking is no longer on the list. Contact the organiser.' : `${state.booking.partySize} ${state.booking.partySize === 1 ? 'person' : 'people'} on this booking${state.booking.job ? ' · Helping with ' + state.booking.job : ''}.`}
      </Notice>
    </React.Fragment> : null}
    {canUpgrade && !upgradeOpen ? <Button label="Request bike places" kind="secondary" disabled={busy} onPress={() => {
      if (viewCurrent()) setUpgradeOpen(true);
    }} /> : null}
    {(canUpgrade && upgradeOpen) || preparation ? <Card>
      <H2>Ride as well as help</H2>
      <Body>Your helper job stays booked: {preparation?.helperJob ?? state?.booking.job}.</Body>
      <Toggle label="Include one passenger" value={pillion} onChange={value => {
        if (loaded && viewCurrent() && !writing.current) { discardPreparation(); setPillion(value); setWaitMessage(''); }
      }} />
      {fits ? <Small>Places currently fit · your helper job is still booked. Email the club to change your booking.</Small> :
        preparation ? <CharityWaitConsent key={JSON.stringify([preparation.handle, upgrade])}
          preparation={preparation} party={upgrade} guest busy={busy || !loaded} current={() => loaded && prepared.current === preparation && viewCurrent()}
          submit={() => waitAction(() => api.submitWait(rideId, preparation.handle, upgrade, true, false, viewCurrent))} /> :
          <Button label="Review waiting-list request" kind="secondary" busy={busy} onPress={prepare} />}
      <Button label="Back to your pass" kind="quiet" disabled={busy} onPress={() => {
        if (!viewCurrent()) return;
        discardPreparation(); setUpgradeOpen(false); setWaitMessage('');
      }} />
    </Card> : null}
    {state ? <React.Fragment key={'details-' + viewVersion}>
      {booked && helperOnly(state.booking) && !canUpgrade && wait?.state !== 'waiting' ?
        <Small>Email the club if you want to change your helper booking.</Small> : null}
      {booked ? <>
      <Small>This pass is for your booking and meeting plans. Payment, ride declarations and arrival are recorded separately.</Small>
      <GuestFirstEventChecklist key={state.reference} pass={state} now={new Date().toISOString()}
        expanded={checklistFor === state.reference} onToggle={() => setChecklistFor(value => value === state.reference ? null : state.reference)}
        onDeclaration={() => { if (viewCurrent() && state.event?.declarationAvailable) navigation.navigate('RideParticipation', { rideId }); }}
        onContact={() => { void openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.')); }} />
      {state.booking.riding && state.eventStatus === 'on' && state.event?.declarationAvailable ? <Button label="Check ride declaration" kind="secondary" onPress={() => {
        if (viewCurrent()) navigation.navigate('RideParticipation', { rideId });
      }} /> : null}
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
      </> : state.meetup ? <ConfirmButton label="Leave this meet-up" confirmLabel="Leave this meet-up" disabled={busy}
        confirmNote="This clears your earlier meet-up attendance."
        onConfirm={() => change(() => api.join(rideId, state.meetup!.id, false, '', 0))} /> : null}
      <Small>Pass expires {melbourneDateShown(state.expiresAt)} at {melbourneTime(state.expiresAt)}. Booking reference: {state.reference}</Small>
    </React.Fragment> : null}
    {wait?.state !== 'waiting' && !waitError ? refreshButton : null}
    <Button label="Email the club" icon="mail-outline" kind="quiet" onPress={() => openLink('mailto:' + PUBLIC_CLUB_EMAIL).catch(() => setError('Email ' + PUBLIC_CLUB_EMAIL + ' from your mail app.'))} />
    <ConfirmButton label="Forget pass on this device" confirmLabel="Forget this pass" disabled={busy || entries.length > 0}
      confirmNote={booked ? 'Your event booking stays on the list. This device will lose access to the pass.' :
        'This only removes local access. Contact the club if you need help with a request or booking.'}
      onConfirm={() => change(() => api.forget(rideId))} />
  </Screen>;
}
