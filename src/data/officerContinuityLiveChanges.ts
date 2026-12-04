import { createContext } from 'react';

type LiveChanges = {
  subscribe(listener: () => void): () => void;
};

export const LiveOfficerContinuityChanges = createContext<LiveChanges | null>(null);

/** One mounted provider's accepted snapshots invalidate existing checks without publishing any data. */
export function createLiveOfficerContinuityChanges() {
  const listeners = new Set<() => void>();
  const observation: LiveChanges = {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  return {
    observation,
    publish() {
      for (const listener of [...listeners]) {
        try { listener(); } catch { /* One retiring view cannot interrupt the accepted club update. */ }
      }
    },
  };
}
