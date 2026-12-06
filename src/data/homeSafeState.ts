import {
  canonicalHomeSafeIntent, HOME_SAFE_EXPIRED, HOME_SAFE_INVALID_REQUEST, HomeSafeError, normaliseHomeSafeIntent,
  type HomeSafeErrorKind, type HomeSafeIntent, type HomeSafeReceipt, type HomeSafeRoom,
} from '../domain/homeSafe';
import { NotAllowedError } from './clubContext';
import {
  homeSafeReceiptForConfirmation, homeSafeReceiptForIntent, HomeSafeRpcRefusal, homeSafeUnconfirmed, type HomeSafeApi, type HomeSafeGuard,
} from './chat/homeSafeApi';
import { createHomeSafeAuthority, type HomeSafeMode } from './homeSafeLive';
import { HomeSafeJournalCorrupt, type HomeSafeJournal } from './homeSafeJournal';

type ReadonlyIntent = Readonly<Omit<HomeSafeIntent, 'recipientIds'> & { recipientIds: readonly string[] }>;
type Issue = Readonly<{ kind: HomeSafeErrorKind; message: string }>;
export type HomeSafeSnapshot = Readonly<{
  sessionKey: number;
  phase: 'draft' | 'sending' | 'unconfirmed' | 'confirmed' | 'refused' | 'recovering' | 'recovery_error';
  intent: ReadonlyIntent | null;
  receipt: HomeSafeReceipt | null;
  error: Issue | null;
  checking: boolean;
  canDiscard: boolean;
}>;
export type HomeSafeProjection = Readonly<{ receipt: HomeSafeReceipt; current: HomeSafeGuard }>;

type Ports = HomeSafeApi & { requestId(): string; now(): string; capture(): HomeSafeGuard; journal?: HomeSafeJournal };
type Attempt = {
  intent: HomeSafeIntent;
  current: HomeSafeGuard;
  sending: Promise<void> | null;
  checking: Promise<void> | null;
  discarding: boolean;
};

const draft = (sessionKey: number): HomeSafeSnapshot => ({
  sessionKey, phase: 'draft', intent: null, receipt: null, error: null, checking: false, canDiscard: false,
});

function refusal(error: unknown): Issue | null {
  if (error instanceof NotAllowedError) return { kind: 'changed', message: error.message };
  if (error instanceof HomeSafeError && (
    error instanceof HomeSafeRpcRefusal || error.kind === 'invalid' || error.kind === 'changed' || error.kind === 'conflict'
  )) {
    return { kind: error.kind, message: error.message };
  }
  return null;
}

function unconfirmed(error?: unknown): Issue {
  const visible = error instanceof HomeSafeError && error.kind === 'account_changed' && !(error instanceof HomeSafeRpcRefusal)
    ? error : homeSafeUnconfirmed();
  return { kind: visible.kind, message: visible.message };
}

function makeAttempt(intent: HomeSafeIntent, current: HomeSafeGuard): Attempt {
  Object.freeze(intent.recipientIds);
  if (intent.roomKinds) Object.freeze(intent.roomKinds);
  Object.freeze(intent);
  return { intent, current, sending: null, checking: null, discarding: false };
}

