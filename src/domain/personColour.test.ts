import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personColour, PERSON_PALETTE } from './personColour';
import { chatAreaColors, colors } from '../brand';
import { contrastRatio } from './contrast';
import type { ClubData, Member, Position } from './types';

const member = (id: string, chapterId = 'ch-west'): Member => ({
  id, chapterId, fullName: `Name ${id}`, roadName: id, status: 'full', approval: 'approved',
  joinedOn: '2024-01-01', patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false,
});
const seat = (memberId: string, chapterId: string | null, role: Position['role'], endedOn: string | null = null): Position => ({
  id: `${memberId}-${role}`, memberId, chapterId, role, startedOn: '2025-01-01', endedOn,
});
const data: Pick<ClubData, 'chapters' | 'positions'> = {
  chapters: [
    { id: 'ch-west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
    { id: 'ch-north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
  ],
  positions: [
    seat('jefe', null, 'nec_chair'), seat('jefe', 'ch-west', 'treasurer'),
    seat('rockhard', 'ch-west', 'president'), seat('jiggles', 'ch-north', 'president'),
    seat('oldpres', 'ch-west', 'president', '2025-06-30'),
  ],
};

test('the National Chairman is gold; presidents wear their chapter colour', () => {
  assert.equal(personColour(member('jefe'), data).bg, chatAreaColors.nec.bg);
  assert.equal(personColour(member('rockhard'), data).bg, chatAreaColors.west.bg);
  assert.equal(personColour(member('jiggles', 'ch-north'), data).bg, chatAreaColors.north.bg);
});

test('everyone else gets a steady colour of their own, never gold, West red or North blue', () => {
  const reserved = [chatAreaColors.nec.bg, chatAreaColors.west.bg, chatAreaColors.north.bg];
  for (const id of ['oldpres', 'wes', 'nora', 'gravel', 'sparks', 'a', 'b', 'c']) {
    const c = personColour(member(id), data);
    assert.ok(PERSON_PALETTE.includes(c), id);
    assert.ok(!reserved.includes(c.bg), id);
    assert.deepEqual(personColour(member(id), data), c, 'the same every time');
  }
  const spread = new Set(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10'].map((id) => personColour(member(id), data).bg));
  assert.ok(spread.size >= 4, 'people are spread over the colours');
});

test('every colour reads: initials on the circle, and the name on the chat background', () => {
  for (const c of [...PERSON_PALETTE, personColour(member('jefe'), data), personColour(member('rockhard'), data), personColour(member('jiggles', 'ch-north'), data)]) {
    assert.ok(contrastRatio(c.fg, c.bg) >= 4.5, `${c.fg} on ${c.bg}`);
    assert.ok(contrastRatio(c.text, colors.steel) >= 4.5, `${c.text} name on a bubble`);
  }
});
