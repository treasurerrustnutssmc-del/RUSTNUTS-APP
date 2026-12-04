import { createClient } from '@supabase/supabase-js';
import { GALLERY_ACCOUNT_CHANGED, type GalleryGuard } from '../../domain/gallerySubmission';

/** Explicitly releasing an unconfirmed deletion intent requires current server authority. */
export async function validateGalleryRecoveryOwner(options: {
  url: string; key: string; session(): Promise<{ ownerId: string; token: string } | null>; fetcher?: typeof fetch;
}, ownerId: string, guard: GalleryGuard): Promise<void> {
  guard(); const session = await options.session(); guard();
  if (!session || session.ownerId !== ownerId || !session.token) throw Error(GALLERY_ACCOUNT_CHANGED);
  const client = createClient(options.url, options.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${session.token}` },
      fetch: (input, init) => { guard(); return (options.fetcher ?? fetch)(input, init); } },
  });
  try {
    guard(); const user = await client.auth.getUser(session.token); guard();
    if (user.error || user.data.user?.id !== ownerId) throw Error('This account could not be verified. Keep the saved upload and try again.');
    // gallery_albums legitimately returns [] for an ineligible account. The own-member
    // RLS read remains available, so verify the current server row rather than a list.
    const member = await client.from('members').select('id,approval,status,account_deleted_on').eq('id', ownerId).maybeSingle(); guard();
    const row = member.data;
    if (member.error || !row || row.id !== ownerId || row.approval !== 'approved' || row.account_deleted_on !== null
      || !['introduced', 'fng', 'full', 'nomad', 'supporter', 'legacy'].includes(row.status)) {
      throw Error('Gallery access could not be verified. Keep the saved upload and try again.');
    }
  } finally { await client.auth.dispose(); }
}
