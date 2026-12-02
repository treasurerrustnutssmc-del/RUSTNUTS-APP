import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useClub } from '../data/clubContext';
import { earlierIncidentRides, listRideIncidents, saveRideIncident } from '../data/rideIncidents';
import { formatAuDate } from '../domain/dates';
import { cleanIncident, incidentDuty, incidentProblem, INCIDENT_LIMITS, type IncidentAuthority,
  type IncidentClub, type IncidentScreenContext, type EarlierIncidentPage, type EarlierIncidentRide, type IncidentInput, type IncidentRecord } from '../domain/rideIncidents';
import { melbourneDate, melbourneTime } from '../domain/rides';
import { displayName, FORMER_MEMBER } from '../domain/profile';
import { newClientRef } from '../domain/shopCart';
import type { RootParams, RootScreen } from '../navigation/types';
import { openLink } from '../ui/openLink';
import { Body, Button, Card, Disclosure, Field, H2, Label, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { useUnsavedGuard } from '../ui/useUnsavedGuard';
import { useDate } from './adminBits';

export function RideIncidentsScreen({ route }: RootScreen<'RideIncidents'>) {
  const { data, me, today, isDemo } = useClub();
  if (!me || me.approval !== 'approved' || me.status === 'family') return <RestrictedIncidents />;
  return <IncidentRoute key={[isDemo,me.id,route.params.rideId].join('/')} isDemo={isDemo}
    club={{ me, data, today }} rideId={route.params.rideId} />;
}

function RestrictedIncidents() {
  return <Screen><Notice title="Private ride records">Only the officers responsible for this ride can open its incident records.</Notice></Screen>;
}

function IncidentRoute({ isDemo, club, rideId }: { isDemo: boolean; club: IncidentClub; rideId: string }) {
  const calendarRide = club.data.rides.find(r => r.id === rideId);
  const authority = calendarRide && incidentDuty(club.me, calendarRide, club.data, club.today).authority;
  const local: EarlierIncidentRide | null = calendarRide && authority ? { id: rideId, title: calendarRide.title,
    startsAt: calendarRide.startsAt, authority } : null;
  const [initialRide] = useState(local);
  const { page, error, retry } = useEarlierPage(isDemo, club, null, rideId, !calendarRide);
  // Midnight may remove the event while a report is half written. Keep the form mounted
  // under a hidden view until the server has rechecked the now-historical assignment.
  const checking = !calendarRide && !page;
  const ride = calendarRide ? local : page?.rides.find(r => r.id === rideId) ?? (checking ? initialRide : null);
  if (!checking && !ride) return <RestrictedIncidents />;
  return <>
    {ride && <View style={{ flex: 1, display: checking ? 'none' : 'flex' }}>
      <IncidentPage key={ride.authority} isDemo={isDemo} ctx={{ ...club, ride }} authority={ride.authority} />
    </View>}
    {checking && <Screen>{error ? <><Notice tone="warn">Couldn’t load this ride’s private records.</Notice>
      <Button label="Try again" kind="secondary" onPress={retry} /></> : <Small>Checking access…</Small>}</Screen>}
  </>;
}

function useEarlierPage(isDemo: boolean, { me, data, today }: IncidentClub, until: string | null, picked?: string, enabled = true) {
  const [page, setPage] = useState<EarlierIncidentPage | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    earlierIncidentRides(isDemo, { me, data, today }, until, picked).then(result => {
      if (current) { setPage(result); setError(false); }
    }).catch(() => {
      if (current) { setPage(null); setError(true); }
    });
    return () => { current = false; };
  }, [isDemo, me, data, today, until, picked, attempt, enabled]);
  return { page, error, retry: () => setAttempt(n => n + 1) };
}

