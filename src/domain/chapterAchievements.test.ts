import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupChapterAchievements, type ChapterAchievement } from './chapterAchievements';
import { chapterAchievementsFromRows } from '../data/chapterAchievementsApi';

const chapters = [
  { id: 'west', name: 'West' },
  { id: 'north', name: 'North' },
  { id: 'future', name: 'Future chapter' },
];

function token(id: string, chapterId: string, earnedOn: string | null): ChapterAchievement {
  return { id, chapterId, title: id, description: null, artworkPath: null, earnedOn };
}

test('groups by issuing chapter, keeps earned items first, and puts the current chapter first', () => {
  const north = token('Earned earlier', 'north', '2026-10-01');
  const available = token('Available', 'west', null);
  const west = token('Earned now', 'west', '2026-12-01');
  const future = token('Earned somewhere new', 'future', '2026-11-01');
  assert.deepEqual(
    groupChapterAchievements([available, future, north, west], chapters, 'west'),
    [
      { chapterId: 'west', chapterName: 'West', items: [west, available] },
      { chapterId: 'future', chapterName: 'Future chapter', items: [future] },
      { chapterId: 'north', chapterName: 'North', items: [north] },
    ],
  );
});

test('retains an issued award while the chapter list refreshes, using the server chapter name', () => {
  const award = token('Earned earlier', 'future', '2026-10-01');
  const row = { ...award, chapterName: 'Future chapter' };
  assert.deepEqual(groupChapterAchievements([row], chapters.slice(0, 2), 'west'), [
    { chapterId: 'future', chapterName: 'Future chapter', items: [row] },
  ]);
});

test('distinguishes availability from earning and rejects an invalid date or artwork path', () => {
  const row = {
    achievement_id: 'a', chapter_id: 'west', chapter_name: 'West', title: 'Example token',
    description: null, artwork_path: 'west/example.webp', earned_on: null,
  };
  assert.deepEqual(chapterAchievementsFromRows([row, {
    ...row, achievement_id: 'b', artwork_path: null, earned_on: '2026-12-01',
  }]).map(({ earnedOn, artworkPath }) => [earnedOn, artworkPath]), [
    [null, 'west/example.webp'], ['2026-12-01', null],
  ]);
  assert.throws(() => chapterAchievementsFromRows([{ ...row, earned_on: '2026-02-30' }]));
  assert.throws(() => chapterAchievementsFromRows([{ ...row, artwork_path: 'https://example.com/token.png' }]));
});
