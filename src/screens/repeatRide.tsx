import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { formatAuDate } from '../domain/dates';
import { RIDE_CATEGORY_LABEL } from '../domain/labels';
import { managesAnyCategory } from '../domain/newRide';
import { repeatedStops, type PastRide, type RepeatRideAttempt, type RepeatRideSource } from '../domain/repeatRide';
import { pastRideAuthorityKey } from './repeatRideUi';
import { lastDay, melbourneDate, melbourneTime } from '../domain/rides';
import { STOP_LABEL } from '../domain/ridePlan';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, ListRow, Notice, Screen, SectionTitle, Small } from '../ui/primitives';

/** A bounded historical read; old crew, guests, declarations and bookings never enter ClubData. */
export function PastRidesScreen({ navigation }: RootScreen<'PastRides'>) {
  const { me, data } = useClub();
  if (!managesAnyCategory(me, data)) return <Screen><Notice title="Ride managers only">Only the board, ride committee or NEC can reuse rides.</Notice></Screen>;
  // A changed category set immediately removes all old rows, even before effects or late page reads settle.
  return <PastRideList key={pastRideAuthorityKey(me, data)} navigation={navigation} />;
}

function PastRideList({ navigation }: Pick<RootScreen<'PastRides'>, 'navigation'>) {
  const { me, data, listPastRides } = useClub();
  const load = useRef(listPastRides);
  useEffect(() => { load.current = listPastRides; }, [listPastRides]);
  const [page, setPage] = useState({ owner: '', rows: [] as PastRide[], more: false, loading: true, error: null as string | null });
  const [reload, setReload] = useState(0);
  const pending = useRef(false);
  const generation = useRef(0);
  const allowed = managesAnyCategory(me, data);
  const owner = me?.id ?? '';
  useEffect(() => {
    const ticket = ++generation.current;
    if (!owner || !allowed) return;
    pending.current = true;
    void load.current(null).then(rows => {
      if (ticket === generation.current) setPage({ owner, rows, more: rows.length === 30, loading: false, error: null });
    }).catch((e: Error) => {
      if (ticket === generation.current) setPage({ owner, rows: [], more: false, loading: false, error: e.message });
    }).finally(() => { if (ticket === generation.current) pending.current = false; });
    return () => { generation.current = ticket + 1; };
  }, [owner, allowed, reload]);
  const more = async () => {
    if (pending.current || !page.rows.length) return;
    const ticket = generation.current;
    pending.current = true;
    setPage(p => ({ ...p, loading: true, error: null }));
    try {
      const rows = await load.current(page.rows.at(-1)!);
      if (ticket === generation.current) setPage(p => ({ ...p, rows: [...p.rows, ...rows.filter(r => !p.rows.some(old => old.id === r.id))], more: rows.length === 30, loading: false }));
    } catch (e) {
      if (ticket === generation.current) setPage(p => ({ ...p, loading: false, error: (e as Error).message }));
    } finally { if (ticket === generation.current) pending.current = false; }
  };
  if (!allowed) return <Screen><Notice title="Ride managers only">Only the board, ride committee or NEC can reuse rides.</Notice></Screen>;
  if (page.owner !== owner) return <Screen><Small>Loading past rides…</Small></Screen>;
  return <Screen>
    <Body>Choose a past ride to do again. You’ll set a new date and review the details before creating it.</Body>
    {page.rows.length ? <Card style={{ padding: 0, gap: 0 }}>{page.rows.map((ride, index) => <ListRow key={ride.id}
      title={ride.title} subtitle={`${formatAuDate(melbourneDate(ride.startsAt))} · ${RIDE_CATEGORY_LABEL[ride.category]}${ride.cancelledAt ? ' · Called off' : ''}`}
      last={index === page.rows.length - 1} onPress={() => navigation.navigate('EditRide', { repeatOf: ride.id })} />)}</Card> : !page.loading && !page.error ?
      <Notice title="No past rides to reuse">Past rides you currently manage will appear here. You can also choose Do this again on a current ride.</Notice> : null}
    {page.loading ? <Small>Loading past rides…</Small> : null}
    <View accessibilityLiveRegion="polite">{page.error ? <Notice tone="danger">{page.error}</Notice> : null}</View>
    {page.error ? <Button label="Try again" kind="secondary" onPress={() => {
      if (page.rows.length) void more();
      else { setPage(p => ({ ...p, loading: true, error: null })); setReload(n => n + 1); }
    }} /> : null}
    {page.more && !page.error ? <Button label="Load older rides" kind="secondary" busy={page.loading} onPress={() => void more()} /> : null}
  </Screen>;
}

