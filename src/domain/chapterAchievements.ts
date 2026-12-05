import { canSeeMember } from './access';
import type { Chapter, Member, Position } from './types';

export type ChapterAchievement = {
  id: string;
  chapterId: string;
  chapterName?: string;
  title: string;
  description: string | null;
  artworkPath: string | null;
  earnedOn: string | null;
};

export function canSeeChapterAchievements(viewer: Member | null, member: Member, positions: Position[]): boolean {
  return viewer?.approval === 'approved' && member.approval === 'approved' && canSeeMember(viewer, member, positions);
}

export function groupChapterAchievements(
  items: ChapterAchievement[],
  chapters: Pick<Chapter, 'id' | 'name'>[],
  currentChapterId: string,
) {
  const names = new Map(chapters.map(({ id, name }) => [id, name]));
  const groups = new Map<string, { chapterId: string; chapterName: string; items: ChapterAchievement[] }>();
  for (const item of items) {
    let group = groups.get(item.chapterId);
    if (!group) {
      group = { chapterId: item.chapterId, chapterName: names.get(item.chapterId) ?? item.chapterName ?? 'Chapter', items: [] };
      groups.set(item.chapterId, group);
    }
    group.items.push(item);
  }
  for (const { items: groupItems } of groups.values()) {
    groupItems.sort((a, b) => (b.earnedOn ?? '').localeCompare(a.earnedOn ?? '') || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }
  return [...groups.values()].sort((a, b) =>
    Number(b.chapterId === currentChapterId) - Number(a.chapterId === currentChapterId)
    || a.chapterName.localeCompare(b.chapterName) || a.chapterId.localeCompare(b.chapterId));
}
