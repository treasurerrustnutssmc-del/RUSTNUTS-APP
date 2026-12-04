import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { strFromU8, strToU8 } from 'fflate';
import { isRealIsoDate } from '../../domain/dates';
import type { Member, Position } from '../../domain/types';

export const BUS_ID = '00000000-0000-4000-8000-000000000004';
export type Day = string;
export type At = string;
export type Mode = 'demo' | 'live';
export type Meter = { km: number; on: Day };
export type Source = 'managed' | 'rusty_bus';
export type AssetKind = 'vehicle' | 'equipment';
export type Status = 'active' | 'retired';
export type Place = 'unknown' | 'store' | 'member' | 'recheck';
export type Origin = 'holder' | 'store_operator' | 'store_custodian' | 'recovery_operator';
export const serviceTypes = ['routine', 'repair', 'inspection', 'other'] as const;
export const flagTypes = ['damaged', 'missing_part', 'reading_needed', 'other'] as const;
export const resolutions = ['checked', 'repaired', 'found'] as const;
export const dismissals = ['duplicate', 'entered_in_error', 'no_longer_needed'] as const;
type Item<T extends readonly string[]> = T[number];
export type ServiceType = Item<typeof serviceTypes>;
export type FlagType = Item<typeof flagTypes>;
type Resolution = Item<typeof resolutions>;
type Dismissal = Item<typeof dismissals>;
export type AssetFilter = 'all' | 'mine' | 'attention' | 'retired';
export type AssetStream = 'open' | 'closed' | 'work' | 'custody' | 'decisions';
export type Purpose = 'custodian' | 'handover';
export type ServiceCue = 'due' | 'scheduled' | 'needs_reading';
const cues = ['flag', 'hold', 'custody_check', 'custodian_check', 'return_overdue', 'return_today', 'service_due', 'reading_needed'] as const;
export type Cue = Item<typeof cues>;
const businessCodes = ['UNAVAILABLE', 'INVALID', 'STALE', 'STATE', 'LABEL_TAKEN', 'DAY_CHANGED', 'KEY_REUSED'] as const;
export type BusinessCode = Item<typeof businessCodes>;
type Empty = Record<string, never>;
type Triggers = { dueOn: Day; dueKm: number | null } | { dueOn: null; dueKm: number };
type ScheduleInput = { type: ServiceType; instruction: string } & Triggers;
type WorkInput = { performedOn: Day; note: string; costCents: number | null };
export interface InputByOp {
  register: { label: string; kind: AssetKind }; rename: { label: string }; appoint: { memberId: string | null };
  set_hold: { held: boolean }; retire: Empty; receive_store: Empty;
  offer: { recipientId: string; dueOn: Day | null }; accept: { offerId: string }; decline: { offerId: string }; cancel_offer: { offerId: string };
  set_meter: Meter; correct_meter: Meter | { km: null; on: null };
  add_task: ScheduleInput; edit_task: ScheduleInput & { taskId: string }; flag: { type: FlagType };
  finish_task: WorkInput & { taskId: string }; resolve_flag: { taskId: string; on: Day; reason: Resolution };
  dismiss: { taskId: string; reason: Dismissal }; reopen: { taskId: string }; log_work: WorkInput & { type: ServiceType };
  set_work_cost: { workId: string; expectedCostVersion: number; costCents: number | null }; void_work: { workId: string };
}
export type Op = keyof InputByOp;
const opInputs = {
  register: 'label kind', rename: 'label', appoint: 'memberId', set_hold: 'held', retire: '', receive_store: '',
  offer: 'recipientId dueOn', accept: 'offerId', decline: 'offerId', cancel_offer: 'offerId', set_meter: 'km on', correct_meter: 'km on',
  add_task: 'type instruction dueOn dueKm', edit_task: 'type instruction dueOn dueKm taskId', flag: 'type',
  finish_task: 'taskId performedOn note costCents', resolve_flag: 'taskId on reason', dismiss: 'taskId reason',
  reopen: 'taskId', log_work: 'type performedOn note costCents', set_work_cost: 'workId expectedCostVersion costCents', void_work: 'workId',
} satisfies Record<Op, string>;
export const operations = Object.keys(opInputs) as Op[];
export type AssetCommand<K extends Op = Op> = { [O in K]: {
  requestId: string; assetId: string; expected: O extends 'register' | 'set_work_cost' ? null : number; op: O; input: InputByOp[O];
} }[K];
export type AssetDraft = { [O in Op]: Omit<AssetCommand<O>, 'requestId'> }[Op];
export type CustodyOp = 'register' | 'rename' | 'appoint' | 'set_hold' | 'retire' | 'receive_store' | 'offer' | 'accept' | 'decline' | 'cancel_offer';
export type CustodyCommand = AssetCommand<CustodyOp>;
export type ServiceCommand = AssetCommand<Exclude<Op, CustodyOp>>;
export type AssetOutcome =
  | { v: 1; settled: true }
  | { v: 1; requestId: string; op: Op; ok: false; code: BusinessCode }
  | { v: 1; requestId: string; op: Exclude<Op, 'set_work_cost'>; ok: true; assetId: string; revision: number }
  | { v: 1; requestId: string; op: 'set_work_cost'; ok: true; assetId: string; workId: string; costVersion: number };

export type SubjectRow = { id: string; label: string; revision: number; createdAt: At } & (
  { source: 'managed'; kind: AssetKind; status: Status } | { source: 'rusty_bus'; kind: 'vehicle'; status: 'active' }
);
export type PositionRow = { assetId: string; custodianId: string | null; held: boolean } & (
  { place: 'member'; holderId: string; returnOn: Day | null } | { place: Exclude<Place, 'member'>; holderId: null; returnOn: null }
) & ({ meterOn: Day; meterKm: number } | { meterOn: null; meterKm: null });
type OfferSource = { sourcePlace: 'member'; origin: 'holder' } | { sourcePlace: 'store'; origin: 'store_operator' | 'store_custodian' } |
{ sourcePlace: 'unknown' | 'recheck'; origin: 'recovery_operator' };
export type OfferRow = { id: string; assetId: string; dueOn: Day | null; openedAt: At } & OfferSource & (
  { state: 'pending'; senderId: string; recipientId: string; endedAt: null } |
  { state: 'received' | 'declined' | 'cancelled'; senderId: string | null; recipientId: string | null; endedAt: At }
);
export type TaskState =
  | { state: 'open'; finishedOn: null; disposition: null } | { state: 'dismissed'; finishedOn: null; disposition: Dismissal }
  | { state: 'done'; finishedOn: Day; disposition: null } | { state: 'resolved'; finishedOn: Day; disposition: Resolution };
