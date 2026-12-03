// Charity ride sign-ups on screen: the Charity ride card on the ride screen, the sign-up sheet
// (your sign-up, who's coming and who's helping), and running the sign-ups. No payments yet.

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useParticipationEvents } from './guestCharity';
import { useClub } from '../data/ClubStore';
import {
  charityCounts, charityFor, charityListText, countsLine, DONATIONS_LATER, MAX_ABOUT, MAX_CAUSE, MAX_GUEST_NAMES, MAX_GUESTS, MAX_JOBS,
  MAX_SIGNUP_NOTES, mySignup, placesLeft, RIDE_FULL, ridingNotGoing, runsCharity, saveCharityProblem, signupExtras, signupProblem, signupsClosed,
  visibleSignups, websiteCounts, withdrawCharityProblem, type SignupInput,
} from '../domain/charity';
import { formatAuDate, parseAuDate, typeDate } from '../domain/dates';
import { displayName, initials, memberName } from '../domain/profile';
import { endOfFirstDay } from '../domain/rides';
import { removeWebsiteSignupProblem, websiteContact, websiteSignupsFor } from '../domain/websiteSignups';
import type { CharitySignup, ClubData, Member, Ride, WebsiteSignup } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { useCharityPlaceWait } from '../data/charityPlaceWaitContext';
import type { CharityWaitManagerView, CharityWaitOwnView, CharityWaitPreparation } from '../data/charityPlaceWaitPending';
import { bikePlaces, CHARITY_WAIT_FITS, helperOnly, type CharityWaitActionResult, type CharityWaitMode, type CharityWaitUpgrade } from '../domain/charityPlaceWait';
import { bikePlaceText, CharityWaitConsent, CheckPreviousWaitAction, ConfirmCharityWait, sameWaitOccurrence, WaitMessage, waitReceiptMessage } from '../ui/CharityPlaceWait';
import { useGuestRideBuddyVisibility } from './guestRideBuddyVisibility';
import { colors, fonts, radius, space, type } from '../theme';
import {
  Avatar, Body, Button, Card, Chip, Choices, ConfirmButton, Field, H2, IconBadge, Ionicons, Label, ListRow, Notice, Row, Screen, SectionTitle,
  Small, Stack, Toggle,
} from '../ui/primitives';

const nowIso = () => new Date().toISOString();
/** The job choice's value for "not helping". */
const NO_JOB = '';

function ErrorLine({ error }: { error: string | null }) {
  return (
    <View accessibilityLiveRegion="polite" role="alert">
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </View>
  );
}

/** Runs a save with a busy flag and its refusal on screen. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>, after?: () => void) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await action();
      setBusy(false);
      after?.();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** "53 places left", "1 place left" or "Full". */
const placesText = (left: number) => (left === 0 ? 'Full' : `${left} place${left === 1 ? '' : 's'} left`);

// ---------------------------------------------------------------------------
// On the ride screen
// ---------------------------------------------------------------------------

