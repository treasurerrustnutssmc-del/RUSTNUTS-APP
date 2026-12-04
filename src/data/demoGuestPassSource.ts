import { createContext } from 'react';
import type { ClubData } from '../domain/types';

/** Authoritative demo commits, independent of a persona's filtered presentation. */
export function createDemoGuestPassSource(initial: ClubData) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    publish(next: ClubData) {
      if (current === next) return;
      current = next;
      let failed = false, firstError: unknown;
      for (const listener of [...listeners]) {
        try { listener(); }
        catch (error) { if (!failed) { failed = true; firstError = error; } }
      }
      if (failed) throw firstError;
    },
  };
}

export const DemoGuestPassSource = createContext<ReturnType<typeof createDemoGuestPassSource> | null>(null);
