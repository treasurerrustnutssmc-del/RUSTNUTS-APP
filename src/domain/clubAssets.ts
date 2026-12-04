import { isApprovedMember } from './access';
import { settleActing } from './acting';
import { melbourneDate } from './rides';
import { isAnyBoard } from './social/help';
import type { ClubData } from './types';
import {
  BUS_ID, busActions, compareIds, normalizeLabel, operations, parseCommand, pickerHash, streamsFor, validDay, validKm,
  type AssetCard, type AssetCommand, type AssetDetail, type AssetEvent, type AssetFilter, type AssetRecord,
  type AssetStream, type FlagType, type BusinessCode, type Cue, type CustodyCommand, type Day, type Decision, type EventDraft, type EventRow,
  type Meter, type OfferRow, type Op, type Origin, type Person, type PositionRow, type Purpose, type SubjectAccess, type Result,
  type ServiceCue, type ViewerScope, type TaskRow, type Working,
} from '../data/clubAssets/clubAssetContract';

export interface RawAssetContext {
  data: ClubData;
  /** Extant, nonanonymous auth identities (accepted, non-erased personas in demo). */
  identityIds: ReadonlySet<string>;
  blocks: readonly { blockerId: string; blockedId: string }[];
  busMeter: Meter | null;
  /** All claimed managed labels, including retired ones, from this same snapshot. */
  labels: readonly { id: string; label: string }[];
}
export function assetDecision(raw: RawAssetContext, actorId: string, at: string, newId: () => string): Decision {
  const day = melbourneDate(at);
  const settled = settleActing(raw.data, day);
  const positions = settled.positions.map(p => ({ ...p }));
  const members = settled.members.map(m => ({ ...m }));
  const roster = new Map(members.map(m => [m.id, m]));
  const eligible = new Set(members.filter(m => raw.identityIds.has(m.id) && isApprovedMember(m)).map(m => m.id));
  const blocks = raw.blocks.map(p => ({ ...p }));
  const blocked = (a: string, b: string) => blocks.some(p => (p.blockerId === a && p.blockedId === b) || (p.blockerId === b && p.blockedId === a));
  const meter = raw.busMeter;
  const busMeter = meter && validKm(meter.km) && validDay(meter.on) ? { km: meter.km, on: meter.on } : null;
  const labels = new Map(raw.labels.map(row => [normalizeLabel(row.label), row.id]));
  const labelTaken = (s: string, id: string) => s === 'rusty bus' || (labels.has(s) && labels.get(s) !== id);
  return { actorId, at, day, newId, policy: { eligible, roster, positions, blocked, busMeter, labelTaken } };
}
export function operator(d: Decision, id = d.actorId): boolean {
  return d.policy.eligible.has(id) && isAnyBoard(d.policy.roster.get(id) ?? null, d.policy.positions);
}
export const refused = (code: BusinessCode): Result => ({ kind: 'refused', code });
export const changed = (next: Working, ...events: EventDraft[]): Result => ({ kind: 'public', next, events });
type Pending = Extract<OfferRow, { state: 'pending' }>;
const pending = (w: Working) => w.offers.find((o): o is Pending => o.state === 'pending' && o.assetId === w.subject?.id);
function staffOf(w: Working, d: Decision, id = d.actorId) {
  return operator(d, id) || (d.policy.eligible.has(id) && w.position?.custodianId === id && w.subject?.source === 'managed');
}
function originFor(w: Working, d: Decision, id: string): Origin | null {
  const p = w.position;
  if (!p || !d.policy.eligible.has(id))
    return null;
  switch (p.place) {
    case 'member': return p.holderId === id ? 'holder' : null;
    case 'store': return operator(d, id) ? 'store_operator' : p.custodianId === id ? 'store_custodian' : null;
    default: return operator(d, id) ? 'recovery_operator' : null;
  }
}
function canReceiveOffer(w: Working, o: Pending, d: Decision) {
  const { eligible, blocked } = d.policy, p = w.position;
  if (!p || p.held || p.place !== o.sourcePlace || o.recipientId !== d.actorId || !eligible.has(o.senderId) ||
    !eligible.has(o.recipientId) || blocked(o.senderId, o.recipientId) || (p.holderId !== null && blocked(p.holderId, o.recipientId)) ||
    (o.dueOn !== null && o.dueOn < d.day))
    return false;
  switch (o.origin) {
    case 'holder': return p.place === 'member' && p.holderId === o.senderId;
    case 'store_custodian': return p.place === 'store' && p.custodianId === o.senderId;
    case 'store_operator': return p.place === 'store' && operator(d, o.senderId);
    case 'recovery_operator': return (p.place === 'unknown' || p.place === 'recheck') && operator(d, o.senderId);
  }
}
/** Authority precedes version and child-existence diagnostics. Input-specific checks follow. */
export function hasAuthority(w: Working, op: Op, d: Decision): boolean {
  if (!d.policy.eligible.has(d.actorId))
    return false;
  if (op === 'register')
    return operator(d);
  const s = w.subject;
  if (!s || (s.status === 'retired' && !operator(d)))
    return false;
  if (s.source === 'rusty_bus' && !busActions.includes(op))
    return false;
  const o = pending(w);
  switch (op) {
    case 'flag': return true;
    case 'rename':
    case 'appoint':
    case 'set_hold':
    case 'retire':
    case 'dismiss':
    case 'reopen':
    case 'void_work':
    case 'set_work_cost':
    case 'correct_meter':
      return operator(d);
    case 'offer': return originFor(w, d, d.actorId) !== null;
    case 'accept':
    case 'decline': return o?.recipientId === d.actorId;
    case 'cancel_offer': return staffOf(w, d) || o?.senderId === d.actorId;
    default: return staffOf(w, d);
  }
}
export function commandProblem(w: Working, c: AssetCommand, d: Decision): BusinessCode | null {
  try {
    parseCommand(c, 'demo');
  }
  catch {
    return 'INVALID';
  }
  if (!hasAuthority(w, c.op, d) || (w.subject && w.subject.id !== c.assetId))
    return 'UNAVAILABLE';
  if ((c.op === 'finish_task' || c.op === 'log_work') && c.input.costCents !== null && (!operator(d) || w.subject?.source === 'rusty_bus'))
    return 'UNAVAILABLE';
  if (c.op === 'register')
    return w.subject || c.assetId === BUS_ID ? 'STATE' : null;
  if (w.subject?.status !== 'active')
    return 'STATE';
  if (c.op !== 'set_work_cost' && c.expected !== w.subject.revision)
    return 'STALE';
  return null;
}
function cancelPending(w: Working, o: Pending | undefined, d: Decision, event: EventDraft, reason: 'storage' | 'appointment_changed' | 'hold'): Result {
  if (!o)
    return changed(w, event);
  const offers = w.offers.map(row => row === o ? { ...o, state: 'cancelled' as const, endedAt: d.at } : row);
  return changed({ ...w, offers }, event, { action: 'cancel_offer', relatedId: o.id, change: { kind: 'cancel', reason } });
}
export function custodyDecision(w: Readonly<Working>, c: CustodyCommand, d: Decision): Result {
  const problem = commandProblem(w, c, d);
  if (problem)
    return refused(problem);
  if (c.op === 'register' || c.op === 'rename') {
    const label = c.input.label.trim();
    if (d.policy.labelTaken(normalizeLabel(label), c.assetId))
      return refused('LABEL_TAKEN');
    if (c.op === 'register') {
      const subject = { id: c.assetId, label, source: 'managed', kind: c.input.kind, status: 'active', createdAt: d.at, revision: 1 } as const;
      const position: PositionRow = { assetId: c.assetId, custodianId: null, place: 'unknown', holderId: null, returnOn: null, held: false, meterKm: null, meterOn: null };
      return changed({ ...w, subject, position }, { action: 'register', relatedId: null, change: { kind: 'none' } });
    }
    if (label === w.subject!.label)
      return refused('STATE');
    return changed({ ...w, subject: { ...w.subject!, label } }, { action: 'rename', relatedId: null, change: { kind: 'none' } });
  }
  const p = w.position, s = w.subject, o = pending(w);
  if (!p || p.assetId !== c.assetId || s?.source !== 'managed')
    return refused('UNAVAILABLE');
  switch (c.op) {
    case 'appoint': {
      const toId = c.input.memberId, fromId = p.custodianId;
      if (toId !== null && (!d.policy.eligible.has(toId) || d.policy.blocked(d.actorId, toId)))
        return refused('UNAVAILABLE');
      if (toId === fromId)
        return refused('STATE');
      return cancelPending({ ...w, position: { ...p, custodianId: toId } }, o?.origin === 'store_custodian' && o.senderId === fromId ? o : undefined, d, { action: 'appoint', relatedId: null, change: { kind: 'assignment', fromId, toId } }, 'appointment_changed');
    }
    case 'set_hold':
      if (p.held === c.input.held)
        return refused('STATE');
      return cancelPending({ ...w, position: { ...p, held: c.input.held } }, c.input.held ? o : undefined, d, { action: 'set_hold', relatedId: null, change: { kind: 'hold', held: c.input.held } }, 'hold');
    case 'retire':
      if (p.place !== 'store' || p.held || o || w.tasks.some(t => t.state === 'open'))
        return refused('STATE');
      return changed({ ...w, subject: { ...s, status: 'retired' }, position: { ...p, custodianId: null } }, { action: 'retire', relatedId: null, change: { kind: 'none' } });
    case 'receive_store':
      if (p.place === 'store')
        return refused('STATE');
      return cancelPending({ ...w, position: { ...p, place: 'store', holderId: null, returnOn: null } }, o, d, { action: 'receive_store', relatedId: null, change: { kind: 'position', fromPlace: p.place, toPlace: 'store', fromId: p.holderId, toId: null } }, 'storage');
    case 'offer': {
      const { recipientId, dueOn } = c.input, origin = originFor(w, d, d.actorId);
      if (!origin || !d.policy.eligible.has(recipientId) || d.policy.blocked(d.actorId, recipientId) ||
        (p.holderId !== null && d.policy.blocked(p.holderId, recipientId)))
        return refused('UNAVAILABLE');
      if (recipientId === d.actorId || recipientId === p.holderId || p.held || o)
        return refused('STATE');
      if (dueOn !== null && dueOn < d.day)
        return refused('INVALID');
      const source = origin === 'holder' ? { sourcePlace: 'member' as const, origin } : origin === 'recovery_operator' ?
        { sourcePlace: p.place === 'recheck' ? 'recheck' as const : 'unknown' as const, origin } : { sourcePlace: 'store' as const, origin };
      const row: Pending = {
        id: d.newId(), assetId: c.assetId, senderId: d.actorId, recipientId, dueOn, ...source,
        state: 'pending', openedAt: d.at, endedAt: null
      };
      return changed({ ...w, offers: [...w.offers, row] }, { action: 'offer', relatedId: row.id, change: { kind: 'offer', origin, recipientId } });
    }
    case 'accept':
    case 'decline':
    case 'cancel_offer': {
      if (!o || o.id !== c.input.offerId)
        return refused('STATE');
      const state = c.op === 'accept' ? 'received' : c.op === 'decline' ? 'declined' : 'cancelled';
      const offers = w.offers.map((r): OfferRow => r === o ? { ...o, state, endedAt: d.at } : r);
      if (c.op === 'accept') {
        if (!canReceiveOffer(w, o, d))
          return refused('STATE');
        return changed({ ...w, offers, position: { ...p, place: 'member', holderId: d.actorId, returnOn: o.dueOn } }, { action: 'accept', relatedId: o.id, change: { kind: 'position', fromPlace: p.place, toPlace: 'member', fromId: p.holderId, toId: d.actorId } });
      }
      const event: EventDraft = c.op === 'decline' ? { action: 'decline', relatedId: o.id, change: { kind: 'cancel', reason: 'declined' } } :
        { action: 'cancel_offer', relatedId: o.id, change: { kind: 'cancel', reason: o.senderId === d.actorId ? 'by_sender' : 'by_staff' } };
      return changed({ ...w, offers }, event);
    }
  }
}
export function serviceCue(dueOn: Day | null, dueKm: number | null, meter: Meter | null, day: Day): ServiceCue {
  if ((dueOn !== null && dueOn <= day) || (dueKm !== null && meter !== null && meter.km >= dueKm))
    return 'due';
  return dueKm !== null && meter === null ? 'needs_reading' : 'scheduled';
}
function meterOf(w: Working, d: Decision): Meter | null {
  if (w.subject?.kind !== 'vehicle')
    return null;
  if (w.subject.source === 'rusty_bus')
    return d.policy.busMeter;
  const p = w.position;
  return p && p.meterKm !== null ? { km: p.meterKm, on: p.meterOn } : null;
}
function memberLabel(id: string | null, d: Decision, historical = false) {
  if (id === null)
    return historical ? 'Former member' : 'Not recorded';
  if (!d.policy.eligible.has(id))
    return historical ? 'Member' : 'Needs checking';
  if (d.policy.blocked(d.actorId, id))
    return 'Member';
  const member = d.policy.roster.get(id)!;
  const road = member.roadName?.trim();
  const first = member.fullName.trim().split(/\s/u, 1)[0];
  for (const candidate of [road, first]) {
    if (candidate && !/[\uD800-\uDFFF]/u.test(candidate)) return candidate;
  }
  return 'Member';
}
function rightsOf(w: Working, d: Decision): SubjectAccess | null {
  const s = w.subject;
  if (!s || !d.policy.eligible.has(d.actorId) || (s.status === 'retired' && !operator(d)))
    return null;
  return { source: s.source, kind: s.kind, status: s.status, operator: operator(d), staff: staffOf(w, d) };
}
export function hasOpenFlag(w: Working, authorId: string | null, type: FlagType): boolean {
  return authorId !== null && w.tasks.some(t => t.assetId === w.subject?.id && t.kind === 'flag' &&
    t.state === 'open' && t.type === type && t.authorId === authorId);
}
export function canReopenTask(w: Working, task: TaskRow): boolean {
  if (task.state === 'open' || task.assetId !== w.subject?.id ||
      w.work.some(r => r.assetId === task.assetId && r.taskId === task.id && r.voidedAt === null)) return false;
  return task.kind !== 'flag' || !hasOpenFlag(w, task.authorId, task.type);
}
function actionsFor(w: Working, d: Decision): Op[] {
  const s = w.subject, p = w.position, o = pending(w);
  if (!s || s.status !== 'active')
    return [];
  const open = w.tasks.filter(t => t.state === 'open'), live = w.work.filter(r => !r.voidedAt);
  return operations.filter(op => {
    if (op === 'register' || !hasAuthority(w, op, d))
      return false;
    switch (op) {
      case 'retire': return p?.place === 'store' && !p.held && !o && !open.length;
      case 'receive_store': return !!p && p.place !== 'store';
      case 'offer': return !!p && !p.held && !o;
      case 'accept': return !!o && canReceiveOffer(w, o, d);
      case 'decline':
      case 'cancel_offer': return !!o;
      case 'set_meter':
      case 'correct_meter': return s.kind === 'vehicle';
      case 'finish_task':
      case 'edit_task': return open.some(t => t.kind === 'service');
      case 'resolve_flag': return open.some(t => t.kind === 'flag');
      case 'dismiss': return open.length > 0;
      case 'reopen': return w.tasks.some(t => canReopenTask(w, t));
      case 'set_work_cost':
      case 'void_work': return live.length > 0;
      default: return true;
    }
  });
}
export function projectDetail(w: Working, d: Decision): AssetDetail | null {
  const s = w.subject, a = rightsOf(w, d);
  if (!s || !a)
    return null;
  const p = s.source === 'managed' ? w.position : null, o = p ? pending(w) : undefined, meter = meterOf(w, d);
  const holder = p?.holderId === d.actorId;
  const viewer: ViewerScope = {
    operator: a.operator, staff: a.staff, holder,
    pendingRole: o?.senderId === d.actorId ? 'sender' : o?.recipientId === d.actorId ? 'recipient' : 'none',
  };
  const canReadHeldReturn = s.source === 'managed' && (viewer.staff || viewer.holder);
  const returnOn = canReadHeldReturn ? p?.returnOn ?? null : null;
  const visibleOffer = o && (viewer.staff || viewer.pendingRole !== 'none') ? o : null;
  let openFlags = 0, dueServices = 0, needsReading = 0;
  for (const t of w.tasks)
    if (t.state === 'open') {
      if (t.kind === 'flag')
        openFlags++;
      else {
        const cue = serviceCue(t.dueOn, t.dueKm, meter, d.day);
        if (cue === 'due')
          dueServices++;
        if (cue === 'needs_reading')
          needsReading++;
      }
    }
  const leads: [
    boolean,
    Cue
  ][] = [
      [openFlags > 0, 'flag'], [!!p?.held, 'hold'],
      [!!p && (p.place === 'unknown' || p.place === 'recheck' || (p.place === 'member' && !d.policy.eligible.has(p.holderId))), 'custody_check'],
      [!!p && (!p.custodianId || !d.policy.eligible.has(p.custodianId)), 'custodian_check'],
      [returnOn !== null && returnOn < d.day, 'return_overdue'], [returnOn === d.day, 'return_today'], [dueServices > 0, 'service_due'], [needsReading > 0, 'reading_needed'],
    ];
  const leadCue = leads.find(([active]) => active)?.[1] ?? null;
  const holderLabel = p?.place === 'store' ? 'Club storage' : p?.place === 'recheck' ? 'Needs checking' : memberLabel(p?.holderId ?? null, d);
  return {
    id: s.id, source: s.source, kind: s.kind, label: s.label, revision: s.revision, status: s.status, custodianLabel: p ? memberLabel(p.custodianId, d) : null,
    holderLabel: p ? holderLabel : null, mine: s.status === 'active' && (holder || p?.custodianId === d.actorId || o?.recipientId === d.actorId),
    canReadHeldReturn, attention: leadCue !== null, leadCue, viewer, place: p?.place ?? null, held: p?.held ?? null, returnOn, meter,
    pending: visibleOffer ? { id: visibleOffer.id, recipientLabel: memberLabel(visibleOffer.recipientId, d), dueOn: visibleOffer.dueOn } : null,
    actions: actionsFor(w, d), streams: streamsFor(a), openFlags, dueServices, needsReading
  };
}
export function projectCards(rows: readonly Working[], d: Decision, filter: AssetFilter): AssetCard[] {
  if (!d.policy.eligible.has(d.actorId) || (filter === 'retired' && !operator(d)))
    throw new Error('UNAVAILABLE');
  const cards: AssetCard[] = [];
  for (const w of rows) {
    const a = projectDetail(w, d);
    if (!a || (a.status === 'retired') !== (filter === 'retired') || (filter === 'mine' && !a.mine) || (filter === 'attention' && !a.attention))
      continue;
    const { id, source, kind, label, revision, status, custodianLabel, holderLabel, mine, canReadHeldReturn, attention, leadCue } = a;
    cards.push({ id, source, kind, label, revision, status, custodianLabel, holderLabel, mine, canReadHeldReturn, attention, leadCue });
  }
  return cards.sort((a, b) => Number(a.source === 'managed') - Number(b.source === 'managed') || compareIds(a.id, b.id));
}
export function projectPeople(w: Working, d: Decision, purpose: Purpose, query: string): Person[] {
  const op = purpose === 'custodian' ? 'appoint' : 'offer';
  if (!actionsFor(w, d).includes(op))
    throw new Error('UNAVAILABLE');
  pickerHash(query);
  const people: Person[] = [];
  for (const id of d.policy.eligible) {
    if (d.policy.blocked(d.actorId, id))
      continue;
    if (purpose === 'custodian' && id === w.position?.custodianId)
      continue;
    if (purpose === 'handover' && (id === d.actorId || id === w.position?.holderId || (w.position?.holderId && d.policy.blocked(w.position.holderId, id))))
      continue;
    const label = memberLabel(id, d);
    if (normalizeLabel(label).includes(normalizeLabel(query)))
      people.push({ id, label });
  }
  return people.sort((a, b) => compareIds(a.id, b.id));
}

