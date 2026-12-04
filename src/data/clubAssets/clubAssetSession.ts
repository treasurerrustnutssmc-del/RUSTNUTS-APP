import {
  parseCommand, parseOutcome, uuid, type AssetCommand, type AssetDraft, type AssetOutcome, type BusinessCode, type Guard, type Mode,
} from './clubAssetContract';

export interface RefreshTarget { key: string; reread(generation: string, guard: Guard): Promise<'published'> }
export interface ScreenBinding { guard: Guard; target: RefreshTarget }
export interface AssetClock { now(): number; at(): string; schedule(fn: () => void, delay: number): () => void }

export const unavailable = (): never => { throw new Error('UNAVAILABLE'); };
export function current(g: Guard) { try { g(); return true; } catch { return false; } }
/** The first element identifies the register or subject. The second distinguishes route/filter/stream/page sets. */
export function assetTargetKey(asset: string | null, view: string) {
  if ((asset !== null && !uuid(asset)) || !view) throw new Error('INVALID');
  return JSON.stringify([asset, view]);
}
export function assetTargetSubject(target: RefreshTarget): string | null {
  const [id, view] = JSON.parse(target.key);
  if (assetTargetKey(id, view) !== target.key) throw new Error('INVALID');
  return id;
}

interface Group { generation: string; deadline: number }
const readers = new WeakMap<ScreenBinding, ReturnType<typeof createTraversal>>();
const operatorEvidence = new WeakMap<ScreenBinding, string>();
export function recordAssetReadPermissions(binding: ScreenBinding, generation: string, operator: boolean) {
  if (operator) operatorEvidence.set(binding,generation);
  else operatorEvidence.delete(binding);
}
export function assetEvidenceCurrent(binding: ScreenBinding, generation: string) {
  return readers.get(binding)?.visible(generation) ?? false;
}
export function assetDraftCurrent(binding: ScreenBinding, generation: string) {
  return readers.get(binding)?.retainsDraft(generation) ?? false;
}
export function releaseAssetBinding(binding: ScreenBinding) { readers.get(binding)?.dispose(); }

