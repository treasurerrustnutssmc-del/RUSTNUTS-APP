import { useIsFocused } from '@react-navigation/native';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useClub } from '../data/ClubStore';
import { demoSession } from '../data/reviewMode';
import { melbourneInstant } from '../domain/business';
import { addDays, formatAuDate, weekday } from '../domain/dates';
import { ROLE_LABEL } from '../domain/labels';
import { ridePreparationFor } from '../domain/ridePreparation';
import { STOP_LABEL } from '../domain/ridePlan';
import { melbourneDate, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, H1, H2, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { createPreparationRead, preparationScopeKey, preparationVisibility } from './ridePreparationUi';

export function RidePreparationScreen(props: RootScreen<'RidePreparation'>) {
  const { me, data, isDemo, loading, loadError, refreshError, savedAt, refresh } = useClub();
  const focused = useIsFocused();
  const scopeKey = preparationScopeKey(me, props.route.params.rideId, data, isDemo);
  // This screen has no drafts or writes. Leaving it discards its freshness receipt, so returning
  // from an action, restoring a role or changing account always starts with facts hidden.
  if (!focused) return null;
  if (!scopeKey) return <Screen>
    {loading ? <Notice title="Refreshing preparation">Checking the latest ride records.</Notice>
      : loadError || refreshError || savedAt ? <>
        <Notice tone="warn" title="Preparation unavailable">Preparation information couldn’t be refreshed. Connect and try again.</Notice>
        <Button label="Retry" icon="refresh" onPress={() => { void refresh(); }} />
      </> : <Notice title="Preparation unavailable">Only this ride’s managers and assigned Road Captain can view its preparation.</Notice>}
    <Button label="Back to ride" kind="secondary" onPress={() => props.navigation.popTo('RideDetail', { rideId: props.route.params.rideId })} />
  </Screen>;
  return <PreparationSnapshot key={scopeKey} {...props} scopeKey={scopeKey} />;
}

function PreparationSnapshot({ route: nav, navigation, scopeKey }: RootScreen<'RidePreparation'> & { scopeKey: string }) {
  const club = useClub();
  const { me, data, isDemo } = club;
  const refreshSource = useRef({ refresh: club.refresh, data });
  useLayoutEffect(() => { refreshSource.current = { refresh: club.refresh, data }; }, [club.refresh, data]);
  const [reader] = useState(() => createPreparationRead(scopeKey));
  const reading = useSyncExternalStore(reader.subscribe, reader.snapshot, reader.snapshot);
  const refresh = useCallback(() => {
    const source = refreshSource.current;
    return reader.refresh(source.refresh, source.data);
  }, [reader]);
  const readNow = useCallback(() => isDemo ? demoSession.now().toISOString() : new Date().toISOString(), [isDemo]);
  const [now, setNow] = useState(readNow);
  const [showUnread, setShowUnread] = useState(false);
  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') { setNow(readNow()); void refresh(); }
    });
    return () => { reader.cancel(); subscription.remove(); };
  }, [reader, refresh, readNow]);
  // Every incumbent edit cutoff is at the end of a Melbourne ride day. Update without a tap.
  useEffect(() => {
    if (isDemo) return;
    const next = melbourneInstant(addDays(melbourneDate(now), 1), '00:00')!;
    const timer = setTimeout(() => setNow(readNow()), Math.max(1, Date.parse(next) - Date.now()));
    return () => clearTimeout(timer);
  }, [isDemo, now, readNow]);
  const visible = preparationVisibility(reading, scopeKey, club);
  const back = () => navigation.popTo('RideDetail', { rideId: nav.params.rideId });
  if (visible !== 'ready') return <Screen>
    <Notice tone={visible === 'error' ? 'warn' : 'info'} title={visible === 'error' ? 'Preparation unavailable' : 'Refreshing preparation'}>
      {visible === 'error' ? 'Preparation information couldn’t be refreshed. Connect and try again.' : 'Checking the latest ride records.'}
    </Notice>
    {visible === 'error' ? <Button label="Retry" icon="refresh" onPress={() => { void refresh(); }} /> : null}
    <Button label="Back to ride" kind="secondary" onPress={back} />
  </Screen>;

  // Recompute from current account-scoped records, never from the prior rides identity marker.
  const model = ridePreparationFor(me, nav.params.rideId, data, now);
  if (!model) return <Screen><Notice title="Preparation unavailable">Your access to this ride has changed.</Notice><Button label="Back to ride" kind="secondary" onPress={back} /></Screen>;
  const date = melbourneDate(model.ride.startsAt);
  const counts = model.briefing.counts;
  return <Screen onRefresh={refresh}>
    <Stack gap={space.sm}>
      <H1>{model.ride.title}</H1>
      <Small>{weekday(date)} {formatAuDate(date)}</Small>
      <Body>Recorded crew, route, stops and briefing responses.</Body>
    </Stack>
    {model.status.reference ? <Notice title={model.status.label}>Recorded details are shown for reference.</Notice> : null}
    <Stack gap={space.sm}>
      <H2>Crew</H2>
      <Card style={{ padding: 0, gap: 0 }}>
        {model.crew.map((row, index) => <ListRow key={row.role} lines="all" last={index === model.crew.length - 1}
          title={row.canAssign ? `${row.name ? 'Change' : 'Assign'} ${ROLE_LABEL[row.role]}` : ROLE_LABEL[row.role]}
          subtitle={row.name ? `Assigned · ${row.name}` : 'Unassigned'}
          onPress={row.canAssign ? () => navigation.navigate('PickCrew', { rideId: model.ride.id, role: row.role }) : undefined} />)}
      </Card>
    </Stack>
    <Stack gap={space.sm}>
      <H2>Route</H2>
      <Card>
        <Body strong>{model.route.name ?? (model.route.state === 'missing' ? 'Linked route unavailable' : 'No route linked')}</Body>
        {model.route.state === 'archived' ? <Small>Archived route · still linked to this ride.</Small> : null}
        {model.route.state === 'none' ? <Small>A route can be linked if useful for this ride.</Small> : null}
        {model.route.state === 'missing' ? <Small>The linked route could not be found in the current records.</Small> : null}
        {model.route.id ? <Button label="View route" kind="secondary" icon="map-outline" onPress={() => navigation.navigate('Route', { routeId: model.route.id! })} /> : null}
        {model.route.canChoose ? <Button label={model.route.state === 'none' ? 'Choose route' : 'Change route'} kind="secondary" onPress={() => navigation.navigate('PickRoute', { rideId: model.ride.id })} /> : null}
      </Card>
    </Stack>
    <Stack gap={space.sm}>
      <H2>Stops</H2>
      <Card>
        {model.stops.source === 'none' ? <><Body strong>No stops recorded</Body><Small>Stops are optional. Add them when they help the ride.</Small></>
          : <>
            <Small>{model.stops.source === 'plan' ? 'From this ride’s plan' : 'From the linked route'}</Small>
            {model.stops.items.map((stop, index) => <Stack key={index} gap={space.xs}>
              <Body strong>{index + 1}. {stop.name}</Body>
              {stop.kind || stop.km != null || stop.time ? <Small>{[stop.kind ? STOP_LABEL[stop.kind] : null, stop.km != null ? `km ${Math.round(stop.km * 10) / 10}` : null, stop.time].filter(Boolean).join(' · ')}</Small> : null}
            </Stack>)}
          </>}
        {model.stops.canEdit ? <Button label={model.stops.source === 'plan' ? 'Edit planned stops' : 'Plan stops'} kind="secondary" onPress={() => navigation.navigate('PlanRide', { rideId: model.ride.id })} /> : null}
      </Card>
    </Stack>
    <Stack gap={space.sm}>
      <H2>Briefing</H2>
      <Card>
        {counts ? <>
          <Body strong>{counts.going ? `${counts.read} of ${counts.going} members marked Going have read this version.` : 'No members have a recorded Going response.'}</Body>
          <Small>Recorded member responses, not total event attendance.</Small>
          {model.briefing.unread.length > 0 ? <>
            <Button kind="secondary"
              label={showUnread ? 'Hide unread riders' : `Show unread riders (${model.briefing.unread.length})`}
              onPress={() => setShowUnread(value => !value)} />
            {showUnread ? model.briefing.unread.map(rider => <ListRow key={rider.id}
              title={rider.name} subtitle={rider.earlierVersion ? 'Read an earlier version' : 'Hasn’t read it'}
              onPress={() => navigation.navigate('MemberDetail', { memberId: rider.id })} />) : null}
          </> : null}
          <Small>Latest briefing: {formatAuDate(melbourneDate(model.briefing.updatedAt!))} at {melbourneTime(model.briefing.updatedAt!)}.</Small>
          <Button label="Read briefing" kind="secondary" onPress={() => navigation.navigate('Briefing', { rideId: model.ride.id })} />
        </> : <Body strong>No briefing yet</Body>}
        {model.briefing.canEdit ? <Button label={counts ? 'Edit briefing' : 'Write briefing'} kind="secondary" onPress={() => navigation.navigate('EditBriefing', { rideId: model.ride.id })} /> : null}
      </Card>
    </Stack>
    <Small>A recent snapshot of the club’s records. Open each item to review or change its current details.</Small>
    <Button label="Ride jobs" kind="secondary" icon="checkbox-outline" onPress={() => navigation.navigate('RideJobs', { rideId: model.ride.id })} />
    <Button label="Refresh preparation" kind="secondary" icon="refresh" onPress={() => { void refresh(); }} />
    <Button label="Back to ride" kind="secondary" onPress={back} />
  </Screen>;
}