/** The Charity ride card: the cause, the counts and your sign-up; an offer to the people who run them. */
export function CharitySection({ ride, me, data, today, onOpen, onEdit }: {
  ride: Ride; me: Member; data: ClubData; today: string; onOpen: () => void; onEdit: () => void;
}) {
  if (me.approval !== 'approved') return null;
  const charity = charityFor(ride.id, data);
  if (!charity) {
    // Only for the people who run sign-ups, while the ride can still change.
    if (ride.cancelledAt || Date.parse(nowIso()) >= endOfFirstDay(ride) || !runsCharity(me, ride, data)) return null;
    return <Button label="Take charity sign-ups" icon="heart-outline" kind="quiet" onPress={onEdit} />;
  }
  const counts = charityCounts(ride.id, data);
  const mine = mySignup(ride.id, me.id, data);
  const closed = ride.cancelledAt !== null || signupsClosed(ride, charity, nowIso(), today);
  const left = placesLeft(ride.id, data);
  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Charity ride" />
      <Card>
        <Row style={{ gap: space.md, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <IconBadge icon="heart" />
          <View style={{ flex: 1, gap: 2 }}>
            <Label>Raising money for</Label>
            <Text style={type.name}>{charity.cause}</Text>
          </View>
        </Row>
        <Text style={styles.countsLine}>{countsLine(counts, websiteCounts(ride.id, data))}</Text>
        <Row style={{ gap: 6 }}>
          {mine ? <Chip label={mine.riding ? 'You’re riding' : `You’re on ${mine.job}`} tone="ok" icon="checkmark" /> : null}
          {closed ? <Chip label="Closed" tone="steel" /> : charity.closesOn ? <Chip label={`Closes ${formatAuDate(charity.closesOn)}`} tone="warn" /> : null}
          {left !== null && !closed ? <Chip label={placesText(left)} tone={left === 0 ? 'warn' : 'steel'} /> : null}
        </Row>
        <Button
          label={mine || closed ? 'Open sign-ups' : 'Sign up'}
          icon="heart-outline"
          kind="secondary"
          onPress={onOpen}
        />
      </Card>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// The sign-up sheet
// ---------------------------------------------------------------------------

/** − 2 + for guests: big targets, no typing. */
function Stepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (n: number) => void }) {
  const step = (by: number, name: string) => {
    const next = value + by;
    const off = next < 0 || next > max;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${label}`}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => onChange(next)}
        style={({ pressed }) => [styles.stepButton, pressed && { backgroundColor: colors.steelHi }, off && { opacity: 0.45 }]}
      >
        <Ionicons name={by < 0 ? 'remove' : 'add'} size={22} color={colors.bone} />
      </Pressable>
    );
  };
  return (
    <View style={{ gap: space.xs }}>
      <Label>{label}</Label>
      <Row style={{ gap: space.sm, flexWrap: 'nowrap' }}>
        {step(-1, 'Fewer')}
        <Text style={styles.stepValue} accessibilityLiveRegion="polite">{value}</Text>
        {step(1, 'More')}
      </Row>
    </View>
  );
}

const subtitleOf = (s: CharitySignup) =>
  [s.riding ? `Riding${signupExtras(s)}` : `Helping${signupExtras(s)}`, s.riding && s.job ? `also ${s.job}` : null].filter(Boolean).join(' · ');

/** One website sign-up for the organisers: who, how to reach them, what they're doing, and Remove. */
function WebsiteRow({ signup: w, last, canRemove, busy, onRemove }: {
  signup: WebsiteSignup; last: boolean; canRemove: boolean; busy: boolean; onRemove: () => void;
}) {
  const doing = [w.riding ? `Riding${signupExtras(w)}` : 'Helping', w.job ? (w.riding ? `also ${w.job}` : w.job) : null].filter(Boolean).join(' · ');
  return (
    <View style={[styles.webRow, !last && styles.webRowLine]}>
      <Row style={{ gap: space.md, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Avatar text={initials({ roadName: null, fullName: w.name })} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.name}>{w.name}</Text>
          <Small selectable>{websiteContact(w)}</Small>
          <Small>{doing}</Small>
          {w.guests > 0 && w.guestNames ? <Small>{`Guests: ${w.guestNames}`}</Small> : null}
          {w.notes ? <Small>{w.notes}</Small> : null}
        </View>
      </Row>
      {canRemove ? (
        <ConfirmButton label="Remove" confirmLabel="Yes, remove" kind="secondary" size="small" disabled={busy} onConfirm={onRemove} />
      ) : null}
    </View>
  );
}

export function CharityScreen(props: RootScreen<'Charity'>) {
  const { me, mode } = useClub();
  return <CharitySheet key={JSON.stringify([mode, me?.id, props.route.params.rideId])} {...props} />;
}

function CharitySheet({ route: nav, navigation }: RootScreen<'Charity'>) {
  const { me, data, today, refresh: refreshClub, signUpCharity, withdrawCharity, removeWebsiteSignup } = useClub();
  const rideId = nav.params.rideId;
  const participation = useParticipationEvents(rideId);
  const formOpen = participation.events?.some(e => e.rideId === rideId);
  const ride = data.rides.find((r) => r.id === rideId);
  const charity = ride ? charityFor(ride.id, data) : undefined;
  const mine = ride && me ? mySignup(ride.id, me.id, data) : undefined;
  const [draft, setDraft] = useState<Partial<SignupInput>>({});
  const { busy, error, setError, run } = useAction();
  const withdrawing = useAction();
  const removing = useAction();
  const [shareError, setShareError] = useState<string | null>(null);
  const [lateFull, setLateFull] = useState(false);
  const [capacityCheck, setCapacityCheck] = useState<'reading' | 'failed' | null>(null);
  const capacityRead = useRef(0);
  const runs = !!ride && runsCharity(me, ride, data);
  const wait = useCharityPlaceWait();
  const previousWait = useRef(wait);
  const [own, setOwn] = useState<CharityWaitOwnView | null>(null);
  const appliedOwn = useRef<CharityWaitOwnView | null>(null);
  // Only the ordinary signup row includes the names and notes that a full save replaces.
  const [expectedBooking, setExpectedBooking] = useState<CharityWaitOwnView['booking']>(null);
  const reconcile = !!expectedBooking && (!mine || expectedBooking.riding !== mine.riding || expectedBooking.pillion !== mine.pillion ||
    expectedBooking.guests !== mine.guests || expectedBooking.job !== mine.job);
  const currentBooking = own === null ? mine : own.booking;
  const savedSignup = own?.booking === null ? undefined : mine;
  const { riding = savedSignup?.riding ?? true, pillion = savedSignup?.pillion ?? false, guests = savedSignup?.guests ?? 0,
    guestNames = savedSignup?.guestNames ?? '', job = savedSignup?.job ?? NO_JOB, notes = savedSignup?.notes ?? '' } = draft;
  const installOwn = useCallback((result: CharityWaitOwnView) => {
    appliedOwn.current = result; setOwn(result); setExpectedBooking(result.booking);
  }, []);
  const [manager, setManager] = useState<CharityWaitManagerView | null>(null);
  const [readProblem, setReadProblem] = useState('');
  const [queueProblem, setQueueProblem] = useState('');
  const [preparation, setPreparation] = useState<CharityWaitPreparation | null>(null);
  const [waitMessage, setWaitMessage] = useState('');
  const [waitBusy, setWaitBusy] = useState(false);
  const writing = useRef(false);
  const queueReading = useRef(0);
  const visiblePage = useRef<CharityWaitManagerView | null>(null);
  const page = useRef<{ wait: string | null; confirmed: string | null }>({ wait: null, confirmed: null });
  const clear = useCallback((reason: 'refresh' | 'invalidate') => {
    if (reason === 'invalidate') setCapacityCheck(null);
    queueReading.current++;
    visiblePage.current = null;
    appliedOwn.current = null;
    setOwn(null); setManager(null); setPreparation(null);
    setReadProblem(''); setQueueProblem(''); setWaitMessage('');
  }, []);
  const session = useGuestRideBuddyVisibility(clear, false);
  async function refreshBooking() {
    const visit = session.captureVisit(), ticket = ++capacityRead.current;
    const active = () => visit() && ticket === capacityRead.current;
    if (!active()) return;
    setCapacityCheck('reading');
    try {
      await refreshClub({ throwOnError: true });
      if (active()) setCapacityCheck(null);
    } catch {
      if (active()) setCapacityCheck('failed');
    }
  }
  const readQueue = useCallback(async (waitPage: string | null, confirmedPage: string | null) => {
    const current = session.capture(), ticket = ++queueReading.current;
    const active = () => current() && queueReading.current === ticket;
    visiblePage.current = null;
    setManager(null); setQueueProblem('');
    const result = await wait.queue(rideId, waitPage, confirmedPage, current);
    if (!active() || result.status === 'superseded') return;
    if (result.status === 'ready') {
      visiblePage.current = result.view;
      page.current = { wait: waitPage, confirmed: confirmedPage };
      setManager(result.view);
    } else setQueueProblem('Couldn’t check the organiser’s list. Refresh the list to try again.');
  }, [rideId, session, wait]);
  const refresh = async () => {
    if (writing.current || !session.current()) return;
    session.revalidate();
    const current = session.capture();
    await Promise.all([runs ? readQueue(null, null) : undefined, wait.mine(rideId, current).then(result => {
      if (!current() || result.status === 'superseded') return;
      if (result.status === 'ready') installOwn(result.view);
      else setReadProblem('Couldn’t check your waiting-list details. Refresh to try again.');
    })]);
  };
  useLayoutEffect(() => { session.setRefresh(refresh); });
  useLayoutEffect(() => {
    if (previousWait.current !== wait) {
      previousWait.current = wait;
      setDraft({}); setLateFull(false); setCapacityCheck(null); setError(null); setExpectedBooking(null);
    }
    session.clear();
    queueMicrotask(() => { if (session.current()) session.show(); });
    // A replacement hook represents a new account lifetime, even for the same member ID.
  }, [wait, session, runs, setError]);

  if (!ride || !me || !charity) {
    return (
      <Screen>
        <Notice tone="warn" title="No sign-ups">This ride doesn’t take sign-ups.</Notice>
      </Screen>
    );
  }
  const input: SignupInput = {
    riding, pillion: riding && pillion, guests, guestNames: guests > 0 ? guestNames : '', job: job === NO_JOB ? null : job, notes,
  };
  const closed = ride.cancelledAt !== null || signupsClosed(ride, charity, nowIso(), today);
  const counts = charityCounts(ride.id, data);
  const left = placesLeft(ride.id, data);
  const signups = visibleSignups(me, ride.id, data);
  const site = websiteCounts(ride.id, data);
  const fromSite = runs ? websiteSignupsFor(ride.id, data) : [];
  const riders = signups.filter((s) => s.riding);
  const canWithdraw = withdrawCharityProblem(me, ride, data, nowIso()) === null;
  // A reason the form can't help with at all: neither riding alone nor helping alone would go in.
  // (A full ride with jobs still takes helpers; a bad choice shows on save.)
  const plain: SignupInput = { riding: true, pillion: false, guests: 0, guestNames: '', job: null, notes: '' };
  const toRide = signupProblem(me, ride, plain, data, nowIso(), today);
  const toHelp = charity.jobs.length > 0 ? signupProblem(me, ride, { ...plain, riding: false, job: charity.jobs[0] }, data, nowIso(), today) : toRide;
  const blocked = toRide && toHelp && toRide !== RIDE_FULL ? toRide : null;
  const problem = signupProblem(me, ride, input, data, nowIso(), today);
  const waiting = own?.wait?.state === 'waiting';
  const mode: CharityWaitMode = helperOnly(own?.booking) ? 'helper' : 'new';
  const upgrade: CharityWaitUpgrade = { riding: true, pillion: input.pillion, guests };
  const waitParty = mode === 'helper' ? upgrade : input;
  const canOffer = !capacityCheck && !!own && !waiting && (!own.booking || (mode === 'helper' && riding)) && !closed && !blocked &&
    (problem === RIDE_FULL || lateFull) && bikePlaces(waitParty) > 0;
  const occurrence = { startsAt: ride.startsAt, endsAt: ride.endsAt, allDay: ride.allDay, location: ride.location, cause: charity.cause };
  const current = session.capture();
  const applies = () => current() && appliedOwn.current === own;
  const entries = wait.pendingActions(rideId);
  const set = <K extends keyof SignupInput>(key: K) => (value: SignupInput[K]) => {
    if (!current() || writing.current) return;
    setError(null); setLateFull(false); setDraft(previous => ({ ...previous, [key]: value }));
  };
  const signUp = () => {
    if (!applies() || reconcile || capacityCheck || writing.current) return;
    setCapacityCheck(null);
    run(async () => {
      if (problem) throw new Error(problem);
      try { await signUpCharity(ride.id, input); }
      catch (error) { if (current() && error instanceof Error && error.message === RIDE_FULL) setLateFull(true); throw error; }
      setDraft({}); setPreparation(null);
      setExpectedBooking(previous => previous === expectedBooking ? null : previous);
      if (input.riding && formOpen && session.current() && previousWait.current === wait) navigation.navigate('RideParticipation', { rideId: ride.id });
    });
  };
  async function prepare() {
    if (!current() || writing.current) return;
    writing.current = true; setWaitBusy(true); setPreparation(null); setWaitMessage('');
    try {
      const result = await wait.beginWait(rideId, mode, current);
      if (!current() || result.status === 'superseded') return;
      if (result.status === 'ready' && result.view.mode === mode && sameWaitOccurrence(result.view.occurrence, occurrence)) setPreparation(result.view);
      else setWaitMessage('Couldn’t check these event details. Refresh before confirming your request.');
    } finally { writing.current = false; setWaitBusy(false); }
  }
  async function act(send: () => Promise<CharityWaitActionResult<CharityWaitOwnView | CharityWaitManagerView>>, managerAction = false) {
    if (!current() || writing.current) return;
    writing.current = true; setWaitBusy(true); setPreparation(null); setWaitMessage('');
    appliedOwn.current = null; setOwn(null);
    if (managerAction) { visiblePage.current = null; setManager(null); }
    let readOwn = managerAction;
    try {
      const result = await send();
      if (!current()) return;
      readOwn ||= result.status !== 'checked';
      if (result.status === 'checked') {
        if ('items' in result.current) {
          if (runs) {
            visiblePage.current = result.current;
            page.current = { wait: null, confirmed: null };
            setManager(result.current);
          }
          const history = result.outcome === 'full' ? 'The earlier attempt found too few places. ' :
            result.outcome === 'changed' ? 'The earlier attempt found that the request had changed. ' : '';
          const currentBookingMessage = result.current.check.state === 'present' ?
            'The current booking has ' + bikePlaceText(bikePlaces(result.current.check.party)) + '.' :
            'There is no current booking for that request.';
          setWaitMessage(history + currentBookingMessage);
        } else installOwn(result.current);
      } else if (result.status === 'receiptOnly') setWaitMessage(waitReceiptMessage(result.outcome));
      else if (result.status === 'refused') {
        setWaitMessage(result.message);
        if (result.message === CHARITY_WAIT_FITS) {
          setLateFull(false);
          await refreshBooking();
        }
      } else if (result.status === 'unknown') setWaitMessage('Couldn’t confirm the result. Check your previous action.');
    } finally {
      writing.current = false; setWaitBusy(false);
      if (!current() && session.current()) void refresh();
      else if (readOwn && current()) void wait.mine(rideId, current).then(result => {
        if (current() && result.status === 'ready') installOwn(result.view);
      });
    }
  }
  const share = async () => {
    setShareError(null);
    try {
      await Share.share({ message: charityListText(me, ride, data) });
    } catch {
      setShareError('Couldn’t open sharing on this device.');
    }
  };
  // The Riding list shows in full; the helper lists, with their notes, keep two lines.
  const row = (s: CharitySignup, i: number, list: CharitySignup[], subtitle: string, lines?: 'all') => {
    const m = data.members.find((x) => x.id === s.memberId);
    return (
      <ListRow
        key={s.memberId}
        last={i === list.length - 1}
        left={<Avatar text={m ? initials(m) : '?'} size={40} />}
        title={m ? displayName(m) : memberName(s.memberId, data.members)}
        subtitle={subtitle}
        lines={lines}
        onPress={m ? () => navigation.navigate('MemberDetail', { memberId: m.id }) : undefined}
      />
    );
  };

  return (
    <Screen>
      <Stack gap={space.sm}>
        <H2>{ride.title}</H2>
        <Row style={{ gap: space.md, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <IconBadge icon="heart" />
          <View style={{ flex: 1, gap: 2 }}>
            <Label>Raising money for</Label>
            <Text style={styles.cause}>{charity.cause}</Text>
          </View>
        </Row>
        <Row style={{ gap: 6 }}>
          {closed ? <Chip label="Closed" tone="steel" /> : charity.closesOn ? <Chip label={`Closes ${formatAuDate(charity.closesOn)}`} tone="warn" /> : null}
          {left !== null ? <Chip label={placesText(left)} tone={left === 0 ? 'warn' : 'steel'} /> : null}
          <Chip label="Open to all members" tone="steel" />
          {charity.website ? <Chip label="On the website" tone="steel" icon="globe-outline" /> : null}
        </Row>
      </Stack>

      {formOpen && own?.booking?.riding ? <Card>
        <Body strong>Each person signs in separately</Body>
        <Small>Book the places on your bike below. Each adult completes their own declaration. A parent or guardian completes one for each child.</Small>
        <Button label="Open my ride sign-in" onPress={() => {
          if (applies()) navigation.navigate('RideParticipation', { rideId: ride.id });
        }} />
      </Card> : participation.error ? <Button label="Retry ride sign-in" kind="secondary" onPress={participation.retry} /> : null}
      {runs ? <Button label="Sign-in desk" icon="clipboard-outline" kind="secondary"
        onPress={() => navigation.navigate('ParticipationDesk', { rideId: ride.id })} /> : null}

      {charity.about ? (
        <Card>
          <Body selectable>{charity.about}</Body>
        </Card>
      ) : null}
      <Row style={{ gap: space.sm, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Ionicons name="cash-outline" size={16} color={colors.boneMute} style={{ marginTop: 1 }} />
        <Small style={{ flex: 1 }}>{DONATIONS_LATER}</Small>
      </Row>

      <Stack gap={space.sm}>
        <SectionTitle title={currentBooking ? 'Your sign-up' : 'Sign up'} />
        {own?.booking?.riding && mine && ridingNotGoing(ride.id, me, data) ? (
          <Notice tone="warn">You’re signed up to ride, but your ride answer isn’t Going. Say Going on the ride too.</Notice>
        ) : null}
        {reconcile ? <>
          <Notice>Refresh the sign-up details before making changes.</Notice>
          <Button label="Refresh sign-up details" kind="secondary" busy={busy} onPress={() => {
            if (applies()) void run(refreshClub);
          }} />
          <ErrorLine error={error} />
        </> : closed || blocked ? (
          <Notice>{closed ? 'Sign-ups have closed.' : blocked}</Notice>
        ) : (
          <Card>
            <Toggle label="I’m riding" value={riding} onChange={set('riding')} />
            {riding ? <Toggle label="Bringing a pillion" value={pillion} onChange={set('pillion')} /> : null}
            <Stepper label="Guests" value={guests} max={MAX_GUESTS} onChange={set('guests')} />
            <Small>Friends coming along who aren’t in the app. They count towards the places.</Small>
            {guests > 0 ? (
              <Field label="Guests’ names" value={guestNames} onChangeText={set('guestNames')} placeholder="So the organisers have them" hint={`Optional. ${MAX_GUEST_NAMES} characters at most.`} />
            ) : null}
            {charity.jobs.length > 0 ? (
              <Choices<string>
                label="Helping with"
                options={[{ value: NO_JOB, label: 'Not helping' }, ...charity.jobs.map((j) => ({ value: j, label: j }))]}
                value={job ?? NO_JOB}
                onChange={set('job')}
              />
            ) : null}
            <Field label="Notes" value={notes} onChangeText={set('notes')} placeholder="Arriving late, bringing the trailer" multiline hint={`Optional. ${MAX_SIGNUP_NOTES} characters at most.`} />
            <ErrorLine error={error} />
            {capacityCheck ? <>
              <Small>{capacityCheck === 'reading' ? 'Checking available places…' : 'Couldn’t refresh the available places. Your booking details are still here.'}</Small>
              <Button label="Refresh sign-up details" kind="secondary" busy={capacityCheck === 'reading'} onPress={() => { if (current()) void refreshBooking(); }} />
            </> : problem !== RIDE_FULL ? <Button label={currentBooking ? 'Save changes' : 'Sign up'} icon="checkmark" busy={busy} disabled={waitBusy} onPress={signUp} /> :
              <Small>There aren’t enough bike places for this party.</Small>}
            {canOffer && !entries.length ? preparation ?
              <CharityWaitConsent key={JSON.stringify([preparation.handle, waitParty])} preparation={preparation} party={waitParty}
                busy={busy || waitBusy} current={current}
                submit={() => act(() => wait.submitWait(rideId, preparation.handle, waitParty, true, current))} /> :
              <Button label="Review waiting-list request" kind="secondary" busy={waitBusy} disabled={busy} onPress={prepare} /> : null}
          </Card>
        )}
        {!reconcile && savedSignup && canWithdraw ? (
          <ConfirmButton label="Withdraw" confirmLabel="Yes, withdraw" kind="secondary" onConfirm={() => {
            if (applies()) void withdrawing.run(async () => {
              await withdrawCharity(ride.id);
              setExpectedBooking(previous => previous === expectedBooking ? null : previous);
            });
          }} />
        ) : null}
        <ErrorLine error={withdrawing.error} />
        <WaitMessage message={readProblem} />
        <WaitMessage message={waitMessage} />
        {own?.wait?.state === 'waiting' && !entries.length ? <Card key={own.wait.selection}>
          <Body strong>{own.wait.mode === 'helper' && own.booking ? 'Helper job booked · waiting for bike places' :
            'On the waiting list · no bike places booked'}</Body>
          <Small>{bikePlaceText(own.wait.places)}{own.wait.job ? ' · Helping with ' + own.wait.job : ''}</Small>
          <ConfirmCharityWait label="Withdraw waiting-list request" confirmLabel="Yes, withdraw request"
            description={own.booking ? 'Your existing sign-up stays in place.' : 'Your request for these places will be removed.'}
            disabled={waitBusy} confirm={() => {
              const row = own.wait;
              if (row?.state === 'waiting') void act(() => wait.withdrawWait(rideId, row.selection, current));
            }} />
        </Card> : null}
        {own?.wait?.state === 'closed' ? <Small>Your earlier waiting-list request has closed.</Small> : null}
        {own?.wait?.state === 'withdrawn' ? <Small>Waiting-list request withdrawn.{own.booking?.job ? ' Your helper job is still booked: ' + own.booking.job + '.' : ''}</Small> : null}
        {own?.wait?.state === 'promoted' && own.booking ? <Notice title="Current sign-up">
          {bikePlaceText(bikePlaces(own.booking)) + ' booked' + (own.booking.job ? ' · Helping with ' + own.booking.job : '')}
        </Notice> : null}
        <CheckPreviousWaitAction entries={entries} busy={waitBusy} retry={handle => {
          const promotion = entries.some(entry => entry.handle === handle && entry.kind === 'promote');
          void act(() => wait.retryPending(rideId, handle, current), promotion);
        }} />
        <Button label="Refresh waiting-list status" kind="quiet" disabled={waitBusy} onPress={refresh} />
      </Stack>

      <Stack gap={space.sm}>
        <SectionTitle title="Riding" action={<Text style={styles.count}>{counts.riding}</Text>} />
        {counts.riding + counts.helping > 0 ? <Small>{`${countsLine(counts, site)}. ${counts.people} on bikes.`}</Small> : null}
        {!runs ? <Small>The organisers and the boards see who’s coming; the numbers are everyone’s.</Small> : null}
        {riders.length === 0 ? (
          runs ? <Small>Nobody yet.</Small> : null
        ) : (
          <Card style={{ padding: 0, gap: 0 }}>{riders.map((s, i, list) => row(s, i, list, subtitleOf(s), 'all'))}</Card>
        )}
      </Stack>

      {/* Helpers by job: the whole list for whoever runs the sign-ups; otherwise only the rows the
          viewer can see (their own, or their chapter's as a board member), with no count to mislead. */}
      {charity.jobs.map((j) => {
        const helpers = signups.filter((s) => s.job === j);
        if (!runs && helpers.length === 0) return null;
        return (
          <Stack key={j} gap={space.sm}>
            <SectionTitle title={j} action={runs ? <Text style={styles.count}>{helpers.length}</Text> : undefined} />
            {helpers.length === 0 ? (
              <Small>Nobody yet.</Small>
            ) : (
              <Card style={{ padding: 0, gap: 0 }}>
                {helpers.map((s, i, list) => row(s, i, list, [s.riding ? 'Riding too' : 'Helping only', s.notes || null].filter(Boolean).join(' · ')))}
              </Card>
            )}
          </Stack>
        );
      })}

      {runs && (charity.website || fromSite.length > 0) ? (
        <Stack gap={space.sm}>
          <SectionTitle title="From the website" action={<Text style={styles.count}>{fromSite.length}</Text>} />
          <Small>People who signed up on rustnutssmc.com.au. Only the organisers see their details.</Small>
          {fromSite.length === 0 ? (
            <Small>Nobody yet.</Small>
          ) : (
            <Card style={{ padding: 0, gap: 0 }}>
              {fromSite.map((w, i) => (
                <WebsiteRow
                  key={w.id}
                  signup={w}
                  last={i === fromSite.length - 1}
                  canRemove={removeWebsiteSignupProblem(me, w, data, nowIso()) === null}
                  busy={removing.busy}
                  onRemove={() => removing.run(() => removeWebsiteSignup(w.id))}
                />
              ))}
            </Card>
          )}
          <ErrorLine error={removing.error} />
        </Stack>
      ) : null}

      {runs ? (
        <Stack gap={space.sm}>
          <SectionTitle title="Run it" />
          <H2>Waiting list</H2>
          <Small>Choose a party that fits and confirm the booking. Opening space leaves requests waiting.</Small>
          <WaitMessage message={queueProblem} />
          {manager ? <>
            {manager.items.length === 0 ? <Small>No groups are waiting on this page.</Small> : null}
            {manager.items.map(({ request, label, source, canPromote }) => <Card key={request.selection}>
              <Body strong>{label}</Body>
              <Small>{bikePlaceText(request.places)} · {source === 'member' ? 'Member' : 'Guest'}{request.job ? ' · Helping with ' + request.job : ''}</Small>
              {canPromote ? <ConfirmCharityWait label={'Book ' + bikePlaceText(request.places)}
                confirmLabel={'Yes, book ' + bikePlaceText(request.places)} detail={label}
                description={'Book ' + bikePlaceText(request.places) + ' for ' + label + (request.job ? ' · ' + request.job : '') + '?'}
                disabled={waitBusy || entries.length > 0} confirm={() => {
                  if (visiblePage.current === manager) void act(() => wait.promoteWait(rideId, request.selection, current), true);
                }} /> : <Small>Too few places for this group.</Small>}
            </Card>)}
            {manager.nextCursor ? <Button label="Next waiting groups" kind="secondary" disabled={waitBusy} onPress={() => {
              if (current() && visiblePage.current === manager) void readQueue(manager.nextCursor, page.current.confirmed);
            }} /> : null}
            <H2>Confirmed sign-ups</H2>
            {manager.confirmed.length === 0 ? <Small>No confirmed sign-ups on this page.</Small> : manager.confirmed.map(({ label, source, party }, index) =>
              <Body key={index}>{label} · {source === 'member' ? 'Member' : 'Guest'} · {bikePlaceText(bikePlaces(party))}
                {party.job ? ' · Helping with ' + party.job : ''}</Body>)}
            {manager.nextConfirmedCursor ? <Button label="Next confirmed sign-ups" kind="secondary" disabled={waitBusy} onPress={() => {
              if (current() && visiblePage.current === manager) void readQueue(page.current.wait, manager.nextConfirmedCursor);
            }} /> : null}
          </> : !queueProblem ? <Small>Checking the organiser’s list…</Small> : null}
          <Button label="Refresh organiser’s list" kind="secondary" disabled={waitBusy} onPress={() => {
            if (current() && !writing.current) void readQueue(null, null);
          }} />
          <Button label="Share the list" icon="share-outline" kind="secondary" onPress={share} />
          {shareError ? <Notice tone="danger">{shareError}</Notice> : null}
          {saveCharityProblem(me, ride, { cause: charity.cause, about: '', closesOn: charity.closesOn, places: null, jobs: charity.jobs }, data, nowIso()) === null ? (
            <Button label="Edit sign-ups" icon="create-outline" kind="secondary" onPress={() => navigation.navigate('EditCharity', { rideId: ride.id })} />
          ) : null}
        </Stack>
      ) : null}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Running the sign-ups
// ---------------------------------------------------------------------------

export function EditCharityScreen({ route: nav, navigation }: RootScreen<'EditCharity'>) {
  const { me, data, saveCharity } = useClub();
  const ride = data.rides.find((r) => r.id === nav.params.rideId);
  const charity = ride ? charityFor(ride.id, data) : undefined;
  const [cause, setCause] = useState(charity?.cause ?? '');
  const [about, setAbout] = useState(charity?.about ?? '');
  const [closesText, setClosesText] = useState(formatAuDate(charity?.closesOn ?? null));
  const [places, setPlaces] = useState(charity?.places ? String(charity.places) : '');
  const [jobsText, setJobsText] = useState((charity?.jobs ?? []).join('\n'));
  const [website, setWebsite] = useState(charity?.website ?? false);
  const { busy, error, setError, run } = useAction();
  if (!ride || !me) {
    return (
      <Screen>
        <Notice tone="warn" title="Ride not found">It may have come off the club calendar.</Notice>
      </Screen>
    );
  }
  const closesTyped = closesText.trim();
  const closesOn = closesTyped ? parseAuDate(closesTyped) : null;
  const closesError = closesTyped.length >= 10 && !closesOn ? 'Use DD/MM/YYYY, like 01/03/2027.' : null;
  const placesTyped = places.trim();
  const placesNumber = placesTyped ? (/^\d+$/.test(placesTyped) ? Number(placesTyped) : Number.NaN) : null;
  const input = { cause, about, closesOn, places: placesNumber, jobs: jobsText.split('\n'), website };
  const set = <T,>(fn: (v: T) => void) => (v: T) => { setError(null); fn(v); };
  const save = () =>
    run(async () => {
      // A half-typed day is refused, never saved as no closing day.
      if (closesTyped && !closesOn) throw new Error('Use DD/MM/YYYY, like 01/03/2027.');
      const problem = saveCharityProblem(me, ride, input, data, nowIso());
      if (problem) throw new Error(problem);
      await saveCharity(ride.id, input);
    }, () => (charity ? navigation.goBack() : navigation.replace('Charity', { rideId: ride.id })));

  return (
    <Screen>
      <Stack gap={space.sm}>
        <H2>{ride.title}</H2>
        <Small>Members sign up to ride, bring a pillion or friends, or help on the day. You get the list to send the organisers.</Small>
      </Stack>
      <Card>
        <Field label="Raising money for" value={cause} onChangeText={set(setCause)} placeholder="Royal Children’s Hospital" maxLength={MAX_CAUSE + 20} hint={`${MAX_CAUSE} characters at most.`} />
        <Field label="About" value={about} onChangeText={set(setAbout)} multiline placeholder="What to bring, where the money goes, who’s running it" hint={`Optional. ${MAX_ABOUT} characters at most.`} />
        <Field
          label="Sign-ups close"
          value={closesText}
          onChangeText={(t) => { setError(null); setClosesText(typeDate(t)); }}
          placeholder="DD/MM/YYYY"
          inputMode="numeric"
          maxLength={10}
          error={closesError}
          hint="Optional. Open until the end of that day, and never past the ride’s start."
        />
        <Field label="Places" value={places} onChangeText={set(setPlaces)} inputMode="numeric" keyboardType="number-pad" maxLength={4} placeholder="60" hint="Optional. People on bikes, counting pillions and guests." />
        <Field
          label="Helper jobs"
          value={jobsText}
          onChangeText={set(setJobsText)}
          multiline
          placeholder={'BBQ\nMarshal\nCollection bucket'}
          hint={`Optional. One per line, up to ${MAX_JOBS}. A job stays while someone’s on it.`}
        />
        <Toggle
          label="Take sign-ups from the website"
          description="Shows the ride, the cause and the jobs on rustnutssmc.com.au so friends and other clubs can sign up. Their details go only to the organisers."
          value={website}
          onChange={set(setWebsite)}
        />
      </Card>
      <ErrorLine error={error} />
      <Button label={charity ? 'Save sign-ups' : 'Take sign-ups'} icon="checkmark" busy={busy} onPress={save} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  count: { fontFamily: fonts.stencil, fontSize: 16, color: colors.boneMute },
  countsLine: { fontFamily: fonts.stencil, fontSize: 14, letterSpacing: 0.4, color: colors.boneDim },
  cause: { fontFamily: fonts.stencil, fontSize: 19, lineHeight: 26, letterSpacing: 0.6, color: colors.bone },
  stepButton: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webRow: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  webRowLine: { borderBottomWidth: 1, borderBottomColor: colors.line },
  stepValue: { fontFamily: fonts.stencil, fontSize: 22, minWidth: 36, textAlign: 'center', color: colors.bone },
});
