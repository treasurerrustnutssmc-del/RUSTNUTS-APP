import {
  chosenReminderCapabilities, type ChoiceApi, type ChoiceChange, type ChoiceSnapshot,
} from '../domain/chosenReminders';
import type { Member } from '../domain/types';

export class ChosenReminderRefusal extends Error {
  constructor(readonly code: 'D09_ACCOUNT' | 'D09_CATEGORY' | 'D09_INVALID') {
    super(code);
  }
}

export type ChosenReminderActor = { member: Member | null; hasAuth: boolean };

type Binding = {
  memberId: string;
  /** A guard captured when the provider binds this actor and mode generation. */
  guard: () => void;
  readActor: () => ChosenReminderActor;
};

type Preferences = { revision: number; service: string | null; borrowed: string | null };

/** Owned by one offline demo mode. Drop the store and its state on mode reset. */
export type ChosenRemindersDemoState = {
  authority: Map<string, string>;
  prefs: Map<string, Preferences>;
  erased: Set<string>;
};

const maxRevision = 2147483647;
const isUuid = (value: unknown): value is string => typeof value === 'string' && value.length === 36 &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function checkCommand(command: ChoiceChange) {
  if (!command || (command.category !== 'service' && command.category !== 'borrowed') ||
    typeof command.enabled !== 'boolean' || !isUuid(command.expectedEpoch) ||
    !Number.isInteger(command.expectedRevision) || command.expectedRevision < 0 || command.expectedRevision > maxRevision) {
    throw new ChosenReminderRefusal('D09_INVALID');
  }
}

export function createChosenRemindersDemo(
  io: { newId: () => string; now: () => string },
  state: ChosenRemindersDemoState = { authority: new Map(), prefs: new Map(), erased: new Set() },
) {
  function issue(memberId: string): string {
    const id = io.newId();
    if (!isUuid(id)) throw new Error('Invalid demo consent UUID.');
    const epoch = id.toLowerCase();
    state.authority.set(memberId, epoch);
    return epoch;
  }

  function bind({ memberId, guard, readActor }: Binding): ChoiceApi {
    function requireActor() {
      guard();
      const { member, hasAuth } = readActor();
      if (member?.id !== memberId || state.erased.has(memberId)) throw new ChosenReminderRefusal('D09_ACCOUNT');
      const capabilities = chosenReminderCapabilities(member, hasAuth);
      if (!capabilities.service) throw new ChosenReminderRefusal('D09_ACCOUNT');
      return capabilities;
    }

    function snapshot(consentEpoch: string, tap: ChoiceSnapshot['tap']): ChoiceSnapshot {
      const prefs = state.prefs.get(memberId);
      return {
        memberId, consentEpoch, revision: prefs?.revision ?? 0,
        service: prefs != null && prefs.service !== null,
        borrowed: prefs != null && prefs.borrowed !== null,
        delivery: 'held', tap,
      };
    }

    return {
      async read(openKey) {
        requireActor();
        const epoch = state.authority.get(memberId) ?? issue(memberId);
        return snapshot(epoch, openKey === null ? 'direct' : 'unavailable');
      },
      async set(command) {
        const capabilities = requireActor();
        checkCommand(command);
        const { category, enabled, expectedEpoch, expectedRevision } = command;
        if (!capabilities[category]) throw new ChosenReminderRefusal('D09_CATEGORY');

        // The authority/prefs checks and write share one synchronous turn.
        const issued = state.authority.get(memberId);
        const epoch = issued ?? issue(memberId);
        const previous = state.prefs.get(memberId) ?? { revision: 0, service: null, borrowed: null };
        if (issued !== expectedEpoch.toLowerCase() || previous.revision !== expectedRevision) {
          return { outcome: 'conflict', snapshot: snapshot(epoch, 'direct') };
        }
        if (previous.revision === maxRevision) throw new ChosenReminderRefusal('D09_INVALID');
        state.prefs.set(memberId, {
          ...previous, revision: previous.revision + 1,
          [category]: enabled ? previous[category] ?? io.now() : null,
        });
        return { outcome: 'saved', snapshot: snapshot(epoch, 'direct') };
      },
    };
  }

  /** Reconcile each committed member capability transition, even between settings visits. */
  function reconcile(memberId: string, before: ChosenReminderActor, after: ChosenReminderActor) {
    if (!state.authority.has(memberId)) return;
    if ((before.member && before.member.id !== memberId) || (after.member && after.member.id !== memberId)) {
      throw new ChosenReminderRefusal('D09_ACCOUNT');
    }
    const previous = chosenReminderCapabilities(before.member, before.hasAuth);
    const next = chosenReminderCapabilities(after.member, after.hasAuth);
    if (previous.service === next.service && previous.borrowed === next.borrowed) return;

    issue(memberId);
    const prefs = state.prefs.get(memberId);
    if (!prefs) return;
    const service = next.service ? prefs.service : null;
    const borrowed = next.borrowed ? prefs.borrowed : null;
    if (prefs.revision === maxRevision || service !== prefs.service || borrowed !== prefs.borrowed) {
      // Rotation fences every command from an exhausted integer generation.
      const revision = prefs.revision === maxRevision ? 1 : prefs.revision + 1;
      state.prefs.set(memberId, { revision, service, borrowed });
    }
  }

  function erase(memberId: string) {
    state.authority.delete(memberId);
    state.prefs.delete(memberId);
    state.erased.add(memberId);
  }

  return { bind, reconcile, erase };
}
