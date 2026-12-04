import { isRealIsoDate } from '../domain/dates';
import type { VoteSnoozeDay } from '../domain/voteNudge';
import type { KeyValue } from './liveQueue';

export const VOTE_SNOOZE_KEY = 'vote.snooze.v1';
const MAX_VOTE_IDS = 128;
const CLEANUP_ATTEMPTS = 2;
const MAX_ID_LENGTH = 128;
const MAX_JOURNAL_LENGTH = 6 * MAX_ID_LENGTH * (MAX_VOTE_IDS + 1) + 4 * MAX_VOTE_IDS + 128;
const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;

type Journal = VoteSnoozeDay & { version: 1; ownerId: string };
type Owner = { readonly id: string };
type Snapshot = {
  readonly owner: Owner | null;
  readonly ready: boolean;
  readonly snooze: VoteSnoozeDay | null;
};

function readJournal(raw: string | null): Journal | null {
  if (!raw || raw.length > MAX_JOURNAL_LENGTH) return null;
  try {
    const record: unknown = JSON.parse(raw);
    if (typeof record !== 'object' || record === null || Object.keys(record).length !== 4) return null;
    const journal = record as Partial<Journal>;
    if (journal.version !== 1 || !validId(journal.ownerId)
      || typeof journal.day !== 'string' || !isRealIsoDate(journal.day)
      || !Array.isArray(journal.voteIds) || journal.voteIds.length > MAX_VOTE_IDS
      || !journal.voteIds.every(validId)) return null;
    return journal as Journal;
  } catch {
    return null;
  }
}

/** One live journal per device. A store without disk is only used by the mounted demo. */
export function createVoteSnooze(storage?: KeyValue) {
  // undefined means auth has not settled. null is a known signed-out state.
  let currentId: string | null | undefined;
  let snapshot: Snapshot = { owner: null, ready: false, snooze: null };
  let tail = Promise.resolve();
  const listeners = new Set<() => void>();
  // Retain failed removals until the serialized disk check proves those old journals are gone.
  const retiredOwners = new Set<string>();
  const publish = (next: Snapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const queue = (work: () => Promise<void>) => {
    tail = tail.then(work).catch(() => undefined);
    return tail;
  };

  async function readPersisted(disk: KeyValue, shouldDiscard: (journal: Journal | null) => boolean): Promise<Journal | null> {
    for (let attempt = 0; attempt < CLEANUP_ATTEMPTS; attempt++) {
      try {
        const raw = await disk.getItem(VOTE_SNOOZE_KEY);
        const journal = readJournal(raw);
        const discard = raw !== null && ((journal && retiredOwners.has(journal.ownerId)) || shouldDiscard(journal));
        if (discard) {
          if (journal) retiredOwners.add(journal.ownerId);
          await disk.removeItem(VOTE_SNOOZE_KEY);
        }
        // There is one key. A successful read and any required removal settle every pending owner.
        retiredOwners.clear();
        return discard ? null : journal;
      } catch {
        // Retry the owner check and removal together. If disk stays unavailable, fail open.
      }
    }
    return null;
  }

  function setOwner(id: string | null) {
    if (id === currentId) {
      if (id !== null || !storage) return tail;
      const signedOut = snapshot;
      return queue(async () => { await readPersisted(storage, () => snapshot === signedOut); });
    }
    const previous = currentId;
    currentId = id;
    // A new owner object invalidates retained actions even if A later signs in again.
    const owner: Owner | null = id === null ? null : { id };
    const loading: Snapshot = { owner, ready: !storage || !owner, snooze: null };
    const pending = storage ? queue(async () => {
      if (previous) retiredOwners.add(previous);
      // A late transition may clean up its known previous owner. Only the current transition may
      // discard a journal whose owner cannot be attributed to a known sign-out or replacement.
      const journal = await readPersisted(storage, record => snapshot === loading && record?.ownerId !== id);
      if (snapshot !== loading || !owner) return;
      const snooze = journal?.ownerId === id ? { day: journal.day, voteIds: journal.voteIds } : null;
      publish({ owner, ready: true, snooze });
    }) : tail;
    publish(loading);
    return pending;
  }

  function clearFor(id: string) {
    const pending = storage ? queue(async () => {
      retiredOwners.add(id);
      await readPersisted(storage, () => false);
    }) : tail;
    if (currentId === id) {
      currentId = null;
      publish({ owner: null, ready: true, snooze: null });
    }
    return pending;
  }

  function dismiss(owner: Owner | null, day: string, voteIds: readonly string[]) {
    if (!owner || owner !== snapshot.owner || !snapshot.ready || voteIds.length === 0) return tail;
    const earlier = snapshot.snooze?.day === day ? snapshot.snooze.voteIds : [];
    const merged = [...new Set([...earlier, ...voteIds])];
    const pending = storage && validId(owner.id) ? queue(async () => {
      if (snapshot.owner !== owner) return;
      const journal: Journal = { version: 1, ownerId: owner.id, day, voteIds: merged.filter(validId).slice(-MAX_VOTE_IDS) };
      await storage.setItem(VOTE_SNOOZE_KEY, JSON.stringify(journal));
      retiredOwners.clear();
    }) : tail;
    publish({ owner, ready: true, snooze: { day, voteIds: merged } });
    return pending;
  }

  function expire(snooze: VoteSnoozeDay | null, day: string) {
    if (!snooze || snooze !== snapshot.snooze || snooze.day === day) return tail;
    // This removal is ordered before any subsequently queued write or account hydration.
    const pending = storage ? queue(async () => {
      await storage.removeItem(VOTE_SNOOZE_KEY);
      retiredOwners.clear();
    }) : tail;
    publish({ ...snapshot, snooze: null });
    return pending;
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setOwner,
    clearFor,
    dismiss,
    expire,
  };
}
