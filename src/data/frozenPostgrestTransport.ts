import { PostgrestClient } from '@supabase/postgrest-js';

type TransportOptions = {
  guard?: (headers: Headers) => void;
  fetcher?: typeof fetch;
  retry?: boolean;
};
export type FrozenPostgrestTables = Pick<ReturnType<typeof frozenPostgrestTransport>, 'from'>;

/** A request-scoped REST client using the caller's checked credential. */
export function frozenPostgrestTransport(url: string, key: string, token: string, {
  guard, fetcher = fetch, retry,
}: TransportOptions) {
  const base = url.trim();
  if (!/^https?:\/\//i.test(base) || !key || !token) throw new Error('Invalid service configuration.');
  const endpoint = new URL('rest/v1', base.endsWith('/') ? base : base + '/');
  const authorization = 'Bearer ' + token;
  return new PostgrestClient(endpoint.href, {
    schema: 'public', headers: { apikey: key, Authorization: authorization }, retry,
    async fetch(input, init) {
      // Prepare the outgoing headers asynchronously so a queued auth transition can retire this dispatch.
      const headers = await Promise.resolve().then(() =>
        new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)));
      if (headers.get('Authorization') !== authorization || headers.get('apikey') !== key) {
        throw new Error('The request credentials changed.');
      }
      guard?.(headers);
      return fetcher(input, init);
    },
  });
}
