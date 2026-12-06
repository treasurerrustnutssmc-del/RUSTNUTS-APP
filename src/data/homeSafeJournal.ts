import { isHomeSafeUuid, normaliseHomeSafeIntent, type HomeSafeIntent } from '../domain/homeSafe';

type Storage = {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};
export class HomeSafeJournalCorrupt extends Error {
  constructor() { super('This phone could not read the saved request. Check your chats before removing it.'); }
}

/** Shared by mounted controllers. An older completion can only erase its own session and request. */
export function createHomeSafeJournal(storage: Storage, namespace: string) {
  let tail = Promise.resolve();
  function serial<T>(job: () => Promise<T>): Promise<T> {
    const result = tail.then(job);
    tail = result.then(() => {}, () => {});
    return result;
  }
  return {
    bind(owner: string, session: string | null, current = () => true) {
      const key = `rustnuts.home-safe.v1.${namespace}.${owner}`;
      let unreadable: string | null = null;
      function verify() {
        if (!isHomeSafeUuid(owner) || !session || !current()) throw new Error('The Home Safe session changed.');
      }
      async function read() {
        const raw = await storage.read(key);
        if (raw === null) return null;
        try {
          const parsed = JSON.parse(raw);
          if (typeof parsed.session !== 'string') throw new Error();
          if (parsed.session !== session) return { session: parsed.session as string, intent: null };
          const intent = normaliseHomeSafeIntent(parsed.intent);
          if (!intent.recipientIds.every(isHomeSafeUuid) || intent.recipientIds.includes(owner)) throw new Error();
          return { session: parsed.session as string, intent };
        } catch {
          unreadable = raw;
          throw new HomeSafeJournalCorrupt();
        }
      }
      async function load() {
        verify();
        const row = await read();
        verify();
        if (!row) return null;
        if (row.session !== session) {
          await storage.remove(key);
          return null;
        }
        return row.intent;
      }
      return {
        load: () => serial(load),
        reserve: (intent: HomeSafeIntent) => serial(async () => {
          const original = await load();
          if (original) return { created: false, intent: original };
          verify();
          if (!intent.recipientIds.every(isHomeSafeUuid) || intent.recipientIds.includes(owner)) {
            throw new Error('Invalid recovery audience.');
          }
          await storage.write(key, JSON.stringify({ session, intent }));
          // An already dispatched native write can finish after its source signed out.
          if (!current()) {
            await storage.remove(key);
            throw new Error('The Home Safe session changed.');
          }
          return { created: true, intent };
        }),
        clear: (requestId: string) => serial(async () => {
          const row = await read();
          if (row?.session === session && row?.intent?.requestId === requestId) await storage.remove(key);
        }),
        removeUnreadable: () => serial(async () => {
          verify();
          const raw = await storage.read(key);
          verify();
          if (unreadable !== null && raw === unreadable) await storage.remove(key);
          unreadable = null;
        }),
        forgetSession: () => serial(async () => {
          const row = await read();
          if (row && row.session === session) await storage.remove(key);
        }),
      };
    },
  };
}
export type HomeSafeJournal = ReturnType<ReturnType<typeof createHomeSafeJournal>['bind']>;
