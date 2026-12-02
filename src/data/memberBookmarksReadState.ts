import { bookmarkKey, type BookmarkEntry, type BookmarkRef } from '../domain/memberBookmarks';

export function savedContentPresence(ref: BookmarkRef, entries: BookmarkEntry[] | null): 'unknown' | 'saved' | 'removed' {
  if (!entries) return 'unknown';
  return entries.some(entry => bookmarkKey(entry) === bookmarkKey(ref)) ? 'saved' : 'removed';
}

export interface SavedReadState<T> { loading: boolean; value: T | null; error: string | null }
export function createSavedReadState<T>(changed: (value: SavedReadState<T>) => void) {
  let request = 0;
  return {
    reset() { ++request; changed({ loading: false, value: null, error: null }); },
    async read(load: () => Promise<T | null>) {
      const owner = ++request;
      changed({ loading: true, value: null, error: null });
      try {
        const value = await load();
        if (owner === request) changed({ loading: false, value, error: null });
      } catch (cause) {
        if (owner === request) changed({ loading: false, value: null, error: cause instanceof Error ? cause.message : 'Couldn’t read this item. Try again.' });
      }
    },
  };
}