/** One timer owns both hard deadlines and the periodic poll for a visible traversal. */
export function createTraversal(binding: ScreenBinding, clock: AssetClock, newId: () => string,
  changed: () => void, published: (generation: string) => void, released: () => void) {
  let flight: (Group & { retire(): void }) | null = null, display: Group | null = null, disposed = false;
  // A superseding read masks the projection immediately. Its editor may retain unpublished
  // input only until the original deadline, a failed read, or a fresh authority decision.
  let draftGrant: Group | null = null;
  // A failed detail read clears the display but cannot extend its last confirmed operator permission.
  let operatorGrant: { deadline: number; current(): boolean } | null = null;
  let nextTick = Infinity, cancel = () => {};
  const valid = () => !disposed && current(binding.guard);
  function dispose() {
    if (disposed) return;
    disposed = true; flight?.retire(); flight = display = draftGrant = operatorGrant = null; cancel(); released();
  }
  function visible(generation: string) {
    return valid() && display?.generation === generation && clock.now() < display.deadline;
  }
  function retainsDraft(generation: string) {
    return valid() && draftGrant?.generation === generation && clock.now() < draftGrant.deadline;
  }
  function operatorProof() { return operatorGrant?.current() ? operatorGrant.current : null; }
  function publishOperatorGrant(group: Group) {
    if (operatorEvidence.get(binding) !== group.generation) {
      operatorGrant = null;
    } else if (operatorGrant?.current()) {
      operatorGrant.deadline = group.deadline;
    } else {
      const grant = { deadline: group.deadline, current: (): boolean =>
        operatorGrant === grant && valid() && clock.now() < grant.deadline };
      operatorGrant = grant;
    }
  }
  function arm() {
    cancel();
    if (disposed) return;
    const when = Math.min(nextTick, draftGrant?.deadline ?? Infinity, flight?.deadline ?? Infinity, operatorGrant?.deadline ?? Infinity);
    if (Number.isFinite(when)) cancel = clock.schedule(wake, Math.max(0, when - clock.now()));
  }
  function wake() {
    if (!valid()) { dispose(); changed(); return; }
    const now = clock.now();
    const expired = !!flight && now >= flight.deadline, tick = now >= nextTick;
    if (tick) nextTick = now + 20000;
    const displayExpired = display && now >= display.deadline;
    const draftExpired = draftGrant && now >= draftGrant.deadline;
    const operatorExpired = operatorGrant && now >= operatorGrant.deadline;
    if (displayExpired) display = null;
    if (draftExpired) draftGrant = null;
    if (operatorExpired) operatorGrant = null;
    if (displayExpired || draftExpired || operatorExpired) changed();
    if (expired || (tick && !flight)) void start(false).catch(() => {});
    else arm();
  }
  async function start(explicit: boolean, retryView = true): Promise<string> {
    if (!valid()) return unavailable();
    const now = clock.now();
    if (explicit && display) { display = null; changed(); }
    if (nextTick === Infinity) nextTick = now + 20000;
    flight?.retire();
    let retire!: () => void;
    const retired = new Promise<never>((_, reject) => { retire = () => reject(new Error('UNAVAILABLE')); });
    const group = { generation: newId(), deadline: now + 30000, retire };
    flight = group; arm();
    const guard = () => {
      if (!valid() || flight !== group || clock.now() >= group.deadline) unavailable();
    };
    try {
      guard();
      const result = await Promise.race([retired, binding.target.reread(group.generation, guard)]);
      guard();
      if (result !== 'published') return unavailable();
      display = draftGrant = group;
      publishOperatorGrant(group);
      published(group.generation);
      changed();
      return group.generation;
    } catch (error) {
      if (flight === group) {
        const restart = retryView && valid() && error instanceof Error && error.message === 'VIEW_CHANGED';
        display = null;
        if (!restart) draftGrant = null;
        changed();
        if (restart) {
          flight = null; return start(false,false);
        }
      }
      throw error;
    } finally {
      if (flight === group) {
        if (valid() && clock.now() >= group.deadline) wake();
        else { flight = null; arm(); }
      }
    }
  }
  function invalidate() { flight?.retire(); display = flight = operatorGrant = null; arm(); changed(); }
  function captureEvidence(): Guard {
    const id = display?.generation;
    if (!id || !visible(id)) return unavailable();
    return () => { if (!visible(id)) unavailable(); };
  }
  const traversal = { start, visible, retainsDraft, dispose, invalidate, captureEvidence, operatorProof };
  readers.set(binding, traversal);
  return traversal;
}

