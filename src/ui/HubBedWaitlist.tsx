import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { useClub } from '../data/clubContext';
import { useHubBedWaitlist } from '../data/HubBedWaitlistProvider';
import { isApprovedMember } from '../domain/access';
import { settleActing } from '../domain/acting';
import { managesRide } from '../domain/crew';
import { formatAuDate } from '../domain/dates';
import { HubBedWaitlistError, hubBedWaitlistTextValid, type HubBedWaitlistCommand, type HubBedWaitlistCursor,
  type HubBedWaitlistReceipt, type HubBedWaitlistRequest } from '../domain/hubBedWaitlist';
import { groupBedsForBooking, groupBedsTaken, groupPartyFits, hubFor, MAX_REG_NOTES, MAX_SHARE_WITH, myRegistration, registrationsClosed, STAYING_LABEL, type RegisterInput } from '../domain/hubs';
import { activeCall } from '../domain/rideCalls';
import { melbourneDate } from '../domain/rides';
import { space } from '../theme';
import { Body, Button, Card, ConfirmButton, H2, Notice, SectionTitle, Small, Stack, Toggle } from './primitives';

const consentCopy = 'An organiser may book these exact group-bed details for me when they fit. Joining does not reserve beds or guarantee queue priority.';
const closedReasons = {
  registration_changed: 'Your saved registration changed.', event_changed: 'The ride changed.',
  parent_removed: 'This ride no longer takes registrations.', ineligible: 'Your access to this hub changed.',
  registrations_closed: 'Registrations have closed.',
};
const beds = (pillion: boolean) => pillion ? '2 beds' : '1 bed';
type Waiting = Extract<HubBedWaitlistRequest, {state: 'waiting'}>;
type Kind = HubBedWaitlistCommand['kind'];
type Mode = 'new' | 'check' | 'retry';
function Recovery({command, busy, message, onAction}: {
  command: HubBedWaitlistCommand; busy: boolean; message?: string | null;
  onAction: (command: HubBedWaitlistCommand, mode: Mode) => Promise<void>;
}) {
  const label = {join:'join request',withdraw:'withdrawal',promote:'booking'}[command.kind];
  return <Card>
    <Body strong>{busy ? 'Checking waiting-list ' + label + '…' : 'Waiting-list ' + label + ' unconfirmed'}</Body>
    <Small>Checking or retrying uses the original request details.</Small>
    {message ? <Notice>{message}</Notice> : null}
    <Button label="Check" accessibilityLabel={'Check waiting-list ' + label} kind="secondary" disabled={busy}
      onPress={() => void onAction(command, 'check')} />
    <Button label="Retry same request" accessibilityLabel={'Retry same waiting-list ' + label} kind="secondary" disabled={busy}
      onPress={() => void onAction(command, 'retry')} />
  </Card>;
}
function Details({ party }: { party: Pick<RegisterInput, 'pillion' | 'shareWith' | 'notes'> }) {
  return <Stack gap={space.xs}>
    <Body strong>{beds(party.pillion)} · {party.pillion ? 'Rider and pillion' : 'Rider only'}</Body>
    {party.shareWith ? <Body selectable>Sharing with {party.shareWith}</Body> : null}
    {party.notes ? <Body selectable>{party.notes}</Body> : null}
  </Stack>;
}
function retained(booking: RegisterInput | null) {
  if (!booking) return 'No saved registration.';
  const party = booking.staying === 'group' ? beds(booking.pillion) : booking.pillion ? 'rider and pillion' : 'rider only';
  return 'Booking kept: ' + STAYING_LABEL[booking.staying] + ' · ' + party + '.';
}
function outcome(request: HubBedWaitlistRequest): string | null {
  switch (request.state) {
    case 'withdrawn': return 'Waiting request withdrawn.';
    case 'closed': return 'Waiting request closed. ' + closedReasons[request.reason];
    case 'not_joined': return request.reason === 'use_booking' ? 'Use the registration form to book this party.' : 'You already have a waiting request.';
    case 'promoted': return 'This waiting request was booked on ' + formatAuDate(melbourneDate(request.decidedAt)) + '.';
    default: return null;
  }
}
function receiptMessage(receipt: HubBedWaitlistReceipt) {
  switch (receipt.outcome) {
    case 'capacity_unavailable': return 'The whole party did not fit. No beds were booked for this request.';
    case 'withdrawn': return 'Waiting request withdrawn.';
    case 'closed': return 'Waiting request closed.';
    case 'promoted': return 'The organiser booked this request.';
  }
}
function readError(error: unknown) {
  return error instanceof HubBedWaitlistError && error.code === 'unsupported'
    ? 'The bed waiting list is unavailable on this server.' : 'Couldn’t load the bed waiting list.';
}

