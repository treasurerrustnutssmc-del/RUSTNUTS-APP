import type { GuestPassStorage } from './guestPassCredentials';
const EVENT_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
const generations = [1, 2] as const;
type IndexedStorage = { list(): Promise<string[]>; storage: GuestPassStorage };
const byPort = new WeakMap<GuestPassStorage, IndexedStorage>();

/** SecureStore cannot enumerate keys. Each purpose has an independent index of event IDs only. */
export function indexedGuestPassStorage(port: GuestPassStorage): IndexedStorage {
  const existing = byPort.get(port);
  if (existing) return existing;
  let queue = Promise.resolve();
  async function idsFor(index: string): Promise<string[]> {
    const raw = await port.read(index);
    if (!raw) return [];
    try {
      const ids: unknown = JSON.parse(raw);
      return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && EVENT_KEY.test(id)))] : [];
    } catch { return []; }
  }
  const indexKey = (version: number) => 'guest-event-pass-index-v' + version;
  const list = async () => [...new Set((await Promise.all(generations.map(v => idsFor(indexKey(v))))).flat())];
  function change(key: string, value: string | null) {
    const match = /^guest-event-pass-v([12])\.([a-zA-Z0-9_-]{1,80})$/.exec(key);
    if (!match) return Promise.reject(new Error('Invalid event pass key.'));
    const index = indexKey(Number(match[1])), rideId = match[2];
    const run = queue.then(async () => {
      const ids = await idsFor(index);
      if (value === null) {
        await port.remove(key);
        if (ids.includes(rideId)) await port.write(index, JSON.stringify(ids.filter(id => id !== rideId)));
      } else {
        // Index first. An interrupted append can leave an empty slot, never an undiscoverable secret.
        if (!ids.includes(rideId)) await port.write(index, JSON.stringify([...ids, rideId]));
        try { await port.write(key, value); }
        catch (error) {
          if (!ids.includes(rideId) && await port.read(key) === null) await port.write(index, JSON.stringify(ids));
          throw error;
        }
      }
    });
    queue = run.catch(() => {});
    return run;
  }
  const indexed: IndexedStorage = { list, storage: { read: port.read, write: (key, value) => change(key, value),
    remove: key => change(key, null) } };
  byPort.set(port, indexed);
  return indexed;
}