export function RepeatRideLoader({ rideId, children }: { rideId: string; children: (source: RepeatRideSource) => React.ReactNode }) {
  const { repeatRideSource } = useClub();
  const load = useRef(repeatRideSource);
  useEffect(() => { load.current = repeatRideSource; }, [repeatRideSource]);
  const [source, setSource] = useState<RepeatRideSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    void load.current(rideId).then(value => { if (active) setSource(value); }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [rideId, reload]);
  // Authority is a view inside the mounted form; branching here would discard an uncertain creation.
  if (source) return children(source);
  return <Screen>{error ? <><Notice tone="warn" title="Couldn’t open this ride">{error}</Notice><Button label="Try again" onPress={() => { setError(null); setReload(n => n + 1); }} /></> : <Small>Loading the ride to reuse…</Small>}</Screen>;
}

export function RepeatedStops({ source }: { source: RepeatRideSource }) {
  return <View style={{ gap: space.sm }}>{repeatedStops(source.stops).map((stop, index) =>
    <Body key={index}>{`${STOP_LABEL[stop.kind]} · ${stop.name}${stop.km === null ? '' : ` · ${stop.km} km`}`}</Body>)}
    <Small>Old stop times are cleared. Check these stops and km for the new ride.</Small>
  </View>;
}

export function RepeatRideReview({ source, attempt, busy, uncertain, savedId, error, onCreate, onEdit }: {
  source: RepeatRideSource; attempt: RepeatRideAttempt; busy: boolean; uncertain: boolean; savedId: string | null;
  error: string | null; onCreate: () => void; onEdit: () => void;
}) {
  const input = attempt.input;
  return <Screen key="review">
    <SectionTitle title="Review new ride" />
    <Small>{`From ${source.ride.title} · ${formatAuDate(melbourneDate(source.ride.startsAt))}`}</Small>
    <Card>
      <Body strong>{input.title}</Body>
      <Body>{`${formatAuDate(melbourneDate(input.startsAt))} · ${input.allDay ? 'All day' : `${melbourneTime(input.startsAt)} Melbourne time`}`}</Body>
      {input.endsAt ? <Body>{`Ends ${input.allDay ? formatAuDate(lastDay({ ...source.ride, ...input })) : `${formatAuDate(melbourneDate(input.endsAt))} ${melbourneTime(input.endsAt)}`}`}</Body> : null}
      <Body>{(input.labels ?? [input.category]).map(label => RIDE_CATEGORY_LABEL[label]).join(' · ')}</Body>
      <Body>{input.guestsWelcome ? 'Guests welcome' : 'Guests welcome: off'}</Body>
      <Body>{input.location || 'No meeting place set'}</Body>
      {input.notes ? <Body>{input.notes}</Body> : <Small>No notes</Small>}
      <Body strong>{input.website ? 'Will show on the website' : 'Members only · website off'}</Body>
    </Card>
    <View style={{ gap: space.md }}>
      <Body strong>{attempt.choices.routeId ? `Route: ${source.route?.name ?? 'Unavailable'}` : 'No route copied'}</Body>
      {attempt.choices.copyStops ? <RepeatedStops source={source} /> : <Body>No planned stops copied</Body>}
    </View>
    <Small>People, bookings and approvals start fresh. Check the route and prepare a new briefing before the ride.</Small>
    <View accessibilityLiveRegion="polite">
      {savedId ? <Notice title="Ride created">The new ride is saved. Loading its details does not create another ride.</Notice> : uncertain ?
        <Notice tone="warn" title="Creation not confirmed">Retry to check the same request. Keep these details unchanged until the result is confirmed.</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </View>
    <Button label={savedId ? 'Load the new ride' : uncertain ? 'Retry creation' : 'Create ride'} busy={busy} onPress={onCreate} icon={savedId ? 'refresh' : 'checkmark'} />
    {!savedId && !uncertain ? <Button label="Edit draft" kind="secondary" disabled={busy} onPress={onEdit} /> : null}
    <Small>Members see the new ride in Rides once it is created.</Small>
  </Screen>;
}