type TaskVariant =
  | ({ kind: 'flag'; type: FlagType; dueOn: null; dueKm: null } & Exclude<TaskState, { state: 'done' }>)
  | ({ kind: 'service'; type: ServiceType } & Triggers & Exclude<TaskState, { state: 'resolved' }>);
type TaskMeta = { id: string; assetId: string; authorId: string | null; createdAt: At; updatedAt: At };
type NoCompletion = { completionNote: null; completionAuthorId: null };
type ServiceNotes = { instruction: string | null; instructionAuthorId: string | null };
export type TaskRow = TaskMeta & (
  (Extract<TaskVariant, { kind: 'flag' }> & { instruction: null; instructionAuthorId: null } & NoCompletion) |
  (Extract<TaskVariant, { kind: 'service'; state: 'open' | 'dismissed' }> & ServiceNotes & NoCompletion) |
  (Extract<TaskVariant, { kind: 'service'; state: 'done' }> & ServiceNotes & { completionNote: string | null; completionAuthorId: string | null })
);
export type WorkRow = {
id: string; assetId: string; taskId: string | null; kind: ServiceType; performedOn: Day; note: string | null;
  authorId: string | null; costCents: number | null; costVersion: number; voidedAt: At | null
};
type CancelReason = 'by_sender' | 'by_staff' | 'appointment_changed' | 'hold' | 'storage' | 'erasure';
type Thresholds = { fromOn: Day | null; fromKm: number | null; toOn: Day | null; toKm: number | null };
type Transition<A extends string, R, C> = { action: A; relatedId: R; change: C };
type LabelFields<Private extends boolean> = Private extends true ? { fromId: string | null; toId: string | null } : { fromLabel: string | null; toLabel: string | null };
type EventBody<P extends boolean> =
  | Transition<'register' | 'rename' | 'retire' | 'identity_removed', null, { kind: 'none' }>
  | Transition<'appoint', null, { kind: 'assignment' } & LabelFields<P>>
  | Transition<'set_hold', null, { kind: 'hold'; held: boolean }>
  | Transition<'offer', string, { kind: 'offer'; origin: Origin } & (P extends true ? { recipientId: string | null } : { recipientLabel: string })>
  | Transition<'accept', string, { kind: 'position'; fromPlace: Place; toPlace: 'member' } & LabelFields<P>>
  | Transition<'receive_store', null, { kind: 'position'; fromPlace: Exclude<Place, 'store'>; toPlace: 'store' } & LabelFields<P>>
  | Transition<'decline', string, { kind: 'cancel'; reason: 'declined' }>
  | Transition<'cancel_offer', string, { kind: 'cancel'; reason: CancelReason }>
  | Transition<'set_meter' | 'correct_meter', null, { kind: 'reading' } & Thresholds>
  | Transition<'add_task' | 'edit_task', string, { kind: 'schedule' } & Thresholds>
  | Transition<'flag', string, { kind: 'flag'; type: FlagType }>
  | Transition<'finish_task', string, { kind: 'decision'; on: Day; reason: 'service_done' }>
  | Transition<'resolve_flag', string, { kind: 'decision'; on: Day; reason: Resolution }>
  | Transition<'dismiss', string, { kind: 'decision'; on: Day; reason: Dismissal }>
  | Transition<'reopen', string, { kind: 'decision'; on: Day; reason: 'corrected' }>
  | Transition<'log_work', string, { kind: 'work'; on: Day; reason: 'logged' }>
  | Transition<'void_work', string, { kind: 'work'; on: Day; reason: 'voided' }>;
export type EventDraft = EventBody<true>;
export type EventRow = EventDraft & { id: string; assetId: string; at: At; revision: number; ordinal: number; actorId: string | null };
export type Working = { subject: SubjectRow | null; position: PositionRow | null; offers: readonly OfferRow[]; tasks: readonly TaskRow[]; work: readonly WorkRow[] };
export type AssetPolicyContext = {
eligible: ReadonlySet<string>; roster: ReadonlyMap<string, Member>; positions: Position[];
  blocked: (a: string, b: string) => boolean; busMeter: Meter | null; labelTaken: (normalized: string, exceptId: string) => boolean
};
export type Decision = { actorId: string; at: At; day: Day; policy: AssetPolicyContext; newId: () => string };
export type Result = { kind: 'refused'; code: BusinessCode } | { kind: 'public'; next: Working; events: readonly EventDraft[] } |
{ kind: 'cost'; next: Working; workId: string; costVersion: number };

