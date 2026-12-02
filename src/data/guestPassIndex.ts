import type { GuestPassStorage } from './guestPassCredentials';
const INDEX = 'guest-event-pass-index-v1';
const PREFIX = 'guest-event-pass-v1.';
/** SecureStore cannot enumerate keys. This separate index contains event identifiers only. */
export function indexedGuestPassStorage(port: GuestPassStorage) {
  let queue = Promise.resolve();
  const list = async (): Promise<string[]> => {
    const raw = await port.read(INDEX);
    if (!raw) return [];
    try { const ids: unknown = JSON.parse(raw); return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)))] : []; }
    catch { return []; }
  };
  const change = (key: string, work: () => Promise<void>, adding: boolean) => {
    if (!key.startsWith(PREFIX)) return Promise.reject(new Error('Invalid event pass key.'));
    const id = key.slice(PREFIX.length);
    const run = queue.then(async () => {
      const ids = await list();
      await work();
      await port.write(INDEX, JSON.stringify(adding ? [...new Set([...ids, id])] : ids.filter(value => value !== id)));
    });
    queue = run.catch(() => {});
    return run;
  };
  return { list, storage: { read: port.read, write: (key: string, value: string) => change(key, () => port.write(key, value), true),
    remove: (key: string) => change(key, () => port.remove(key), false) } satisfies GuestPassStorage };
}
