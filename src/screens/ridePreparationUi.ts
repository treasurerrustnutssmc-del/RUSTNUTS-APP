import { canPrepareRide } from '../domain/ridePreparation';
import type { ClubData, Member } from '../domain/types';

/** A denied key unmounts the read-only snapshot; returning authority starts a fresh read. */
export function preparationScopeKey(me: Member | null, rideId: string, data: ClubData, isDemo: boolean): string | null {
  return canPrepareRide(me, data.rides.find(r => r.id === rideId), data)
    ? JSON.stringify([isDemo, me!.id, rideId]) : null;
}

type ReadState = { owner: string; phase: 'loading' | 'ready' | 'error'; ridesAtStart?: ClubData['rides'] };
export type PreparationFreshness = { loading: boolean; loadError: string | null; refreshError: string | null; savedAt?: string | null; isDemo: boolean; data: Pick<ClubData, 'rides'> };

/** Provider refresh can resolve after a failed load, so its signals remain part of every render. */
export function preparationVisibility(read: ReadState, owner: string, signals: PreparationFreshness): 'loading' | 'error' | 'ready' {
  if (owner !== read.owner || signals.loading || read.phase === 'loading') return 'loading';
  if (read.phase === 'error' || signals.loadError || signals.refreshError || signals.savedAt) return 'error';
  // A superseded live reload resolves without committing data. Its old snapshot stays hidden
  // until a full load reconstructs rides. Document bodies and notification preferences replace
  // only the outer ClubData object, preserving rides. Demo refresh intentionally replaces neither.
  if (!signals.isDemo && (!read.ridesAtStart || read.ridesAtStart === signals.data.rides)) return 'error';
  return 'ready';
}

/** The old rides array is an identity marker only, never a rendered source. */
export function createPreparationRead(owner: string) {
  let value: ReadState = { owner, phase: 'loading' };
  let generation = 0;
  const listeners = new Set<() => void>();
  const publish = (phase: ReadState['phase']) => {
    value = { ...value, phase };
    listeners.forEach(listener => listener());
  };
  return {
    snapshot: () => value,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    cancel: () => { generation++; publish('loading'); },
    refresh: async (load: () => Promise<void>, startedFrom?: Pick<ClubData, 'rides'>) => {
      const current = ++generation;
      value = { owner, phase: 'loading', ridesAtStart: startedFrom?.rides };
      publish('loading');
      try {
        await load();
        if (current === generation) publish('ready');
      } catch {
        if (current === generation) publish('error');
      }
    },
  };
}