function taskRecord(t: TaskRow, w: Working, d: Decision, staff: boolean): AssetRecord {
  const { id, kind, type, state, dueOn, dueKm, finishedOn, disposition } = t;
  const cue = state === 'open' && kind === 'service' ? serviceCue(dueOn, dueKm, meterOf(w, d), d.day) : null;
  return {
    tag: 'task', id, kind, type, state, dueOn, dueKm, cue, finishedOn, disposition,
    instruction: staff && kind === 'service' ? t.instruction : null,
    completionNote: staff && w.subject?.source === 'rusty_bus' && state === 'done' ? t.completionNote : null
  } as AssetRecord;
}
export function projectEvent(w: Working, e: EventRow, d: Decision): AssetEvent {
  const a = rightsOf(w, d);
  if (!a || !a.staff || w.subject?.id !== e.assetId)
    throw new Error('UNAVAILABLE');
  if (a.source === 'rusty_bus' && (e.action === 'identity_removed' || !busActions.includes(e.action)))
    throw new Error('UNAVAILABLE');
  const system = e.action === 'identity_removed' || (e.action === 'cancel_offer' && e.change.reason === 'erasure');
  const base = { tag: 'event' as const, id: e.id, at: e.at, revision: e.revision, ordinal: e.ordinal, actorLabel: system ? null : memberLabel(e.actorId, d, true) };
  const historical = (id: string | null) => id === null ? null : memberLabel(id, d, true);
  switch (e.action) {
    case 'appoint': return { ...base, action: e.action, relatedId: null, change: { kind: 'assignment', fromLabel: historical(e.change.fromId), toLabel: historical(e.change.toId) } };
    case 'offer': return { ...base, action: e.action, relatedId: e.relatedId, change: { kind: 'offer', origin: e.change.origin, recipientLabel: memberLabel(e.change.recipientId, d, true) } };
    case 'accept': return { ...base, action: e.action, relatedId: e.relatedId, change: { kind: 'position', fromPlace: e.change.fromPlace, toPlace: 'member', fromLabel: historical(e.change.fromId), toLabel: historical(e.change.toId) } };
    case 'receive_store': return { ...base, action: e.action, relatedId: null, change: { kind: 'position', fromPlace: e.change.fromPlace, toPlace: 'store', fromLabel: historical(e.change.fromId), toLabel: null } };
    case 'register':
    case 'rename':
    case 'retire':
    case 'identity_removed':
      return { ...base, action: e.action, relatedId: null, change: { kind: 'none' } };
    case 'set_hold': return { ...base, action: e.action, relatedId: null, change: { kind: 'hold', held: e.change.held } };
    case 'flag': return { ...base, action: e.action, relatedId: e.relatedId, change: { kind: 'flag', type: e.change.type } };
    case 'decline':
    case 'cancel_offer':
      return { ...base, action: e.action, relatedId: e.relatedId, change: { kind: 'cancel', reason: e.change.reason } } as AssetEvent;
    case 'set_meter':
    case 'correct_meter':
    case 'add_task':
    case 'edit_task': {
      const { kind, fromOn, fromKm, toOn, toKm } = e.change;
      return { ...base, action: e.action, relatedId: e.relatedId, change: { kind, fromOn, fromKm, toOn, toKm } } as AssetEvent;
    }
    case 'finish_task':
    case 'resolve_flag':
    case 'dismiss':
    case 'reopen':
    case 'log_work':
    case 'void_work': {
      const { kind, on, reason } = e.change;
      return { ...base, action: e.action, relatedId: e.relatedId, change: { kind, on, reason } } as AssetEvent;
    }
  }
}
export function projectRecords(w: Working, events: readonly EventRow[], d: Decision, stream: AssetStream): AssetRecord[] {
  const a = rightsOf(w, d);
  if (!a || !streamsFor(a).includes(stream))
    throw new Error('UNAVAILABLE');
  if (stream === 'custody' || stream === 'decisions') {
    return events.filter(e => e.assetId === w.subject!.id && (stream === 'custody' || (e.action !== 'identity_removed' && busActions.includes(e.action)))).map(e => projectEvent(w, e, d)).sort((x, y) => y.revision - x.revision || y.ordinal - x.ordinal);
  }
  if (stream === 'work')
    return w.work.filter(r => r.assetId === w.subject!.id).map((r): AssetRecord => ({
      tag: 'work', id: r.id, taskId: r.taskId, kind: r.kind, performedOn: r.performedOn, note: r.note, voided: r.voidedAt !== null,
      cost: a.operator ? { visibility: 'operator', cents: r.costCents, costVersion: r.costVersion } : { visibility: 'hidden' },
    })).sort((x, y) => compareIds(x.id, y.id));
  return w.tasks.filter(t => t.assetId === w.subject!.id && (t.state === 'open') === (stream === 'open')).map(t => taskRecord(t, w, d, a.staff)).sort((x, y) => compareIds(x.id, y.id));
}
