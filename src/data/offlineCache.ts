// The last club data that loaded, kept on the phone so the app still opens and shows the club with
// no signal. It holds only what the signed-in person could already see, is never shown to anyone
// else on the same phone, and is deleted on sign-out.

import { formatAuDate } from '../domain/dates';
import { melbourneDate, melbourneTime } from '../domain/rides';
import type { ClubData } from '../domain/types';
import { EMPTY_DATA } from './clubContext';
import { friendlyError } from './friendlyError';
import type { KeyValue } from './liveQueue';

const KEY = 'club.cache.v1';

interface Saved {
  userId: string;
  savedAt: string;
  data: ClubData;
}

export function createClubCache(store: KeyValue) {
  let tail:Promise<unknown>=Promise.resolve();const erased=new Set<string>();
  const serial=<T,>(job:()=>Promise<T>)=>{const pending=tail.then(job);tail=pending.catch(()=>{});return pending;};
  return {
    save: (userId: string, data: ClubData, savedAt: string): Promise<void> => {
      if(erased.has(userId))return Promise.resolve();
      return serial(async()=>{if(!erased.has(userId))await store.setItem(KEY, JSON.stringify({ userId, savedAt, data } satisfies Saved)).catch(() => {});});
    },
    load: async (userId: string): Promise<{ data: ClubData; savedAt: string } | null> => {
      try {
        const raw = await store.getItem(KEY);
        const saved = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
        if (erased.has(userId) || !saved || saved.userId !== userId || typeof saved.savedAt !== 'string') return null;
        if (!saved.data || !Array.isArray(saved.data.members)) return null;
        // A copy saved before a new kind of data was added: that part is empty until the next load.
        return { data: { ...EMPTY_DATA, ...saved.data }, savedAt: saved.savedAt };
      } catch {
        return null;
      }
    },
    /** Whose copy is on the phone (they haven't signed out since), or null. */
    lastUser: async (): Promise<string | null> => {
      try {
        const raw = await store.getItem(KEY);
        const id = raw ? (JSON.parse(raw) as Partial<Saved>).userId : null;
        return typeof id === 'string'&&!erased.has(id) ? id : null;
      } catch {
        return null;
      }
    },
    clear: (): Promise<void> => {
      return serial(async()=>{await store.removeItem(KEY).catch(() => {});});
    },
    /** Confirmed account erasure only; never delete another account's current or queued saved copy. */
    clearFor:(userId:string):Promise<boolean>=>{
      erased.add(userId);return serial(async()=>{
        try{const raw=await store.getItem(KEY);const saved=raw?JSON.parse(raw) as Partial<Saved>:null;
          if(saved?.userId!==userId)return true;
          await store.removeItem(KEY);return true;
        }catch{return false; /* Confirmed deletion needs an explicit device-only retry. */}
      });
    },
  };
}

/** "Offline. Showing what was saved 24/10/2026 7:30 am." */
export function offlineText(savedAt: string): string {
  return `Offline. Showing what was saved ${formatAuDate(melbourneDate(savedAt))} ${melbourneTime(savedAt)}.`;
}

/** A failed load that's only a lost connection (not the club refusing, or a server fault). */
export function isConnectionError(error: { message?: string; code?: string } | null | undefined): boolean {
  const NO_CONNECTION = 'No connection. Check your signal and try again.';
  return error?.message === NO_CONNECTION || friendlyError(error).message === NO_CONNECTION;
}

/**
 * Who the app opens as. A login that ran out while there was no signal can't be renewed until signal
 * comes back, so the app opens as the person whose copy is on the phone (they never signed out).
 */
export function startupUser(
  sessionUserId: string | null,
  sessionError: { message?: string; code?: string } | null,
  cachedUserId: string | null,
): string | null {
  if (sessionUserId) return sessionUserId;
  return sessionError && isConnectionError(sessionError) ? cachedUserId : null;
}

/** Where Supabase keeps the club login on the phone (its default names for this project). A sign-out
 *  with no signal and a login that ran out can't remove it itself, so the app does. */
export function authStorageKeys(supabaseUrl: string): string[] {
  const key = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
  return [key, `${key}-user`, `${key}-code-verifier`];
}
