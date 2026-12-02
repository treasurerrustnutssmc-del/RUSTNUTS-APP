import { bookmarkKey, type BookmarkEntry, type BookmarkRef } from '../domain/memberBookmarks';

export interface BookmarksState { entries: BookmarkEntry[] | null; loading: boolean; error: string | null; pending: string[] }
export function createBookmarksState(changed: (state: BookmarksState) => void = () => {}) {
  const empty = (): BookmarksState => ({ entries: null, loading: false, error: null, pending: [] });
  let state = empty();
  let session = 0;
  let request = 0;
  const pending = new Map<string, Promise<boolean>>();
  const emit = (patch: Partial<BookmarksState>) => { state = { ...state, ...patch }; changed(state); };
  const message = (error: unknown) => error instanceof Error ? error.message : 'Saved items could not be updated. Try again.';
  const refresh = async (read: () => Promise<BookmarkEntry[]>) => {
    const owner = session;
    const current = ++request;
    emit({ loading: true, error: null });
    try {
      const entries = await read();
      if (owner === session && current === request) emit({ entries });
    } catch (error) {
      if (owner === session && current === request) emit({ entries: null, error: message(error) });
    } finally {
      if (owner === session && current === request) emit({ loading: false });
    }
  };
  return {
    get: () => state,
    reset: () => { ++session; ++request; pending.clear(); state = empty(); changed(state); },
    refresh,
    set: (ref: BookmarkRef, saved: boolean, write: (ref: BookmarkRef, saved: boolean) => Promise<void>, read: () => Promise<BookmarkEntry[]>) => {
      const key = bookmarkKey(ref);
      const underway = pending.get(key);
      if (underway) return underway;
      const owner = session;
      ++request; // A read begun before this write cannot restore the old set afterwards.
      emit({ loading: false, error: null, pending: [...state.pending, key] });
      const run = (async () => {
        try {
          await Promise.resolve().then(() => write(ref, saved));
          if (owner !== session) return false;
          await refresh(read);
          return true;
        } catch (error) {
          if (owner === session) emit({ entries: null, error: message(error) });
          return false;
        } finally {
          if (owner === session) {
            pending.delete(key);
            emit({ pending: state.pending.filter(item => item !== key) });
          }
        }
      })();
      pending.set(key, run);
      return run;
    },
  };
}
