import { createClient } from '@supabase/supabase-js';
import { HOME_SAFE_ACCOUNT_CHANGED, HomeSafeError } from '../domain/homeSafe';
import { createHomeSafeApi, type HomeSafeGuard, type HomeSafeRpc } from './chat/homeSafeApi';
import type { GuardedAuthStorage } from './guardedAuthStorage';

export type HomeSafeMode = 'demo' | 'live';
type HomeSafeScope = { ownerId: string | null; mode: HomeSafeMode; current: () => boolean };
const changed = () => new HomeSafeError(HOME_SAFE_ACCOUNT_CHANGED, 'account_changed');

/** Account and access transitions invalidate immediately, even if the final member ID is unchanged. */
export function createHomeSafeAuthority() {
  let memberId: string | null = null;
  let sessionId: string | null | undefined;
  let allowed = false;
  let mode: HomeSafeMode = 'demo';
  let generation = 0;
  return {
    update(id: string | null, hasAccess: boolean, nextMode: HomeSafeMode): boolean {
      if (memberId === id && allowed === hasAccess && mode === nextMode) return false;
      memberId = id;
      allowed = hasAccess;
      mode = nextMode;
      generation++;
      return true;
    },
    session(id: string | null): boolean {
      if (sessionId === id) return false;
      const previous = sessionId;
      sessionId = id;
      if (mode === 'demo' || previous === undefined && id === memberId) return false;
      generation++;
      return true;
    },
    invalidate(): void {
      allowed = false;
      generation++;
    },
    scope(): HomeSafeScope {
      const captured = generation;
      const valid = allowed && memberId !== null && (mode === 'demo' || sessionId === undefined || sessionId === memberId);
      return { ownerId: memberId, mode, current: () => valid && captured === generation };
    },
  };
}

type AuthSession = { user: { id: string }; access_token: string };
type LiveOptions = {
  url: string;
  key: string;
  auth: { getSession(): Promise<{ data: { session: AuthSession | null }; error: unknown }> };
  storage: Pick<GuardedAuthStorage, 'capture' | 'assertBearer'>;
  scope: () => HomeSafeScope;
  fetcher?: typeof fetch;
};

/** Recheck after the SDK awaits its token, at the boundary before any underlying fetch. */
export function homeSafeTransport(
  url: string, key: string, token: string, guard: (headers: Headers) => void, fetcher: typeof fetch = fetch,
) {
  return createClient(url, key, {
    accessToken: async () => token,
    db: { retry: false },
    global: {
      fetch(input, init) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (headers.get('Authorization') !== `Bearer ${token}`) throw changed();
        guard(headers);
        return fetcher(input, init);
      },
    },
  });
}

export function createHomeSafeLiveApi({ url, key, auth, storage, scope, fetcher }: LiveOptions) {
  function captureScope() {
    const { ownerId, mode, current } = scope();
    const storageCurrent = storage.capture();
    const valid: HomeSafeGuard = () => {
      if (mode !== 'live' || ownerId === null || !current()) return false;
      try {
        storageCurrent();
        return true;
      } catch {
        return false;
      }
    };
    return { ownerId, current: valid };
  }

  const invoke: HomeSafeRpc = async (name, args, tapCurrent) => {
    const { ownerId, current } = captureScope();
    const assertCurrent = () => {
      if (!current() || (tapCurrent && !tapCurrent())) throw changed();
    };
    assertCurrent();
    const checked = await auth.getSession().catch(() => { throw changed(); });
    assertCurrent();
    const session = checked.data.session;
    if (checked.error || session?.user.id !== ownerId || !session.access_token?.trim()) throw changed();

    const token = session.access_token;
    const authorization = `Bearer ${token}`;
    const assertDispatch = (headers: Headers) => {
      assertCurrent();
      try {
        storage.assertBearer(headers);
      } catch {
        throw changed();
      }
    };
    const headers = new Headers({ Authorization: authorization });
    const client = homeSafeTransport(url, key, token, assertDispatch, fetcher);
    try {
      return await client.rpc(name, args).setHeader('Authorization', authorization);
    } finally {
      // A dispatched transaction may still finish, but it cannot publish into a later lifetime.
      assertDispatch(headers);
    }
  };
  return { ...createHomeSafeApi(invoke), capture: () => captureScope().current };
}