export type AssetCard = {
id: string; source: Source; kind: AssetKind; label: string; revision: number; status: Status; custodianLabel: string | null;
  holderLabel: string | null; mine: boolean; canReadHeldReturn: boolean; attention: boolean; leadCue: Cue | null
};
export type ViewerScope = { operator: boolean; staff: boolean; holder: boolean; pendingRole: 'none' | 'sender' | 'recipient' };
export type AssetDetail = AssetCard & {
  viewer: ViewerScope; place: Place | null; held: boolean | null; returnOn: Day | null; meter: Meter | null;
  pending: { id: string; recipientLabel: string; dueOn: Day | null } | null; actions: Op[]; streams: AssetStream[]; openFlags: number; dueServices: number; needsReading: number
};
export type AssetTask = { tag: 'task'; id: string } & (
  (Extract<TaskVariant, { kind: 'flag' }> & { cue: null; instruction: null; completionNote: null }) |
  (Extract<TaskVariant, { kind: 'service'; state: 'open' }> & { cue: ServiceCue; instruction: string | null; completionNote: null }) |
  (Extract<TaskVariant, { kind: 'service'; state: 'dismissed' }> & { cue: null; instruction: string | null; completionNote: null }) |
  (Extract<TaskVariant, { kind: 'service'; state: 'done' }> & { cue: null; instruction: string | null; completionNote: string | null })
);
export type AssetWork = {
tag: 'work'; id: string; taskId: string | null; kind: ServiceType; performedOn: Day; note: string | null; voided: boolean;
  cost: { visibility: 'hidden' } | { visibility: 'operator'; cents: number | null; costVersion: number }
};
export type AssetEvent = { tag: 'event'; id: string; at: At; revision: number; ordinal: number; actorLabel: string | null } & EventBody<false>;
export type AssetRecord = AssetTask | AssetWork | AssetEvent;
export type Person = { id: string; label: string };
type PageBase<T> = { v: 1; read: string; after: string | null; view: string; day: Day; items: T[]; nextCursor: string | null };
export type AssetPage = PageBase<AssetCard> & { filter: AssetFilter; canAdd: boolean; canReadRetired: boolean };
export type RecordPage = PageBase<AssetRecord> & { assetId: string; stream: AssetStream; assetRevision: number };
export type PeoplePage = PageBase<Person> & { assetId: string; purpose: Purpose; queryHash: string; assetRevision: number };
export type Page<T> = [T] extends [AssetCard] ? AssetPage : [T] extends [AssetRecord] ? RecordPage : PeoplePage;
export type DetailReply = { v: 1; read: string; assetId: string; asset: AssetDetail | null; day: Day };
export type Guard = () => void;
export type Paging = { read: string; cursor: string | null; limit: number };
export interface ClubAssetsPort {
  page(filter: AssetFilter, q: Paging, guard: Guard): Promise<Page<AssetCard>>;
  detail(assetId: string, read: string, guard: Guard): Promise<DetailReply>;
  records(assetId: string, stream: AssetStream, q: Paging, guard: Guard): Promise<Page<AssetRecord>>;
  people(assetId: string, purpose: Purpose, query: string, q: Paging, guard: Guard): Promise<Page<Person>>;
  apply(command: AssetCommand, guard: Guard): Promise<AssetOutcome>;
}

function need(value: unknown): asserts value {
  if (!value)
    throw new Error('INVALID');
}
type Obj = Record<string, unknown>;
function obj(value: unknown): asserts value is Obj {
  need(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
}
function exact(o: Obj, fields: string) {
  const keys = fields ? fields.split(' ') : [];
  need(Reflect.ownKeys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k)));
}
function one<T extends string>(v: unknown, choices: readonly T[]): v is T { return typeof v === 'string' && (choices as readonly string[]).includes(v); }
export function uuid(v: unknown): v is string { return typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(v) && v.length === 36; }
export function validDay(v: unknown): v is Day { return typeof v === 'string' && v.length === 10 && isRealIsoDate(v); }
function validAt(v: unknown): v is At {
  if (typeof v !== 'string' || !validDay(v.slice(0, 10)))
    return false;
  return /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|\+00:00)$/u.test(v) && Number.isFinite(Date.parse(v));
}
function integer(v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max; }
export function validKm(v: unknown): v is number { return integer(v, 0, 2000000); }
function cents(v: unknown) { return integer(v, 0, 10000000); }
function scalar(v: unknown): v is string { return typeof v === 'string' && !v.includes('\0') && !/[\uD800-\uDFFF]/u.test(v); }
function bounded(v: unknown, max: number, min = 0): v is string { return scalar(v) && [...v].length >= min && [...v].length <= max; }
function label(v: unknown): v is string { return bounded(v, 80, 1) && v.trim() === v; }
function name(v: unknown): v is string { return scalar(v) && v.trim().length > 0; }
function ident(v: unknown, mode: Mode) { return mode === 'live' ? uuid(v) : name(v); }
function nullable<T>(v: unknown, check: (v: unknown) => T) { return v === null || !!check(v); }
export function normalizeLabel(s: string) { return s.trim().replace(/[A-Z]/g, c => c.toLowerCase()); }

export function parseCommand(raw: unknown, mode: Mode): AssetCommand {
  obj(raw);
  exact(raw, 'requestId assetId expected op input');
  const { op, input, expected } = raw;
  need(uuid(raw.requestId) && uuid(raw.assetId) && one(op, operations));
  need(op === 'set_work_cost' || op === 'register' ? expected === null : integer(expected, 1));
  obj(input);
  exact(input, opInputs[op]);
  for (const k of Object.keys(input)) {
    const v = input[k];
    switch (k) {
      case 'label':
        need(scalar(v) && bounded(v.trim(), 80, 1));
        break;
      case 'kind':
        need(one(v, ['equipment', 'vehicle']));
        break;
      case 'memberId':
        need(v === null || ident(v, mode));
        break;
      case 'recipientId':
        need(ident(v, mode));
        break;
      case 'held':
        need(typeof v === 'boolean');
        break;
      case 'offerId':
      case 'taskId':
      case 'workId':
        need(uuid(v));
        break;
      case 'expectedCostVersion':
        need(integer(v, 1));
        break;
      case 'dueKm':
        need(nullable(v, validKm));
        break;
      case 'km':
        need(validKm(v) || (v === null && op === 'correct_meter'));
        break;
      case 'dueOn':
        need(nullable(v, validDay));
        break;
      case 'on':
      case 'performedOn':
        need(validDay(v) || (v === null && op === 'correct_meter'));
        break;
      case 'type':
        need(one(v, op === 'flag' ? flagTypes : serviceTypes));
        break;
      case 'note':
      case 'instruction':
        need(bounded(v, 240));
        break;
      case 'costCents':
        need(nullable(v, cents));
        break;
      case 'reason':
        need(one(v, op === 'resolve_flag' ? resolutions : dismissals));
        break;
    }
  }
  if (op === 'correct_meter')
    need((input.on === null) === (input.km === null));
  if (op === 'add_task' || op === 'edit_task')
    need(input.dueKm !== null || input.dueOn !== null);
  return raw as AssetCommand;
}
/** Construct the acknowledgement for the caller's atomic commit; publishing it belongs to the store. */
export function decisionOutcome(c: AssetCommand, result: Result): AssetOutcome {
  const { requestId, op, assetId } = c;
  if (result.kind === 'refused')
    return { v: 1, requestId, op, ok: false, code: result.code };
  need(result.next.subject?.id === assetId);
  if (result.kind === 'cost') {
    need(op === 'set_work_cost' && result.workId === c.input.workId && result.costVersion === c.input.expectedCostVersion + 1);
    return { v: 1, requestId, op, ok: true, assetId, workId: result.workId, costVersion: result.costVersion };
  }
  need(op !== 'set_work_cost');
  const revision = (c.expected ?? 0) + 1;
  need(integer(revision, 1));
  return { v: 1, requestId, op, ok: true, assetId, revision };
}
/** Re-evaluate a previously stored receipt after checking the caller is currently eligible. */
export function visibleOutcome(outcome: AssetOutcome, operator: boolean, readable: boolean): AssetOutcome {
  if (!readable || ('op' in outcome && outcome.op === 'set_work_cost' && !operator))
    return { v: 1, settled: true };
  return outcome;
}
export function parseOutcome(raw: unknown, c: AssetCommand, operator: boolean): AssetOutcome {
  obj(raw);
  need(raw.v === 1);
  if (raw.settled === true) {
    exact(raw, 'v settled');
    return { v: 1, settled: true };
  }
  need(raw.requestId === c.requestId && raw.op === c.op && typeof raw.ok === 'boolean');
  if (c.op === 'set_work_cost' && raw.ok)
    need(operator);
  if (!raw.ok) {
    exact(raw, 'v requestId op ok code');
    need(one(raw.code, businessCodes));
  }
  else {
    need(raw.assetId === c.assetId);
    if (c.op === 'set_work_cost') {
      exact(raw, 'v requestId op ok assetId workId costVersion');
      need(raw.workId === c.input.workId && integer(raw.costVersion, 1) && raw.costVersion === c.input.expectedCostVersion + 1);
    }
    else {
      exact(raw, 'v requestId op ok assetId revision');
      need(integer(raw.revision, 1) && raw.revision === (c.expected ?? 0) + 1);
    }
  }
  return raw as AssetOutcome;
}

