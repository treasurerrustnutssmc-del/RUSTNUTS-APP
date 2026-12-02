type Handlers<T> = {
  loaded: (value: T) => void;
  error: (error: unknown | null) => void;
  busy: (busy: boolean) => void;
};

/** A gallery may regain focus while a previous page is still loading. Only the latest active
 * request may update its snapshot, error or spinner; blur invalidates all outstanding work. */
export function createGalleryRefresh<T>(handlers: Handlers<T>) {
  let generation = 0;
  const run = async <R>(request: () => Promise<R>, apply: (value: R) => void): Promise<void> => {
    const ticket = ++generation;
    handlers.error(null);
    handlers.busy(true);
    try {
      const value = await request();
      if (ticket === generation) apply(value);
    } catch (error) {
      if (ticket === generation) handlers.error(error);
    } finally {
      if (ticket === generation) handlers.busy(false);
    }
  };
  return {
    refresh: (read: () => Promise<T>) => run(read, handlers.loaded),
    run,
    cancel: () => { generation++; },
  };
}
