export const AFTER_RIDE_UNAVAILABLE = 'After-ride details couldn’t be refreshed. Connect and try again.';
type State<T> = { phase: 'loading' | 'ready' | 'error'; source: object | null; value: T | null; error: string | null };

/** No cached payload survives a refresh or lifecycle invalidation. */
export function createAfterRideRead<T>() {
  let generation = 0;
  let state: State<T> = { phase: 'loading', source: null, value: null, error: null };
  const listeners = new Set<() => void>();
  const publish = (next: State<T>) => { state = next; listeners.forEach(listener => listener()); };
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    invalidate() { generation++; publish({ phase: 'loading', source: null, value: null, error: null }); },
    async load(source: object, loader: () => Promise<T>) {
      const started = ++generation;
      publish({ phase: 'loading', source, value: null, error: null });
      try {
        const value = await loader();
        if (started === generation) publish({ phase: 'ready', source, value, error: null });
      } catch {
        if (started === generation) publish({ phase: 'error', source, value: null, error: AFTER_RIDE_UNAVAILABLE });
      }
    },
  };
}
