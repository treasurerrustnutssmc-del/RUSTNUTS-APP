import { strToU8 } from 'fflate';
import { isApprovedMember } from '../../domain/access';
import {
  assetDecision, custodyDecision, operator, projectCards, projectDetail, projectPeople, projectRecords, refused,
  type RawAssetContext,
} from '../../domain/clubAssets';
import { serviceDecision } from '../../domain/clubAssetService';
import { busMeter } from './clubAssetBus';
import { referencesServiceAuthor, scrubServiceAuthor } from './clubAssetDemoService';
import { melbourneDate } from '../../domain/rides';
import {
  BUS_ID, decisionOutcome, pageOf, parseCommand, uuid, visibleOutcome,
  type AssetCommand, type AssetOutcome, type At, type ClubAssetsPort, type CustodyCommand, type CustodyOp,
  type Decision, type EventDraft, type EventRow, type Guard, type OfferRow, type Op, type Working,
} from './clubAssetContract';

type CallerContext = RawAssetContext & { actorId: string | null };
export interface ClubAssetDemoIO {
  rawContext(): CallerContext;
  now(): At;
  newId(): string;
  digest(bytes: Uint8Array): Promise<string>;
}
interface DemoPort extends ClubAssetsPort {
  eraseAccount(id: string): void;
  subscribe(listener: () => void, guard: Guard): () => void;
}
type Entry = { working: Working; events: readonly EventRow[] };
type Receipt = { digest: string; targetId: string | null; assetId: string; outcome: AssetOutcome };
type Receipts = Map<string, Map<string, Receipt | null>>;
type State = {
  entries: Map<string, Entry>; receipts: Receipts; erasedIds: ReadonlySet<string>;
  /** Subject -> confirmed identities awaiting atomic history cleanup. */
  pendingErasure: ReadonlyMap<string, ReadonlySet<string>>;
};
type Ticket = { actorId: string | null; requestId: string; day: string; command: AssetCommand | null };
type Observer = { actorId: string; guard: Guard; listener: () => void };

const custodyOps = ['register', 'rename', 'appoint', 'set_hold', 'retire', 'offer', 'accept', 'decline', 'cancel_offer', 'receive_store'] as const satisfies readonly CustodyOp[];
const isCustody = (op: Op): op is CustodyOp => (custodyOps as readonly Op[]).includes(op);
const isCustodyCommand = (c: AssetCommand): c is CustodyCommand => isCustody(c.op);
const empty: Working = { subject: null, position: null, offers: [], tasks: [], work: [] };
const unavailable = (): never => { throw new Error('UNAVAILABLE'); };
const settled = (): AssetOutcome => ({ v: 1, settled: true });
const targetOf = (c: AssetCommand) => c.op === 'appoint' ? c.input.memberId : c.op === 'offer' ? c.input.recipientId : null;

function eligibleActor(raw: CallerContext): string {
  const id = raw.actorId;
  if (id === null || !raw.identityIds.has(id) || !isApprovedMember(raw.data.members.find(m => m.id === id) ?? null))
    return unavailable();
  return id;
}

function commandBytes(c: AssetCommand) {
  const fields = Object.entries(c.input).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return strToU8(JSON.stringify([1, c.op, c.assetId, c.expected, fields]));
}

function seed(): State {
  const bus: Working = {
    ...empty, subject: {
      id: BUS_ID, source: 'rusty_bus', kind: 'vehicle', label: 'Rusty Bus', status: 'active', revision: 1,
      createdAt: '1970-01-01T00:00:00Z',
    }
  };
  return { entries: new Map([[BUS_ID, { working: bus, events: [] }]]), receipts: new Map(), erasedIds: new Set(), pendingErasure: new Map() };
}

function saveReceipt(all: Receipts, actor: string, key: string, receipt: Receipt | null): Receipts {
  const receipts = new Map(all);
  receipts.set(actor, new Map(all.get(actor)).set(key, receipt));
  return receipts;
}

function eventsAt(events: readonly EventDraft[], assetId: string, revision: number, actorId: string | null, at: At, newId: () => string): EventRow[] {
  return events.map((e, ordinal) => ({ ...e, assetId, revision, actorId, at, ordinal, id: newId() }));
}

