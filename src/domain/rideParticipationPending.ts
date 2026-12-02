// Individual keys let two tabs or people share a device without replacing each other's references.
export type PendingScope = 'demo' | 'live';
export type PendingReference = { rideId: string; version: string; requestId: string };
type Storage = {
  getAllKeys: () => Promise<readonly string[]>;
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};
const prefix = (scope: PendingScope) => `rustnuts.participation.pending/${scope}/`;
const storageKey = (scope: PendingScope, ref: PendingReference) => `${prefix(scope)}${encodeURIComponent(ref.rideId)}/${ref.requestId}`;

export function keepPendingReference(storage: Storage, scope: PendingScope, ref: PendingReference): Promise<void> {
  return storage.setItem(storageKey(scope, ref), ref.version);
}
export function forgetPendingReference(storage: Storage, scope: PendingScope, ref: PendingReference): Promise<void> {
  return storage.removeItem(storageKey(scope, ref));
}
export async function participationPending(storage: Storage, scope: PendingScope, rideId?: string): Promise<PendingReference[]> {
  const start = prefix(scope);
  const match = rideId ? `${start}${encodeURIComponent(rideId)}/` : start;
  const keys = (await storage.getAllKeys()).filter(key => key.startsWith(match));
  const records = await Promise.all(keys.map(async key => {
    const [event, requestId, extra] = key.slice(start.length).split('/');
    if (!event || !requestId || extra !== undefined || !/^[\w%-]+$/.test(event)) return null;
    const version = await storage.getItem(key);
    if (!version) return null;
    try { return { rideId: decodeURIComponent(event), version, requestId }; } catch { return null; }
  }));
  return records.filter((record): record is PendingReference => record !== null);
}
