import { SUPABASE_URL } from './config';
import { guestPassStorage } from './guestPassPlatform';
import { createHomeSafeJournal } from './homeSafeJournal';
import { accountAuthStorage } from './supabase';

let journal: ReturnType<typeof createHomeSafeJournal> | undefined;
export function bindHomeSafeJournal(owner: string) {
  journal ??= createHomeSafeJournal(guestPassStorage, new URL(SUPABASE_URL).hostname);
  const identity = accountAuthStorage().sessionIdentity;
  const session = identity.sessionFor(owner);
  const current = identity.capture(owner);
  const bound = journal.bind(owner, session, current);
  return {
    ...bound,
    watch() {
      const forgetIfSignedOut = () => {
        if (session && !identity.matches(owner, session)) void bound.forgetSession().catch(() => {});
      };
      const stop = identity.subscribe(forgetIfSignedOut);
      forgetIfSignedOut();
      return stop;
    },
  };
}
