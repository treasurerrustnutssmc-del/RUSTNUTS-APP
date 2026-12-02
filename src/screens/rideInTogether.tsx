import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { isConnectionProblem } from '../data/friendlyError';
import { cancelRideIn, listRideIns, offerRideIn, setRideInJoined } from '../data/rideInTogether';
import { isApprovedMember } from '../domain/access';
import { typeDate, weekday } from '../domain/dates';
import { memberName } from '../domain/profile';
import { activeCall, callTitle } from '../domain/rideCalls';
import { rideInDetailsProblem, rideInOfferOpen, rideInOpen, type RideInContext, type RideInOffer } from '../domain/rideInTogether';
import { typeTime } from '../domain/ridePlan';
import { answersClose, melbourneDate, melbourneDateShown, melbourneTime } from '../domain/rides';
import type { Member } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { colors, space, type } from '../theme';
import { Body, Button, Card, Chip, ConfirmButton, Field, H1, H2, Ionicons, Notice, Row, Screen, Small, Stack } from '../ui/primitives';
import { prepareRideInPost, rideInChangeMessage, type RideInChange, type RideInFailure, type RideInPost } from './rideInTogetherUi';

type MemberContext = RideInContext & { me: Member };

const dayShown = (iso: string) => `${weekday(melbourneDate(iso))} ${melbourneDateShown(iso)}`;
const asError = (e: unknown) => e instanceof Error ? e : new Error('Something went wrong. Try again.');

export function RideInTogetherScreen({ route, navigation }: RootScreen<'RideInTogether'>) {
  const { me, data, isDemo } = useClub();
  const ride = data.rides.find(r => r.id === route.params.rideId);
  const ctx = useMemo(() => isApprovedMember(me) && ride ? { me, ride, data } : null, [me, ride, data]);
  if (!ctx) return <Screen><Notice tone="warn">This ride’s meet-ups are unavailable.</Notice></Screen>;
  // Private lists, unsent places and in-flight responses belong to this viewer and this ride.
  return <MemberMeetups key={JSON.stringify([isDemo, ctx.me.id, ctx.ride.id])} ctx={ctx} isDemo={isDemo}
    openGuests={() => navigation.navigate('GuestMeetupReview', { rideId: ctx.ride.id })} />;
}

