import React, { useRef, useState } from 'react';
import { useClub } from '../data/clubContext';
import { useLending, useLendingSubmission } from '../data/lending/LendingProvider';
import { dateHintWith, formatAuDate, parseAuDate, typeDate } from '../domain/dates';
import { LENDING_CONSENT, LENDING_REMOVE_COPY, type LendingWindow } from '../domain/lending';
import { dateWindowProblem, reservationActionAllowed, reservationTiming, type ReservationAction, type ReservationRecord } from '../domain/lendingReservations';
import { postingRulesProblem } from '../domain/postingRules';
import { displayName } from '../domain/profile';
import type { RootScreen } from '../navigation/types';
import { colors } from '../theme';
import { Body, Button, Card, Choices, ConfirmButton, Field, H2, KeyValue, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { ReportBox } from '../ui/ReportBox';
import { LendingContact, LendingGate, LendingPaging, LendingPending, LendingReadMessage, useLendingAction } from './lendingBits';
import { useLendingDateOffer, useLendingRead, type ReviewedDateOffer } from './lendingHooks';
import { LENDING_CATEGORY_LABEL } from './lendingUi';

const DAY_CHANGED = 'The Melbourne date changed. Refresh and review this action.';
const UNAVAILABLE = 'This reservation is unavailable. It may have been removed or your access changed.';
const DATE_INPUT_HINT = 'Enter day, month and four-digit year.';
const blocksActions = (phase: ReturnType<typeof useLendingSubmission>['phase']) =>
  phase === 'saving' || phase === 'uncertain' || phase === 'complete';

function Dates({ pickupOn, dueOn }: LendingWindow) {
  return <>
    <KeyValue label="Planned pickup" value={formatAuDate(pickupOn)} />
    <KeyValue label="Return by" value={formatAuDate(dueOn)} />
  </>;
}

function ReservationField(props: React.ComponentProps<typeof Field>) {
  const [focused, setFocused] = useState(false);
  return <Field {...props} style={[props.style, focused && { borderColor: colors.redText }]}
    onFocus={event => { setFocused(true); props.onFocus?.(event); }}
    onBlur={event => { setFocused(false); props.onBlur?.(event); }} />;
}

export function LendingDatesScreen(props: RootScreen<'LendingDates'>) {
  const { actor, mode } = useLending();
  return <DateSearch key={JSON.stringify([mode, actor])} {...props} />;
}

function DateSearch({ navigation }: RootScreen<'LendingDates'>) {
  const { allowed, decisionDay, decisionInstant } = useLending();
  const [pickup, setPickup] = useState('');
  const [due, setDue] = useState('');
  const [window, setWindow] = useState<LendingWindow | null>(null);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [clockChanged, setClockChanged] = useState(false);
  const pickupOn = parseAuDate(pickup);
  const dueOn = parseAuDate(due);
  const problem = pickup && due ? dateWindowProblem({ pickupOn: pickupOn ?? '', dueOn: dueOn ?? '' }, decisionDay) : null;
  const windowProblem = window && dateWindowProblem(window, decisionDay);
  const query = window && { ...window, cursor: cursors.at(-1), limit: 30 };
  const read = useLendingRead(JSON.stringify(['search dates', query]), async api => query ? api.listDateItems(query) : null,
    { enabled: !!window && !windowProblem, day: decisionDay });
  const edit = (set: (text: string) => void, text: string) => {
    set(typeDate(text));
    setWindow(null);
    setCursors([null]);
    setClockChanged(false);
  };
  if (!allowed) return <LendingGate>{null}</LendingGate>;
  return <Screen onRefresh={window && !windowProblem ? read.refresh : undefined}>
    <H2>Choose dates</H2>
    <LendingPending dateReservations />
    <ReservationField label="Planned pickup" value={pickup} hint={dateHintWith(pickupOn, 'DD/MM/YYYY · after today')}
      accessibilityHint={DATE_INPUT_HINT} keyboardType="number-pad" maxLength={10} onChangeText={value => edit(setPickup, value)} />
    <ReservationField label="Return by" value={due} hint={dateHintWith(dueOn, 'DD/MM/YYYY · on or after planned pickup')}
      accessibilityHint={DATE_INPUT_HINT} keyboardType="number-pad" maxLength={10} onChangeText={value => edit(setDue, value)} />
    {problem || clockChanged ? <Notice>{problem ?? DAY_CHANGED}</Notice> : null}
    <Button label="Find gear" disabled={!pickupOn || !dueOn || !!problem} onPress={() => {
      if (!pickupOn || !dueOn || problem) return;
      if (decisionInstant().day !== decisionDay) { setClockChanged(true); return; }
      setClockChanged(false);
      if (window?.pickupOn === pickupOn && window.dueOn === dueOn && cursors.length === 1) {
        void read.refresh();
      } else {
        setCursors([null]);
        setWindow({ pickupOn, dueOn });
      }
    }} />
    {window && !windowProblem ? <>
      <LendingReadMessage {...read} error={read.error && 'Could not check gear for those dates.'} />
      {read.data?.items.length === 0 ? <Notice>No gear available for those dates.</Notice> : null}
      {read.data?.items.length ? <Card style={{ padding: 0, gap: 0 }}>
        {read.data.items.map((hit, index, items) => <ListRow key={hit.id} lines="all" title={hit.title}
          subtitle={hit.area ? LENDING_CATEGORY_LABEL[hit.category] + ' · ' + hit.area : LENDING_CATEGORY_LABEL[hit.category]}
          last={index === items.length - 1} onPress={() => {
            if (read.isCurrent()) navigation.navigate('LendingItem', { id: hit.id, dates: window });
          }} />)}
      </Card> : null}
      {read.data ? <LendingPaging next={read.data.nextCursor} cursors={cursors} setCursors={setCursors} /> : null}
    </> : null}
  </Screen>;
}

type ItemNavigation = RootScreen<'LendingItem'>['navigation'];

export function LendingDateItem({ id, dates, navigation }: { id: string; dates: LendingWindow; navigation: ItemNavigation }) {
  const { mode, actor } = useLending();
  const identity = JSON.stringify([mode, actor]);
  const [origin] = useState(identity);
  if (identity !== origin) return <LendingGate><Screen>
    <Notice>Start a new date search for this account.</Notice>
    <Button label="Choose new dates" kind="secondary" onPress={() => navigation.popTo('LendingDates')} />
  </Screen></LendingGate>;
  return <DateItemReview key={JSON.stringify([mode, actor, id, dates.pickupOn, dates.dueOn])} id={id} dates={dates} navigation={navigation} />;
}

function DateItemReview({ id, dates, navigation }: { id: string; dates: LendingWindow; navigation: ItemNavigation }) {
  const { allowed, decisionDay } = useLending();
  const read = useLendingDateOffer(id, dates.pickupOn, dates.dueOn);
  const action = useReviewedDateAction(read);
  const problem = dateWindowProblem(dates, decisionDay);
  if (!allowed) return <LendingGate>{null}</LendingGate>;
  return <Screen onRefresh={problem ? undefined : read.refresh}>
    <LendingPending dateReservations />
    <Card><Dates {...dates} /></Card>
    {problem ? <Notice>{problem}</Notice> : <LendingReadMessage {...read} missing={!read.data}
      error={read.error && 'Could not check this item for those dates.'}
      missingMessage="This item is unavailable for those dates. Check again or choose new dates." />}
    {action.error ? <Notice tone="danger">{action.error}</Notice> : null}
    {read.data && !problem ? <DateRequestForm key={read.generation} offer={read.data} dates={dates} action={action} navigation={navigation} /> : null}
    <Button label="Choose new dates" kind="secondary" onPress={() => navigation.popTo('LendingDates')} />
  </Screen>;
}

type ActionReview = { isCurrent: () => boolean; refresh: () => Promise<void> };

function useReviewedDateAction(review: ActionReview) {
  const { decisionDay, decisionInstant } = useLending();
  const { run, error } = useLendingAction();
  const [staleReviewDay, setStaleReviewDay] = useState<string | null>(null);
  const verify = () => {
    if (decisionInstant().day !== decisionDay) {
      setStaleReviewDay(decisionDay);
      void review.refresh();
      return false;
    }
    return review.isCurrent();
  };
  return { day: decisionDay, verify, run, refresh: review.refresh, error: staleReviewDay === decisionDay ? DAY_CHANGED : error };
}

function DateRequestForm({ offer, dates, action, navigation }: {
  offer: ReviewedDateOffer;
  dates: LendingWindow;
  action: ReturnType<typeof useReviewedDateAction>;
  navigation: ItemNavigation;
}) {
  const { item, hit } = offer;
  const { me, data } = useClub();
  const owner = data.members.find(member => member.id === item.ownerId);
  const chapter = data.chapters.find(entry => entry.id === item.audienceChapterId);
  const { phase } = useLendingSubmission();
  const { day, verify, run } = action;
  const [consent, setConsent] = useState<'yes' | 'no'>('no');
  const rules = postingRulesProblem(me);
  const locked = blocksActions(phase);
  return <>
    <Card>
      <H2>{item.title}</H2>
      <KeyValue label="Category" value={LENDING_CATEGORY_LABEL[item.category]} />
      {item.description ? <Body selectable>{item.description}</Body> : null}
      {item.area ? <KeyValue label="Area" value={item.area} /> : null}
      <KeyValue label="Owner" value={owner ? displayName(owner) : 'Member'} />
      <KeyValue label="Visible to" value={item.audienceChapterId ? chapter?.name ?? 'Chapter' : 'Whole club'} />
    </Card>
    {!locked ? <Stack>
      <Small>The owner needs to accept these dates. You’ll then review the condition before agreeing to collect.</Small>
      <Body>{LENDING_CONSENT}</Body>
      <Choices minChoiceHeight={48} label="Keep a private loan record?" value={consent} onChange={value => { if (verify()) setConsent(value); }}
        options={[{ value: 'no', label: 'Not yet' }, { value: 'yes', label: 'I understand' }]} />
      <Button label="Request these dates" disabled={consent !== 'yes' || !!rules} onPress={() => {
        if (consent === 'yes' && !rules && verify()) void run({
          operation: 'request_dates', itemId: item.id,
          input: { pickupOn: dates.pickupOn, dueOn: dates.dueOn, expectedItemRevision: hit.revision, expectedDay: day },
        });
      }} />
    </Stack> : null}
    {rules ? <><Notice>{rules}</Notice><Button label="Read and agree to the rules" kind="secondary" onPress={() => navigation.navigate('PostingRulesGate')} /></> : null}
    {owner ? <LendingContact key={owner.id} id={owner.id} name={displayName(owner)} /> : null}
    <ReportBox key={JSON.stringify([me?.id, item.id])} kind="lending_item" targetId={item.id} authorId={item.ownerId} />
  </>;
}

function reservationStatus(record: ReservationRecord, timingMatches = true) {
  if (timingMatches && record.timing === 'window_ended') return 'Collection window ended';
  if (record.timing !== 'ended' && record.visibility === 'settlement') {
    return record.state === 'date_requested' ? 'Request restricted' : 'Collection restricted';
  }
  switch (record.state) {
    case 'date_requested': return 'Requested';
    case 'date_held': return record.acknowledgedAt ? 'Agreed to collect' : 'Accepted · agreement needed';
    case 'cancelled': return 'Cancelled before handover';
    case 'withdrawn': return 'Withdrawn';
    case 'declined': return 'Declined';
  }
}

export function MyLendingReservationsScreen(props: RootScreen<'MyLendingReservations'>) {
  const { actor, mode } = useLending();
  return <LendingGate><ReservationList key={JSON.stringify([mode, actor])} {...props} /></LendingGate>;
}

function ReservationList({ navigation }: RootScreen<'MyLendingReservations'>) {
  const { decisionDay } = useLending();
  const [scope, setScope] = useState<'current' | 'history'>('current');
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const query = { scope, cursor: cursors.at(-1), limit: 30 };
  const read = useLendingRead(JSON.stringify(['reservations', query]), api => api.listMyReservations(query), { day: decisionDay });
  return <Screen onRefresh={read.refresh}>
    <H2>Date reservations</H2>
    <LendingPending dateReservations />
    <Choices minChoiceHeight={48} options={[{ value: 'current', label: 'Current' }, { value: 'history', label: 'History' }]}
      value={scope} onChange={value => { setScope(value); setCursors([null]); }} />
    <LendingReadMessage {...read} error={read.error && 'Could not load your date reservations.'} />
    {read.data?.items.length === 0 ? <Notice>{scope === 'current' ? 'No current date reservations.' : 'No date reservation history to show.'}</Notice> : null}
    {read.data?.items.length ? <Card style={{ padding: 0, gap: 0 }}>
      {read.data.items.map((record, index, items) => <ListRow key={record.id} lines="all" title={record.terms?.title ?? record.itemTitle}
        subtitle={(record.role === 'owner' ? 'Lending · ' : 'Borrowing · ') + reservationStatus(record) +
          '\nPlanned pickup ' + formatAuDate(record.pickupOn) + '\nReturn by ' + formatAuDate(record.dueOn)}
        onPress={() => { if (read.isCurrent()) navigation.navigate('LendingReservation', { id: record.id }); }} last={index === items.length - 1} />)}
    </Card> : null}
    {read.data ? <LendingPaging next={read.data.nextCursor} cursors={cursors} setCursors={setCursors} /> : null}
  </Screen>;
}

export function LendingReservationScreen(props: RootScreen<'LendingReservation'>) {
  const { actor, mode } = useLending();
  return <Reservation key={JSON.stringify([mode, actor, props.route.params.id])} {...props} />;
}

function Reservation({ route, navigation }: RootScreen<'LendingReservation'>) {
  const { allowed, decisionDay } = useLending();
  const { id } = route.params;
  const read = useLendingRead(JSON.stringify(['reservation', id]), async api => {
    const record = await api.getReservation(id);
    if (record?.kind === 'loan') return record.loanId === id ? record : null;
    return record?.kind === 'reservation' && record.id === id ? record : null;
  }, { day: decisionDay });
  const [draft, setDraft] = useState<Draft>(null);
  const action = useReviewedDateAction(read);
  const opened = useRef<number | undefined>(undefined);
  if (!allowed) return <LendingGate>{null}</LendingGate>;
  const detail = read.data;
  return <Screen onRefresh={read.refresh}>
    <LendingPending dateReservations currentReservation={{ id, refresh: read.refresh }} />
    <LendingReadMessage {...read} missing={!detail} missingMessage={UNAVAILABLE}
      error={read.error && 'Could not check this reservation.'} />
    {action.error ? <Notice tone="danger">{action.error}</Notice> : null}
    {detail?.kind === 'loan' ? <Card>
      <H2>Collected</H2>
      <Dates {...detail} />
      <Button label="Open loan record" onPress={() => {
        if (action.verify() && opened.current !== read.generation) {
          opened.current = read.generation;
          navigation.navigate('LendingLoan', { id: detail.loanId });
        }
      }} />
    </Card> : null}
    {detail?.kind === 'reservation' ? <ReservationContent key={read.generation} record={detail} action={action}
      draft={draft} setDraft={setDraft} navigation={navigation} /> : null}
  </Screen>;
}

function reservationNext(record: ReservationRecord) {
  const owner = record.role === 'owner';
  const deadline = formatAuDate(record.dueOn);
  if (record.timing === 'window_ended') return 'Close this arrangement if you need to request new dates.';
  if (record.timing === 'ended') return null;
  if (record.visibility === 'settlement') return 'Only settlement details are available. Close this arrangement if it is no longer needed.';
  const late = record.timing === 'after_planned_pickup' ? 'Planned pickup has passed. ' : '';
  if (record.state === 'date_requested') return late + (owner
    ? record.actions.includes('accept_dates') ? 'Review and accept the request by ' + deadline + '.'
      : 'You can’t accept this request right now. Acceptance closes on ' + deadline + '. You can decline it so the borrower can make a new request.'
    : 'The owner needs to accept the request by ' + deadline + '.');
  if (!record.acknowledgedAt) return late + (owner
    ? 'The borrower needs to agree to these dates and the condition by ' + deadline + '.'
    : 'Review both dates and the condition, then agree to collect by ' + deadline + '.');
  if (record.timing === 'upcoming') return 'Collection opens on ' + formatAuDate(record.pickupOn) + '.';
  if (record.pickupBlocked) return late + 'Collection can’t go ahead yet. The owner needs to check the item.';
  const exchange = owner ? 'Mark Handed over when the borrower receives the item.' : 'The owner records handover when you collect the item.';
  return late + (late ? 'You can still collect by ' : 'You can collect by ') + deadline + '. ' + exchange;
}

const actionCopy: Record<ReservationAction, { label: string; confirm: string; note: string }> = {
  accept_dates: { label: 'Accept request', confirm: 'Accept these dates', note: 'Accepting holds these exact dates. The borrower must agree before collection.' },
  agree_dates: { label: 'Agree to collect', confirm: 'Confirm agreement', note: 'You agree to both dates, the item details and the owner’s condition above.' },
  handover_dates: { label: 'Handed over', confirm: 'Confirm handover', note: 'Only confirm after physically giving the complete item to the borrower.' },
  withdraw_dates: { label: 'Withdraw request', confirm: 'Yes, withdraw request', note: 'This ends the request. Choose new dates to make a fresh request.' },
  decline_dates: { label: 'Decline request', confirm: 'Yes, decline request', note: 'This ends the request. The borrower can make a fresh request.' },
  cancel_dates: { label: 'Cancel collection', confirm: 'Yes, cancel collection', note: 'Cancelling releases the hold now. Someone else may take these dates before a new request is accepted.' },
  remove_date_history: { label: 'Remove from my history', confirm: 'Yes, remove from my history', note: LENDING_REMOVE_COPY },
};
const requiresDay = (operation: ReservationAction) =>
  operation === 'accept_dates' || operation === 'agree_dates' || operation === 'handover_dates';

type Draft = { revision: number; day: string; note: string } | null;

function ReservationContent({ record, action, draft, setDraft, navigation }: {
  record: ReservationRecord;
  action: ReturnType<typeof useReviewedDateAction>;
  draft: Draft;
  setDraft: (value: Draft) => void;
  navigation: RootScreen<'LendingReservation'>['navigation'];
}) {
  const { me } = useClub();
  const { phase } = useLendingSubmission();
  const timingMatches = record.timing === reservationTiming(record.state, record, action.day);
  const actions = record.actions.filter(operation =>
    reservationActionAllowed(record, operation) && (timingMatches || !requiresDay(operation)));
  const primary = actions.find(requiresDay);
  const note = draft?.note ?? '';
  const changed = draft !== null && draft.revision !== record.revision;
  const dayChanged = draft !== null && draft.day !== action.day;
  const rules = note.trim() ? postingRulesProblem(me) : null;
  const acceptDisabled = changed || dayChanged || !!rules;
  const act = (operation: ReservationAction) => {
    if (!action.verify() || !actions.includes(operation) || (operation === 'accept_dates' && acceptDisabled)) return;
    const input = operation === 'accept_dates' ? { expectedDay: action.day, conditionNote: note }
      : requiresDay(operation) ? { expectedDay: action.day } : {};
    void action.run({ operation, loanId: record.id, expectedRevision: record.revision, input });
    setDraft(null);
  };
  const next = timingMatches ? reservationNext(record) : null;
  return <>
    <Card>
      <H2>{record.terms?.title ?? record.itemTitle}</H2>
      <Dates {...record} />
      <Body strong>{reservationStatus(record, timingMatches)}</Body>
      {next ? <Body>{next}</Body> : null}
      {!timingMatches ? <>
        <Notice>Your phone and the reservation service show different Melbourne dates. Refresh to check which collection actions are available today.</Notice>
        <Button label="Refresh reservation" kind="secondary" onPress={() => void action.refresh()} />
      </> : null}
      {record.counterparty ? <KeyValue label={record.role === 'owner' ? 'Borrower' : 'Owner'} value={record.counterparty.name} /> : null}
      {record.endedReason ? <Small>{record.endedReason}</Small> : null}
    </Card>
    {record.terms ? <Stack>
      <H2>Accepted item details</H2>
      <Body>{LENDING_CATEGORY_LABEL[record.terms.category]}{record.terms.area ? ' · ' + record.terms.area : ''}</Body>
      {record.terms.description ? <Body selectable>{record.terms.description}</Body> : null}
    </Stack> : null}
    {record.acceptedCondition ? <Stack><H2>Owner’s collection condition</H2><Body selectable>{record.acceptedCondition}</Body></Stack>
      : record.state === 'date_held' && record.visibility === 'participant' ? <Small>No collection condition note was recorded.</Small> : null}
    {!blocksActions(phase) ? <Stack>
      {primary === 'accept_dates' ? <>
        {changed ? <>
          <Notice>This reservation changed. Review the current dates and clear your unsent note before accepting.</Notice>
          <Button label="Clear unsent note" kind="secondary" onPress={() => setDraft(null)} />
        </> : null}
        {draft && dayChanged && !changed ? <>
          <Notice>The Melbourne date changed. Review both reservation dates and your condition before accepting.</Notice>
          <Button label="Use this condition today" kind="secondary" onPress={() => {
            if (action.verify()) setDraft({ ...draft, day: action.day });
          }} />
        </> : null}
        <ReservationField label="Condition before collection (optional)" value={note} multiline
          hint="Visible in this private record. Leave out addresses and contact details."
          onChangeText={value => {
            if (!action.verify()) return;
            const note = [...value].slice(0, 500).join('');
            setDraft(note ? { revision: draft?.revision ?? record.revision, day: draft?.day ?? action.day, note } : null);
          }} />
        {rules ? <Notice>{rules}</Notice> : null}
      </> : null}
      {actions.map(operation => {
        const copy = actionCopy[operation];
        return <ConfirmButton key={operation} kind={operation === primary ? 'primary' : 'danger'}
          label={copy.label} confirmLabel={copy.confirm} confirmNote={copy.note}
          disabled={operation === 'accept_dates' && acceptDisabled} onConfirm={() => act(operation)} />;
      })}
      {record.role === 'borrower' && record.timing === 'ended' ? <Button label="Choose new dates" kind="secondary"
        onPress={() => navigation.navigate('LendingDates')} /> : null}
    </Stack> : null}
  </>;
}
