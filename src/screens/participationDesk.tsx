import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Share } from 'react-native';
import { useClub } from '../data/ClubStore';
import { pastParticipationDesks, registrationDesk, setParticipationForm, signedParticipationWords } from '../data/rideParticipationApi';
import { activePositions, isApprovedMember, managesChapterRides } from '../domain/access';
import { DESK_RESTRICTED, type DeskHistory, type DeskRecord, type DeskRide, type ParticipationContext, type ParticipationDesk, type ParticipationEvidence } from '../domain/participationContract';
import { participationLink } from '../domain/participationLinks';
import { acknowledgementLabels, participationSections, TERMS_VERSION } from '../domain/rideParticipation';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Choices, ConfirmButton, Field, H1, H2, ListRow, Notice, Screen, SectionTitle, Small, Stack } from '../ui/primitives';

const roles = { adult_rider: 'Adult rider', adult_pillion: 'Adult passenger', guardian: 'Child passenger' } as const;
const when = (stamp: string) => melbourneDateShown(stamp) + ' · ' + melbourneTime(stamp);

function WordingPreview() {
  const [role, setRole] = useState<DeskRecord['role']>('adult_rider');
  const [seat, setSeat] = useState<'pillion' | 'sidecar'>('pillion');
  return <Stack>
    <Choices label="Declaration" value={role} onChange={setRole}
      options={[{ value: 'adult_rider', label: 'Rider' }, { value: 'adult_pillion', label: 'Adult passenger' }, { value: 'guardian', label: 'Guardian' }]} />
    {role !== 'adult_rider' ? <Choices label="Passenger seat" value={seat} onChange={setSeat}
      options={[{ value: 'pillion', label: 'Pillion' }, { value: 'sidecar', label: 'Sidecar' }]} /> : null}
    {participationSections(role, role === 'adult_rider' ? null : seat).map(section =>
      <Stack key={section.heading}><Body strong>{section.heading}</Body><Body>{section.text}</Body></Stack>)}
    <Body strong>Statements to accept</Body>
    {acknowledgementLabels(role).map(item => <Body key={item.key}>{item.label}</Body>)}
  </Stack>;
}

