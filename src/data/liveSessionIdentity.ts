const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sessionKey = (value: unknown) => typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : null;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Decode compact base64url JSON using only primitives shared by Hermes and web.
function decodePart(part: string) {
  let bits = 0, count = 0, encoded = '';
  for (const char of part) {
    bits = (bits << 6) | alphabet.indexOf(char);
    count += 6;
    if (count >= 8) {
      count -= 8;
      encoded += '%' + ((bits >>> count) & 255).toString(16).padStart(2, '0');
    }
  }
  return JSON.parse(decodeURIComponent(encoded));
}

/** Local continuity only. The server authenticates and authorizes every request. */
export function liveSessionIdFromAccessToken(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part) || part.length % 4 === 1)) return null;
  try {
    const header = decodePart(parts[0]);
    if (typeof header?.alg !== 'string' || !header.alg || header.alg === 'none') return null;
    return sessionKey(decodePart(parts[1])?.session_id);
  } catch { return null; }
}

export function createLiveSessionIdentity() {
  let owner: string | null = null, session: string | null = null, revision = 0;
  const listeners = new Set<() => void>();
  return {
    observe(ownerId: string | null, sessionId: string | null): void {
      const next = ownerId ? sessionKey(sessionId) : null;
      if (owner === ownerId && session === next) return;
      owner = ownerId; session = next; revision++;
      for (const listener of listeners) {
        try { listener(); } catch { /* A disconnected consumer cannot interrupt SDK persistence. */ }
      }
    },
    capture(ownerId: string): () => boolean {
      const at = revision;
      const valid = owner === ownerId && session !== null;
      return () => valid && revision === at;
    },
    matches(ownerId: string, sessionId: string | null): boolean {
      return owner === ownerId && session !== null && session === sessionKey(sessionId);
    },
    sessionFor(ownerId: string): string | null { return owner === ownerId ? session : null; },
    revision: () => revision,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type LiveSessionIdentity = ReturnType<typeof createLiveSessionIdentity>;