export type SubjectAccess = Pick<AssetCard, 'source' | 'kind' | 'status'> & Pick<ViewerScope, 'operator' | 'staff'>;
export type RecordAccess = SubjectAccess & { assetId: string; assetRevision: number; day: Day };
/** Child reads inherit the subject, version, club day and viewer scope of the accepted detail. */
export function recordAccessOf(reply: DetailReply): RecordAccess {
  const detail = reply.asset;
  need(detail !== null && detail.id === reply.assetId);
  const { source, kind, status, viewer, revision } = detail;
  return { source, kind, status, operator: viewer.operator, staff: viewer.staff,
    assetId: detail.id, assetRevision: revision, day: reply.day };
}
export function streamsFor(a: SubjectAccess): AssetStream[] {
  if (a.status === 'retired' && (!a.operator || a.source !== 'managed'))
    return [];
  if (a.source === 'rusty_bus')
    return a.operator ? ['open', 'closed', 'decisions'] : ['open'];
  return a.staff || a.operator ? ['open', 'closed', 'work', 'custody'] : ['open'];
}
export const busActions: readonly Op[] = ['flag', 'add_task', 'edit_task', 'finish_task', 'resolve_flag', 'dismiss', 'reopen'];
const operatorActions: readonly Op[] = ['rename', 'appoint', 'set_hold', 'retire', 'correct_meter', 'dismiss', 'reopen', 'set_work_cost', 'void_work'];
const staffActions: readonly Op[] = ['receive_store', 'set_meter', 'add_task', 'edit_task', 'finish_task', 'resolve_flag', 'log_work'];
const places: readonly Place[] = ['unknown', 'store', 'member', 'recheck'];
const origins: readonly Origin[] = ['holder', 'store_operator', 'store_custodian', 'recovery_operator'];
const assetFields = 'id source kind label revision status custodianLabel holderLabel mine canReadHeldReturn attention leadCue';
function validateCard(o: Obj): asserts o is Obj & AssetCard {
  need(uuid(o.id) && one(o.source, ['managed', 'rusty_bus']) && one(o.kind, ['equipment', 'vehicle']) && label(o.label) &&
    integer(o.revision, 1) && one(o.status, ['active', 'retired']) && typeof o.mine === 'boolean' && typeof o.canReadHeldReturn === 'boolean' && typeof o.attention === 'boolean' &&
    nullable(o.leadCue, v => one(v, cues)) && o.attention === (o.leadCue !== null));
  if (one(o.leadCue, ['return_today', 'return_overdue'])) need(o.canReadHeldReturn);
  if (o.source === 'rusty_bus') {
    need(!o.canReadHeldReturn && o.id === BUS_ID && o.kind === 'vehicle' && o.status === 'active' && o.label === 'Rusty Bus' && !o.mine &&
      o.custodianLabel === null && o.holderLabel === null && (o.leadCue === null || one(o.leadCue, ['flag', 'service_due', 'reading_needed'])));
  }
  else
    need(o.id !== BUS_ID && normalizeLabel(o.label) !== 'rusty bus' && name(o.custodianLabel) && name(o.holderLabel));
}
function parseViewer(value: unknown): ViewerScope {
  obj(value);
  exact(value, 'operator staff holder pendingRole');
  const { operator, staff, holder, pendingRole } = value;
  need(typeof operator === 'boolean' && typeof staff === 'boolean' && typeof holder === 'boolean' &&
    one(pendingRole, ['none', 'sender', 'recipient'] as const) && (!operator || staff));
  return { operator, staff, holder, pendingRole };
}
export function parseDetail(raw: unknown, assetId: string, read: string): DetailReply {
  obj(raw);
  exact(raw, 'v read assetId day asset');
  need(uuid(read) && uuid(assetId) && raw.v === 1 && raw.read === read && raw.assetId === assetId && validDay(raw.day));
  const a = raw.asset;
  if (a !== null) {
    obj(a);
    exact(a, assetFields + ' viewer place held returnOn meter pending actions streams openFlags dueServices needsReading');
    validateCard(a);
    need(a.id === assetId);
    const { operator, staff, holder, pendingRole } = parseViewer(a.viewer);
    const sender = pendingRole === 'sender', recipient = pendingRole === 'recipient';
    const streams = streamsFor({ source:a.source, kind:a.kind, status:a.status, operator, staff });
    need(streams.length > 0 && Array.isArray(a.streams) && a.streams.length === streams.length && streams.every(s => a.streams instanceof Array && a.streams.includes(s)));
    need(integer(a.openFlags) && integer(a.dueServices) && integer(a.needsReading));
    if (a.meter !== null) {
      obj(a.meter);
      exact(a.meter, 'km on');
      need(a.kind === 'vehicle' && validKm(a.meter.km) && validDay(a.meter.on));
    }
    let offerDay: Day | null = null;
    if (a.source === 'rusty_bus')
      need(a.place === null && a.held === null && a.pending === null && a.returnOn === null &&
        staff === operator && !holder && pendingRole === 'none');
    else {
      need(one(a.place, places) && typeof a.held === 'boolean');
      need(a.canReadHeldReturn === (staff || holder));
      need(!holder || (a.place === 'member' && !recipient));
      need(a.returnOn === null || (a.place === 'member' && a.canReadHeldReturn && validDay(a.returnOn)));
      if (pendingRole !== 'none') need(a.pending !== null);
      if (a.status === 'retired')
        need(operator && !a.mine && a.place === 'store' && !a.held && a.pending === null &&
          a.openFlags === 0 && a.dueServices === 0 && a.needsReading === 0);
      else if (!operator)
        need(a.mine === (staff || holder || recipient));
      else if (holder || recipient)
        need(a.mine);
      if (a.pending !== null) {
        obj(a.pending);
        exact(a.pending, 'id recipientLabel dueOn');
        need((staff || recipient || sender) && !a.held && uuid(a.pending.id) && name(a.pending.recipientLabel));
        need(a.pending.dueOn === null || validDay(a.pending.dueOn));
        offerDay = a.pending.dueOn;
        if (a.place === 'member') need(holder === sender);
      }
    }
    need((a.openFlags > 0) === (a.leadCue === 'flag'));
    if (a.openFlags === 0)
      need((a.held === true) === (a.leadCue === 'hold'));
    if (a.openFlags === 0 && !a.held && (a.place === 'unknown' || a.place === 'recheck'))
      need(a.leadCue === 'custody_check');
    if (a.place === 'store' || holder) need(a.leadCue !== 'custody_check');
    if (!one(a.leadCue, ['flag', 'hold', 'custody_check', 'custodian_check'])) {
      const returnCue = validDay(a.returnOn) && a.returnOn <= raw.day ? (a.returnOn === raw.day ? 'return_today' : 'return_overdue') : null;
      need(a.leadCue === (returnCue ?? (a.dueServices > 0 ? 'service_due' : a.needsReading > 0 ? 'reading_needed' : null)));
    }
    need(Array.isArray(a.actions) && new Set(a.actions).size === a.actions.length);
    for (const op of a.actions) {
      need(one(op, operations) && op !== 'register' && a.status === 'active' && (a.source === 'managed' || busActions.includes(op)));
      need(!operatorActions.includes(op) || operator);
      need(!staffActions.includes(op) || staff);
      if (op === 'set_meter' || op === 'correct_meter')
        need(a.kind === 'vehicle');
      if (op === 'offer')
        need(!a.held && a.pending === null && (a.place === 'member' ? holder : a.place === 'store' ? staff : operator));
      if (op === 'accept' || op === 'decline')
        need(a.pending !== null && recipient);
      if (op === 'cancel_offer')
        need(a.pending !== null && (staff || sender));
      if (op === 'accept') need(offerDay === null || offerDay >= raw.day);
      if (op === 'retire')
        need(a.place === 'store' && !a.held && a.pending === null && a.openFlags === 0 && a.dueServices === 0 &&
          a.needsReading === 0 && !a.actions.some(other => ['edit_task','finish_task','resolve_flag','dismiss'].includes(other)));
      if (op === 'receive_store')
        need(a.place !== 'store');
    }
    if (a.leadCue === 'return_today' || a.leadCue === 'return_overdue')
      need(validDay(a.returnOn) && (a.leadCue === 'return_today' ? a.returnOn === raw.day : a.returnOn < raw.day));
  }
  return raw as DetailReply;
}