function RecordDetails({ record, rideId, ctx }: { record: DeskRecord; rideId: string; ctx: ParticipationContext }) {
  const [words, setWords] = useState<ParticipationEvidence | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function readWords() {
    setError('');
    setLoading(true);
    try { setWords(await signedParticipationWords(rideId, record.reference, ctx)); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }
  const [expanded, setExpanded] = useState(false);
  return <Card>
    <ListRow last title={record.participantName} subtitle={roles[record.role] + ' · ' + when(record.acceptedAt)}
      onPress={() => setExpanded(value => !value)} />
    {expanded ? <Stack>
      <Body>{record.role === 'guardian' ? 'Guardian' : 'Signed by'} · {record.signerName}{record.guardianRelationship ? ' (' + record.guardianRelationship + ')' : ''}</Body>
      {record.seat ? <Body>{record.seat === 'sidecar' ? 'Sidecar' : 'Pillion'}{record.role === 'guardian' ? (record.ageBand === 'under_8' ? ' · under 8' : ' · age 8–17') : ''}</Body> : null}
      {record.bikeRegistration ? <Body selectable>Bike registration · {record.bikeRegistration}</Body> : null}
      {record.emergencyName && record.emergencyPhone ? <Body selectable>Emergency contact · {record.emergencyName} · {record.emergencyPhone}</Body> : null}
      {record.contact ? <Body selectable>Contact · {record.contact}</Body> : null}
      <Small>{record.eventTitle} · {when(record.eventStart)}{record.eventLocation ? ' · ' + record.eventLocation : ''}</Small>
      {record.warnings ? <Body>{record.warnings}</Body> : null}
      <Small selectable>Wording {record.termsVersion} · Event version {record.version}</Small>
      <Small selectable>Receipt {record.reference}</Small>
      <Small selectable>Request {record.requestId}</Small>
      {error ? <Notice tone="warn">{error}</Notice> : null}
      {words ? <Stack>
        {words.sections.map(section => <Stack key={section.heading}><Body strong>{section.heading}</Body><Body>{section.text}</Body></Stack>)}
        <Body strong>Accepted statements</Body>
        {words.acknowledgements.map(item => <Small key={item.key}>{item.label}</Small>)}
      </Stack> : <Button label="Read signed wording" kind="quiet" disabled={loading} onPress={readWords} />}
    </Stack> : null}
  </Card>;
}

export function ParticipationDeskScreen({ route }: RootScreen<'ParticipationDesk'>) {
  const { data, me, isDemo } = useClub();
  const rideId = route.params.rideId;
  const ctx = useMemo(() => ({ data, me }), [data, me]);
  if (!isApprovedMember(me)) return <Screen><Notice title="Private registration desk">{DESK_RESTRICTED}</Notice></Screen>;
  return <Desk key={rideId + me.id + String(isDemo)} rideId={rideId} ctx={ctx} isDemo={isDemo} />;
}

function Desk({ rideId, ctx, isDemo }: { rideId: string; ctx: ParticipationContext; isDemo: boolean }) {
  const [desk, setDesk] = useState<ParticipationDesk | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [warnings, setWarnings] = useState('');
  const [edit, setEdit] = useState(false);
  const [preview, setPreview] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const operation = useRef(0);
  const working = useRef(false);

  const read = useCallback(async () => {
    const sequence = ++operation.current;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const value = await registrationDesk(rideId, ctx);
      if (sequence !== operation.current) return;
      setDesk(value);
      setWarnings(value.warnings);
      setEdit(false);
      setPreview(false);
      setShowLink(false);
    } catch (e) {
      if (sequence === operation.current) { setDesk(null); setError((e as Error).message); }
    } finally {
      if (sequence === operation.current) { working.current = false; setBusy(false); }
    }
  }, [rideId, ctx]);

  useFocusEffect(useCallback(() => {
    void read();
    return () => { ++operation.current; working.current = false; setDesk(null); setEdit(false); setShowLink(false); };
  }, [read]));

  async function change(enabled: boolean) {
    if (!desk || working.current) return;
    const sequence = ++operation.current;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await setParticipationForm(rideId, desk.revision, enabled, warnings, ctx, TERMS_VERSION);
      if (sequence === operation.current) await read();
    } catch (e) {
      if (sequence === operation.current) setError((e as Error).message);
    } finally {
      if (sequence === operation.current) { working.current = false; setBusy(false); }
    }
  }

  async function more() {
    if (!desk?.more || working.current) return;
    working.current = true;
    setBusy(true);
    const sequence = ++operation.current;
    try {
      const next = await registrationDesk(rideId, ctx, desk.records[desk.records.length - 1].sequence);
      if (sequence === operation.current) setDesk({ ...next, records: [...desk.records, ...next.records] });
    } catch (e) {
      if (sequence === operation.current) { setDesk(null); setError((e as Error).message); }
    } finally {
      if (sequence === operation.current) { working.current = false; setBusy(false); }
    }
  }

  const open = !!desk?.event;
  const url = participationLink(rideId);
  return <Screen>
    {desk ? <><H1>{desk.ride.title}</H1><Small>{when(desk.ride.startsAt)}</Small></> : null}
    {error ? <Notice tone="warn">{error}</Notice> : null}
    {!desk ? (busy ? <Body>Loading the registration desk…</Body> : <Button label="Refresh desk" onPress={read} />) : <>
      <Card>
        <H2>{open ? 'Sign-in open' : 'Sign-in closed'}</H2>
        {open ? <Small>{desk.event?.guestsAllowed ? 'Members and guests can sign.' : 'Approved members can open this form.'}</Small> : null}
        {open && !isDemo && desk.event?.guestsAllowed ? <Button label="Share guest sign-in" icon="share-outline" kind="secondary"
          onPress={async () => { setShowLink(true); try { await Share.share({ message: url }); } catch { /* The selectable link is also available on web. */ } }} /> : null}
        {showLink && open && desk.event?.guestsAllowed ? <Small selectable>{url}</Small> : null}
        {desk.ride.mayOpen ? <Button label={edit ? 'Hide form settings' : 'Manage sign-in form'} kind="secondary" onPress={() => { setEdit(!edit); setWarnings(desk.warnings); setPreview(false); }} /> : null}
        {edit ? <Stack>
          <Body>Wording {TERMS_VERSION}. Check the terms and the ride details before opening sign-in.</Body>
          <Button label={preview ? 'Hide wording' : 'Review declaration wording'} kind="quiet" onPress={() => setPreview(!preview)} />
          {preview ? <WordingPreview /> : null}
          <Field label="Instructions for this ride" hint="Shown to everyone who opens this form. Leave out personal details."
            value={warnings} onChangeText={setWarnings} multiline maxLength={1200} />
          <ConfirmButton label={open ? 'Publish revised form' : 'Open sign-in'} confirmLabel={open ? 'Publish new version' : 'Open this form'}
            confirmNote={open ? 'This replaces the form for future sign-ins. Earlier signatures keep their original version.' : 'Participants will see this wording and these instructions for this ride.'}
            kind="primary" disabled={busy || (open && warnings.trim() === desk.warnings && desk.event?.termsVersion === TERMS_VERSION)} onConfirm={() => change(true)} />
          {open ? <ConfirmButton label="Close sign-in" confirmLabel="Close this form" kind="secondary" disabled={busy} onConfirm={() => change(false)} /> : null}
        </Stack> : null}
      </Card>
      <SectionTitle title="Signed declarations" />
      <Small>Only the registration team can see these records. Check bookings separately for a place on the ride.</Small>
      {!desk.records.length ? <Notice>No one has signed for this ride yet.</Notice> : desk.records.map(row => <RecordDetails key={row.reference} record={row} rideId={rideId} ctx={ctx} />)}
      {desk.more ? <Button label="Show earlier declarations" kind="secondary" disabled={busy} onPress={more} /> : null}
      <Button label="Refresh desk" kind="quiet" disabled={busy} onPress={read} />
    </>}
  </Screen>;
}

