import type { GuestPassReceipt } from '../domain/guestEventPass';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { cleanWebsiteSignup } from '../domain/websiteSignups';
import { PILLION_NEEDS_RIDER } from '../domain/charity';
import { CHARITY_WAIT_UNAVAILABLE, readCharityWaitIntent, type AdmissionContext, type CharityWait,
  type CharityWaitActionResult, type CharityWaitIntent, type CharityWaitMode, type CharityWaitOutcome,
  type CharityWaitPendingView, type CharityWaitRead, type CharityWaitStateV2, type CharityWaitUpgrade } from '../domain/charityPlaceWait';
import { GuestPassRefusal, type createGuestEventPassApi } from './guestEventPassApi';
import { newGuestActionId, newGuestAttempt, newGuestPassCredential, retryGuestPassProblem,
  type createGuestPassVault, type GuestPassCredential, type GuestPassCrypto, type GuestPassProof } from './guestPassCredentials';

type WaitTransport = Pick<ReturnType<typeof createGuestEventPassApi>, 'context' | 'wait' | 'withdrawWait' | 'stateV2'>;
type Focus = () => boolean;
type Proof = GuestPassProof & { expiresAt?: string; reference?: string };
type Waiting = Extract<CharityWait, { state: 'waiting' }>;
type WaitView = (Omit<Waiting, 'id' | 'version'> & { selection: string }) |
  Omit<Exclude<CharityWait, Waiting>, 'id' | 'version'>;
export type GuestWaitView = (Omit<Extract<CharityWaitStateV2, { kind: 'booking' }>, 'wait'> & { wait: WaitView | null }) |
  (Omit<Extract<CharityWaitStateV2, { kind: 'waitingPass' }>, 'wait'> & { wait: WaitView });
export type GuestWaitPreparation = Omit<AdmissionContext, 'contextToken'> & { handle: string };
type Result = CharityWaitActionResult<GuestWaitView>;
type Preparation = { handle: string; request: string; proof: Proof; context: AdmissionContext; focus: Focus };
type Selection = { handle: string; proof: Proof; request: string; version: 1; focus: Focus };
type Command = { kind: 'join'; request: string; intent: CharityWaitIntent<'guest'>; remember: boolean } |
  { kind: 'withdraw'; request: string; version: 1; operation: string };
type Journal = { handle: string; kind: Command['kind']; proof: Proof; busy: boolean } & (
  { phase: 'sending' | 'unknown'; command: Command } |
  { phase: 'check-current'; outcome: CharityWaitOutcome; storageWarning?: string }
);
type OrdinaryAttempt = { input: WebsiteSignupInput; remember: boolean };
type RideScope = { preparation?: Preparation; selection?: Selection; entry?: Journal; unavailable?: boolean;
  ordinaryAttempt?: OrdinaryAttempt; verifiedBooking?: Proof; bookingInFlight?: boolean; readGeneration: number; prepareGeneration: number };

const refused = (message = CHARITY_WAIT_UNAVAILABLE): Result => ({ status: 'refused', message });
const expired = (proof: { expiresAt?: string }) => !!proof.expiresAt && Date.parse(proof.expiresAt) <= Date.now();
const passUnavailable = 'This event pass is unavailable.';
const isUnavailable = (error: unknown) => error instanceof GuestPassRefusal &&
  (error.message === passUnavailable || error.message === CHARITY_WAIT_UNAVAILABLE);