function MemberMeetups({ ctx, isDemo, openGuests }: { ctx: MemberContext; isDemo: boolean; openGuests: () => void }) {
  const { me, ride, data } = ctx;
  const [offers, setOffers] = useState<RideInOffer[] | null>(null);
  const [readError, setReadError] = useState<Error | null>(null);
  const [failure, setFailure] = useState<RideInFailure | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const writing = useRef(false);
  const readNumber = useRef(0);
  const focused = useRef(false);
  const latest = useRef(ctx);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!focused.current) return;
    const read = ++readNumber.current;
    setNow(new Date());
    try {
      const result = await listRideIns(isDemo, latest.current);
      if (read !== readNumber.current) return;
      setOffers(result);
      setReadError(null);
      // A lost post reply can still be confirmed by reading back the host’s offer.
      if (result.some(o => o.hostId === latest.current.me.id && !o.cancelledAt && Date.parse(o.departsAt) > Date.now())) {
        setEditing(false);
      }
    } catch (e) {
      if (read === readNumber.current) setReadError(asError(e));
    }
  }, [isDemo]);

  useFocusEffect(useCallback(() => {
    latest.current = ctx;
    focused.current = true;
    void load();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => {
      focused.current = false;
      readNumber.current += 1;
      sub.remove();
    };
  }, [load, ctx]));

  // Update at the cut-off even if the person stays on the screen without touching it.
  useEffect(() => {
    const boundaries = [answersClose(ride), ...(offers ?? []).map(o => Date.parse(o.departsAt))];
    const next = Math.min(...boundaries.filter(t => t > now.getTime()));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(new Date()), Math.max(1, Math.min(next - Date.now(), 86_400_000)));
    return () => clearTimeout(timer);
  }, [now, ride, offers]);

  const rideOpen = rideInOpen(ctx, now);
  const hosting = offers?.some(o => o.hostId === me.id && !o.cancelledAt && Date.parse(o.departsAt) > now.getTime());
  const canHost = rideOpen && !hosting && offers !== null;
  const showForm = canHost && editing;
  const call = activeCall(ride.id, data);
  const changeMessage = rideInChangeMessage(failure, offers ?? [], me.id);

  const post = async (details: RideInPost) => {
    if (writing.current) return;
    writing.current = true;
    setBusy('post');
    try {
      await offerRideIn(isDemo, ctx, details.requestId, details.place, details.departsAt);
      setEditing(false);
    } finally {
      await load();
      setBusy(null);
      writing.current = false;
    }
  };

  const changeOffer = async (change: RideInChange) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(change.offerId);
    setFailure(null);
    try {
      if (change.kind === 'cancel') await cancelRideIn(isDemo, ctx, change.offerId);
      else await setRideInJoined(isDemo, ctx, change.offerId, change.kind === 'join');
    } catch (e) {
      setFailure({ change, error: asError(e) });
    } finally {
      await load();
      setBusy(null);
      writing.current = false;
    }
  };

  return (
    <Screen onRefresh={load} scrollToTopKey={changeMessage || showForm}>
      <Stack gap={space.xs}>
        <H1>{ride.title}</H1>
        <Small>{ride.allDay
          ? `All-day ride · Starts ${dayShown(ride.startsAt)}`
          : `Ride starts ${dayShown(ride.startsAt)} at ${melbourneTime(ride.startsAt)} Melbourne time.`}</Small>
        <Small>Meeting here is separate from your ride RSVP.</Small>
      </Stack>
      {data.charityRides?.some(c => c.rideId === ride.id && c.website) && (ride.source === 'feed' || ride.website) ?
        <Button label="Welcome event guests" kind="secondary" onPress={openGuests} /> : null}

      {!rideOpen ? (
        <Notice tone="warn" title={ride.cancelledAt ? 'Ride called off' : call ? callTitle(call) : 'Meet-ups closed'}>
          This ride is closed to new meet-ups and riders joining.
        </Notice>
      ) : null}
      {readError ? (
        <Stack gap={space.sm}>
          <View accessibilityRole="alert" accessibilityLiveRegion="polite">
            <Notice tone="warn" title="Couldn’t refresh meet-ups">{readError.message}</Notice>
          </View>
          <Button label="Retry refresh" icon="refresh" kind="secondary" onPress={() => void load()} />
        </Stack>
      ) : null}
      {changeMessage ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Notice tone="warn">{changeMessage}</Notice>
        </View>
      ) : null}
      {offers === null && !readError ? <Small>Loading meet-ups…</Small> : null}
      {showForm ? (
        <HostForm ctx={ctx} onPost={post} onCancel={() => setEditing(false)} busy={busy !== null} offline={!!readError} />
      ) : (
        <>
          {offers?.length === 0 && rideOpen && !readError ? (
            <Notice title="No meet-ups yet">Offer a public spot where other members can meet you to ride in together.</Notice>
          ) : null}
          {offers?.map(offer => (
            <MeetupCard key={offer.id} ctx={ctx} offer={offer} now={now} blocked={busy !== null || !!readError}
              busy={busy === offer.id} failure={failure?.change.offerId === offer.id ? failure : null}
              onChange={changeOffer} />
          ))}
          {canHost ? (
            <Button label="Offer a meet-up" icon="add" kind={offers?.length ? 'secondary' : 'primary'}
              disabled={busy !== null || !!readError} onPress={() => { setFailure(null); setEditing(true); }} />
          ) : null}
          {offers !== null && !readError ? (
            <Button label="Refresh meet-ups" icon="refresh" kind="quiet" disabled={busy !== null} onPress={() => void load()} />
          ) : null}
        </>
      )}
    </Screen>
  );
}

function HostForm({ ctx, onPost, onCancel, busy, offline }: {
  ctx: MemberContext;
  onPost: (post: RideInPost) => Promise<void>;
  onCancel: () => void;
  busy: boolean;
  offline: boolean;
}) {
  const [place, setPlace] = useState('');
  const [date, setDate] = useState(() => melbourneDateShown(ctx.ride.startsAt));
  const [time, setTime] = useState('');
  const [error, setError] = useState<Error | null>(null);
  const previous = useRef<RideInPost | null>(null);
  const submit = async () => {
    if (busy || offline) return;
    const details = prepareRideInPost(place, date, time, previous.current);
    if (typeof details === 'string') { setError(new Error(details)); return; }
    const problem = rideInDetailsProblem(ctx, details.place, details.departsAt, new Date());
    if (problem) { setError(new Error(problem)); return; }
    previous.current = details;
    setError(null);
    try { await onPost(details); }
    catch (e) { setError(asError(e)); }
  };
  return (
    <Card>
      <H2>Offer a meet-up</H2>
      <Field label="Public meeting place" placeholder="e.g. Ballan station car park" value={place} editable={!busy}
        onChangeText={text => { setPlace(text); setError(null); }}
        hint="Choose a public spot, such as a servo or station. Any club member who opens this ride can see it." />
      <Field label="Departure date" placeholder="DD/MM/YYYY" value={date} editable={!busy} maxLength={10} inputMode="numeric"
        onChangeText={text => { setDate(typeDate(text)); setError(null); }} />
      <Field label="Departure time (Melbourne)" placeholder="07:45" value={time} editable={!busy} maxLength={5} inputMode="numeric"
        onChangeText={text => { setTime(typeTime(text)); setError(null); }}
        hint={ctx.ride.allDay ? 'Use 24-hour time. Leave before the end of the ride’s first day.' : 'Use 24-hour time. Leave before the club ride starts.'} />
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite"><Notice tone="danger">{error.message}</Notice></View>
      ) : null}
      <Button label={error && isConnectionProblem(error) ? 'Retry post' : 'Post meet-up'} icon="location-outline" busy={busy}
        disabled={offline} onPress={() => void submit()} />
      <Button label="Cancel" kind="quiet" onPress={onCancel} disabled={busy} />
    </Card>
  );
}

