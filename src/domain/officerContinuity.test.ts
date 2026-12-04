import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildDemoData } from '../data/demoData';
import { readsBoardFiles } from './boardFiles';
import { canSeeActionItem, reviewsScope } from './meetings';
import { continuityAuthority, officerRecordReferences, parseContinuityFolder } from './officerContinuity';
import type { Member, Position } from './types';

const club = buildDemoData(new Date('2026-12-04T02:00:00Z'));
const west = club.chapters.find(row => row.slug === 'west')!;
const north = club.chapters.find(row => row.slug === 'north')!;
const westSeat = { chapterId: west.id, role: 'secretary' } as const;
const northSeat = { chapterId: north.id, role: 'secretary' } as const;
const national = { chapterId: null, role: 'nec_secretary' } as const;
const officer = { ...club.members[0], chapterId: west.id, approval: 'approved', status: 'full' } as const;
const stint = (id: string, role: Position['role'], chapterId: string | null = west.id, memberId = officer.id, extra: Partial<Position> = {}): Position => ({
  id, role, chapterId, memberId, startedOn: '2026-11-01', endedOn: null, ...extra,
});
const demoDay = { today: '2026-12-04' };
const digest = async (text: string) => createHash('sha256').update(text, 'utf8').digest('base64');

test('routes require both keys and a valid scope-role pair', () => {
  assert.deepEqual(parseContinuityFolder({ chapterId: null, role: null }, 'demo'), { chapterId: null, role: null });
  for (const forged of [{}, { role: null }, { chapterId: null }, { chapterId: west.id, role: 'nec_secretary' },
    { chapterId: null, role: 'nec_auditor' }, { chapterId: west.id, role: '__proto__' }]) {
    assert.equal(parseContinuityFolder(forged, 'demo'), null);
  }
  assert.equal(parseContinuityFolder(westSeat, 'live'), null);
});

test('West Secretary holds folder authority and exact West business authority', () => {
  const positions = [stint('secretary', 'secretary')];
  assert.equal(readsBoardFiles(officer, positions), true);
  assert.equal(reviewsScope(officer, west.id, positions), true);
  assert.equal(reviewsScope(officer, north.id, positions), false);
  assert.equal(continuityAuthority(officer, westSeat, positions, demoDay).review, true);
  assert.equal(continuityAuthority(officer, northSeat, positions, demoDay).review, false);
  assert.equal(continuityAuthority(officer, national, positions, demoDay).review, false);
  assert.equal(canSeeActionItem(officer, { id: 'owned-north', meetingId: null, title: 'Owned', chapterId: north.id, ownerId: officer.id, dueOn: null, doneOn: null }, positions), true);
});

test('Treasurer does not inherit another scope and Auditor needs an independent board seat', () => {
  const treasurer = stint('treasurer', 'treasurer');
  const auditor = stint('auditor', 'nec_auditor', null);
  assert.equal(continuityAuthority(officer, northSeat, [treasurer], demoDay).review, false);
  assert.equal(reviewsScope(officer, north.id, [auditor]), true);
  assert.equal(continuityAuthority(officer, northSeat, [auditor], demoDay).folder, false);
  assert.equal(continuityAuthority(officer, northSeat, [auditor, treasurer], demoDay).review, true);
});

test('Family, pending and suspended members are positively denied', () => {
  const exclusions: Partial<Member>[] = [{ status: 'family' }, { approval: 'pending' }, { approval: 'suspended' }];
  for (const exclusion of exclusions) {
    assert.equal(continuityAuthority({ ...officer, ...exclusion }, westSeat, [stint('sec', 'secretary')], {}).folder, false);
  }
});

test('acting duties remain inclusive and the permanent holder is restored after the expiry', () => {
  const permanent = stint('president', 'president');
  const cover = stint('cover', 'president', west.id, 'another-member', { covers: permanent.id, actingUntil: '2026-12-04' });
  const folder = { chapterId: west.id, role: 'president' } as const;
  assert.deepEqual(continuityAuthority(officer, folder, [permanent, cover], demoDay).holders?.map(row => row.id), ['cover']);
  assert.deepEqual(continuityAuthority(officer, folder, [permanent, cover], { today: '2026-12-05' }).holders?.map(row => row.id), ['president']);
  assert.equal(continuityAuthority(officer, folder, [permanent, cover], {}).holders, null);
  const proof = continuityAuthority(officer, northSeat, [permanent, cover], {});
  assert.equal(proof.folder, true);
  assert.equal(proof.review, null);

  const acting = { ...officer, id: 'another-member' };
  assert.equal(continuityAuthority(acting, folder, [permanent, cover], {}).folder, null);
});