export function createGuestPassController(vault: ReturnType<typeof createGuestPassVault>, crypto: GuestPassCrypto,
  api: { book(c: GuestPassCredential, input: WebsiteSignupInput): Promise<GuestPassReceipt> } & Partial<WaitTransport>,
  waitLifetime: () => unknown = () => null) {
  const pending = new Map<string, GuestPassCredential>();
  const rides = new Map<string, RideScope>();
  let lifetime = waitLifetime();
  function retireWaitLifetime() {
    rides.clear();
    pending.clear();
    vault.resetSession();
    lifetime = waitLifetime();
  }
  function sync() { if (!Object.is(lifetime, waitLifetime())) retireWaitLifetime(); }
  function scope(ride: string): RideScope {
    sync();
    let slot = rides.get(ride);
    if (!slot) { slot = { readGeneration: 0, prepareGeneration: 0 }; rides.set(ride, slot); }
    if ((slot.entry && expired(slot.entry.proof)) || (slot.selection && expired(slot.selection.proof)) ||
        (slot.preparation && expired(slot.preparation.proof))) unavailable(slot);
    return slot;
  }
  function current(ride: string, slot: RideScope) { sync(); return rides.get(ride) === slot; }
  function unavailable(slot: RideScope) {
    slot.unavailable = true;
    delete slot.entry; delete slot.selection; delete slot.preparation; delete slot.verifiedBooking; delete slot.ordinaryAttempt;
    slot.prepareGeneration++; slot.readGeneration++;
  }
  async function credential(ride: string): Promise<GuestPassCredential | null> {
    const slot = scope(ride);
    const c = pending.get(ride) ?? await vault.load(ride);
    if (!current(ride, slot) || !c) return null;
    if (expired(c)) { pending.delete(ride); unavailable(slot); return null; }
    if (!c.reference) pending.set(ride, c);
    return c;
  }
  async function localProof(ride: string, slot: RideScope): Promise<Proof | null> {
    if (slot.unavailable) return null;
    const booking = await credential(ride);
    if (!current(ride, slot)) return null;
    const c = booking ?? await vault.loadWait(ride);
    if (current(ride, slot) && !c && (vault.waitExpired(ride) || vault.bookingExpired(ride))) slot.unavailable = true;
    if (!current(ride, slot) || slot.unavailable || !c || expired(c)) return null;
    const verified = slot.verifiedBooking;
    // The caller checks this receipt's expiry after validating its own focus and generation.
    if (!c.reference && verified?.token === c.token) return verified;
    return { rideId: c.rideId, token: c.token, expiresAt: c.expiresAt, reference: c.reference };
  }

  async function beginWait(ride: string, mode: CharityWaitMode, focus: Focus): Promise<CharityWaitRead<GuestWaitPreparation>> {
    const slot = scope(ride);
    if (!focus()) return { status: 'superseded' };
    const generation = ++slot.prepareGeneration;
    delete slot.preparation;
    const active = () => current(ride, slot) && generation === slot.prepareGeneration && focus();
    if (!api.context || slot.unavailable || slot.bookingInFlight || slot.entry) return { status: 'unavailable' };
    let existing: Proof | null = null;
    try {
      existing = await localProof(ride, slot);
      if (!active()) return { status: 'superseded' };
      if (existing && expired(existing)) { unavailable(slot); return { status: 'unavailable' }; }
      if (slot.unavailable || (mode === 'helper' ? !existing : existing)) return { status: 'unavailable' };
      const attempt = mode === 'new' ? await newGuestAttempt(ride, crypto) :
        { ...existing!, requestId: await newGuestActionId(crypto) };
      const proof = { rideId: ride, token: attempt.token, expiresAt: existing?.expiresAt, reference: existing?.reference };
      const handle = await newGuestActionId(crypto);
      if (!active()) return { status: 'superseded' };
      const { context } = await api.context(proof, mode);
      if (!active()) return { status: 'superseded' };
      if (!context || expired(proof)) return { status: 'unavailable' };
      slot.preparation = { handle, proof, request: attempt.requestId, context, focus };
      return { status: 'ready', view: { handle, mode, occurrence: { ...context.occurrence }, helperJob: context.helperJob } };
    } catch (error) {
      if (!active()) return { status: 'superseded' };
      if (existing?.reference && error instanceof GuestPassRefusal && error.message === passUnavailable) unavailable(slot);
      return { status: isUnavailable(error) ? 'unavailable' : 'failed' };
    }
  }

  async function readCurrent(ride: string, slot: RideScope, focus: Focus, bound?: Proof): Promise<CharityWaitRead<GuestWaitView>> {
    if (!focus() || !current(ride, slot)) return { status: 'superseded' };
    const generation = ++slot.readGeneration;
    delete slot.selection;
    const active = () => current(ride, slot) && focus() && generation === slot.readGeneration;
    let proof = bound;
    try {
      proof ??= await localProof(ride, slot) ?? undefined;
      if (!active()) return { status: 'superseded' };
      if (!proof || slot.unavailable || !api.stateV2) return { status: 'unavailable' };
      const state = expired(proof) ? null : await api.stateV2(proof);
      if (!active()) return { status: 'superseded' };
      if (!state || expired(proof)) {
        // An ordinary booking may still be in transit. Its exact retry remains valid until the pass is proven.
        if (proof.reference || expired(proof)) unavailable(slot);
        return { status: 'unavailable' };
      }
      if (!proof.reference && state.kind !== 'booking') return { status: 'failed' };
      const receipt = state.kind === 'booking' ? state.pass : state.receipt;
      if (proof.reference && receipt.reference !== proof.reference) return { status: 'failed' };
      if (expired(receipt)) { unavailable(slot); return { status: 'unavailable' }; }
      const verified = { ...proof, reference: receipt.reference, expiresAt: receipt.expiresAt };
      let wait: WaitView | null = null;
      if (state.wait) {
        const { mode, joinedAt, state: status, places, job, reason } = state.wait;
        if (status === 'waiting') {
          const handle = await newGuestActionId(crypto);
          if (!active()) return { status: 'superseded' };
          if (expired(receipt) || expired(proof)) { unavailable(slot); return { status: 'unavailable' }; }
          slot.selection = { handle, request: state.wait.id, version: 1, proof: verified, focus };
          wait = { selection: handle, mode, joinedAt, state: status, places, job, reason };
        } else wait = { mode, joinedAt, state: status, places, job, reason };
      }
      if (state.kind === 'booking') {
        slot.verifiedBooking = verified;
        delete slot.ordinaryAttempt;
      }
      return { status: 'ready', view: state.kind === 'booking' ? { kind: 'booking', pass: state.pass, wait } :
        { kind: 'waitingPass', receipt: state.receipt, eventStatus: state.eventStatus, wait: wait! } };
    } catch (error) {
      if (!active()) return { status: 'superseded' };
      if (isUnavailable(error)) {
        if (proof?.reference) unavailable(slot);
        return { status: 'unavailable' };
      }
      return { status: 'failed' };
    }
  }

  async function run(ride: string, slot: RideScope, entry: Journal, focus: Focus): Promise<Result> {
    if (!focus() || entry.busy) return { status: 'superseded' };
    const owns = () => current(ride, slot) && slot.entry?.handle === entry.handle;
    entry.busy = true;
    try {
      if (expired(entry.proof)) { unavailable(slot); return refused(passUnavailable); }
      if (entry.phase !== 'check-current') {
        entry.phase = 'sending';
        const { command, proof } = entry;
        let outcome: CharityWaitOutcome, receipt: GuestPassReceipt | undefined;
        try {
          if (command.kind === 'join') {
            receipt = await api.wait!(proof, command.request, command.intent);
            if (proof.reference && receipt.reference !== proof.reference) throw new Error('Couldn’t confirm this event pass.');
            outcome = 'joined';
          } else {
            outcome = (await api.withdrawWait!(proof, command.request, command.version, command.operation)).outcome;
          }
        } catch (error) {
          if (!owns()) return { status: 'superseded' };
          if (error instanceof GuestPassRefusal) {
            if (error.message === passUnavailable) unavailable(slot);
            else delete slot.entry;
            return focus() ? refused(error.message) : { status: 'superseded' };
          }
          entry.phase = 'unknown';
          return focus() ? { status: 'unknown' } : { status: 'superseded' };
        }
        if (!owns()) return { status: 'superseded' };
        const check: Journal = { handle: entry.handle, kind: entry.kind, proof: receipt ? { ...proof, reference: receipt.reference, expiresAt: receipt.expiresAt } : proof,
          phase: 'check-current', outcome, busy: true };
        // Replace the exact command (including any personal details) before either device I/O or the fresh read.
        entry = slot.entry = check;
        if (expired(check.proof)) { unavailable(slot); return focus() ? refused(passUnavailable) : { status: 'superseded' }; }
        if (receipt && command.kind === 'join' && command.intent.mode === 'new') {
          try { await vault.saveWait({ version: 2, token: proof.token, ...receipt }, command.remember, owns); }
          catch { check.storageWarning = 'This device could not finish saving your pass. Keep this session open.'; }
        }
      }
      if (!owns() || !focus()) return { status: 'superseded' };
      const { outcome, storageWarning } = entry;
      const read = await readCurrent(ride, slot, focus, entry.proof);
      if (!current(ride, slot) || !focus() || read.status === 'superseded') return { status: 'superseded' };
      if (read.status === 'unavailable') return refused(passUnavailable);
      if (!owns()) return { status: 'superseded' };
      if (read.status !== 'ready') return { status: 'receiptOnly', outcome, reason: 'failed' };
      delete slot.entry;
      return { status: 'checked', outcome, current: read.view, ...(storageWarning ? { storageWarning } : {}) };
    } finally { entry.busy = false; }
  }

  async function submitWait(ride: string, handle: string, party: WebsiteSignupInput | CharityWaitUpgrade,
    consent: boolean, remember: boolean, focus: Focus): Promise<Result> {
    const slot = scope(ride), form = slot.preparation;
    if (!focus()) return { status: 'superseded' };
    if (!form || form.handle !== handle || slot.entry || !api.wait || !api.stateV2) return refused();
    if (!form.focus()) { delete slot.preparation; return { status: 'superseded' }; }
    const { mode, occurrence, contextToken } = form.context;
    const intent = readCharityWaitIntent({ mode, occurrence, contextToken, party, consent }, 'guest');
    if (!intent) return refused('Check the booking details and agree to the waiting-list request.');
    if (intent.mode === 'new') {
      if (intent.party.pillion && !intent.party.riding) return refused(PILLION_NEEDS_RIDER);
      intent.party = cleanWebsiteSignup(intent.party);
    }
    delete slot.preparation; delete slot.selection;
    slot.readGeneration++;
    const entry: Journal = { handle, kind: 'join', proof: form.proof, phase: 'sending', busy: false,
      command: { kind: 'join', request: form.request, intent, remember } };
    slot.entry = entry;
    return run(ride, slot, entry, focus);
  }

  async function withdrawWait(ride: string, selection: string, focus: Focus): Promise<Result> {
    const slot = scope(ride), row = slot.selection;
    if (!focus()) return { status: 'superseded' };
    if (!row || row.handle !== selection || !row.focus() || slot.entry || !api.withdrawWait || !api.stateV2) return refused();
    const generation = ++slot.readGeneration;
    delete slot.selection;
    let operation: string;
    try { operation = await newGuestActionId(crypto); }
    catch { return refused('Couldn’t create a secure pass. Try again on this device.'); }
    if (!current(ride, slot) || slot.readGeneration !== generation || !focus() || !row.focus()) return { status: 'superseded' };
    const entry: Journal = { handle: selection, kind: 'withdraw', phase: 'sending', proof: row.proof, busy: false,
      command: { kind: 'withdraw', request: row.request, version: row.version, operation } };
    slot.entry = entry;
    return run(ride, slot, entry, focus);
  }

  async function reserve(ride: string, input: WebsiteSignupInput, remember: boolean,
    replay?: { attempt: OrdinaryAttempt; focus: Focus }) {
    const snapshot = { ...input };
    const slot = scope(ride);
    if (slot.bookingInFlight) throw new Error('Your booking is being checked.');
    if (slot.entry || slot.unavailable || slot.preparation) throw new Error('Check your event pass before starting another booking.');
    const guard = () => { if (!current(ride, slot)) throw new Error(passUnavailable); };
    const beforeSend = () => {
      guard();
      if (replay && (!replay.focus() || replay.attempt !== slot.ordinaryAttempt)) throw new Error('Check your current event pass.');
    };
    beforeSend();
    slot.bookingInFlight = true; slot.prepareGeneration++;
    try {
      const waitCredential = await vault.loadWait(ride); beforeSend();
      if (waitCredential || vault.waitExpired(ride)) throw new Error('Check your event pass before starting another booking.');
      const previous = await credential(ride); beforeSend();
      const c = previous ?? await newGuestPassCredential(ride, snapshot, crypto); beforeSend();
      const problem = await retryGuestPassProblem(c, snapshot, crypto.sha256); beforeSend();
      if (problem) throw new Error(problem);
      const attempt = slot.ordinaryAttempt ?? { input: snapshot, remember };
      pending.set(ride, c);
      if (!c.reference && !slot.verifiedBooking) {
        try { await vault.save(c, attempt.remember, () => current(ride, slot)); }
        catch { throw new Error('Your pass could not be saved on this device. No booking was sent. Try again, or turn off Remember this ride.'); }
      }
      beforeSend();
      if (!c.reference && !slot.verifiedBooking) slot.ordinaryAttempt = attempt;
      let receipt: GuestPassReceipt;
      try { receipt = await api.book(c, attempt.input); }
      catch (error) {
        guard();
        if (error instanceof GuestPassRefusal) {
          // Unavailability on a replay can belong to a booking whose acknowledgement was lost.
          if (error.message === passUnavailable && previous) unavailable(slot);
          else {
            delete slot.ordinaryAttempt;
            if (!c.reference && !slot.verifiedBooking) {
              pending.delete(ride);
              await vault.discardProvisional(c);
            }
          }
        }
        throw error;
      }
      guard();
      delete slot.ordinaryAttempt;
      const completed = { ...c, reference: receipt.reference, expiresAt: receipt.expiresAt };
      pending.set(ride, completed);
      let storageWarning = '';
      try { await vault.save(completed, attempt.remember, () => current(ride, slot)); }
      catch { storageWarning = 'Your booking is confirmed, but this device could not finish saving the pass. Keep this session open and check your pass.'; }
      guard();
      return { receipt, storageWarning };
    } finally { slot.bookingInFlight = false; }
  }

  return {
    beginWait, submitWait, withdrawWait, retireWaitLifetime,
    stateV2: (ride: string, focus: Focus) => readCurrent(ride, scope(ride), focus),
    discardWaitPreparation: (ride: string, handle: string) => {
      const slot = scope(ride); if (slot.preparation?.handle === handle) delete slot.preparation;
    },
    pendingActions: (ride: string): readonly CharityWaitPendingView[] => {
      const { entry } = scope(ride);
      return entry ? [{ handle: entry.handle, kind: entry.kind, phase: entry.phase }] : [];
    },
    retryPending: async (ride: string, handle: string, focus: Focus): Promise<Result> => {
      const slot = scope(ride);
      return slot.entry?.handle === handle ? run(ride, slot, slot.entry, focus) : refused();
    },
    known: () => {
      sync();
      const owned = [...rides.keys()].filter(ride => { const slot = scope(ride); return slot.entry || slot.unavailable; });
      return [...new Set([...owned, ...pending.keys(), ...vault.known()])];
    },
    credential,
    proof: async (ride: string): Promise<GuestPassProof | null> => {
      const slot = scope(ride);
      if (slot.entry) return null;
      const proof = await localProof(ride, slot);
      if (!current(ride, slot) || slot.entry || slot.unavailable || !proof?.reference) return null;
      if (expired(proof)) { unavailable(slot); return null; }
      return { rideId: proof.rideId, token: proof.token };
    },
    forget: async (ride: string) => {
      if (scope(ride).bookingInFlight) throw new Error('Wait for the booking request to finish.');
      rides.delete(ride); pending.delete(ride);
      await Promise.all([vault.forget(ride), vault.forgetWait(ride)]);
    },
    ordinaryBookingPending: (ride: string) => !!scope(ride).ordinaryAttempt,
    observeOrdinaryBooking: (proof: GuestPassProof, { rideId, reference, expiresAt }: GuestPassReceipt) => {
      const slot = scope(proof.rideId);
      const credential = pending.get(proof.rideId);
      if (!credential || credential.token !== proof.token ||
        rideId !== proof.rideId || typeof reference !== 'string' || !reference.trim() || !(Date.parse(expiresAt) > Date.now())) return;
      slot.verifiedBooking = { rideId, token: proof.token, reference, expiresAt };
      delete slot.ordinaryAttempt;
    },
    retryOrdinaryBooking: async (ride: string, focus: Focus) => {
      const slot = scope(ride);
      const attempt = slot.ordinaryAttempt;
      if (!attempt || !focus()) throw new Error('Check your current event pass.');
      return reserve(ride, attempt.input, attempt.remember, { attempt, focus });
    },
    reserve: (ride: string, input: WebsiteSignupInput, remember: boolean) => reserve(ride, input, remember),
  };
}