/** A quiet calendar entry for delayed recording and retrieval after the ride drops off the calendar. */
export function RecentRideIncidents() {
  const { isDemo, me, data, today } = useClub();
  if (!me || me.approval !== 'approved' || me.status === 'family') return null;
  return <EarlierRidePicker key={[isDemo,me.id].join('/')} isDemo={isDemo} club={{ me, data, today }} />;
}
function EarlierRidePicker({ isDemo, club }: { isDemo: boolean; club: IncidentClub }) {
  const nav = useNavigation<NavigationProp<RootParams>>();
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState<string | null>(null);
  const { page, error, retry } = useEarlierPage(isDemo, club, until);
  if (error && (open || club.data.rides.some(r => incidentDuty(club.me, r, club.data, club.today).authority !== null))) return <Button label="Retry earlier ride records" kind="secondary" onPress={retry} />;
  if (!page || (!page.rides.length && !page.earlier && !until)) return null;
  return <Disclosure title="Incidents on earlier rides" summary="Record an incident or open a private report."
    open={open} onToggle={() => setOpen(v => !v)}>
    {page.rides.length > 0 && <Card style={{ padding: 0, gap: 0 }}>{page.rides.map((ride,i) =>
      <ListRow key={ride.id} last={i === page.rides.length-1} title={ride.title}
        subtitle={formatAuDate(melbourneDate(ride.startsAt))} onPress={() => nav.navigate('RideIncidents', { rideId: ride.id })} />)}</Card>}
    {page.earlier && <Button label="Show earlier rides" kind="secondary" onPress={() => setUntil(page.earlier)} />}
    {until && <Button label="Back to recent rides" kind="quiet" onPress={() => setUntil(null)} />}
  </Disclosure>;
}

function IncidentPage({ isDemo, ctx, authority }: { isDemo: boolean; ctx: IncidentScreenContext; authority: IncidentAuthority }) {
  const [view, setView] = useState<'form' | 'saved' | 'reports'>('form');
  const [phoneError, setPhoneError] = useState(false);
  return <Screen scrollToTopKey={view}>
    <H2>{ctx.ride.title}</H2>
    {view === 'form' && <>
      <Notice tone="warn" title="Stop safely first">In an emergency, call Triple Zero (000) now. Fill this in when you’re safely stopped and have made any urgent calls.</Notice>
      <Button kind="secondary" icon="call-outline" label="Call 000" onPress={() => {
        setPhoneError(false);
        openLink('tel:000').catch(() => setPhoneError(true));
      }} />
      {phoneError && <Notice tone="warn">Dial 000 from a phone.</Notice>}
      <IncidentForm isDemo={isDemo} ctx={ctx} authority={authority} saved={() => setView('saved')} showReports={() => setView('reports')} />
    </>}
    {view === 'saved' && <>
      <Notice tone="ok" title="Incident recorded">Use the usual ride communications for any follow-up. Saving this report does not contact anyone.</Notice>
      <Small>If you gave someone a ride-safety direction, give them its reason and scope in writing. They have 14 days from written notice to ask for an independent review under clauses 7.9 and 14.6A–B. They can contact the relevant Secretary, or another non-conflicted Secretary or Association Committee member if needed.</Small>
      <Button kind="secondary" label="View private reports" onPress={() => setView('reports')} />
      <Button kind="quiet" label="Record another incident" onPress={() => setView('form')} />
    </>}
    {view === 'reports' && <IncidentReports ctx={ctx} isDemo={isDemo} openForm={() => setView('form')} />}
  </Screen>;
}

