import { createContext, useContext } from 'react';
import type { ChoiceApi } from '../domain/chosenReminders';
import type { Member } from '../domain/types';
import type { createChosenRemindersDemo } from './chosenRemindersDemo';

/** Only the source that accepted a fresh directory can publish authority for its current session. */
export function createChosenLiveDirectory() {
  let generation = 0;
  let view: {generation:number; member:Member|null; current:()=>boolean} = {generation,member:null,current:()=>false};
  const listeners = new Set<()=>void>();
  function publish(member:Member|null, session:()=>boolean) {
    const at = ++generation;
    view = {generation:at,member,current:()=>!!member && at === generation && session()};
    for (const notify of listeners) notify();
  }
  const clear = () => publish(null,()=>false);
  return {
    get: () => view,
    subscribe(fn:()=>void) { listeners.add(fn); return () => {listeners.delete(fn);}; },
    clear,
    begin(session:()=>boolean) {
      clear();
      const ticket = generation;
      return (member:Member|null) => { if (ticket === generation && session()) publish(member,session); };
    },
  };
}
export const ChosenLiveDirectory = createContext<ReturnType<typeof createChosenLiveDirectory>|null>(null);

export const ChosenRemindersDemoContext = createContext<ReturnType<typeof createChosenRemindersDemo> | null>(null);
export interface ReminderSource {
  /** A new authenticated session retires even an unresolved command for the same member. */
  sessionKey: string;
  key: string;
  problem: string | null;
  borrowed: boolean;
  demo: boolean;
  current(): boolean;
  bind(screenCurrent: () => boolean): ChoiceApi;
}
export const ChosenReminderSource = createContext<ReminderSource | null>(null);
export const useChosenReminderSource = () => useContext(ChosenReminderSource);
/** An entry belongs to the account that rendered it, including across rapid persona changes. */
export function ReminderEntryLink({children}:{children:(current:()=>boolean)=>React.ReactNode}) {
  const source = useChosenReminderSource();
  return source?.current() ? children(source.current) : null;
}