const taskFields = 'tag id kind type state dueOn dueKm cue finishedOn disposition instruction completionNote';
function validateTask(r: Obj, a: RecordAccess, stream: AssetStream, day: Day) {
  exact(r, taskFields);
  need(r.tag === 'task' && one(r.state, ['open', 'dismissed', 'resolved', 'done']) && (r.state === 'open') === (stream === 'open'));
  const service = r.kind === 'service', staff = a.operator || (a.source === 'managed' && a.staff);
  if (service) {
    need(one(r.type, serviceTypes) && nullable(r.dueOn, validDay) && nullable(r.dueKm, validKm) &&
      (r.dueOn !== null || r.dueKm !== null) && (a.kind === 'vehicle' || r.dueKm === null) &&
      (r.instruction === null || (staff && bounded(r.instruction, 240))));
    if (r.state === 'open') {
      need(one(r.cue, ['due', 'needs_reading', 'scheduled']));
      if (validDay(r.dueOn) && r.dueOn <= day)
        need(r.cue === 'due');
      else if (r.dueKm === null)
        need(r.cue === 'scheduled');
    }
    else
      need(r.cue === null);
    need(r.completionNote === null || (a.source === 'rusty_bus' && r.state === 'done' && staff && bounded(r.completionNote, 240)));
  }
  else
    need(r.kind === 'flag' && one(r.type, flagTypes) && r.dueOn === null && r.dueKm === null && r.cue === null && r.instruction === null && r.completionNote === null);
  switch (r.state) {
    case 'open':
      need(r.finishedOn === null && r.disposition === null);
      break;
    case 'dismissed':
      need(r.finishedOn === null && one(r.disposition, dismissals));
      break;
    case 'resolved':
      need(!service && validDay(r.finishedOn) && r.finishedOn <= day && one(r.disposition, resolutions));
      break;
    case 'done':
      need(service && validDay(r.finishedOn) && r.finishedOn <= day && r.disposition === null);
      break;
  }
}
function validateWork(r: Obj, a: RecordAccess, day: Day) {
  exact(r, 'tag id taskId kind performedOn note voided cost');
  need(r.tag === 'work' && nullable(r.taskId, uuid) && one(r.kind, serviceTypes) && validDay(r.performedOn) && r.performedOn <= day &&
    nullable(r.note, v => bounded(v, 240)) && typeof r.voided === 'boolean');
  obj(r.cost);
  if (a.operator) {
    exact(r.cost, 'visibility cents costVersion');
    need(r.cost.visibility === 'operator' && nullable(r.cost.cents, cents) && integer(r.cost.costVersion, 1));
  }
  else {
    exact(r.cost, 'visibility');
    need(r.cost.visibility === 'hidden');
  }
}
function validateEvent(r: Obj, a: RecordAccess, revision: number, day: Day) {
  exact(r, 'tag id action at revision ordinal actorLabel relatedId change');
  const { action, change: c } = r;
  obj(c);
  need(r.tag === 'event' && (action === 'identity_removed' || (one(action, operations) && action !== 'set_work_cost')) &&
    validAt(r.at) && integer(r.revision, 1, revision) && integer(r.ordinal, 0, 1));
  if (a.source === 'rusty_bus')
    need(one(action, busActions));
  const system = action === 'identity_removed' || (action === 'cancel_offer' && c.reason === 'erasure');
  need(system ? r.actorLabel === null : name(r.actorLabel));
  const child = !one(action, ['register', 'rename', 'retire', 'identity_removed', 'appoint', 'set_hold', 'receive_store', 'set_meter', 'correct_meter']);
  need(child ? uuid(r.relatedId) : r.relatedId === null);
  const implicit = action === 'cancel_offer' && one(c.reason, ['appointment_changed', 'hold', 'storage', 'erasure']);
  need(implicit ? r.ordinal === 1 : r.ordinal === 0 || (action === 'reopen' && a.source === 'managed'));
  switch (action) {
    case 'register':
    case 'rename':
    case 'retire':
    case 'identity_removed':
      exact(c, 'kind');
      need(c.kind === 'none');
      break;
    case 'appoint':
      exact(c, 'kind fromLabel toLabel');
      need(c.kind === 'assignment' && nullable(c.fromLabel, name) && nullable(c.toLabel, name));
      break;
    case 'set_hold':
      exact(c, 'kind held');
      need(c.kind === 'hold' && typeof c.held === 'boolean');
      break;
    case 'offer':
      exact(c, 'kind origin recipientLabel');
      need(c.kind === 'offer' && one(c.origin, origins) && name(c.recipientLabel));
      break;
    case 'accept':
    case 'receive_store':
      exact(c, 'kind fromPlace toPlace fromLabel toLabel');
      need(c.kind === 'position' && one(c.fromPlace, places) && nullable(c.fromLabel, name) && nullable(c.toLabel, name) &&
        (c.fromPlace === 'member' || c.fromLabel === null) && (action === 'accept' ? c.toPlace === 'member' : c.fromPlace !== 'store' && c.toPlace === 'store' && c.toLabel === null));
      break;
    case 'decline':
    case 'cancel_offer':
      exact(c, 'kind reason');
      need(c.kind === 'cancel' && (action === 'decline' ? c.reason === 'declined' : one(c.reason, ['by_sender', 'by_staff', 'appointment_changed', 'hold', 'storage', 'erasure'])));
      break;
    case 'set_meter':
    case 'correct_meter':
    case 'add_task':
    case 'edit_task': {
      exact(c, 'kind fromOn fromKm toOn toKm');
      need(nullable(c.fromOn, validDay) && nullable(c.toOn, validDay) && nullable(c.fromKm, validKm) && nullable(c.toKm, validKm));
      if (action === 'set_meter' || action === 'correct_meter') {
        need(a.kind === 'vehicle' && c.kind === 'reading' && (c.fromOn === null) === (c.fromKm === null) &&
          (c.toOn === null) === (c.toKm === null) && (action !== 'set_meter' || c.toOn !== null));
        need(c.toOn !== c.fromOn || c.toKm !== c.fromKm);
        if (action === 'set_meter' && validDay(c.fromOn))
          need(validDay(c.toOn) && c.toOn >= c.fromOn && validKm(c.fromKm) && validKm(c.toKm) && c.toKm >= c.fromKm);
      } else
        need(c.kind === 'schedule' && (c.toOn !== null || c.toKm !== null) && (a.kind === 'vehicle' || (c.toKm === null && c.fromKm === null)) &&
          (action === 'add_task' ? (c.fromOn === null && c.fromKm === null) : (c.fromOn !== null || c.fromKm !== null)));
      break;
    }
    case 'flag':
      exact(c, 'kind type');
      need(c.kind === 'flag' && one(c.type, flagTypes));
      break;
    default:
      exact(c, 'kind on reason');
      need(validDay(c.on) && c.on <= day);
      switch (action) {
        case 'finish_task':
          need(c.kind === 'decision' && c.reason === 'service_done');
          break;
        case 'resolve_flag':
          need(c.kind === 'decision' && one(c.reason, resolutions));
          break;
        case 'dismiss':
          need(c.kind === 'decision' && one(c.reason, dismissals));
          break;
        case 'reopen':
          need(c.kind === 'decision' && c.reason === 'corrected');
          break;
        case 'log_work':
        case 'void_work':
          need(c.kind === 'work' && c.reason === (action === 'log_work' ? 'logged' : 'voided'));
          break;
      }
  }
}