function scrubEvent(e: EventRow, id: string): EventRow {
  let row = e;
  if (e.action === 'offer' && e.change.recipientId === id)
    row = { ...e, change: { ...e.change, recipientId: null } };
  if ((e.action === 'appoint' || e.action === 'accept' || e.action === 'receive_store') &&
    (e.change.fromId === id || e.change.toId === id)) {
    const refs = { fromId: e.change.fromId === id ? null : e.change.fromId, toId: e.change.toId === id ? null : e.change.toId };
    switch (e.action) {
      case 'appoint': row = { ...e, change: { ...e.change, ...refs } }; break;
      case 'accept': row = { ...e, change: { ...e.change, ...refs } }; break;
      case 'receive_store': row = { ...e, change: { ...e.change, ...refs } }; break;
    }
  }
  return row.actorId === id ? { ...row, actorId: null } : row;
}

function referencesIdentity(entry: Entry, id: string) {
  const { position, offers } = entry.working;
  return referencesServiceAuthor(entry.working, id) || position?.custodianId === id || position?.holderId === id ||
    offers.some(o => o.senderId === id || o.recipientId === id) || entry.events.some(e => scrubEvent(e, id) !== e);
}
function scrubEntry(entry: Entry, id: string, at: At, newId: () => string): Entry {
  const w = entry.working, subject = w.subject!;
  let position = w.position;
  if (position?.holderId === id)
    position = { ...position, place: 'recheck', holderId: null, returnOn: null };
  if (position?.custodianId === id)
    position = { ...position, custodianId: null };

  const drafts: EventDraft[] = [{ action: 'identity_removed', relatedId: null, change: { kind: 'none' } }];
  let affected = position !== w.position || referencesServiceAuthor(w, id);
  const offers = w.offers.map((o): OfferRow => {
    if (o.senderId !== id && o.recipientId !== id) return o;
    affected = true;
    const refs = { senderId: o.senderId === id ? null : o.senderId, recipientId: o.recipientId === id ? null : o.recipientId };
    if (o.state !== 'pending') return { ...o, ...refs };
    drafts.push({ action: 'cancel_offer', relatedId: o.id, change: { kind: 'cancel', reason: 'erasure' } });
    return { ...o, state: 'cancelled', endedAt: at, ...refs };
  });
  const history = entry.events.map(e => {
    const scrubbed = scrubEvent(e, id);
    if (scrubbed !== e) affected = true;
    return scrubbed;
  });
  if (!affected) return entry;
  const revision = subject.revision + 1;
  const working = { ...w, ...scrubServiceAuthor(w, id), position, offers, subject: { ...subject, revision } };
  return { working, events: [...history, ...eventsAt(drafts, subject.id, revision, null, at, newId)] };
}