export type AssetPhase = 'idle' | 'sending' | 'uncertain' | 'refused' | 'saved_refreshing' | 'saved_refresh_failed' | 'check_history' | 'ready';
type Send = (command: AssetCommand, guard: Guard, dispatched: () => void) => Promise<AssetOutcome>;
type Refresh = (binding: ScreenBinding) => Promise<string>;
type Receipt = { outcome: Exclude<AssetOutcome, { settled: true }>; asset: string; register: boolean; operatorProof: (() => boolean) | null };
export function createAssetSession(mode: Mode, newId: () => string) {
  const listeners = new Set<() => void>();
  let rev = 0, disposed = false, serial = 0, reading = 0;
  let command: AssetCommand | null = null, saved: Receipt | null = null;
  let phase: AssetPhase = 'idle', privateAttempt = false, refusal: BusinessCode | null = null;
  const refusalText: Record<BusinessCode,string> = {
    UNAVAILABLE: 'This action is unavailable. Check the current register.',
    INVALID: 'Check the entries and submit again.',
    STALE: 'The equipment record has changed. Refresh it before recording another action.',
    STATE: 'The current equipment record does not allow this action. Check its history.',
    LABEL_TAKEN: 'Another item uses this label. Choose a different equipment label.',
    DAY_CHANGED: 'The club day has changed. Refresh the record and check the dates.',
    KEY_REUSED: 'Check the current register and its history before recording another action.',
  };
  let presented: { binding: ScreenBinding; generation: string | null } | null = null;
  const change = (p: AssetPhase) => { phase = p; rev++; for (const fn of listeners) fn(); };
  function withdrawPrivateOutcome() {
    if (!saved || !privateAttempt) return;
    saved = presented = null; refusal = null;
    change('check_history');
  }
  const matches = (asset: string, register: boolean, b: ScreenBinding) => {
    const id = assetTargetSubject(b.target); if (id !== asset && !(register && id === null)) unavailable();
  };
  async function reconcile(subject: ScreenBinding, refresh: Refresh, registerView?: ScreenBinding) {
    if (!saved || disposed) return null;
    const receipt = saved;
    matches(receipt.asset, receipt.register, subject);
    // The subject binding authorizes the exact check. An ordinary positive acknowledgement
    // belongs to the register the member is looking at, including any read-only retry.
    const b = registerView && receipt.outcome.ok && !privateAttempt ? registerView : subject;
    if (b !== subject) {
      subject.guard();
      if (assetTargetSubject(b.target) !== null) return unavailable();
      receipt.register = true;
    }
    const n = ++reading;
    if (!current(b.guard)) return null;
    if (privateAttempt && receipt.operatorProof !== readers.get(b)?.operatorProof()) receipt.operatorProof = null;
    presented = null; change('saved_refreshing');
    try {
      const generation = await refresh(b);
      if (reading !== n || disposed) return null;
      if (!assetEvidenceCurrent(b, generation)) throw new Error('UNAVAILABLE');
      // A published denial may already have withdrawn this exact result.
      if (saved !== receipt) return phase === 'check_history' ? { v: 1, settled: true } as const : null;
      if (privateAttempt && operatorEvidence.get(b) !== generation) {
        withdrawPrivateOutcome(); return { v: 1, settled: true } as const;
      }
      if (privateAttempt) receipt.operatorProof = readers.get(b)?.operatorProof() ?? null;
      presented = { binding: b, generation };
      if (!receipt.outcome.ok) { refusal = receipt.outcome.code; change('refused'); }
      else change('ready');
      return receipt.outcome;
    } catch {
      if (saved === receipt && reading === n && !disposed) change(receipt.outcome.ok ? 'saved_refresh_failed' : 'refused');
      return null;
    }
  }
  async function send(b: ScreenBinding, deliver: Send, refresh: Refresh, operator: () => boolean, retry: boolean, registerView?: ScreenBinding) {
    const attempt = command!;
    const n = ++serial; let handed = false;
    const guard = () => { b.guard(); if (disposed || n !== serial || command !== attempt) unavailable(); };
    change('sending');
    let outcome: AssetOutcome;
    try {
      const raw = await deliver(attempt, guard, () => { guard(); handed = true; });
      if (disposed || n !== serial) return null;
      outcome = parseOutcome(raw, attempt, true);
    } catch {
      if (disposed || n !== serial) return null;
      if (handed || retry) change('uncertain');
      else { command = null; privateAttempt = false; change('idle'); }
      return null;
    }
    command = null;
    const onScreen = current(b.guard);
    if ('settled' in outcome || (!outcome.ok && outcome.code === 'KEY_REUSED')) {
      change('check_history');
      if (!onScreen) return null;
      return privateAttempt && !operator() ? { v: 1, settled: true } as const : outcome;
    }
    if (outcome.ok || privateAttempt) {
      const proof = operatorEvidence.get(b);
      saved = { outcome, asset: attempt.assetId, register: attempt.op === 'register',
        operatorProof: privateAttempt && onScreen && proof && assetEvidenceCurrent(b,proof) ? readers.get(b)?.operatorProof() ?? null : null };
    }
    // A replacement source cannot adjudicate the originating actor's receipt.
    if (privateAttempt && !onScreen) { change('saved_refresh_failed'); return null; }
    if (privateAttempt && !operator()) { withdrawPrivateOutcome(); return { v: 1, settled: true } as const; }
    if (!outcome.ok) {
      if (privateAttempt && !saved?.operatorProof) return reconcile(b,refresh);
      if (privateAttempt) presented = { binding: b, generation: operatorEvidence.get(b) ?? null };
      refusal = outcome.code; change('refused'); return onScreen ? outcome : null;
    }
    if (!onScreen) { change('saved_refresh_failed'); return null; }
    return reconcile(b, refresh, registerView);
  }
  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }, snapshot: () => rev,
    state(operator: boolean) {
      const validReceipt = presented?.generation && assetEvidenceCurrent(presented.binding, presented.generation);
      const exposed = phase === 'ready' && !validReceipt ? 'saved_refresh_failed' : phase;
      const needsPrivateProof = saved && privateAttempt && (!operator || !saved.operatorProof?.());
      const knownRefusal = saved && !saved.outcome.ok ? saved.outcome.code : null;
      const visiblePhase = needsPrivateProof ? 'check_history' : knownRefusal ? 'refused' : exposed;
      const refusalCode = knownRefusal ?? refusal;
      const problem = visiblePhase === 'uncertain' ? 'Check to finish the original action. Its outcome is still unknown.' :
        visiblePhase === 'check_history' ? 'Check the current register and its history before recording another action.' :
        visiblePhase === 'saved_refresh_failed' ? 'The action was saved. Refresh the register to see its current state.' :
        visiblePhase === 'refused' && refusalCode ? refusalText[refusalCode] : null;
      const pending = command ? { assetId: command.assetId, op: command.op } :
        saved && (visiblePhase === 'saved_refreshing' || visiblePhase === 'saved_refresh_failed') ? { assetId: saved.asset, op: saved.outcome.op } : null;
      const savedOnRegister = !!saved?.register && saved.outcome.ok && saved.outcome.op !== 'register';
      return { phase: visiblePhase as AssetPhase, pending, problem, savedOnRegister };
    },
    async apply(draft: AssetDraft, b: ScreenBinding, deliver: Send, refresh: Refresh, operator: () => boolean) {
      b.guard(); if (disposed || command || phase === 'saved_refreshing' || (saved && phase === 'saved_refresh_failed')) return null;
      if (assetTargetSubject(b.target) !== (draft.op === 'register' ? null : draft.assetId)) return unavailable();
      const candidate = parseCommand({ ...draft, requestId: newId() }, mode);
      command = Object.freeze({ ...candidate, input: Object.freeze({ ...candidate.input }) }) as AssetCommand;
      saved = presented = null; privateAttempt = command.op === 'set_work_cost';
      return send(b, deliver, refresh, operator, false);
    },
    async check(b: ScreenBinding, deliver: Send, refresh: Refresh, operator: () => boolean, registerView?: ScreenBinding) {
      b.guard(); if (disposed) return null;
      if (saved) {
        if (privateAttempt && !operator()) { withdrawPrivateOutcome(); return null; }
        return reconcile(b, refresh, registerView);
      }
      if (!command || phase !== 'uncertain') return null;
      matches(command.assetId, command.op === 'register', b);
      return send(b, deliver, refresh, operator, true, registerView);
    },
    async refresh(b: ScreenBinding, read: Refresh, operator: () => boolean) {
      const id = assetTargetSubject(b.target);
      if (saved && (saved.asset === id || (saved.register && id === null))) {
        if (privateAttempt && !operator()) withdrawPrivateOutcome();
        else { const result = await reconcile(b,read); if (!result) unavailable(); return; }
      }
      await read(b);
    },
    withdrawPrivateOutcome,
    published(binding: ScreenBinding, generation: string) {
      if (saved && privateAttempt && assetTargetSubject(binding.target) === saved.asset && operatorEvidence.get(binding) !== generation)
        withdrawPrivateOutcome();
      else if (presented?.binding === binding && (phase === 'ready' || phase === 'refused'))
        presented = { binding, generation };
    },
    release(binding: ScreenBinding) {
      if (presented?.binding === binding) {
        // The focused screen already received and published this acknowledgement.
        presented = null; saved = null; change('idle');
      } else if (saved && privateAttempt && saved.operatorProof && assetTargetSubject(binding.target) === saved.asset) {
        saved.operatorProof = null; change(phase);
      }
    },
    forgetTarget(id: string) {
      if (command && ((command.op === 'appoint' && command.input.memberId === id) || (command.op === 'offer' && command.input.recipientId === id))) {
        serial++; command = null; change('check_history');
      }
    },
    dispose() { disposed = true; serial++; reading++; command = saved = presented = null; change('idle'); listeners.clear(); },
  };
}