function IncidentForm({ isDemo, ctx, authority, saved, showReports }: {
  isDemo: boolean; ctx: IncidentScreenContext; authority: IncidentAuthority; saved: () => void; showReports: () => void;
}) {
  const [requestId] = useState(newClientRef);
  const initialDate = melbourneDate(ctx.ride.startsAt) < ctx.today ? melbourneDate(ctx.ride.startsAt) : ctx.today;
  const date = useDate(initialDate);
  const [fields, setFields] = useState({ time: '', place: '', facts: '', actions: '', followUp: '', escalation: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const dirty = Object.values(fields).some(Boolean) || date.iso !== initialDate;
  const guard = useUnsavedGuard(dirty);
  const change = (key: keyof typeof fields) => (value: string) => {
    setFields(old => ({ ...old, [key]: value }));
    setError('');
  };
  const input: IncidentInput = { ...fields, occurredOn: date.iso };
  async function submit() {
    if (submitting.current) return;
    const problem = incidentProblem(input, authority, ctx.today);
    if (problem) { setError(problem); return; }
    submitting.current = true;
    setBusy(true);
    try {
      await saveRideIncident(isDemo, ctx, requestId, cleanIncident(input));
      guard.markSaved();
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t confirm the save. Check your connection and try again.');
    } finally { submitting.current = false; setBusy(false); }
  }
  return <>
    {guard.prompt}
    <Body>{authority === 'escalation' ? 'Only you can read this escalated report while you hold an authorised role.' :
      'You and the officer carrying this captain’s duty can read this private report.'} Keep personal details to what the incident needs. Use the usual ride communications if anyone needs help.</Body>
    {!dirty && <Button kind="quiet" icon="document-text-outline" label="View private reports" onPress={showReports} />}
    <Card>
      <H2>When and where</H2>
      <Field label="Date of incident" value={date.text} onChangeText={date.setText} editable={!busy}
        placeholder="DD/MM/YYYY" keyboardType="number-pad" maxLength={10} error={date.error} />
      <Field editable={!busy} label="Time of incident" value={fields.time} onChangeText={change('time')} maxLength={INCIDENT_LIMITS.time}
        hint="An estimate is fine. If you don’t know, write “unknown”." />
      <Field editable={!busy} label="Place" value={fields.place} onChangeText={change('place')} maxLength={INCIDENT_LIMITS.place}
        hint="A road, nearest town, landmark or regroup point." />
    </Card>
    <Card>
      <H2>What happened</H2>
      <Field editable={!busy} label="Facts and observations" multiline value={fields.facts} onChangeText={change('facts')} maxLength={INCIDENT_LIMITS.facts}
        hint="Describe what you saw. Say who told you anything you didn’t witness. Avoid guesses about the cause." />
      <Field editable={!busy} label="Actions taken" multiline value={fields.actions} onChangeText={change('actions')} maxLength={INCIDENT_LIMITS.actions}
        hint="Include any help or safety direction, the reason and scope you gave the person, and their response." />
      {authority === 'escalation' && <Field editable={!busy} label="Why you stepped in" multiline value={fields.escalation} onChangeText={change('escalation')}
        maxLength={INCIDENT_LIMITS.escalation} hint="The order is Road Captain, Sergeant-at-Arms, Vice President, President, then NEC. Say why the preceding officer could not act or why escalation was needed." />}
      <Field editable={!busy} label="Follow-up (optional)" multiline value={fields.followUp} onChangeText={change('followUp')} maxLength={INCIDENT_LIMITS.followUp}
        hint="What still needs doing, and who is taking it on?" />
    </Card>
    {error ? <Notice tone="warn" title="Check the report">{error}</Notice> : null}
    <Button label="Save private report" icon="lock-closed-outline" busy={busy} onPress={submit} />
  </>;
}

function IncidentReports({ isDemo, ctx, openForm }: { isDemo: boolean; ctx: IncidentScreenContext; openForm: () => void }) {
  const [result, setResult] = useState<{ data: IncidentScreenContext['data']; request: number; rows: IncidentRecord[] | null } | null>(null);
  const [request, retry] = useState(0);
  const { me, ride, data, today } = ctx;
  useEffect(() => {
    let current = true;
    listRideIncidents(isDemo, { me, ride, data, today }).then(rows => { if (current) setResult({ data, request, rows }); })
      .catch(() => { if (current) setResult({ data, request, rows: null }); });
    return () => { current = false; };
  }, [isDemo, me, ride, data, today, request]);
  const latest = result?.data === data && result.request === request ? result : null;
  const error = latest !== null && latest.rows === null;
  const reports = latest?.rows ?? null;
  return <>
    <H2>Private reports</H2>
    {error ? <><Notice tone="warn">Couldn’t load these reports. Check your connection and try again.</Notice>
      <Button kind="secondary" label="Try again" onPress={() => retry(n => n + 1)} /></>
      : reports === null ? <Small>Loading reports…</Small>
      : reports.length === 0 ? <Body>You have no reports to view for this ride.</Body>
      : reports.map(report => {
        const author = data.members.find(m => m.id === report.recordedBy);
        return <Card key={report.id}>
          <H2>{formatAuDate(report.occurredOn)} · {report.time}</H2>
          <Body strong>{report.place}</Body>
          <Small>{`Recorded by ${author ? displayName(author) : FORMER_MEMBER} on ${formatAuDate(melbourneDate(report.recordedAt))} at ${melbourneTime(report.recordedAt)}`}</Small>
          <Stack><Label>Facts and observations</Label><Body>{report.facts}</Body></Stack>
          <Stack><Label>Actions taken</Label><Body>{report.actions}</Body></Stack>
          {report.escalation ? <Stack><Label>Why the officer stepped in</Label><Body>{report.escalation}</Body></Stack> : null}
          {report.followUp ? <Stack><Label>Follow-up</Label><Body>{report.followUp}</Body></Stack> : null}
        </Card>;
      })}
    <Button kind="secondary" label="Record an incident" onPress={openForm} />
  </>;
}