type CommonQuery = Paging & { mode: Mode; actorId: string; day?: Day };
export type AssetsQuery = CommonQuery & { kind: 'assets'; filter: AssetFilter; canAdd: boolean; canReadRetired: boolean };
export type RecordsQuery = CommonQuery & { kind: 'records'; assetId: string; stream: AssetStream; assetRevision: number };
export type PeopleQuery = CommonQuery & { kind: 'people'; assetId: string; purpose: Purpose; query: string; assetRevision: number };
export type PageQuery = AssetsQuery | RecordsQuery | PeopleQuery;
type AnyPage = AssetPage | RecordPage | PeoplePage;
declare const decodedPage: unique symbol;
/** Type witness only. The V1 DTO has exactly its wire fields. */
export type AcceptedPage<P extends AnyPage> = P & { readonly [decodedPage]: true };
type Row = AssetCard | AssetRecord | Person;
type SortKey = (string | number)[];
const digest = (s: string) => bytesToHex(sha256(strToU8(s)));
export const scopeHash = (mode: Mode, actor: string) => digest(JSON.stringify([mode, actor]));
export function pickerHash(query: string) {
  const normalized = normalizeLabel(query);
  need(bounded(normalized, 80));
  return digest(normalized);
}
function queryIdentity(q: PageQuery) {
  switch (q.kind) {
    case 'assets': return [q.filter];
    case 'records': return [q.assetId, q.stream];
    case 'people': return [q.assetId, q.purpose, pickerHash(q.query)];
  }
}
function fields(o: object, keys: string) { return keys.split(' ').map(k => (o as Obj)[k]); }
function rowTuple(row: Row): unknown[] {
  if ('source' in row)
    return fields(row, assetFields);
  if (!('tag' in row))
    return [row.id, row.label];
  if (row.tag === 'task')
    return fields(row, taskFields);
  if (row.tag === 'work')
    return [...fields(row, 'tag id taskId kind performedOn note voided'),
    row.cost.visibility === 'hidden' ? ['hidden'] : ['operator', row.cost.cents, row.cost.costVersion]];
  const keys = {
    none: 'kind', assignment: 'kind fromLabel toLabel', hold: 'kind held', offer: 'kind origin recipientLabel',
    position: 'kind fromPlace toPlace fromLabel toLabel', cancel: 'kind reason', reading: 'kind fromOn fromKm toOn toKm',
    schedule: 'kind fromOn fromKm toOn toKm', flag: 'kind type', decision: 'kind on reason', work: 'kind on reason'
  };
  return [...fields(row, 'tag id action at revision ordinal actorLabel relatedId'), fields(row.change, keys[row.change.kind])];
}
export function compareIds(a: string, b: string) {
  const left = strToU8(a), right = strToU8(b);
  for (let i = 0; i < Math.min(left.length, right.length); i++)
    if (left[i] !== right[i])
      return left[i] - right[i];
  return left.length - right.length;
}
function keyOf(q: PageQuery, row: Row): SortKey {
  if (q.kind === 'assets' && 'source' in row)
    return [row.source === 'rusty_bus' ? 0 : 1, row.id];
  if (q.kind === 'records' && (q.stream === 'custody' || q.stream === 'decisions') && 'tag' in row && row.tag === 'event')
    return [row.revision, row.ordinal];
  return [row.id];
}
function compareKeys(q: PageQuery, a: SortKey, b: SortKey) {
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    const diff = typeof x === 'number' && typeof y === 'number' ? x - y : compareIds(String(x), String(y));
    if (diff !== 0)
      return q.kind === 'records' && (q.stream === 'custody' || q.stream === 'decisions') ? -diff : diff;
  }
  return 0;
}
const hash = (v: unknown): v is string => typeof v === 'string' && v.length === 64 && /^[a-f0-9]{64}$/u.test(v);
function validateQuery(q: PageQuery) {
  need(uuid(q.read) && integer(q.limit, 1, 50) && one(q.mode, ['demo', 'live']) && ident(q.actorId, q.mode) &&
    (q.cursor === null || typeof q.cursor === 'string') && (q.day === undefined || validDay(q.day)));
  if (q.kind === 'assets')
    need(one(q.filter, ['all', 'mine', 'attention', 'retired']) && typeof q.canAdd === 'boolean' &&
      q.canReadRetired === q.canAdd && (q.filter !== 'retired' || q.canReadRetired));
  else {
    need(uuid(q.assetId) && integer(q.assetRevision, 1));
    if (q.kind === 'people') {
      need(one(q.purpose, ['custodian', 'handover']) && scalar(q.query) && q.assetId !== BUS_ID);
      pickerHash(q.query);
    }
    else
      need(one(q.stream, ['open', 'closed', 'custody', 'work', 'decisions']));
  }
}
function prefix(q: PageQuery) { return [1, q.kind, q.read, scopeHash(q.mode, q.actorId), ...queryIdentity(q)]; }
function encodeArray(value: unknown[]) {
  const bytes = strToU8(JSON.stringify(value));
  let binary = '';
  for (const b of bytes)
    binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}
