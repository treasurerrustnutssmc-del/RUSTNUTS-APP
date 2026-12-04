import {
  CHARITY_WAIT_UNAVAILABLE, readCharityWaitIntent, type AdmissionContext, type CharityWait, type CharityWaitActionResult,
  type CharityWaitCursor, type CharityWaitIntent, type CharityWaitMode, type CharityWaitOutcome, type CharityWaitPendingView,
  type CharityWaitRead, type CharityWaitSignup, type CharityWaitUpgrade, type ManagerResult, type OwnResult, type RosterCursor
} from '../domain/charityPlaceWait';
import { GuestPassRefusal } from './guestEventPassApi';
import type { CharityPlaceWaitApi } from './charityPlaceWaitApi';

type Focus = () => boolean;
type Waiting = Extract<CharityWait, { state: 'waiting' }>;
type Selected = Omit<Waiting, 'id' | 'version'> & { selection: string };
type WaitView = Selected | Omit<Exclude<CharityWait, Waiting>, 'id' | 'version'>;
export type CharityWaitOwnView = Omit<OwnResult, 'wait'> & { wait: WaitView | null };
export type CharityWaitManagerView = Pick<ManagerResult, 'check'> & {
  items: (Omit<ManagerResult['items'][number], 'request'> & { request: Selected })[];
  confirmed: (Omit<ManagerResult['confirmed'][number], 'cursor'> & { source: 'member' | 'guest' })[]; nextCursor: string | null; nextConfirmedCursor: string | null
};
export type CharityWaitPreparation = Omit<AdmissionContext, 'contextToken'> & { handle: string };
type View = CharityWaitOwnView | CharityWaitManagerView;
type Kind = CharityWaitPendingView['kind'];
type Command = { kind: 'join'; request: string; intent: CharityWaitIntent<'member'> } | { kind: 'withdraw' | 'promote'; request: string; operation: string };
type Journal = { handle: string; kind: Kind; busy: boolean; request: string } & (
  { phase: 'sending' | 'unknown'; command: Command } | { phase: 'check-current'; outcome: CharityWaitOutcome });
type Selection = { request: string; current: Focus };
type Slot = {
  prepTicket: number; mineTicket: number; queueTicket: number; own: Map<string, Selection>; manager: Map<string, Selection>;
  pages: Map<string, { value: CharityWaitCursor | RosterCursor; current: Focus }>; prep?: { handle: string; request: string; ctx: AdmissionContext; current: Focus }; entry?: Journal
};
type Ports = { actor(): string | null; session(): unknown; source(): unknown; newId(): string; allowed(actor: string, ride: string, manager: boolean): boolean };
const refused = (): CharityWaitActionResult<never> => ({ status: 'refused', message: CHARITY_WAIT_UNAVAILABLE });