// Only render the answer to the current read. Source changes hide older rows before the next effect.
function useRead<T>(read: () => Promise<T>, enabled: boolean, revision: number, refresh: number, source: object) {
  const key = useMemo(() => ({read, enabled, revision, refresh, source}), [read, enabled, revision, refresh, source]);
  const [last, setLast] = useState<{key: typeof key; value?: T; error?: string}>();
  if (!enabled && last) setLast(undefined);
  useLayoutEffect(() => {
    let active = true;
    if (key.enabled) void key.read().then(value => {
      if (active) setLast({key, value});
    }, error => {
      if (active) setLast({key, error: readError(error)});
    });
    return () => { active = false; };
  }, [key]);
  return enabled && last?.key === key ? last : undefined;
}

function bookingDetails(booking?: RegisterInput | null) {
  return booking ? JSON.stringify([booking.staying, booking.pillion, booking.shareWith, booking.notes]) : null;
}

export function useHubBedWaitlistOwn(rideId: string, active: boolean) {
  const {data, me, refresh, refreshError, isDemo} = useClub();
  const {api, revision, capture} = useHubBedWaitlist();
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = useCallback(() => setRefreshKey(n => n + 1), []);
  const read = useCallback(() => api.state(rideId), [api, rideId]);
  const authenticated = capture()();
  const ownRead = useRead(read, active && authenticated, revision, refreshKey, data);
  const own = ownRead?.value, hub = hubFor(rideId, data);
  const eligible = !!hub && isApprovedMember(me) && (!hub.membersOnly || ['fng','full','nomad'].includes(me.status));
  const bulk = me && myRegistration(rideId, me.id, data), bulkDetails = bookingDetails(bulk);
  const baseline = own?.registration;
  const visit = useMemo(() => ({read, active, eligible, authenticated}), [read, active, eligible, authenticated]);
  const currentVisit = useRef<typeof visit | null>(null);
  useLayoutEffect(() => { currentVisit.current = visit; return () => { currentVisit.current = null; }; }, [visit]);
  type Checked = {
    visit: typeof visit;
    response?: typeof own;
    booking?: RegisterInput | null;
    taken?: number;
    checkedAt?: number;
    verifyBooking: boolean;
    verifyCounts: boolean;
  };
  const [checked, setChecked] = useState<Checked>({visit, verifyBooking:false, verifyCounts:false});
  const bookingMismatch = checked.verifyBooking || (checked.booking !== undefined && bookingDetails(checked.booking) !== bulkDetails);
  const countMismatch = checked.verifyCounts || (checked.taken !== undefined && checked.taken !== groupBedsTaken(rideId, data));
  if (checked.visit !== visit) {
    // On blur keep only whether the ordinary source was disputed. Old notes and totals
    // cannot become visible again until a read succeeds in the next active visit.
    const sameAccount = checked.visit.read === read && authenticated && eligible;
    setChecked({visit, verifyBooking:sameAccount && bookingMismatch, verifyCounts:sameAccount && countMismatch});
  } else if (active && authenticated && eligible && own && checked.response !== own) {
    setChecked({visit, response:own, booking:baseline?.booking, taken:own.capacity?.taken, checkedAt:refreshKey,
      verifyBooking:!baseline, verifyCounts:!own.capacity});
  }
  const booking = checked.visit === visit && active ? checked.booking : undefined;
  // A capacity limit belongs to this read. A later failed refresh can retain the
  // member's saved booking while the canonical writer checks today's capacity.
  const capacity = checked.visit === visit && active && checked.response === own ? own?.capacity : undefined;
  const bookingUnverified = checked.verifyBooking && active;
  const ordinaryCommitted = (booking: RegisterInput | null) => {
    if (!active || !capture()() || currentVisit.current !== visit) return;
    const canonical = booking && {...booking, shareWith:booking.shareWith.trim(), notes:booking.notes.trim()};
    // A confirmed ordinary write changes only this member's contribution to the last
    // checked total. The UI still needs the bulk roster to agree before it can share it.
    setChecked(old => ({
      visit, booking:canonical, verifyBooking:false, verifyCounts:old.verifyCounts,
      taken:old.taken !== undefined && old.booking !== undefined
        ? old.taken - groupBedsForBooking(old.booking) + groupBedsForBooking(canonical) : undefined,
    }));
    reload();
  };
  const rosterPublication = useMemo(() => data.hubRegistrations && Symbol(), [data.hubRegistrations]);
  const [attempt, setAttempt] = useState<{refreshKey: number; rosterPublication?: symbol; pending: boolean; failed: boolean}>();
  const refreshedPromotion = useRef<string | null>(null);
  const refreshBookings = useCallback(async (promotionKey?: string) => {
    if (promotionKey) refreshedPromotion.current = promotionKey;
    const sameActor = capture();
    if (!active || !sameActor()) return;
    const started = {refreshKey, rosterPublication, pending:true, failed:false};
    setAttempt(started);
    let failed = false;
    try { await refresh(); } catch { failed = true; }
    if (sameActor()) {
      setAttempt(current => current === started ? {...started, pending:false, failed} : current);
      reload();
    }
  }, [active, capture, refresh, refreshKey, reload, rosterPublication]);
  const promotionKey = own?.request.state === 'promoted' && baseline ? own.request.id + ':' + baseline.generation : null;
  useEffect(() => {
    if (!promotionKey || refreshedPromotion.current === promotionKey) return;
    let current = true;
    void Promise.resolve().then(() => { if (current) void refreshBookings(promotionKey); });
    return () => { current = false; };
  }, [promotionKey, refreshBookings]);
  // Live refresh publishes a new booked list. A matching checked booking and total
  // can verify that publication even when the waiting-list RPC goes offline.
  if (attempt && !attempt.pending && !attempt.failed && !refreshError && rosterPublication &&
      rosterPublication !== attempt.rosterPublication && checked.visit === visit && checked.booking !== undefined &&
      checked.taken !== undefined && !bookingMismatch && !countMismatch) setAttempt(undefined);
  const awaitingCheck = !isDemo && attempt && (attempt.pending || checked.checkedAt === undefined || checked.checkedAt <= attempt.refreshKey);
  const countsStatus = active && (bookingMismatch || countMismatch || awaitingCheck || (attempt && (attempt.failed || refreshError))) ?
    (attempt?.pending && !refreshError ? 'refreshing' : 'stale') : null;
  return {ownRead, booking, capacity, bookingUnverified, ordinaryCommitted, countsStatus, refreshBookings, reload, refreshKey};
}