function MeetupCard({ ctx, offer, now, blocked, busy, failure, onChange }: {
  ctx: MemberContext;
  offer: RideInOffer;
  now: Date;
  blocked: boolean;
  busy: boolean;
  failure: RideInFailure | null;
  onChange: (change: RideInChange) => Promise<void>;
}) {
  const host = offer.hostId === ctx.me.id;
  const joined = offer.guests.includes(ctx.me.id);
  const open = rideInOfferOpen(ctx, offer, now);
  const past = Date.parse(offer.departsAt) <= now.getTime();
  const name = (id: string) => memberName(id, ctx.data.members);
  const act = (kind: RideInChange['kind']) => { void onChange({ kind, offerId: offer.id }); };
  const action: RideInChange['kind'] | null = host && !offer.cancelledAt ? 'cancel' : joined ? 'leave' : open ? 'join' : null;
  const canRetry = failure && failure.change.kind === action && isConnectionProblem(failure.error);
  const which = `at ${offer.place} with ${name(offer.hostId)}, ${dayShown(offer.departsAt)} at ${melbourneTime(offer.departsAt)}`;
  return (
    <Card>
      <Stack gap={space.xs}>
        <H2>{offer.place}</H2>
        <Body>{host ? 'You’re hosting' : `Hosted by ${name(offer.hostId)}`}</Body>
      </Stack>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Ionicons name="time-outline" size={20} color={colors.boneMute} />
        <View style={{ flex: 1 }}>
          <Text style={type.name}>{dayShown(offer.departsAt)} · {melbourneTime(offer.departsAt)}</Text>
          <Small>Melbourne departure</Small>
        </View>
      </View>
      {offer.cancelledAt || !open || joined ? (
        <Row style={{ gap: space.sm }}>
          {offer.cancelledAt ? <Chip label="Called off" tone="warn" /> : !open ? <Chip label={past ? 'Departure time passed' : 'Closed'} /> : null}
          {joined && !offer.cancelledAt ? <Chip label="You’re meeting here" tone="ok" icon="checkmark" /> : null}
        </Row>
      ) : null}
      {host ? (
        <Stack gap={space.xs}>
          <Small>{offer.cancelledAt || past ? 'Signed up to meet you' : 'Meeting you there'}</Small>
          <Text style={type.name}>{offer.guests.length ? offer.guests.map(name).sort().join(', ') : 'Nobody yet'}</Text>
        </Stack>
      ) : null}
      {canRetry ? (
        <Button label="Retry" accessibilityLabel={`Retry ${failure.change.kind} ${which}`} busy={busy} disabled={blocked} onPress={() => act(failure.change.kind)} />
      ) : action === 'cancel' ? (
        <ConfirmButton label="Call off meet-up" confirmLabel="Yes, call it off" kind="secondary"
          accessibilityLabel={`Call off meet-up at ${offer.place}`} confirmAccessibilityLabel={`Yes, call it off at ${offer.place}`}
          confirmNote="Members who joined will see that this meet-up is called off." disabled={blocked} onConfirm={() => act('cancel')} />
      ) : action === 'leave' ? (
        <Button label="Leave meet-up" accessibilityLabel={`Leave meet-up ${which}`} kind="secondary" busy={busy} disabled={blocked} onPress={() => act('leave')} />
      ) : action === 'join' ? (
        <Button label="Meet you there" accessibilityLabel={`Meet you there ${which}`} icon="checkmark" busy={busy} disabled={blocked} onPress={() => act('join')} />
      ) : null}
    </Card>
  );
}
