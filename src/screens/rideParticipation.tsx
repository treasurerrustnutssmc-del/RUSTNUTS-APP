import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { getParticipationReceipt, listParticipationEvents, newParticipationRequestId, submitParticipation } from '../data/rideParticipationApi';
import {
  PARTICIPATION_CHANGED, type AgeBand, type ParticipationDeclaration, type ParticipationEvent,
  type ParticipationReceipt, type ParticipationRole,
} from '../domain/participationContract';
import {
  acknowledgementLabels, participationDetailsProblem, participationProblem, participationSections, passengerProblem, TERMS_VERSION,
} from '../domain/rideParticipation';
import { forgetPendingReference, keepPendingReference, participationPending, type PendingReference, type PendingScope } from '../domain/rideParticipationPending';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, space } from '../theme';
import { Body, Button, Card, Choices, Disclosure, Field, H1, H2, Ionicons, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';

const roles: { value: ParticipationRole; label: string }[] = [
  { value: 'adult_rider', label: 'Adult rider' }, { value: 'adult_pillion', label: 'Adult passenger' },
  { value: 'guardian', label: 'Parent or guardian' },
];
type Seat = ParticipationDeclaration['seat'];
const seats = [{ value: 'pillion', label: 'Pillion (behind rider)' }, { value: 'sidecar', label: 'Sidecar' }] as const;
const childAges = [{ value: 'under_8', label: 'Under 8' }, { value: '8_to_17', label: '8–17' }] as const;

function EventHeading({ event }: { event: ParticipationEvent }) {
  return <Stack gap={space.xs}>
    <H1 level={1}>{event.title}</H1>
    <Body>{[melbourneDateShown(event.startsAt), event.location].filter(Boolean).join(' · ')}</Body>
  </Stack>;
}

function SignedWords({ event, form }: { event: ParticipationEvent; form: ParticipationDeclaration }) {
  return <Stack gap={space.lg}>
    <Small>Rustnuts Social Motorcycle Club Incorporated · Declaration {event.termsVersion}</Small>
    {event.warnings.trim() ? <Card><H2>For this ride</H2><Body selectable>{event.warnings}</Body></Card> : null}
    {participationSections(form.role, form.seat).map(section => <Stack key={section.heading} gap={space.xs}>
      <H2>{section.heading}</H2><Body selectable>{section.text}</Body>
    </Stack>)}
  </Stack>;
}

function PrivateDetails({ form }: { form: ParticipationDeclaration }) {
  return <>
    {form.contact ? <Small>Contact phone {form.contact}</Small> : null}
    {form.bikeRegistration ? <Small>Bike registration {form.bikeRegistration}</Small> : null}
    {form.emergencyName ? <Small>Emergency contact {form.emergencyName} · {form.emergencyPhone}</Small> : null}
  </>;
}

type Receipt = { receipt: ParticipationReceipt; form: ParticipationDeclaration; demo: boolean };
function ReceiptView({ event, signed, onExit, next }: {
  event: ParticipationEvent; signed: Receipt; onExit: () => void; next: () => void;
}) {
  const [showWords, setShowWords] = useState(false);
  const { receipt, form } = signed;
  const role = roles.find(item => item.value === form.role)?.label;
  return <Screen padTop>
    <EventHeading event={event} />
    <Notice tone="ok" title={signed.demo ? 'Demo declaration recorded' : 'Declaration recorded'}>
      {signed.demo ? 'This practice receipt is for the demo ride only.' : 'This receipt confirms one person’s declaration for this ride. Bookings, payment and arrival check-in are separate.'}
    </Notice>
    <Card>
      <H2>Your receipt</H2>
      <Body strong selectable>{form.participantName}</Body>
      <Body>{form.role === 'guardian' ? `Child passenger · signed by ${form.signerName} (${form.guardianRelationship})` : role}
        {form.seat ? ` · ${form.seat === 'pillion' ? 'Pillion' : 'Sidecar'}` : ''}</Body>
      <Body selectable>Reference {receipt.reference}</Body>
      <Body>{melbourneDateShown(receipt.acceptedAt)} at {melbourneTime(receipt.acceptedAt)} (Melbourne)</Body>
      <Small selectable>Declaration {event.termsVersion} · Event version {event.version}</Small>
      <Small>Keep a screenshot or copy the reference before you finish. Give the reference to the ride desk if you need to query this sign-in.</Small>
    </Card>
    <Button label={showWords ? 'Hide signed wording' : 'Read signed wording'} kind="secondary" onPress={() => setShowWords(!showWords)} />
    {showWords ? <>
      <PrivateDetails form={form} />
      <SignedWords event={event} form={form} />
      <Stack gap={space.sm}><H2>Statements confirmed</H2>{acknowledgementLabels(form.role).map(item => <Body key={item.key}>{item.label}</Body>)}</Stack>
    </> : null}
    <Button label="Finish" onPress={onExit} />
    <Button label="Start for another person" kind="quiet" onPress={next} />
  </Screen>;
}

function FormForEvent({ event, onExit, reload }: { event: ParticipationEvent; onExit: () => void; reload: () => void }) {
  const { data, me, isDemo } = useClub();
  const [role, setRole] = useState<ParticipationRole | null>(null);
  const [ageBand, setAgeBand] = useState<AgeBand | null>(null);
  const [seat, setSeat] = useState<Seat>(null);
  const [name, setName] = useState('');
  const [child, setChild] = useState('');
  const [relationship, setRelationship] = useState('');
  const [contact, setContact] = useState('');
  const [bikeRegistration, setRegistration] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [acknowledgements, setAcknowledgements] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ kind: 'unknown' | 'changed' | 'device'; reference?: string } | null>(null);
  const [signed, setSigned] = useState<Receipt | null>(null);
  const pending = useRef<{ id: string; form: ParticipationDeclaration } | null>(null);
  const submitting = useRef(false);

  const scope = isDemo ? 'demo' : 'live';
  const guardian = role === 'guardian';
  const form: ParticipationDeclaration | null = role && (!guardian || ageBand) ? {
    role, ageBand: guardian ? ageBand! : 'adult', seat: role === 'adult_rider' ? null : seat,
    participantName: (guardian ? child : name).trim(), signerName: name.trim(),
    guardianRelationship: guardian ? relationship.trim() : '', contact: contact.trim(), acknowledgements,
    bikeRegistration: role === 'adult_rider' ? bikeRegistration.trim() : '',
    emergencyName: emergencyName.trim(), emergencyPhone: emergencyPhone.trim(),
  } : null;
  const detailProblem = !role ? 'Choose who is signing.' : !form ? 'Choose the child’s age group.' : participationDetailsProblem(form);
  const seatProblem = guardian && ageBand === 'under_8' && seat === 'pillion' ? passengerProblem(ageBand, seat) : null;
  const signProblem = form ? participationProblem(form) : detailProblem;

  const changeRole = (next: ParticipationRole) => {
    if (role === next) return;
    setRole(next);
    setSeat(null);
    setAgeBand(null);
    setName('');
    setChild('');
    setRelationship('');
    setContact('');
    setRegistration('');
    setEmergencyName('');
    setEmergencyPhone('');
    setEmergencyOpen(false);
    setAcknowledgements([]);
  };
  const sign = async () => {
    if (!form || signProblem || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFailed(null);
    try {
      const attempt = pending.current ?? { id: newParticipationRequestId(), form };
      pending.current = attempt;
      try {
        await keepPendingReference(AsyncStorage, scope, { rideId: event.rideId, version: event.version, requestId: attempt.id });
      } catch {
        setFailed({ kind: 'device' });
        return;
      }
      const receipt = await submitParticipation(event.rideId, event.version, attempt.id, attempt.form, { data, me });
      setSigned({ receipt, form: attempt.form, demo: isDemo });
    } catch (error) {
      if (!pending.current) setFailed({ kind: 'device' });
      else setFailed({ kind: error instanceof Error && error.message === PARTICIPATION_CHANGED ? 'changed' : 'unknown', reference: pending.current.id });
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  };

  const finish = async (after: () => void) => {
    if (pending.current) {
      // If the marker survives a device storage error, checking the same receipt again is harmless.
      await forgetPendingReference(AsyncStorage, scope, { rideId: event.rideId, version: event.version, requestId: pending.current.id }).catch(() => {});
    }
    after();
  };
  if (signed) return <ReceiptView event={event} signed={signed} onExit={() => void finish(onExit)} next={() => void finish(reload)} />;
  if (failed || busy) return <Screen padTop>
    <EventHeading event={event} />
    {busy ? <Body>Recording your declaration…</Body> : failed?.kind === 'changed' ? <>
      <Notice tone="warn" title="Review the current form">{PARTICIPATION_CHANGED}</Notice>
      <Button label="Open current form" onPress={() => void finish(reload)} />
    </> : <>
      {failed?.kind === 'device' ? <Notice tone="warn" title="This device couldn’t save a recovery reference">The form has not been sent. Check device storage or speak to the ride desk.</Notice>
        : <><Notice tone="warn" title="Receipt not confirmed">Retry with the same details. You can also return to this ride on this device to check the pending sign-in.</Notice>
          <Body selectable>Pending reference {failed?.reference}</Body><Small>Give this reference to the ride desk if you need help.</Small></>}
      <Button label="Retry this sign-in" onPress={sign} />
    </>}
    {!busy ? <Button label="Leave form" kind="quiet" onPress={onExit} /> : null}
  </Screen>;
  if (review && form) return <Screen padTop scrollToTopKey="review">
    <EventHeading event={event} />
    <Card>
      <H2>Review and sign</H2>
      <Body strong>{guardian ? `Permission for ${form.participantName}` : form.participantName}</Body>
      <Body>{guardian ? `Signed by ${form.signerName}, ${form.guardianRelationship}` : roles.find(item => item.value === role)?.label}
        {form.seat ? ` · ${form.seat === 'sidecar' ? 'Sidecar' : 'Pillion'}` : ''}
        {guardian ? ` · ${ageBand === 'under_8' ? 'Under 8' : '8–17'}` : ''}</Body>
      <PrivateDetails form={form} />
      <Button kind="secondary" size="small" label="Edit details" onPress={() => { setAcknowledgements([]); setReview(false); }} />
    </Card>
    <SignedWords event={event} form={form} />
    <Stack gap={space.xs}>
      <H2>Your signature</H2>
      <Body>Tick each statement you agree with. Your typed name, {form.signerName}, will be attached when you sign.</Body>
      {acknowledgementLabels(form.role).map(({ key, label }) => {
        const checked = acknowledgements.includes(key);
        return <ListRow key={key} title={<Body>{label}</Body>} lines="all" checked={checked} accessibilityLabel={label}
          left={<Ionicons name={checked ? 'checkbox' : 'square-outline'} color={checked ? colors.ok : colors.boneDim} size={24} />}
          onPress={() => setAcknowledgements(prior => prior.includes(key) ? prior.filter(k => k !== key) : [...prior, key])} />;
      })}
    </Stack>
    <Stack gap={space.xs}>
      <Button label={guardian ? 'Sign child’s permission' : 'Sign my declaration'} disabled={!!signProblem} onPress={sign} />
      {signProblem ? <Small style={{ color: colors.danger }}>{signProblem}</Small> : null}
    </Stack>
    <Button kind="quiet" label="Leave without signing" onPress={onExit} />
  </Screen>;
  return <Screen padTop scrollToTopKey="details">
    <EventHeading event={event} />
    <Stack gap={space.sm}>
      <H2>Ride declaration</H2>
      <Body>Each adult rider or passenger signs for themselves. A parent or guardian gives permission for one child passenger at a time.</Body>
      <Choices label="Who is signing?" value={role} options={roles} onChange={changeRole} />
    </Stack>
    {role ? <Stack gap={space.lg}>
      {role === 'adult_rider' ? <Small>This form accepts riders aged 18 or over. If you are younger, speak to the ride desk about eligibility before riding.</Small> : null}
      {guardian ? <>
        <Field label="Child’s full name" value={child} onChangeText={setChild} autoCapitalize="words" maxLength={120} />
        <Choices label="Child’s age on ride day" value={ageBand} options={[...childAges]} onChange={setAgeBand} />
      </> : null}
      {role !== 'adult_rider' ? <Choices label="Passenger’s seat" value={seat} options={[...seats]} onChange={setSeat} /> : null}
      {seatProblem ? <Notice tone="warn">{seatProblem}</Notice> : null}
      <Field label={guardian ? 'Parent or guardian’s full name' : 'Your full name'} value={name} onChangeText={setName} autoCapitalize="words" maxLength={120} />
      {guardian ? <Field label="Your relationship to the child" value={relationship} onChangeText={setRelationship} maxLength={80} /> : null}
      <Field label="Your phone number (optional)" value={contact} onChangeText={setContact} keyboardType="phone-pad" maxLength={30}
        hint="Use an adult’s number so an authorised organiser can reach you about this ride." />
      {role === 'adult_rider' ? <Field label="Bike registration (optional)" value={bikeRegistration} onChangeText={setRegistration}
        autoCapitalize="characters" autoCorrect={false} maxLength={12} /> : null}
      <Disclosure title="Emergency contact (optional)" summary={emergencyName || 'Someone the ride desk may call in an emergency.'}
        open={emergencyOpen} onToggle={() => setEmergencyOpen(!emergencyOpen)}>
        <Field label="Emergency contact’s name" value={emergencyName} onChangeText={setEmergencyName} autoCapitalize="words" maxLength={120} />
        <Field label="Emergency contact’s phone" value={emergencyPhone} onChangeText={setEmergencyPhone} keyboardType="phone-pad" maxLength={30}
          hint="Give both their name and number, or leave both empty." />
      </Disclosure>
      <Small>Authorised ride organisers can see the sign-in record. It is kept privately, outside the public lists and club chats.</Small>
    </Stack> : null}
    <Stack gap={space.xs}>
      <Button label="Read my declaration" disabled={!!detailProblem} onPress={() => setReview(true)} />
      {detailProblem && detailProblem !== seatProblem ? <Small style={{ color: colors.danger }}>{detailProblem}</Small> : null}
    </Stack>
    <Button kind="quiet" label="Leave without signing" onPress={onExit} />
  </Screen>;
}

function Recovery({ references, scope, onExit, startAnother }: {
  references: PendingReference[]; scope: PendingScope; onExit: () => void; startAnother: () => void;
}) {
  const [checking, setChecking] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ ref: PendingReference; receipt: ParticipationReceipt | null; offline: boolean } | null>(null);
  const check = async (ref: PendingReference) => {
    setChecking(ref.requestId);
    setAnswer(null);
    try {
      const receipt = await getParticipationReceipt(ref.rideId, ref.version, ref.requestId);
      setAnswer({ ref, receipt, offline: false });
    } catch {
      setAnswer({ ref, receipt: null, offline: true });
    } finally { setChecking(null); }
  };
  const finish = async () => {
    if (answer?.receipt) await forgetPendingReference(AsyncStorage, scope, answer.ref).catch(() => {});
    onExit();
  };
  return <Screen padTop>
    <H1 level={1}>Check a previous sign-in</H1>
    <Body>This device saved a pending reference for this ride. Check for a receipt before signing for the same person again.</Body>
    {references.map(ref => <Card key={ref.requestId}>
      <Body selectable>Pending reference {ref.requestId}</Body>
      <Button label="Check for receipt" kind="secondary" disabled={!!checking} busy={checking === ref.requestId} onPress={() => void check(ref)} />
      {answer?.ref.requestId === ref.requestId ? answer.receipt ? <>
        <Notice title={scope === 'demo' ? 'Demo receipt found' : 'Declaration recorded'} tone="ok">This confirms one declaration for this ride. Bookings, payment and check-in are separate.</Notice>
        <Body selectable>Receipt {answer.receipt.reference}</Body>
        <Body>{melbourneDateShown(answer.receipt.acceptedAt)} at {melbourneTime(answer.receipt.acceptedAt)} (Melbourne)</Body>
        <Small>Save the receipt reference before you finish.</Small>
      </> : <Notice tone="warn" title={answer.offline ? 'Receipt check unavailable' : 'No receipt found yet'}>
        Keep the pending reference and ask the ride desk to check it. You can check again here.
      </Notice> : null}
    </Card>)}
    <Button label={answer?.receipt ? 'Finish' : 'Back'} onPress={() => void finish()} />
    <Button label="Start for a different person" kind="quiet" onPress={startAnother} />
  </Screen>;
}

function LoadForm({ rideId, onExit }: { rideId: string; onExit: () => void }) {
  const { data, me, isDemo } = useClub();
  const scope = isDemo ? 'demo' : 'live';
  const demo = useRef({ data, me });
  useEffect(() => { demo.current = { data, me }; }, [data, me]);
  const [revision, setRevision] = useState(0);
  const [references, setReferences] = useState<PendingReference[]>([]);
  const ignored = useRef(new Set<string>());
  const [result, setResult] = useState<ParticipationEvent | 'closed' | 'failed' | 'storage' | null>(null);
  const reload = () => { setReferences([]); setResult(null); setRevision(prior => prior + 1); };
  useEffect(() => {
    let active = true;
    const load = async () => {
      let pending: PendingReference[];
      try { pending = (await participationPending(AsyncStorage, scope, rideId)).filter(ref => !ignored.current.has(ref.requestId)); }
      catch { if (active) setResult('storage'); return; }
      if (!active) return;
      if (pending.length) { setReferences(pending); return; }
      const events = await listParticipationEvents(rideId, demo.current);
      if (active) setResult(events.find(event => event.rideId === rideId) ?? 'closed');
    };
    load().catch(() => { if (active) setResult('failed'); });
    return () => { active = false; };
  }, [rideId, revision, scope]);

  if (references.length) return <Recovery references={references} scope={scope} onExit={onExit} startAnother={() => {
    references.forEach(ref => ignored.current.add(ref.requestId));
    reload();
  }} />;

  if (typeof result === 'object' && result && result.termsVersion === TERMS_VERSION)
    return <FormForEvent key={result.version} event={result} onExit={onExit} reload={reload} />;
  return <Screen padTop>
    <H1 level={1}>Ride declaration</H1>
    <View accessibilityLiveRegion="polite">
      {result === null ? <Body>Loading this ride…</Body> : result === 'failed' ? <Notice tone="warn">The form could not be loaded. Check your connection and try again.</Notice>
        : result === 'storage' ? <Notice tone="warn">This device could not read saved sign-in references. Check device storage or speak to the ride desk.</Notice>
        : result === 'closed' ? <Notice title="Sign-in is unavailable">Ask the ride desk whether sign-in is open for this event.</Notice>
          : <Notice tone="warn" title="This version needs an update">Update the app or ask the ride desk for the current event form.</Notice>}
    </View>
    {result === 'failed' || result === 'closed' || result === 'storage' ? <Button label="Try again" kind="secondary" onPress={reload} /> : null}
    <Button kind="quiet" label="Back" onPress={onExit} />
  </Screen>;
}

export function RideParticipationForm({ rideId, onExit }: { rideId: string; onExit: () => void }) {
  const { me } = useClub();
  return <LoadForm key={`${rideId}:${me?.id ?? 'guest'}`} rideId={rideId} onExit={onExit} />;
}

export function RideParticipationScreen({ route, navigation }: RootScreen<'RideParticipation'>) {
  return <RideParticipationForm rideId={route.params.rideId} onExit={() => navigation.goBack()} />;
}