test('checking only first and last intervals would miss temporary authority at an intermediate expiry', () => {
  const later = stint('later', 'president', west.id, officer.id, { actingUntil: '2026-12-05' });
  const earlier = stint('earlier', 'president', west.id, 'cover-holder', { actingUntil: '2026-12-04', covers: later.id });
  const permanent = stint('permanent', 'treasurer');
  const proof = continuityAuthority(officer, national, [later, earlier, permanent], {});
  assert.equal(proof.folder, true);
  assert.equal(proof.review, null);
});

test('references hash the fixed UTF-8 tuple and preserve all 256 bits', async () => {
  const actual = await officerRecordReferences('demo', 'board_files', westSeat, ['dossier-é', 'older'], digest);
  const independent = createHash('sha256').update(JSON.stringify(['rustnuts-officer-index', 1, 'demo', 'board_files', west.id, 'secretary', 'dossier-é'])).digest('base64url');
  assert.equal(actual.get('dossier-é'), independent);
  assert.equal(actual.get('dossier-é')?.length, 43);
  const reordered = await officerRecordReferences('demo', 'board_files', westSeat, ['older', 'dossier-é'], digest);
  assert.equal(reordered.get('dossier-é'), independent);
  const actions = await officerRecordReferences('demo', 'action_items', westSeat, ['dossier-é'], digest);
  assert.notEqual(actions.get('dossier-é'), independent);
});

test('live references normalise UUID case and a digest collision refuses the source', async () => {
  const id = '00000000-0000-4000-A000-00000000000A';
  const folder = { chapterId: '00000000-0000-4000-A000-00000000000B', role: 'secretary' } as const;
  const actual = await officerRecordReferences('live', 'board_files', folder, [id], digest);
  const lower = await officerRecordReferences('live', 'board_files', { ...folder, chapterId: folder.chapterId.toLowerCase() }, [id.toLowerCase()], digest);
  assert.deepEqual(actual, lower);
  await assert.rejects(officerRecordReferences('demo', 'action_items', westSeat, ['a', 'b'], () => digest('same')), /record references/);
});

test('viewer role proof is independent of invariant Treasurer access and holder duties', () => {
  const treasurer = stint('treasurer', 'treasurer', west.id, 'treasurer-member');
  const president = stint('president', 'president');
  const cover = stint('cover', 'president', west.id, 'covering-member', { actingUntil: '2026-12-04', covers: president.id });
  const target = { chapterId: west.id, role: 'treasurer' } as const;
  const rows = [treasurer, president, cover];
  const live = continuityAuthority(officer, target, rows, {});
  assert.equal(live.folder, true);
  assert.equal(live.review, true);
  assert.deepEqual(live.holders?.map(row => row.id), ['treasurer']);
  assert.equal(live.viewerRoleKey, null);
  const inclusive = continuityAuthority(officer, target, rows, { today: '2026-12-04' });
  const restored = continuityAuthority(officer, target, rows, { today: '2026-12-05' });
  assert.equal(typeof inclusive.viewerRoleKey, 'string');
  assert.equal(typeof restored.viewerRoleKey, 'string');
  assert.notEqual(inclusive.viewerRoleKey, restored.viewerRoleKey);
  const unrelated = continuityAuthority(officer, target, [
    president, treasurer, stint('other-acting', 'secretary', north.id, 'unrelated', { actingUntil: '2026-12-04' }),
  ], {});
  assert.equal(unrelated.viewerRoleKey, restored.viewerRoleKey);
});

test('a within-source collision preserves later private allocations for overlap checks', async () => {
  const allocations = new Set<string>();
  const ids = Array.from({ length: 33 }, (_, i) => 'paper-' + i);
  const later = createHash('sha256').update('later separate reference').digest('base64url');
  await assert.rejects(officerRecordReferences('demo', 'board_files', westSeat, ids, input => {
    const id = JSON.parse(input)[6];
    return digest(id === 'paper-32' ? 'later separate reference' : input.replace(/paper-[01]"/, 'paper-same"'));
  }, { allocated: reference => allocations.add(reference) }), /record references/);
  assert.equal(allocations.has(later), true);
  assert.equal(allocations.size, 32);
});
