import { chapterAchievementsFromRows } from './chapterAchievementsApi';
import { supabase } from './supabase';

const artworkBucket = 'chapter-achievement-art';
const artworkLifetime = 300;

export async function loadChapterAchievements(memberId: string, signal: AbortSignal) {
  const client = supabase();
  const { data, error } = await client.rpc('member_chapter_achievements', { p_member_id: memberId }).abortSignal(signal);
  if (error) throw error;
  const items = chapterAchievementsFromRows(data);
  const paths = [...new Set(items.flatMap(({ artworkPath }) => artworkPath ? [artworkPath] : []))];
  const artwork = new Map<string, string>();
  if (paths.length && !signal.aborted) {
    // The earned record is still useful if an approved file is missing or storage is unavailable.
    const result = await client.storage.from(artworkBucket).createSignedUrls(paths, artworkLifetime).catch(() => null);
    for (const file of result?.data ?? []) {
      if (file.path && file.signedUrl && !file.error) artwork.set(file.path, file.signedUrl);
    }
  }
  return { items, artwork };
}
