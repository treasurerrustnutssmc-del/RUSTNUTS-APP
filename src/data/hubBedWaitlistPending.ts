import { HubBedWaitlistError, hubBedWaitlistActionValid, hubBedWaitlistJoinValid,
  type HubBedWaitlistCommand, type HubBedWaitlistPending } from '../domain/hubBedWaitlist';

function key(rideId: string, kind: HubBedWaitlistCommand['kind'], requestId?: string) {
  return JSON.stringify([rideId, kind, kind === 'join' ? null : requestId]);
}
function same(a: HubBedWaitlistCommand, b: HubBedWaitlistCommand) {
  if (a.rideId !== b.rideId || a.kind !== b.kind) return false;
  if (a.kind === 'join' && b.kind === 'join') {
    const x = a.intent, y = b.intent;
    return x.requestId === y.requestId && x.expectedEvent === y.expectedEvent && x.expectedRegistration === y.expectedRegistration &&
      x.pillion === y.pillion && x.shareWith === y.shareWith && x.notes === y.notes && x.consent === y.consent;
  }
  return a.kind !== 'join' && b.kind !== 'join' && a.action.requestId === b.action.requestId &&
    a.action.operationId === b.action.operationId && a.action.expectedVersion === b.action.expectedVersion;
}

export function createHubBedWaitlistPending(current: () => boolean): HubBedWaitlistPending & { clear(): void } {
  const entries = new Map<string, HubBedWaitlistCommand>();
  return {
    get(rideId, kind, requestId) {
      if (!current()) { entries.clear(); return null; }
      // A hidden or unmounted manager page has no displayed row IDs. Map order preserves submission order.
      if (kind !== 'join' && requestId === undefined) {
        for (const command of entries.values()) if (command.rideId === rideId && command.kind === kind) return command;
        return null;
      }
      const command = entries.get(key(rideId, kind, requestId));
      if (command?.kind === 'join' && requestId !== undefined && command.intent.requestId !== requestId) return null;
      return command ?? null;
    },
    remember(command) {
      if (!current()) { entries.clear(); throw new HubBedWaitlistError('account_changed'); }
      if (!command.rideId || (command.kind === 'join' ? !hubBedWaitlistJoinValid(command.intent) :
        !['withdraw', 'promote'].includes(command.kind) || !hubBedWaitlistActionValid(command.action))) throw new HubBedWaitlistError('invalid');
      const slot = key(command.rideId, command.kind, command.kind === 'join' ? undefined : command.action.requestId);
      const existing = entries.get(slot);
      if (existing && !same(existing, command)) throw new HubBedWaitlistError('conflict');
      if (!existing) entries.set(slot, Object.freeze(command.kind === 'join'
        ? { kind: command.kind, rideId: command.rideId, intent: Object.freeze({ ...command.intent }) }
        : { kind: command.kind, rideId: command.rideId, action: Object.freeze({ ...command.action }) }));
    },
    settle(command) {
      const slot = key(command.rideId, command.kind, command.kind === 'join' ? undefined : command.action.requestId);
      const existing = entries.get(slot);
      if (existing && same(existing, command)) entries.delete(slot);
    },
    clear() { entries.clear(); },
  };
}