export function createCharityPlaceWaitPending(api: CharityPlaceWaitApi, ports: Ports) {
  let lifetime = ports.session();
  const slots = new Map<string, Slot>();
  function sync() {
    if (lifetime !== ports.session()) {
      slots.clear();
      lifetime = ports.session();
    }
  }
  function slotFor(ride: string) {
    sync();
    let slot = slots.get(ride);
    if (!slot) {
      slot = { prepTicket: 0, mineTicket: 0, queueTicket: 0, own: new Map(), manager: new Map(), pages: new Map() };
      slots.set(ride, slot);
    }
    return slot;
  }
  function owned(ride: string, s: Slot) {
    sync();
    return slots.get(ride) === s;
  }
  async function read<T>(ride: string, focus: Focus, kind: 'prepTicket' | 'mineTicket' | 'queueTicket',
    fetch: (actor: string, s: Slot, current: Focus, guard: () => void) => Promise<T | null>): Promise<CharityWaitRead<T>> {
    if (!focus()) return { status: 'superseded' };
    const s = slotFor(ride), actor = ports.actor(), source = ports.source(), ticket = ++s[kind];
    const active = () => owned(ride, s) && s[kind] === ticket && focus();
    const allowed = () => !!actor && ports.allowed(actor, ride, kind === 'queueTicket');
    const current = () => active() && allowed() && source === ports.source();
    const guard = () => { if (!current()) throw Error('Read changed'); };
    const failure = (): CharityWaitRead<T> => !active() ? { status: 'superseded' } : !allowed() ? { status: 'unavailable' } :
      source !== ports.source() ? { status: 'superseded' } : { status: 'failed' };
    if (!active() || !allowed() || !actor) return failure();
    try {
      const view = await fetch(actor, s, current, guard);
      if (!current()) return failure();
      return view === null ? { status: 'unavailable' } : { status: 'ready', view };
    } catch (error) {
      if (current() && error instanceof GuestPassRefusal) return { status: 'unavailable' };
      return failure();
    }
  }
  function select(wait: Waiting, map: Map<string, Selection>, current: Focus): Selected {
    const { id, mode, state, joinedAt, reason, job, places } = wait, selection = ports.newId();
    map.set(selection, { request: id, current });
    return { mode, state, joinedAt, reason, job, places, selection };
  }
  function mine(ride: string, focus: Focus): Promise<CharityWaitRead<CharityWaitOwnView>> {
    return read(ride, focus, 'mineTicket', async (actor, s, current, guard) => {
      s.own.clear();
      const { booking, wait } = await api.mine(actor, ride, guard);
      guard();
      if (!wait) return { booking, wait };
      if (wait.state === 'waiting') return { booking, wait: select(wait, s.own, current) };
      const { mode, state, joinedAt, reason, job, places } = wait;
      return { booking, wait: { mode, state, joinedAt, reason, job, places } };
    });
  }
  function queue(ride: string, waitPage: string | null, confirmedPage: string | null, focus: Focus, check: string | null = null): Promise<CharityWaitRead<CharityWaitManagerView>> {
    const s = slotFor(ride);
    const w = waitPage ? s.pages.get(waitPage) : null, c = confirmedPage ? s.pages.get(confirmedPage) : null;
    const invalid = (waitPage && (!w || !w.current() || !('joinedAt' in w.value))) || (confirmedPage && (!c || !c.current() || !('source' in c.value)));
    return read(ride, focus, 'queueTicket', async (actor, s, current, guard) => {
      s.manager.clear();
      s.pages.clear();
      if (invalid) return null;
      const page = await api.queue(actor, ride, w?.value as CharityWaitCursor ?? null, c?.value as RosterCursor ?? null, check, guard);
      guard();
      if (check && page.check.state === 'unavailable') return null;
      // Keep the two displayed page starts while the other list advances.
      if (w && waitPage) s.pages.set(waitPage, { value: w.value, current });
      if (c && confirmedPage) s.pages.set(confirmedPage, { value: c.value, current });
      const continuation = (v: CharityWaitCursor | RosterCursor | null) => {
        if (!v) return null;
        const h = ports.newId();
        s.pages.set(h, { value: v, current });
        return h;
      };
      return {
        items: page.items.map(({ request, ...rest }) => ({ ...rest, request: select(request, s.manager, current) })), check: page.check,
        confirmed: page.confirmed.map(({ cursor, label, party }) => ({ source: cursor.source, label, party })),
        nextCursor: continuation(page.nextCursor), nextConfirmedCursor: continuation(page.nextConfirmedCursor)
      };
    });
  }
  function beginWait(ride: string, mode: CharityWaitMode, focus: Focus): Promise<CharityWaitRead<CharityWaitPreparation>> {
    return read(ride, focus, 'prepTicket', async (actor, s, current, guard) => {
      delete s.prep;
      if (s.entry) return null;
      const { context } = await api.context(actor, ride, mode, guard);
      guard();
      if (!context) return null;
      const handle = ports.newId();
      s.prep = { handle, request: ports.newId(), ctx: context, current };
      return { handle, mode: context.mode, occurrence: { ...context.occurrence }, helperJob: context.helperJob };
    });
  }
  async function run(ride: string, s: Slot, entry: Journal, focus: Focus, recovery: boolean, origin?: Focus): Promise<CharityWaitActionResult<View>> {
    const actor = ports.actor(), source = ports.source();
    let stoppedBeforeSend = false;
    const owns = () => owned(ride, s) && s.entry?.handle === entry.handle && ports.actor() === actor;
    if (!focus() || entry.busy || !owns()) return { status: 'superseded' };
    if (!actor) return refused();
    const guard = () => {
      if (!owns()) throw Error('Session changed');
      if (!focus() || ports.source() !== source || (origin && !origin())) {
        // This guard also runs at the actual fetch or synchronous demo commit.
        stoppedBeforeSend = true;
        throw Error('Action superseded before dispatch.');
      }
      if (!recovery && !ports.allowed(actor, ride, entry.kind === 'promote')) throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE);
    };
    entry.busy = true;
    try {
      if (entry.phase !== 'check-current') {
        entry.phase = 'sending';
        let outcome: CharityWaitOutcome;
        const command = entry.command;
        try {
          guard();
          if (command.kind === 'join') {
            await api.join(actor, ride, command.request, command.intent, guard);
            outcome = 'joined';
          }
          else outcome = (await api.decide(actor, ride, command.kind, command.request, 1, command.operation, guard)).outcome;
        } catch (e) {
          if (!owns()) return { status: 'superseded' };
          if (stoppedBeforeSend) {
            if (recovery) entry.phase = 'unknown';
            else delete s.entry;
            return { status: 'superseded' };
          }
          if (e instanceof GuestPassRefusal) {
            delete s.entry;
            return focus() ? { status: 'refused', message: e.message } : { status: 'superseded' };
          }
          entry.phase = 'unknown';
          return focus() ? { status: 'unknown' } : { status: 'superseded' };
        }
        if (!owns()) return { status: 'superseded' };
        entry = s.entry = { kind: entry.kind, request: entry.request, handle: entry.handle, busy: true, phase: 'check-current', outcome };
      }
      if (!focus()) return { status: 'superseded' };
      const current = entry.kind === 'promote' ? await queue(ride, null, null, focus, entry.request) : await mine(ride, focus);
      if (!owns() || !focus() || current.status === 'superseded') return { status: 'superseded' };
      if (current.status !== 'ready') {
        if (current.status === 'unavailable') delete s.entry;
        return { status: 'receiptOnly', outcome: entry.outcome, reason: current.status };
      }
      delete s.entry;
      return { status: 'checked', outcome: entry.outcome, current: current.view };
    } finally { entry.busy = false; }
  }
  function dispatch(ride: string, s: Slot, command: Command, focus: Focus, origin: Focus) {
    const entry: Journal = { handle: ports.newId(), kind: command.kind, request: command.request, phase: 'sending', busy: false, command };
    s.entry = entry;
    return run(ride, s, entry, focus, false, origin);
  }
  async function submitWait(ride: string, handle: string, party: CharityWaitSignup | CharityWaitUpgrade, consent: boolean, focus: Focus): Promise<CharityWaitActionResult<CharityWaitOwnView>> {
    const s = slotFor(ride), prep = s.prep;
    if (!focus()) return { status: 'superseded' };
    if (s.entry || !prep || prep.handle !== handle || !prep.current()) return refused();
    const { mode, contextToken, occurrence } = prep.ctx, intent = readCharityWaitIntent({ mode, contextToken, occurrence, party, consent }, 'member');
    if (!intent) return refused();
    delete s.prep;
    return dispatch(ride, s, { kind: 'join', request: prep.request, intent }, focus, prep.current) as Promise<CharityWaitActionResult<CharityWaitOwnView>>;
  }
  async function decide(ride: string, handle: string, kind: 'promote' | 'withdraw', focus: Focus): Promise<CharityWaitActionResult<View>> {
    const s = slotFor(ride), map = kind === 'promote' ? s.manager : s.own, selected = map.get(handle);
    if (!focus()) return { status: 'superseded' };
    if (s.entry || !selected || !selected.current()) return refused();
    map.delete(handle);
    return dispatch(ride, s, { kind, request: selected.request, operation: ports.newId() }, focus, selected.current);
  }
  return {
    beginWait, submitWait, mine, queue: (ride: string, w: string | null, c: string | null, focus: Focus) => queue(ride, w, c, focus),
    withdrawWait: (ride: string, selection: string, focus: Focus) => decide(ride, selection, 'withdraw', focus) as Promise<CharityWaitActionResult<CharityWaitOwnView>>,
    promoteWait: (ride: string, selection: string, focus: Focus) => decide(ride, selection, 'promote', focus) as Promise<CharityWaitActionResult<CharityWaitManagerView>>,
    pendingActions(ride: string): readonly CharityWaitPendingView[] {
      const entry = slotFor(ride).entry;
      return entry ? [{ handle: entry.handle, kind: entry.kind, phase: entry.phase }] : [];
    },
    retryPending: async (ride: string, handle: string, focus: Focus) => {
      const s = slotFor(ride), entry = s.entry;
      return entry?.handle === handle ? run(ride, s, entry, focus, true) : refused();
    },
  };
}