/** The calendar keeps a short window. Historical consent records use their own scoped index. */
export function PastParticipationDesks({ onOpen }: { onOpen: (rideId: string) => void }) {
  const { data, me } = useClub();
  const ctx = useMemo(() => ({ data, me }), [data, me]);
  const eligible = isApprovedMember(me) && (managesChapterRides(me, null, data)
    || activePositions(me.id,data.positions).some(p => p.role === 'charity_committee'));
  if (!eligible) return null;
  return <PastDeskList key={me.id} ctx={ctx} onOpen={onOpen} />;
}

function PastDeskList({ ctx, onOpen }: { ctx: ParticipationContext; onOpen: (rideId: string) => void }) {
  const [page, setPage] = useState<DeskHistory | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const token = useRef(0);
  const load = useCallback(async (before?: DeskRide) => {
    const current = ++token.current;
    setLoading(true);
    setError(false);
    try {
      const next = await pastParticipationDesks(ctx,before);
      if (current === token.current) setPage(previous => before && previous
        ? { rides:[...previous.rides,...next.rides], more:next.more } : next);
    } catch {
      if (current === token.current) { setPage(null); setError(true); }
    } finally {
      if (current === token.current) setLoading(false);
    }
  }, [ctx]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { ++token.current; setPage(null); setError(false); };
  }, [load]));
  if (error) return <Button label="Retry past sign-in desks" kind="quiet" onPress={() => void load()} />;
  if (!page?.rides.length) return null;
  return <Stack>
    <SectionTitle title="Past sign-in desks" />
    <Card>{page.rides.map((ride,i) => <ListRow key={ride.rideId} title={ride.title} subtitle={when(ride.startsAt)}
      last={i === page.rides.length - 1} onPress={() => onOpen(ride.rideId)} />)}</Card>
    {page.more ? <Button label="Show earlier desks" kind="secondary" disabled={loading}
      onPress={() => void load(page.rides[page.rides.length - 1])} /> : null}
  </Stack>;
}
