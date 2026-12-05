import type { ChapterAchievement } from '../domain/chapterAchievements';
import { isRealIsoDate } from '../domain/dates';

const artworkPathPattern = /^[a-z0-9_-]+\/[a-z0-9_-]+\.(?:png|webp|jpe?g)$/;
const unreadable = () => new Error('The chapter achievements could not be read.');

function chapterAchievementFromRow(input: unknown): ChapterAchievement {
  if (!input || typeof input !== 'object') throw unreadable();
  const row = input as Record<string, unknown>;
  if (
    typeof row.achievement_id !== 'string' || typeof row.chapter_id !== 'string'
    || typeof row.chapter_name !== 'string' || typeof row.title !== 'string'
    || row.description !== null && typeof row.description !== 'string'
    || row.artwork_path !== null && (typeof row.artwork_path !== 'string' || !artworkPathPattern.test(row.artwork_path))
    || row.earned_on !== null && (typeof row.earned_on !== 'string' || !isRealIsoDate(row.earned_on))
  ) throw unreadable();
  return {
    id: row.achievement_id,
    chapterId: row.chapter_id,
    chapterName: row.chapter_name,
    title: row.title,
    description: row.description,
    artworkPath: row.artwork_path,
    earnedOn: row.earned_on,
  };
}

export function chapterAchievementsFromRows(input: unknown): ChapterAchievement[] {
  if (!Array.isArray(input)) throw unreadable();
  return input.map(chapterAchievementFromRow);
}
