import { useIsFocused } from '@react-navigation/native';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { createAfterRideSource } from '../data/afterRideData';
import { createAfterRideRead } from '../data/afterRideRead';
import { loadAfterRideSnapshot, type AfterRideSnapshot } from '../data/afterRideSource';
import { useClub } from '../data/clubContext';
import { createMyRideJobsAuthority } from '../data/myRideJobsLive';
import { demoSession } from '../data/reviewMode';
import { supabase } from '../data/supabase';
import { isApprovedMember } from '../domain/access';
import { formatAuDate } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import { space } from '../theme';
import { Body, Button, Card, H1, H2, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { createPreparationRead, preparationVisibility } from './ridePreparationUi';

export interface AfterRideScreenProps {
  rideId: string;
  onAlbum(rideId: string): void;
  onRoute(routeId: string): void;
  onRideJobs(rideId: string): void;
  onLostProperty(rideId: string): void;
  onBack(): void;
}
type Authority = ReturnType<typeof createMyRideJobsAuthority>;

export function AfterRideScreen(props: AfterRideScreenProps) {
  const club = useClub();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [authority] = useState(createMyRideJobsAuthority);
  const [authEpoch, setAuthEpoch] = useState(0);
  const member = club.data.members.find(candidate => candidate.id === club.me?.id);
  const scope = JSON.stringify([props.rideId, club.isDemo, club.isDemo ? demoSession.now().toISOString() : null,
    club.me?.id, club.me?.approval, club.me?.status, member?.approval, member?.status, focused, active]);
  useLayoutEffect(() => { authority.update(club.me?.id ?? null, scope, club.isDemo ? 'demo' : 'live'); }, [authority, club.me?.id, club.isDemo, scope]);
  useEffect(() => {
    const change = (value: boolean) => { authority.invalidate(); setActive(value); setAuthEpoch(epoch => epoch + 1); };
    const state = AppState.addEventListener('change', value => change(value === 'active'));
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => change(false)) : null;
    const focus = Platform.OS === 'android' ? AppState.addEventListener('focus', () => change(AppState.currentState === 'active')) : null;
    return () => { authority.invalidate(); state.remove(); blur?.remove(); focus?.remove(); };
  }, [authority]);
  useEffect(() => {
    if (club.isDemo) return;
    const { data: { subscription } } = supabase().auth.onAuthStateChange((event, session) => {
      if (authority.session(session?.user.id ?? null) || event === 'SIGNED_OUT') { authority.invalidate(); setAuthEpoch(value => value + 1); }
    });
    return () => subscription.unsubscribe();
  }, [club.isDemo, authority]);
  if (!focused || !active) return null;
  if (!isApprovedMember(club.me) || !isApprovedMember(member ?? null)) return <Screen>
    <Notice title="After the ride unavailable">This view is for current approved club members.</Notice>
    <Button label="Refresh club records" onPress={() => { void club.refresh(); }} />
    <Button label="Back" kind="secondary" onPress={props.onBack} />
  </Screen>;
  return <FreshAfterRide key={`${scope}:${authEpoch}`} {...props} scope={scope} authority={authority} />;
}

function FreshAfterRide(props: AfterRideScreenProps & { scope: string; authority: Authority }) {
  const club = useClub();
  const latest = useRef(club);
  useLayoutEffect(() => { latest.current = club; }, [club]);
  const [read] = useState(() => createPreparationRead(props.scope));
  const state = useSyncExternalStore(read.subscribe, read.snapshot, read.snapshot);
  const refresh = useCallback(() => read.refresh(latest.current.refresh, latest.current.data), [read]);
  useEffect(() => { void refresh(); return read.cancel; }, [read, refresh]);
  const visible = preparationVisibility(state, props.scope, club);
  if (visible !== 'ready') return <Screen>
    <Notice title={visible === 'error' ? 'After the ride unavailable' : 'Refreshing ride records'} tone={visible === 'error' ? 'warn' : 'info'}>
      {visible === 'error' ? 'Connect and refresh to check your current access and ride details.' : 'Checking current access and ride details.'}
    </Notice>
    {visible === 'error' ? <Button label="Retry" onPress={() => { void refresh(); }} /> : null}
    <Button label="Back" kind="secondary" onPress={props.onBack} />
  </Screen>;
  return <SelectedAfterRide {...props} refresh={refresh} />;
}