export function createHomeSafeController(ports: Ports) {
  const authority = createHomeSafeAuthority();
  const listeners = new Set<() => void>();
  const projections = new WeakSet<HomeSafeProjection>();
  let snapshot = draft(0);
  let attempt: Attempt | null = null;
  let confirmedIntent: HomeSafeIntent | null = null;
  let recovery: Promise<void> | null = null;
  const journal = () => authority.scope().mode === 'live' ? ports.journal : undefined;

  function publish(next: HomeSafeSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }
  function reset() {
    attempt = null;
    confirmedIntent = null;
    recovery = null;
    const next = draft(snapshot.sessionKey + 1);
    publish(journal() && authority.scope().current() ? { ...next, phase: 'recovering' } : next);
  }
  function capture(): HomeSafeGuard {
    const local = authority.scope().current;
    if (!local()) return local;
    const port = ports.capture();
    return () => local() && port();
  }
  function active(candidate: Attempt) {
    if (candidate !== attempt) return false;
    if (candidate.current()) return true;
    reset();
    return false;
  }
  function confirm(receipt: HomeSafeReceipt, intent: HomeSafeIntent) {
    void journal()?.clear(intent.requestId).catch(() => {});
    confirmedIntent = intent;
    attempt = null;
    publish({ ...draft(snapshot.sessionKey), phase: 'confirmed', receipt });
  }
  function storageError(error: unknown) {
    attempt = null;
    const empty = draft(snapshot.sessionKey);
    const corrupt = error instanceof HomeSafeJournalCorrupt;
    publish({ ...empty, phase: 'recovery_error', canDiscard: corrupt,
      error: corrupt ? { kind: 'invalid', message: error.message } : null });
  }
  function restore(intent: HomeSafeIntent, current: HomeSafeGuard) {
    attempt = makeAttempt(intent, current);
    publish({ ...draft(snapshot.sessionKey), phase: 'unconfirmed', intent, error: unconfirmed() });
  }
  async function prepareJournal(candidate: Attempt, firstSend: boolean): Promise<boolean> {
    const store = journal();
    if (!store) return true;
    try {
      const result = firstSend ? await store.reserve(candidate.intent) : { created: false, intent: await store.load() };
      if (!active(candidate)) return false;
      if (!result.intent) {
        attempt = null;
        publish({ ...draft(snapshot.sessionKey), phase: 'refused', error: {
          kind: 'changed', message: 'This request is no longer saved on this phone. Check your chats before starting again.',
        } });
        return false;
      }
      if ((firstSend && !result.created) || result.intent.requestId !== candidate.intent.requestId ||
          canonicalHomeSafeIntent(result.intent) !== canonicalHomeSafeIntent(candidate.intent)) {
        restore(result.intent, candidate.current);
        return false;
      }
      return true;
    } catch (error) {
      if (active(candidate)) storageError(error);
      return false;
    }
  }
  function recover(): Promise<void> {
    const store = journal();
    if (!store || (snapshot.phase !== 'recovering' && snapshot.phase !== 'recovery_error')) return Promise.resolve();
    if (recovery) return recovery;
    const current = capture();
    const task = Promise.resolve().then(async () => {
      try {
        if (!current()) return;
        const prior = await store.load();
        if (!current()) return;
        if (prior) restore(prior, current);
        else publish(draft(snapshot.sessionKey));
      } catch (error) {
        if (current()) storageError(error);
      } finally {
        if (recovery === task) recovery = null;
      }
    });
    recovery = task;
    publish({ ...snapshot, phase: 'recovering' });
    return task;
  }

  function submit(candidate: Attempt, firstSend: boolean): Promise<void> {
    if (candidate.sending) return candidate.sending;
    // Register before notifying subscribers so a repeated tap can only join this operation.
    const task = Promise.resolve().then(async () => {
      try {
        if (!active(candidate)) return;
        if (journal() && (!await prepareJournal(candidate, firstSend) || !active(candidate))) return;
        const reply = await ports.sendHomeSafe(candidate.intent, candidate.current);
        if (active(candidate)) confirm(homeSafeReceiptForIntent(reply, candidate.intent), candidate.intent);
      } catch (error) {
        if (!active(candidate)) return;
        // A later refusal cannot resolve an earlier send whose result was lost.
        const explanation = firstSend ? refusal(error) : null;
        if (explanation) {
          void journal()?.clear(candidate.intent.requestId).catch(() => {});
          attempt = null;
          publish({ ...draft(snapshot.sessionKey), phase: 'refused', error: explanation });
        } else if (!firstSend && error instanceof HomeSafeRpcRefusal && error.message === HOME_SAFE_EXPIRED) {
          // The server serializes this key and checks for a committed receipt before refusing an expired retry.
          publish({ ...snapshot, phase: 'unconfirmed', canDiscard: true, error: { kind: error.kind, message: error.message } });
        } else {
          publish({ ...snapshot, phase: 'unconfirmed', error: unconfirmed(error) });
        }
      } finally {
        candidate.sending = null;
      }
    });
    candidate.sending = task;
    publish({ ...snapshot, phase: 'sending', intent: candidate.intent, receipt: null, error: null, canDiscard: false });
    return task;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    capture, recover,
    ownsProjection: (projection: HomeSafeProjection) => projections.has(projection) && projection.current(),
    async readConfirmed(saved: HomeSafeReceipt, viewCurrent: HomeSafeGuard): Promise<HomeSafeProjection | null> {
      const ownerCurrent = capture();
      const current = () => snapshot.receipt === saved && ownerCurrent() && viewCurrent();
      if (!current()) return null;
      try {
        const reply = await ports.checkHomeSafe(saved.requestId, current);
        if (!current() || !reply || !confirmedIntent) return null;
        const matched = homeSafeReceiptForIntent(reply, confirmedIntent);
        const projection = { receipt: homeSafeReceiptForConfirmation(matched, saved), current };
        projections.add(projection);
        return projection;
      } catch {
        // The historical result remains confirmed. A failed read supplies no current references.
        return null;
      }
    },
    update(ownerId: string | null, hasAccess: boolean, mode: HomeSafeMode): void {
      if (authority.update(ownerId, hasAccess, mode)) reset();
    },
    session(ownerId: string | null): void {
      if (authority.session(ownerId)) reset();
    },
    invalidate(): void {
      authority.invalidate();
      reset();
    },
    begin(recipientIds: readonly string[], roomKinds: readonly HomeSafeRoom[] = []): Promise<void> {
      if (snapshot.phase === 'recovering' || snapshot.phase === 'recovery_error') return Promise.resolve();
      if (attempt) return active(attempt) ? attempt.sending ?? Promise.resolve() : Promise.resolve();
      const current = capture();
      if (!current()) return Promise.resolve();
      let intent: HomeSafeIntent;
      try {
        intent = normaliseHomeSafeIntent({ requestId: ports.requestId(), recipientIds: [...recipientIds], roomKinds: [...roomKinds], declaredAt: ports.now() });
      } catch (error) {
        const issue = refusal(error) ?? { kind: 'invalid', message: HOME_SAFE_INVALID_REQUEST };
        if (current()) publish({ ...draft(snapshot.sessionKey), phase: 'refused', error: issue });
        return Promise.resolve();
      }
      if (!current()) return Promise.resolve();
      attempt = makeAttempt(intent, current);
      return submit(attempt, true);
    },
    check(): Promise<void> {
      const candidate = attempt;
      if (!candidate || candidate.discarding || !active(candidate)) return Promise.resolve();
      if (candidate.checking) return candidate.checking;
      const task = Promise.resolve().then(async () => {
        try {
          if (!active(candidate)) return;
          if (journal() && (!await prepareJournal(candidate, false) || !active(candidate))) return;
          const reply = await ports.checkHomeSafe(candidate.intent.requestId, candidate.current);
          if (!active(candidate)) return;
          if (reply === null) {
            publish({ ...snapshot, phase: 'unconfirmed', error: unconfirmed(), checking: false, canDiscard: false });
          } else {
            confirm(homeSafeReceiptForIntent(reply, candidate.intent), candidate.intent);
          }
        } catch (error) {
          if (active(candidate)) publish({ ...snapshot, phase: 'unconfirmed', error: unconfirmed(error), checking: false });
        } finally {
          candidate.checking = null;
        }
      });
      candidate.checking = task;
      publish({ ...snapshot, checking: true });
      return task;
    },
    retry(): Promise<void> {
      return attempt && !attempt.checking && !attempt.discarding && active(attempt) ? submit(attempt, false) : Promise.resolve();
    },
    async discard(): Promise<void> {
      if (snapshot.phase === 'recovery_error' && snapshot.canDiscard) {
        const current = capture();
        if (!current()) return;
        publish({ ...snapshot, phase: 'recovering', canDiscard: false });
        try {
          await journal()?.removeUnreadable();
          if (current()) await recover();
        } catch (error) {
          if (current()) storageError(error);
        }
        return;
      }
      const candidate = attempt;
      if (!candidate || !active(candidate) || !snapshot.canDiscard || candidate.checking || candidate.sending) return;
      candidate.discarding = true;
      publish({ ...snapshot, canDiscard: false, checking: true });
      try {
        await journal()?.clear(candidate.intent.requestId);
        if (active(candidate)) {
          attempt = null;
          publish(draft(snapshot.sessionKey + 1));
        }
      } catch (error) {
        if (active(candidate)) storageError(error);
      }
    },
  };
}
