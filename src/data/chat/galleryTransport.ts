import { createClient } from '@supabase/supabase-js';
import type { GalleryGuard } from '../../domain/gallerySubmission';

/** A foreground gallery operation uses the initiating token, never the shared client's next login. */
export function galleryTransport(url: string, key: string, token: string, guard: GalleryGuard, fetcher: typeof fetch = fetch) {
  return createClient(url, key, {
    accessToken: async () => token,
    // Supabase awaits accessToken internally. Check here, after that await and before fetch starts.
    global: { fetch: (input, init) => { guard(); return fetcher(input, init); } },
  });
}