function SelectedAfterRide(props: AfterRideScreenProps & { authority: Authority; refresh: () => Promise<void> }) {
  const club = useClub();
  const [read] = useState(() => createAfterRideRead<AfterRideSnapshot>());
  const state = useSyncExternalStore(read.subscribe, read.snapshot, read.snapshot);
  const mounted = useRef(false);
  const valid = useRef<() => boolean>(() => false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; read.invalidate(); }; }, [read]);
  useEffect(() => {
    const captured = props.authority.capture();
    const current = () => mounted.current && captured();
    valid.current = current;
    const source = createAfterRideSource(club.isDemo, club.me!.id, props.rideId, () => current);
    void read.load(club.data, () => loadAfterRideSnapshot(source, { me: club.me, data: club.data }, props.rideId, club.today, current));
    return read.invalidate;
  }, [club.data, club.me, club.today, club.isDemo, props.authority, props.rideId, read]);
  // Focus/auth epochs remount this child; source identity masks a club update before its effect.
  const ready = state.phase === 'ready' && state.source === club.data;
  if (!ready || !state.value) return <Screen>
    <Notice title={state.phase === 'error' ? 'After the ride unavailable' : 'Checking this ride'} tone={state.phase === 'error' ? 'warn' : 'info'}>
      {state.error ?? 'Loading this ride’s current records.'}
    </Notice>
    {state.phase === 'error' ? <><Small>Only past rides that are not cancelled, called off or postponed appear here.</Small><Button label="Retry" onPress={() => { void props.refresh(); }} /></> : null}
    <Button label="Back" kind="secondary" onPress={props.onBack} />
  </Screen>;
  const { model, jobs } = state.value;
  const go = (action: () => void) => { if (mounted.current && valid.current() && read.snapshot().source === club.data && read.snapshot().phase === 'ready') action(); };
  return <Screen onRefresh={props.refresh}>
    <Stack gap={space.sm}><H1>{model.ride.title}</H1><Small>{formatAuDate(melbourneDate(model.ride.startsAt))}</Small>
      <Body>Photos, route feedback and your remaining ride jobs.</Body></Stack>
    <Card style={{ padding: 0, gap: 0 }}>
      <ListRow title="Open ride album" subtitle="See the ride’s photos and videos, or add your own." lines="all" onPress={() => go(() => props.onAlbum(model.ride.id))} />
      <ListRow last title={model.route.canReview ? 'Review the route' : model.route.id ? 'View route' : model.route.state === 'missing' ? 'Route unavailable' : 'No route linked'}
        subtitle={model.route.name ? `${model.route.name}${model.route.state === 'archived' ? ' · Archived; new ratings are closed.' : ' · Open its current ratings and review controls.'}`
          : model.route.state === 'missing' ? 'The linked route is unavailable.' : 'No route linked to this ride.'}
        lines="all" onPress={model.route.id ? () => go(() => props.onRoute(model.route.id!)) : undefined} />
    </Card>
    <Stack gap={space.sm}><H2>Your open ride jobs</H2>
      {jobs.length ? <Card style={{ padding: 0, gap: 0 }}>{jobs.map((job, index) => <ListRow key={job.id} title={job.description}
          subtitle={`${job.dueOn ? `Due ${formatAuDate(job.dueOn)}` : 'No due date'} · Open ride checklist`} lines="all" last={index === jobs.length - 1}
          onPress={() => go(() => props.onRideJobs(model.ride.id))} />)}</Card>
          : <Body>No open jobs are currently assigned to you on this ride.</Body>}
      <Button label="Open ride checklist" kind="secondary" onPress={() => go(() => props.onRideJobs(model.ride.id))} />
    </Stack>
    <Button label="Lost & found" kind="secondary" icon="search-outline" onPress={() => go(() => props.onLostProperty(model.ride.id))} />
    <Small>These are recorded details. A past date does not confirm who attended or which tasks were completed.</Small>
    <Button label="Refresh details" kind="secondary" icon="refresh" onPress={() => { void props.refresh(); }} />
    <Button label="Back" kind="secondary" onPress={props.onBack} />
  </Screen>;
}