function cursorOf(q: PageQuery, view: string, key: SortKey) {
  return encodeArray([...prefix(q), view, ...(q.kind === 'records' ? [key] : key)]);
}
function cursorParts(q: PageQuery, cursor: string) {
  try {
    need(/^[A-Za-z0-9_-]+$/u.test(cursor));
    const bytes = Uint8Array.from(atob(cursor.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const tuple: unknown = JSON.parse(strFromU8(bytes));
    need(Array.isArray(tuple) && encodeArray(tuple) === cursor);
    const head = prefix(q), view: unknown = tuple[head.length];
    need(head.every((v, i) => tuple[i] === v) && hash(view));
    const tail = tuple.slice(head.length + 1);
    let key: SortKey;
    if (q.kind === 'assets') {
      need(tail.length === 2 && integer(tail[0], 0, 1) && uuid(tail[1]) && (tail[0] === 0) === (tail[1] === BUS_ID));
      key = tail;
    }
    else if (q.kind === 'people') {
      need(tail.length === 1 && ident(tail[0], q.mode));
      key = tail;
    }
    else {
      need(tail.length === 1 && Array.isArray(tail[0]));
      key = tail[0];
      if (q.stream === 'decisions' || q.stream === 'custody')
        need(key.length === 2 && integer(key[0], 1) && integer(key[1], 0, 1));
      else
        need(key.length === 1 && uuid(key[0]));
    }
    return { view, key };
  }
  catch {
    throw new Error('INVALID');
  }
}
export function pageOf(q: AssetsQuery & {
  day: Day;
}, rows: readonly AssetCard[]): AssetPage;
export function pageOf(q: RecordsQuery & {
  day: Day;
}, rows: readonly AssetRecord[]): RecordPage;
export function pageOf(q: PeopleQuery & {
  day: Day;
}, rows: readonly Person[]): PeoplePage;
export function pageOf(q: PageQuery & {
  day: Day;
}, rows: readonly Row[]): AnyPage {
  validateQuery(q);
  const sorted = [...rows].sort((a, b) => compareKeys(q, keyOf(q, a), keyOf(q, b)));
  const caps = q.kind === 'assets' ? [q.canAdd, q.canReadRetired] : [q.assetRevision];
  const view = digest(JSON.stringify([q.kind, q.day, scopeHash(q.mode, q.actorId), ...queryIdentity(q), ...caps, sorted.map(rowTuple)]));
  const after = q.cursor === null ? null : cursorParts(q, q.cursor);
  if (after && after.view !== view)
    throw new Error('VIEW_CHANGED');
  const remaining = after ? sorted.filter(row => compareKeys(q, keyOf(q, row), after.key) > 0) : sorted;
  const items = remaining.slice(0, q.limit);
  const nextCursor = remaining.length > items.length ? cursorOf(q, view, keyOf(q, items[items.length - 1])) : null;
  const page = { v: 1 as const, read: q.read, after: q.cursor, day: q.day, view, items, nextCursor };
  switch (q.kind) {
    case 'assets': return { ...page, filter: q.filter, canAdd: q.canAdd, canReadRetired: q.canReadRetired, items: items as AssetCard[] };
    case 'records': return { ...page, assetId: q.assetId, stream: q.stream, assetRevision: q.assetRevision, items: items as AssetRecord[] };
    case 'people': return { ...page, assetId: q.assetId, purpose: q.purpose, queryHash: pickerHash(q.query), assetRevision: q.assetRevision, items: items as Person[] };
  }
}
export function parsePage(raw: unknown, q: AssetsQuery, access?: undefined, prior?: AcceptedPage<AssetPage>, seen?: ReadonlySet<string>): AcceptedPage<AssetPage>;
export function parsePage(raw: unknown, q: RecordsQuery, access: RecordAccess, prior?: AcceptedPage<RecordPage>, seen?: ReadonlySet<string>): AcceptedPage<RecordPage>;
export function parsePage(raw: unknown, q: PeopleQuery, access?: undefined, prior?: AcceptedPage<PeoplePage>, seen?: ReadonlySet<string>): AcceptedPage<PeoplePage>;
export function parsePage(raw: unknown, q: PageQuery, access?: RecordAccess, prior?: AcceptedPage<AnyPage>, seen?: ReadonlySet<string>): AcceptedPage<AnyPage> {
  validateQuery(q);
  obj(raw);
  const extra = q.kind === 'assets' ? 'filter canAdd canReadRetired' : q.kind === 'records' ? 'assetId stream assetRevision' : 'assetId purpose queryHash assetRevision';
  exact(raw, 'v read after view day items nextCursor ' + extra);
  need(raw.v === 1 && raw.read === q.read && raw.after === q.cursor && hash(raw.view) && validDay(raw.day) &&
    (q.day === undefined || raw.day === q.day) && Array.isArray(raw.items) && raw.items.length <= q.limit);
  if (q.kind === 'assets')
    need(raw.filter === q.filter && raw.canAdd === q.canAdd && raw.canReadRetired === q.canReadRetired);
  else {
    need(raw.assetId === q.assetId && raw.assetRevision === q.assetRevision);
    if (q.kind === 'people')
      need(raw.purpose === q.purpose && raw.queryHash === pickerHash(q.query));
    else
      need(access && access.assetId === q.assetId && access.assetRevision === q.assetRevision && access.day === raw.day &&
        !(access.status === 'retired' && q.stream === 'open' && raw.items.length > 0) && (access.source === 'rusty_bus') === (q.assetId === BUS_ID) && streamsFor(access).includes(q.stream) && raw.stream === q.stream);
  }
  const after = q.cursor === null ? null : cursorParts(q, q.cursor);
  if (after)
    need(prior && raw.items.length > 0 && after.view === raw.view);
  if (prior)
    need(q.cursor !== null && prior.nextCursor === q.cursor && raw.view === prior.view && raw.day === prior.day && raw.read === prior.read &&
      (!('assetRevision' in prior) || raw.assetRevision === prior.assetRevision));
  const ids = new Set([...(seen ?? []), ...(prior?.items.map(r => r.id) ?? [])]);
  let previousKey = after?.key;
  for (const row of raw.items) {
    obj(row);
    need(!ids.has(String(row.id)));
    ids.add(String(row.id));
    if (q.kind === 'people') {
      exact(row, 'id label');
      need((q.purpose !== 'handover' || row.id !== q.actorId) && ident(row.id, q.mode) && name(row.label) && normalizeLabel(row.label).includes(normalizeLabel(q.query)));
    }
    else {
      need(uuid(row.id));
      if (q.kind === 'assets') {
        exact(row, assetFields);
        validateCard(row);
        need(q.filter === 'retired' ? row.status === 'retired' : row.status === 'active');
        if (q.filter === 'mine')
          need(row.mine);
        if (q.filter === 'attention')
          need(row.attention);
        if (row.source === 'managed')
          need(q.canAdd ? row.canReadHeldReturn : (!row.canReadHeldReturn || row.mine));
      }
      else if (q.stream === 'open' || q.stream === 'closed')
        validateTask(row, access!, q.stream, raw.day);
      else if (q.stream === 'work')
        validateWork(row, access!, raw.day);
      else
        validateEvent(row, access!, q.assetRevision, raw.day);
    }
    const key = keyOf(q, row as Row);
    if (previousKey)
      need(compareKeys(q, key, previousKey) > 0);
    previousKey = key;
  }
  if (raw.nextCursor !== null) {
    need(typeof raw.nextCursor === 'string' && raw.items.length === q.limit && previousKey);
    need(raw.nextCursor === cursorOf(q, raw.view, previousKey));
  }
  if (q.kind === 'records' && (q.stream === 'custody' || q.stream === 'decisions')) {
    const previous = prior?.items.at(-1);
    let secondary = previous && 'tag' in previous && previous.tag === 'event' && previous.ordinal === 1 ? previous : null;
    for (const event of raw.items as AssetEvent[]) {
      if (secondary) {
        need(event.revision === secondary.revision && event.ordinal === 0 && event.at === secondary.at && event.actorLabel === secondary.actorLabel);
        if (secondary.action === 'reopen')
          need(event.action === 'void_work');
        else {
          need(secondary.action === 'cancel_offer');
          const reason = secondary.change.reason;
          need((reason === 'appointment_changed' && event.action === 'appoint') || (reason === 'hold' && event.action === 'set_hold' && event.change.held) ||
            (reason === 'storage' && event.action === 'receive_store') || (reason === 'erasure' && event.action === 'identity_removed'));
        }
      }
      secondary = event.ordinal === 1 ? event : null;
    }
    need(!secondary || raw.nextCursor !== null);
  }
  return raw as AcceptedPage<AnyPage>;
}