export function createClubAssetDemo(io: ClubAssetDemoIO): DemoPort {
  let state = seed(), tail: Promise<void> = Promise.resolve();
  const tickets = new Set<Ticket>(), observers = new Set<Observer>();
  const finishingErasure = new Set<string>();

  function availableEntry(assetId: string) {
    if (state.pendingErasure.has(assetId)) return unavailable();
    return state.entries.get(assetId);
  }

  function allocateIds() {
    const used = new Set<string>();
    for (const { working, events } of state.entries.values()) {
      for (const row of [...events, ...working.offers, ...working.tasks, ...working.work]) used.add(row.id);
    }
    return () => {
      const id = io.newId();
      if (!uuid(id) || used.has(id)) throw new Error('INVALID');
      used.add(id);
      return id;
    };
  }
  function context(guard: Guard, actor?: string) {
    guard();
    const source = io.rawContext();
    // A confirmed deletion can reach the store before the provider publishes its next membership snapshot.
    const raw = state.erasedIds.size === 0 ? source : {
      ...source, identityIds: new Set([...source.identityIds].filter(id => !state.erasedIds.has(id))),
    };
    const actorId = eligibleActor(raw);
    if (actor !== undefined && actorId !== actor) return unavailable();
    return { raw, actorId };
  }
  function decide(raw: CallerContext, actor: string, at: At, newId: () => string) {
    const labels = Array.from(state.entries.values(), e => e.working.subject!);
    return assetDecision({ ...raw, busMeter: busMeter(raw.data), labels }, actor, at, newId);
  }
  function read<T>(guard: Guard, select: (d: Decision) => T) {
    const { actorId } = context(guard);
    const at = io.now();
    let { raw } = context(guard, actorId);
    // A final guard can confirm erasure. Rebuild once from its current source and guard that result too.
    for (let attempt = 0; attempt < 2; attempt++) {
      const snapshot = state;
      const value = select(decide(raw, actorId, at, () => io.newId()));
      raw = context(guard, actorId).raw;
      if (state === snapshot) return value;
    }
    return unavailable();
  }
  function publish(privateCost = false) {
    for (const o of [...observers]) {
      if (!observers.has(o)) continue;
      try {
        // Private edits cannot disturb another caller's observer or its next public notification.
        if (privateCost) {
          if (io.rawContext().actorId !== o.actorId) continue;
          const at = io.now();
          const { raw, actorId } = context(o.guard, o.actorId);
          if (!operator(decide(raw, actorId, at, io.newId))) continue;
        } else context(o.guard, o.actorId);
      } catch {
        if (!privateCost) observers.delete(o);
        continue;
      }
      // An observer may start another read/write or fail. Its callback cannot change a saved acknowledgement.
      try { o.listener(); } catch { /* Continue notifying other current subscribers. */ }
    }
  }

  async function execute(ticket: Ticket, guard: Guard): Promise<AssetOutcome> {
    if (ticket.actorId === null) return unavailable();
    context(guard, ticket.actorId);
    const hash = ticket.command && await io.digest(commandBytes(ticket.command));
    const { actorId, day, command: c } = ticket;
    if (actorId === null) return unavailable();
    context(guard, actorId);
    const existing = state.receipts.get(actorId)?.get(ticket.requestId);
    if (existing === null) return settled();
    // Erasure discards the frozen body, even if the digest was already underway.
    // Only the original actor's freshly reread tombstone can settle a discarded call.
    if (!c) return unavailable();
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/u.test(hash) || hash.length !== 64)
      throw new Error('INVALID');
    const before = state;
    function commit(next: State) {
      context(guard, actorId!);
      if (ticket.command !== c || state !== before) return unavailable();
      state = next;
    }
    const newId = allocateIds();
    const at = io.now();
    const { raw } = context(guard, actorId);
    const d = decide(raw, actorId, at, newId);
    if (state !== before || ticket.command !== c) {
      if (state.receipts.get(actorId)?.get(ticket.requestId) === null) return settled();
      return unavailable();
    }
    if (existing) {
      const board = operator(d);
      if ('op' in existing.outcome && existing.outcome.op === 'set_work_cost' && !board) return settled();
      if (existing.digest !== hash) return decisionOutcome(c, refused('KEY_REUSED'));
      const readable = board || before.entries.get(existing.assetId)?.working.subject?.status !== 'retired';
      const reply = visibleOutcome(existing.outcome, board, readable);
      if (!('settled' in reply) && before.pendingErasure.has(existing.assetId)) return unavailable();
      return { ...reply };
    }
    const targetId = targetOf(c);
    if (targetId !== null && !raw.identityIds.has(targetId)) {
      commit({ ...before, receipts: saveReceipt(before.receipts, actorId, c.requestId, null) });
      return settled();
    }
    const entry = availableEntry(c.assetId);
    const result = day !== d.day ? refused('DAY_CHANGED') :
      isCustodyCommand(c) ? custodyDecision({ ...(entry?.working ?? empty) }, c, d) : serviceDecision(entry?.working ?? empty, c, d);
    const outcome = decisionOutcome(c, result);
    let entries = before.entries;
    if (result.kind === 'public' && 'revision' in outcome) {
      const working = { ...result.next, subject: { ...result.next.subject!, revision: outcome.revision } };
      const events = [...(entry?.events ?? []), ...eventsAt(result.events, c.assetId, outcome.revision, actorId, d.at, newId)];
      entries = new Map(entries).set(c.assetId, { working, events });
    }
    if (result.kind === 'cost' && entry) entries = new Map(entries).set(c.assetId, { ...entry, working: result.next });
    const receipts = saveReceipt(before.receipts, actorId, c.requestId, { digest: hash, outcome, targetId, assetId: c.assetId });
    commit({ ...before, entries, receipts });
    if (result.kind === 'public' || result.kind === 'cost') publish(result.kind === 'cost');
    return { ...outcome };
  }

  function fenceErasure(id: string) {
    const pending = new Map(state.pendingErasure);
    for (const [assetId, entry] of state.entries) {
      if (referencesIdentity(entry, id)) pending.set(assetId, new Set(pending.get(assetId)).add(id));
    }
    const receipts = new Map(state.receipts);
    receipts.delete(id);
    for (const [actor, keys] of receipts) {
      let next = keys;
      for (const [key, receipt] of keys) {
        if (receipt?.targetId !== id) continue;
        if (next === keys) next = new Map(keys);
        next.set(key, null);
      }
      if (next !== keys) receipts.set(actor, next);
    }
    for (const ticket of tickets) {
      if (ticket.actorId === id) ticket.actorId = null;
      if (ticket.actorId === null || receipts.get(ticket.actorId)?.get(ticket.requestId) === null ||
        (ticket.command && targetOf(ticket.command) === id)) ticket.command = null;
    }
    for (const o of observers) {
      if (o.actorId === id) observers.delete(o);
    }
    // This fence survives every allocator/clock failure. Other subjects keep their ordinary entry points.
    state = { ...state, receipts, pendingErasure: pending, erasedIds: new Set(state.erasedIds).add(id) };
  }

  return {
    async apply(raw, guard) {
      const { actorId } = context(guard);
      const checked = parseCommand(raw, 'demo');
      const command = parseCommand({ ...checked, input: { ...checked.input } }, 'demo');
      const ticket: Ticket = { actorId, requestId: command.requestId, day: melbourneDate(io.now()), command };
      tickets.add(ticket);
      const job = tail.then(() => execute(ticket, guard));
      tail = job.then(() => { }, () => { });
      try { return await job; }
      finally { tickets.delete(ticket); ticket.command = null; ticket.actorId = null; }
    },
    async page(filter, q, guard) {
      return read(guard, d => {
        const rows = projectCards(Array.from(state.entries.values(), e => e.working), d, filter);
        if (rows.some(row => state.pendingErasure.has(row.id))) return unavailable();
        const canAdd = operator(d);
        return pageOf({ ...q, kind: 'assets', mode: 'demo', day: d.day, actorId: d.actorId, filter, canAdd, canReadRetired: canAdd }, rows);
      });
    },
    async detail(assetId, readId, guard) {
      return read(guard, d => {
        if (!uuid(assetId) || !uuid(readId)) throw new Error('INVALID');
        const asset = projectDetail(availableEntry(assetId)?.working ?? empty, d);
        return { v: 1, day: d.day, assetId, read: readId, asset };
      });
    },
    async records(assetId, stream, q, guard) {
      return read(guard, d => {
        const entry = availableEntry(assetId);
        if (!uuid(assetId) || !['open', 'closed', 'work', 'custody', 'decisions'].includes(stream)) throw new Error('INVALID');
        if (!entry) return unavailable();
        const rows = projectRecords(entry.working, entry.events, d, stream);
        return pageOf({
          ...q, kind: 'records', mode: 'demo', day: d.day, actorId: d.actorId, assetId,
          assetRevision: entry.working.subject!.revision, stream
        }, rows);
      });
    },
    async people(assetId, purpose, query, q, guard) {
      return read(guard, d => {
        if (!uuid(assetId) || (purpose !== 'custodian' && purpose !== 'handover') || typeof query !== 'string') throw new Error('INVALID');
        const entry = availableEntry(assetId);
        if (!entry) return unavailable();
        const rows = projectPeople(entry.working, d, purpose, query);
        return pageOf({
          ...q, kind: 'people', mode: 'demo', day: d.day, actorId: d.actorId, assetId,
          assetRevision: entry.working.subject!.revision, query, purpose
        }, rows);
      });
    },
    subscribe(listener, guard) {
      const { actorId } = context(guard);
      const observer = { actorId, guard, listener };
      observers.add(observer);
      return () => { observers.delete(observer); };
    },
    eraseAccount(id) {
      if (finishingErasure.has(id)) return;
      const first = !state.erasedIds.has(id);
      if (first) fenceErasure(id);
      const pending = state.pendingErasure;
      const subjects = [...pending].filter(([, ids]) => ids.has(id)).map(([assetId]) => assetId);
      if (!subjects.length) return;
      finishingErasure.add(id);
      try {
        const before = state, entries = new Map(before.entries), remaining = new Map(pending);
        const at = io.now(), newId = allocateIds();
        for (const assetId of subjects) {
          entries.set(assetId, scrubEntry(entries.get(assetId)!, id, at, newId));
          const ids = new Set(remaining.get(assetId));
          ids.delete(id);
          if (ids.size) remaining.set(assetId, ids);
          else remaining.delete(assetId);
        }
        if (state !== before) return unavailable();
        state = { ...before, entries, pendingErasure: remaining };
      } catch (error) {
        if (first) publish();
        throw error;
      } finally {
        finishingErasure.delete(id);
      }
      publish();
    },
  };
}
