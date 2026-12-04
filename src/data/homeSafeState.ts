import {
  HOME_SAFE_INVALID_REQUEST, HomeSafeError, normaliseHomeSafeIntent,
  type HomeSafeErrorKind, type HomeSafeIntent, type HomeSafeReceipt,
} from '../domain/homeSafe';
import { NotAllowedError } from './clubContext';
import {
  homeSafeReceiptForConfirmation, homeSafeReceiptForIntent, HomeSafeRpcRefusal, homeSafeUnconfirmed, type HomeSafeApi, type HomeSafeGuard,
} from './chat/homeSafeApi';
import { createHomeSafeAuthority, type HomeSafeMode } from './homeSafeLive';

type ReadonlyIntent = Readonly<Omit<HomeSafeIntent, 'recipientIds'> & { recipientIds: readonly string[] }>;
type Issue = Readonly<{ kind: HomeSafeErrorKind; message: string }>;
export type HomeSafeSnapshot = Readonly<{
  sessionKey: number;
  phase: 'draft' | 'sending' | 'unconfirmed' | 'confirmed' | 'refused';
  intent: ReadonlyIntent | null;
  receipt: HomeSafeReceipt | null;
  error: Issue | null;
  checking: boolean;
}>;
export type HomeSafeProjection = Readonly<{ receipt: HomeSafeReceipt; current: HomeSafeGuard }>;

type Ports = HomeSafeApi & { requestId(): string; now(): string; capture(): HomeSafeGuard };
type Attempt = {
  intent: HomeSafeIntent;
  current: HomeSafeGuard;
  sending: Promise<void> | null;
  checking: Promise<void> | null;
};

const draft = (sessionKey: number): HomeSafeSnapshot => ({
  sessionKey, phase: 'draft', intent: null, receipt: null, error: null, checking: false,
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

/** The current provider lifetime owns this in-memory request, independently of any route. */
export function createHomeSafeController(ports: Ports) {
  const authority = createHomeSafeAuthority();
  const listeners = new Set<() => void>();
  const projections = new WeakSet<HomeSafeProjection>();
  let snapshot = draft(0);
  let attempt: Attempt | null = null;

  function publish(next: HomeSafeSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }
  function reset() {
    attempt = null;
    publish(draft(snapshot.sessionKey + 1));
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
  function confirm(receipt: HomeSafeReceipt) {
    attempt = null;
    publish({ ...draft(snapshot.sessionKey), phase: 'confirmed', receipt });
  }

  function submit(candidate: Attempt, firstSend: boolean): Promise<void> {
    if (candidate.sending) return candidate.sending;
    // Register before notifying subscribers so a repeated tap can only join this operation.
    const task = Promise.resolve().then(async () => {
      try {
        if (!active(candidate)) return;
        const reply = await ports.sendHomeSafe(candidate.intent, candidate.current);
        if (active(candidate)) confirm(homeSafeReceiptForIntent(reply, candidate.intent));
      } catch (error) {
        if (!active(candidate)) return;
        // A later refusal cannot resolve an earlier send whose result was lost.
        const explanation = firstSend ? refusal(error) : null;
        if (explanation) {
          attempt = null;
          publish({ ...draft(snapshot.sessionKey), phase: 'refused', error: explanation });
        } else {
          publish({ ...snapshot, phase: 'unconfirmed', error: unconfirmed(error) });
        }
      } finally {
        candidate.sending = null;
      }
    });
    candidate.sending = task;
    publish({ ...snapshot, phase: 'sending', intent: candidate.intent, receipt: null, error: null });
    return task;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    capture,
    ownsProjection: (projection: HomeSafeProjection) => projections.has(projection) && projection.current(),
    async readConfirmed(saved: HomeSafeReceipt, viewCurrent: HomeSafeGuard): Promise<HomeSafeProjection | null> {
      const ownerCurrent = capture();
      const current = () => snapshot.receipt === saved && ownerCurrent() && viewCurrent();
      if (!current()) return null;
      try {
        const reply = await ports.checkHomeSafe(saved.requestId, current);
        if (!current() || !reply) return null;
        const projection = { receipt: homeSafeReceiptForConfirmation(reply, saved), current };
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
    begin(recipientIds: readonly string[]): Promise<void> {
      if (attempt) return active(attempt) ? attempt.sending ?? Promise.resolve() : Promise.resolve();
      const current = capture();
      if (!current()) return Promise.resolve();
      let intent: HomeSafeIntent;
      try {
        intent = normaliseHomeSafeIntent({ requestId: ports.requestId(), recipientIds: [...recipientIds], declaredAt: ports.now() });
      } catch (error) {
        const issue = refusal(error) ?? { kind: 'invalid', message: HOME_SAFE_INVALID_REQUEST };
        if (current()) publish({ ...draft(snapshot.sessionKey), phase: 'refused', error: issue });
        return Promise.resolve();
      }
      if (!current()) return Promise.resolve();
      Object.freeze(intent.recipientIds);
      Object.freeze(intent);
      attempt = { intent, current, sending: null, checking: null };
      return submit(attempt, true);
    },
    check(): Promise<void> {
      const candidate = attempt;
      if (!candidate || !active(candidate)) return Promise.resolve();
      if (candidate.checking) return candidate.checking;
      const task = Promise.resolve().then(async () => {
        try {
          if (!active(candidate)) return;
          const reply = await ports.checkHomeSafe(candidate.intent.requestId, candidate.current);
          if (!active(candidate)) return;
          if (reply === null) {
            publish({ ...snapshot, phase: 'unconfirmed', error: unconfirmed(), checking: false });
          } else {
            confirm(homeSafeReceiptForIntent(reply, candidate.intent));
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
      return attempt && active(attempt) ? submit(attempt, false) : Promise.resolve();
    },
  };
}