type Props = { rideId: string; desired: RegisterInput; children?: (managerPanel: React.ReactNode) => React.ReactNode };
export function HubBedWaitlist(props: Props): React.ReactElement | null {
  const ownState = useHubBedWaitlistOwn(props.rideId,true);
  return <HubBedWaitlistPanels {...props} active ownState={ownState} />;
}

export function HubBedWaitlistPanels({rideId, desired, children, active, ownState}: Props & {
  active: boolean; ownState: ReturnType<typeof useHubBedWaitlistOwn>;
}): React.ReactElement | null {
  const { api, revision, pending, capture } = useHubBedWaitlist();
  const { me, data, today } = useClub();
  const ride = data.rides.find(r => r.id === rideId), hub = hubFor(rideId, data);
  const manager = active && !!ride && !!hub && isApprovedMember(me) && managesRide(me, ride, settleActing(data, today));
  const eligible = !!hub && isApprovedMember(me) && (!hub.membersOnly || ['fng','full','nomad'].includes(me.status));
  const open = !!ride && !!hub && !ride.cancelledAt && !activeCall(rideId, data) && !registrationsClosed(ride, hub, new Date().toISOString(), today);
  const {ownRead, reload, refreshKey, refreshBookings} = ownState;
  const [pages, setPages] = useState<(HubBedWaitlistCursor | null)[]>([null]);
  const cursor = pages[pages.length - 1];
  const readPage = useCallback(() => api.review(rideId, cursor), [api, rideId, cursor]);
  const identity = capture();
  const pageRead = useRead(readPage, manager && identity(), revision, refreshKey, data);
  const own = ownRead?.value, page = pageRead?.value;
  const request = own?.request;
  const booking = eligible ? own?.registration?.booking : null;
  const waiting = eligible && request?.state === 'waiting' ? request : null;
  const { pillion, staying } = desired, shareWith = desired.shareWith.trim(), notes = desired.notes.trim();
  const requestedBeds = 1 + Number(pillion);
  const capacity = own?.capacity;
  const joinable = !!(eligible && open && !waiting && own?.eventGeneration && own.registration && capacity &&
    staying === 'group' && requestedBeds > groupBedsForBooking(booking) && !groupPartyFits(capacity, booking, requestedBeds) &&
    hubBedWaitlistTextValid(shareWith, MAX_SHARE_WITH) && hubBedWaitlistTextValid(notes, MAX_REG_NOTES));
  const draft = JSON.stringify([rideId, staying, pillion, shareWith, notes]);
  const consentKey = JSON.stringify([draft, own?.eventGeneration, own?.registration?.generation]);
  const [consent, setConsent] = useState<{draft: string; key: string} | null>(null);
  if (consent && (!active || consent.draft !== draft || !eligible || (own && (!joinable || consent.key !== consentKey)))) setConsent(null);
  const consented = consent?.key === consentKey;

  const visit = useMemo(() => ({active}), [active]);
  const currentVisit = useRef<typeof visit | null>(null);
  const [activity, setActivity] = useState<Partial<Record<Kind,{visit: typeof visit; busy: boolean; message: string | null}>>>({});
  const dispatching = useRef(new Map<Kind, typeof visit>());
  // A confirmation belongs to this render; async adoption belongs to this uninterrupted visit.
  const frame = useRef<symbol | null>(null), shown = Symbol();
  useLayoutEffect(() => { currentVisit.current = visit; return () => { currentVisit.current = null; }; }, [visit]);
  useLayoutEffect(() => { frame.current = shown; return () => { frame.current = null; }; }, [shown]);
  const current = () => active && currentVisit.current === visit && identity();
  const commands = {join:pending.get(rideId,'join'),withdraw:pending.get(rideId,'withdraw'),promote:pending.get(rideId,'promote')};
  const status = (kind: Kind) => activity[kind]?.visit === visit ? activity[kind] : undefined;
  const occupied = (kind: Kind) => !!commands[kind] || !!status(kind)?.busy;

  async function run(command: HubBedWaitlistCommand, mode: Mode) {
    const kind = command.kind;
    if (shown !== frame.current || dispatching.current.get(kind) === visit || !current()) return;
    dispatching.current.set(kind,visit);
    setActivity(prev => ({...prev,[kind]:{visit,busy:true,message:null}}));
    const setMessage = (message: string | null) => setActivity(prev => ({...prev,[kind]:{visit,busy:true,message}}));
    let promotionKey: string | undefined;
    try {
      if (mode === 'new') pending.remember(command);
      if (command.kind === 'join') {
        const result = mode === 'check' ? (await api.state(rideId, command.intent.requestId)).request : await api.join(rideId, command.intent);
        if (!current()) return;
        if (result.state === 'absent') { setMessage('No result yet. You can check again or retry the same request.'); return; }
        pending.settle(command); setConsent(null); setMessage(outcome(result));
        if (result.state === 'promoted') promotionKey = result.id + ':' + result.registrationGeneration;
      } else {
        const result = mode === 'check' ? await api.operation(rideId, command.action.operationId) :
          await api[command.kind](rideId, command.action);
        if (!current()) return;
        if ('state' in result) { setMessage('No result yet. You can check again or retry the same request.'); return; }
        if (result.kind !== command.kind || result.requestId !== command.action.requestId) {
          setMessage('Couldn’t confirm this request. Check again.'); return;
        }
        pending.settle(command); setMessage(receiptMessage(result));
        if (result.outcome === 'promoted') promotionKey = result.requestId + ':' + result.registrationGeneration;
      }
      if (!promotionKey) reload();
    } catch (error) {
      if (!current()) return;
      const code = error instanceof HubBedWaitlistError ? error.code : 'uncertain';
      if (mode === 'check' || code === 'uncertain' || code === 'account_changed') {
        setMessage('Result not confirmed. Check again or retry the same request.');
      } else {
        pending.settle(command); setConsent(null);
        setMessage(code === 'changed' ? 'The request or ride changed. Review the latest details before trying again.' :
          code === 'unsupported' ? readError(error) : 'This request could not go ahead. Review the current details.');
      }
      reload();
    } finally {
      if (current() && promotionKey) await refreshBookings(promotionKey);
      if (dispatching.current.get(kind) === visit) dispatching.current.delete(kind);
      if (current()) setActivity(prev => ({...prev,[kind]:{visit,busy:false,message:prev[kind]?.message ?? null}}));
    }
  }
  function join() {
    if (occupied('join') || !joinable || !consented || !own?.eventGeneration || !own.registration) return;
    void run({kind:'join', rideId, intent:{requestId:randomUUID(), expectedEvent:own.eventGeneration,
      expectedRegistration:own.registration.generation,pillion,shareWith,notes,consent:true}}, 'new');
  }
  function act(kind: 'withdraw' | 'promote', item: Waiting) {
    if (occupied(kind) || (kind === 'promote' ? !manager || !open : !eligible)) return;
    void run({kind, rideId, action:{operationId:randomUUID(), requestId:item.id, expectedVersion:item.version}}, 'new');
  }
  const terminal = request && outcome(request);
  function feedback(kind: Kind) {
    if (!active) return null;
    const command = commands[kind], busy = status(kind)?.busy, message = status(kind)?.message;
    if (!command) return message && message !== terminal ? <Notice>{message}</Notice> : null;
    return <Recovery command={command} busy={!!busy} message={message} onAction={run} />;
  }
  const managerPanel = manager ? <Stack gap={space.sm}>
    <SectionTitle title="Bed waiting list" />
    {feedback('promote')}
    {pageRead?.error ? <>
      <Notice tone="warn">{pageRead.error}</Notice>
      <Button label="Retry bed waiting list" kind="secondary" onPress={reload} />
    </> : !page ? <Small>Loading waiting list…</Small> : <>
      <Small>{page.capacity.beds === null ? `${page.capacity.taken} group beds booked · no limit.` : `${page.capacity.taken} of ${page.capacity.beds} group beds booked.`}</Small>
      {page.items.length === 0 ? <Small>{cursor ? 'No waiting requests on this page.' : 'No waiting requests.'}</Small> : null}
      {page.items.map(({request: item, member, registration}) => {
        const wholePartyFits = groupPartyFits(page.capacity, registration.booking, 1 + Number(item.pillion));
        return <Card key={item.id}>
          <H2>{member.name}</H2>
          <Details party={item} />
          <Small>Joined {formatAuDate(melbourneDate(item.joinedAt))}</Small>
          <Small>{retained(registration.booking)}</Small>
          {!wholePartyFits ? <Small>The whole party does not fit yet.</Small> : null}
          <ConfirmButton key={item.id + ':' + item.version} label={'Book ' + beds(item.pillion)} confirmLabel={'Yes, book ' + beds(item.pillion)}
            accessibilityLabel={'Book ' + beds(item.pillion) + ' for ' + member.name}
            confirmAccessibilityLabel={'Confirm booking ' + beds(item.pillion) + ' for ' + member.name}
            confirmNote={'Book ' + beds(item.pillion) + ' for ' + member.name + ' with the details above?'}
            kind="secondary" disabled={!open || !wholePartyFits || occupied('promote')} onConfirm={() => act('promote', item)} />
        </Card>;
      })}
    </>}
    {pages.length > 1 ? <Button label="Previous page" kind="secondary" onPress={() => setPages(p => p.slice(0,-1))} /> : null}
    {page?.next ? <Button label="Next page" kind="secondary" onPress={() => setPages(p => [...p,page.next])} /> : null}
    {page ? <Button label="Refresh bed waiting list" kind="secondary" onPress={reload} /> : null}
  </Stack> : null;

  return <>
    {feedback('join')}
    {feedback('withdraw')}
    {!manager ? feedback('promote') : null}
    {ownRead?.error && eligible ? <Stack gap={space.sm}>
      <Small>{ownRead.error}</Small>
      <Button label="Retry your waiting-list status" kind="secondary" onPress={reload} />
    </Stack> : null}
    {terminal ? <Notice>{terminal}</Notice> : null}
    {waiting ? <Card>
      <H2>Waiting — no beds reserved</H2>
      <Details party={waiting} /><Small>Joined {formatAuDate(melbourneDate(waiting.joinedAt))}</Small>
      <Small>{retained(booking ?? null)}</Small>
      <ConfirmButton key={waiting.id + ':' + waiting.version} label="Withdraw waiting request" confirmLabel="Yes, withdraw request"
        confirmNote="Withdraw this waiting request? Your saved registration stays as it is."
        disabled={occupied('withdraw')} kind="secondary" onConfirm={() => act('withdraw', waiting)} />
    </Card> : joinable && !commands.join ? <Card>
      <H2>Group beds</H2>
      <Small>Your whole party does not fit in the group booking.</Small>
      <Details party={{pillion,shareWith,notes}} /><Small>{retained(booking ?? null)}</Small>
      <Toggle label={consentCopy} value={consented} onChange={on => setConsent(on ? {draft, key:consentKey} : null)} />
      <Button label="Join bed waiting list" disabled={occupied('join') || !consented} onPress={join} />
    </Card> : null}
    {children ? children(managerPanel) : managerPanel}
  </>;
}
