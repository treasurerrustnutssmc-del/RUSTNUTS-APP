import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildDemoData } from './demoData';
import { createDemoGuestPassSource } from './demoGuestPassSource';
import { createDemoHomeSafeLifetime } from './homeSafeLifetime';
import { createDemoOfficerContinuityReader, createOfficerContinuityReader, sameContinuityEvidence, type ContinuitySources } from './officerContinuitySource';
import type { ActionItem, BoardFile, ClubData, Position } from '../domain/types';

const now = '2026-12-04T02:00:00Z';
const club = buildDemoData(new Date(now));
const chapter = club.chapters.find(row => row.slug === 'west')!;
const other = club.chapters.find(row => row.slug === 'north')!;
const seat = { chapterId: chapter.id, role: 'secretary' } as const;
const info = { chapterId: null, role: null } as const;
const actor = { ...club.members[0], chapterId: chapter.id, approval: 'approved', status: 'full' } as const;
const owner = club.members.find(row => row.id !== actor.id)!;
const positions: Position[] = [{ id: 'seat', memberId: actor.id, chapterId: chapter.id, role: 'secretary', startedOn: '2026-01-01', endedOn: null }];
const file: BoardFile = {
  id: 'paper', chapterId: chapter.id, role: 'secretary', name: 'Private minute.pdf',
  addedAt: now, path: 'private/storage/path', sizeBytes: 900, addedBy: actor.id,
};
const action: ActionItem = {
  id: 'action', chapterId: chapter.id, meetingId: 'meeting', title: 'Owned by another person',
  ownerId: owner.id, dueOn: '2026-12-05', doneOn: null,
};
const digest = async (text: string) => createHash('sha256').update(text, 'utf8').digest('base64');
const noop = () => {};
const named = (ids: readonly string[]) => new Map(ids.map(id => [id, { fullName: '', roadName: id === actor.id ? 'Secretary' : 'Action owner' }]));

function fixture(change: Partial<ContinuitySources> = {}) {
  const calls = { actions: 0, authority: 0 };
  const sources: ContinuitySources = {
    authority: async () => { calls.authority++; return { member: actor, chapter, positions, day: {} }; },
    files: async () => [file],
    actions: async () => { calls.actions++; return [action]; },
    names: async ids => named(ids),
    ...change,
  };
  const reader = createOfficerContinuityReader({ dataset: 'demo', open: async () => sources, digest, now: () => now });
  return { reader, calls, sources };
}

test('source validates each checked row and never assigns an action to the selected seat', async () => {
  const item = { ...action, secret_ballot: 'private-ballot' };
  const { reader } = fixture({
    actions: async () => [item, { ...action, id: 'closed', doneOn: '2026-12-02' },
      { ...action, id: 'out-of-scope-owned', chapterId: other.id, ownerId: actor.id },
      { ...action, id: 'national-owned', chapterId: null, ownerId: actor.id }],
  });
  const result = await reader.read(seat, noop);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.actions.kind, 'checked');
  assert.equal(result.actions.rows[0]?.ownerName, 'Action owner');
  assert.equal(result.actions.rows[0]?.title, action.title);
  assert.equal(result.actions.rows.length, 1);
  const received = JSON.stringify(result);
  for (const forbidden of ['private-ballot', file.path, 'out-of-scope-owned', 'national-owned', 'secret_ballot']) {
    assert.equal(received.includes(forbidden), false);
  }
});

test('a national seat reads national action items and never chapter items', async () => {
  const { reader } = fixture({
    authority: async () => ({ member: actor, chapter: null, day: {}, positions: [
      { ...positions[0], role: 'nec_secretary', chapterId: null },
    ] }),
    files: async () => [],
    actions: async () => [action, { ...action, id: 'national', title: 'National action', chapterId: null }],
  });
  const result = await reader.read({ chapterId: null, role: 'nec_secretary' }, noop);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.actions.kind, 'checked');
  assert.deepEqual(result.actions.rows.map(row => row.title), ['National action']);
});

test('scope exclusion and Club info never dispatch the business source', async () => {
  const excluded = fixture({ authority: async () => ({ member: actor, chapter: other, positions, day: {} }), files: async () => [] });
  const result = await excluded.reader.read({ chapterId: other.id, role: 'secretary' }, noop);
  assert.equal(result.kind, 'allowed');
  assert.deepEqual(result.actions, { kind: 'outsideAccess' });
  assert.equal(excluded.calls.actions, 0);
  const shared = fixture({ authority: async () => ({ member: actor, chapter: null, positions, day: {} }), files: async () => [] });
  const clubInfo = await shared.reader.read(info, noop);
  assert.equal(clubInfo.kind, 'allowed');
  assert.deepEqual(clubInfo.actions, { kind: 'inapplicable' });
  assert.deepEqual(clubInfo.duties, { kind: 'inapplicable' });
  assert.equal(shared.calls.actions, 0);
});

test('denied, missing evidence, retired and forged reads publish no private results', async () => {
  const denied = fixture({ authority: async () => ({ member: { ...actor, approval: 'suspended' }, chapter, positions: [], day: {} }) });
  const missing = fixture({ authority: async () => ({ member: null, chapter, positions, day: {} }) });
  const { reader, calls } = fixture();
  assert.deepEqual(await denied.reader.read(seat, noop), { kind: 'denied' });
  assert.deepEqual(await missing.reader.read(seat, noop), { kind: 'unconfirmed' });
  assert.deepEqual(await reader.read(seat, () => { throw new Error('retired'); }), { kind: 'retired' });
  assert.deepEqual(await reader.read({ chapterId: chapter.id, role: 'officer' }, noop), { kind: 'invalidFolder' });
  assert.deepEqual(calls, { actions: 0, authority: 0 });
});

for (const pass of [1, 2]) {
  test('source failures leave checked siblings on pass ' + pass, async () => {
    for (const source of ['files', 'actions', 'duties'] as const) {
      let seen = 0;
      const interrupt = <T>(rows: T) => {
        if (++seen === pass) throw new Error('private failure detail');
        return rows;
      };
      const { reader } = fixture({
        ...(source === 'files' && { files: async () => interrupt([file]) }),
        ...(source === 'actions' && { actions: async () => interrupt([action]) }),
        ...(source === 'duties' && { names: async ids => ids.includes(actor.id) ? interrupt(named(ids)) : named(ids) }),
      });
      const result = await reader.read(seat, noop);
      assert.equal(result.kind, 'allowed');
      assert.equal(result[source].kind, 'unavailable');
      assert.equal(result[source === 'files' ? 'actions' : 'files'].kind, 'checked');
      assert.equal(JSON.stringify(result).includes('private failure detail'), false);
    }
  });
}

test('owner query failure differs from a successful lookup missing a name', async () => {
  const failed = fixture({ names: async ids => { if (ids.includes(owner.id)) throw new Error(); return named(ids); } });
  const missing = fixture({ names: async ids => ids.includes(owner.id) ? new Map() : named(ids) });
  const failure = await failed.reader.read(seat, noop);
  const omitted = await missing.reader.read(seat, noop);
  assert.equal(failure.kind, 'allowed');
  assert.equal(failure.actions.kind, 'unavailable');
  assert.equal(omitted.kind, 'allowed');
  assert.equal(omitted.actions.kind, 'checked');
  assert.equal(omitted.actions.rows[0]?.ownerName, null);
});

test('missing duty holder name is a checked holder and a confirmed vacancy has no holder', async () => {
  const missing = await fixture({ names: async () => new Map() }).reader.read(seat, noop);
  const vacant = await fixture({
    authority: async () => ({ member: actor, chapter, day: {}, positions: [{ ...positions[0], role: 'treasurer' }] }),
  }).reader.read(seat, noop);
  assert.equal(missing.kind, 'allowed');
  assert.equal(missing.duties.kind, 'checked');
  assert.deepEqual(missing.duties.rows, [{ name: null, acting: false }]);
  assert.equal(vacant.kind, 'allowed');
  assert.equal(vacant.duties.kind, 'checked');
  assert.deepEqual(vacant.duties.rows, []);
});

test('pass-two changes discard only their source and invalidate every prior complete capture', async () => {
  for (const changed of ['duties', 'files', 'actions'] as const) {
    const { reader, sources } = fixture();
    const retained = await reader.read(seat, noop);
    assert.equal(retained.kind, 'allowed');
    const stable = await reader.read(seat, noop);
    assert.equal(sameContinuityEvidence(retained, stable), true);
    let seen = 0;
    if (changed === 'duties') sources.names = async ids => ids.includes(actor.id) && ++seen === 2 ? new Map([[actor.id, { fullName: 'Renamed', roadName: null }]]) : named(ids);
    if (changed === 'files') sources.files = async () => [{ ...file, name: ++seen === 2 ? 'New.pdf' : file.name }];
    if (changed === 'actions') sources.actions = async () => [{ ...action, title: ++seen === 2 ? 'New assignment note' : action.title }];
    const result = await reader.read(seat, noop);
    assert.equal(result.kind, 'allowed');
    assert.deepEqual(result[changed], { kind: 'changed' });
    assert.equal(result[changed === 'files' ? 'actions' : 'files'].kind, 'checked');
    assert.equal(sameContinuityEvidence(retained, stable), false);
  }
});

test('a file-only reference collision preserves an unrelated checked action', async () => {
  const { sources } = fixture({ files: async () => [file, { ...file, id: 'same-reference' }] });
  const reader = createOfficerContinuityReader({ dataset: 'demo', open: async () => sources, digest: text => digest(JSON.parse(text)[3] === 'board_files' ? 'same files' : text), now: () => now });
  const result = await reader.read(seat, noop);
  assert.equal(result.kind, 'allowed');
  assert.deepEqual(result.files, { kind: 'unavailable', reason: 'references' });
  assert.equal(result.actions.kind, 'checked');
});

test('references stay attached to their records through deterministic sorting', async () => {
  const { reader } = fixture({
    files: async () => [{ ...file, id: 'b', name: 'B' }, { ...file, id: 'a', name: 'A' },
      { ...file, id: 'c', name: 'C', addedAt: '2026-12-05T02:00:00Z' }],
    actions: async () => [{ ...action, id: 'later', title: 'Later' }, { ...action, id: 'unknown', title: 'Unknown', dueOn: null },
      { ...action, id: 'earlier-b', title: 'Earlier B', dueOn: '2026-12-04' },
      { ...action, id: 'earlier-a', title: 'Earlier A', dueOn: '2026-12-04' }],
  });
  const result = await reader.read(seat, noop);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'checked');
  assert.equal(result.actions.kind, 'checked');
  assert.deepEqual(result.files.rows.map(row => row.name), ['C', 'A', 'B']);
  assert.deepEqual(result.actions.rows.map(row => row.title), ['Earlier A', 'Earlier B', 'Later', 'Unknown']);
  assert.equal(new Set(result.files.rows.map(row => row.reference)).size, 3);
});

test('demo reads the accepted store and retiring the active persona defeats same-ID revival', async () => {
  const data: ClubData = { ...club, members: [actor, owner], positions, boardFiles: [file], actionItems: [action] };
  const store = createDemoGuestPassSource(data);
  const lifetime = createDemoHomeSafeLifetime(actor, data.members);
  let retireDuringDigest = false;
  const reader = createDemoOfficerContinuityReader({
    source: store, lifetime, now: () => now,
    digest: value => {
      if (retireDuringDigest) { lifetime.select(owner.id); lifetime.select(actor.id); }
      return digest(value);
    },
  });
  store.publish({ ...data, boardFiles: [{ ...file, name: 'Accepted after the mount.pdf' }] });
  const result = await reader.read(seat, noop);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.files.kind, 'checked');
  assert.equal(result.files.rows[0]?.name, 'Accepted after the mount.pdf');
  let notifications = 0;
  const unsubscribe = reader.subscribe(() => { notifications++; });
  retireDuringDigest = true;
  assert.deepEqual(await reader.read(seat, noop), { kind: 'retired' });
  unsubscribe();
  assert.ok(notifications > 0);
  assert.equal(sameContinuityEvidence(result, result), false);
});

test('accepted demo actions follow the restored holder after the acting cover has expired', async () => {
  const president: Position = { ...positions[0], id: 'president', role: 'president' };
  const cover: Position = { ...president, id: 'cover', memberId: owner.id, covers: president.id, actingUntil: '2026-12-03' };
  const item = { ...action, chapterId: other.id };
  const data: ClubData = { ...club, members: [actor, owner], positions: [president, cover], actionItems: [item] };
  const reader = createDemoOfficerContinuityReader({
    source: createDemoGuestPassSource(data), lifetime: createDemoHomeSafeLifetime(actor, data.members), now: () => now, digest,
  });
  const result = await reader.read({ chapterId: other.id, role: 'secretary' }, noop);
  assert.equal(result.kind, 'allowed');
  assert.equal(result.actions.kind, 'checked');
  assert.deepEqual(result.actions.rows.map(row => row.title), [action.title]);
});

test('an unavailable refresh permanently invalidates a previous complete capture', async () => {
  const { reader, sources } = fixture();
  const complete = await reader.read(seat, noop);
  sources.files = async () => { throw new Error('unavailable'); };
  const incomplete = await reader.read(seat, noop);
  assert.equal(incomplete.kind, 'allowed');
  assert.equal(incomplete.files.kind, 'unavailable');
  sources.files = async () => [file];
  const recovered = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(complete, recovered), false);
});

test('a role change retires the earlier capture even when the same sections remain authorised', async () => {
  const holder = { ...positions[0], memberId: owner.id };
  const firstRole = { ...positions[0], id: 'viewer-role', role: 'treasurer' } as const;
  let current: Position[] = [holder, firstRole];
  const { reader } = fixture({ authority: async () => ({ member: actor, chapter, day: {}, positions: current }) });
  const previous = await reader.read(seat, noop);
  current = [holder, { ...firstRole, role: 'vice_president' }];
  const latest = await reader.read(seat, noop);
  assert.equal(previous.kind, 'allowed');
  assert.equal(latest.kind, 'allowed');
  assert.equal(latest.duties.kind, 'checked');
  assert.equal(latest.files.kind, 'checked');
  assert.equal(latest.actions.kind, 'checked');
  assert.equal(sameContinuityEvidence(previous, latest), false);
});

test('observed failure revokes a retained capture before a superseding recovery publishes', async () => {
  const { reader, sources } = fixture();
  let focused = true;
  const guard = () => { if (!focused) throw new Error('Focus retired'); };
  const retained = await reader.read(seat, guard);
  assert.equal(sameContinuityEvidence(retained, retained), true);

  const initialNames = sources.names;
  let inDutyLookup!: () => void, releaseDutyLookup!: () => void;
  const observed = new Promise<void>(resolve => { inDutyLookup = resolve; });
  const paused = new Promise<void>(resolve => { releaseDutyLookup = resolve; });
  sources.files = async () => { throw new Error('Offline'); };
  sources.names = async ids => {
    if (ids.includes(actor.id)) { inDutyLookup(); await paused; }
    return initialNames(ids);
  };
  const incomplete = reader.read(seat, guard);
  await observed;
  try {
    assert.equal(sameContinuityEvidence(retained, retained), false);
    sources.files = async () => [file];
    sources.names = initialNames;
    const recovered = await reader.read(seat, guard);
    assert.equal(sameContinuityEvidence(retained, recovered), false);
    const confirmed = await reader.read(seat, guard);
    assert.equal(sameContinuityEvidence(recovered, confirmed), true);
    focused = false;
    assert.equal(sameContinuityEvidence(recovered, confirmed), false);
  } finally { releaseDutyLookup(); }
  assert.equal((await incomplete).kind, 'retired');
});

test('a transient successful record change also revokes retained evidence before supersession', async () => {
  const { reader, sources } = fixture();
  const retained = await reader.read(seat, noop);
  sources.files = async () => [{ ...file, name: 'A different document.pdf' }];
  const initialNames = sources.names;
  let inDutyLookup!: () => void, releaseDutyLookup!: () => void;
  const observed = new Promise<void>(resolve => { inDutyLookup = resolve; });
  const paused = new Promise<void>(resolve => { releaseDutyLookup = resolve; });
  sources.names = async ids => {
    if (ids.includes(actor.id)) { inDutyLookup(); await paused; }
    return initialNames(ids);
  };
  const changedRead = reader.read(seat, noop);
  await observed;
  try {
    assert.equal(sameContinuityEvidence(retained, retained), false);
    sources.files = async () => [file];
    sources.names = initialNames;
    const recovered = await reader.read(seat, noop);
    assert.equal(sameContinuityEvidence(retained, recovered), false);
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
  } finally { releaseDutyLookup(); }
  assert.equal((await changedRead).kind, 'retired');
});

test('one shared file and action digest suppresses both sections and any earlier matching data', async () => {
  const { sources } = fixture();
  let collide = false;
  const reader = createOfficerContinuityReader({
    dataset: 'demo', open: async () => sources, digest: text => digest(collide ? 'same' : text), now: () => now,
  });
  const retained = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(retained, retained), true);
  collide = true;
  const conflicted = await reader.read(seat, noop);
  assert.equal(conflicted.kind, 'allowed');
  assert.equal(conflicted.duties.kind, 'checked');
  assert.deepEqual(conflicted.files, { kind: 'unavailable', reason: 'references' });
  assert.deepEqual(conflicted.actions, { kind: 'unavailable', reason: 'references' });
  assert.equal(sameContinuityEvidence(retained, retained), false);
  assert.equal(sameContinuityEvidence(conflicted, conflicted), false);
  collide = false;
  const recovered = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(retained, recovered), false);
  assert.equal(sameContinuityEvidence(recovered, recovered), true);
});

test('accepted demo rejects explicit null and keeps an absent legacy collection checked empty', async () => {
  const legacy: ClubData = { ...club, members: [actor, owner], positions, boardFiles: undefined, actionItems: undefined };
  const source = createDemoGuestPassSource(legacy);
  const reader = createDemoOfficerContinuityReader({ source, lifetime: createDemoHomeSafeLifetime(actor, legacy.members), now: () => now, digest });
  const complete = await reader.read(seat, noop);
  assert.equal(complete.kind, 'allowed');
  assert.equal(complete.files.kind, 'checked');
  assert.equal(complete.actions.kind, 'checked');
  assert.deepEqual(complete.files.rows, []);
  assert.deepEqual(complete.actions.rows, []);
  for (const [property, section] of [['boardFiles', 'files'], ['actionItems', 'actions']] as const) {
    source.publish({ ...legacy, [property]: null } as unknown as ClubData);
    const failed = await reader.read(seat, noop);
    assert.equal(failed.kind, 'allowed');
    assert.deepEqual(failed[section], { kind: 'unavailable', reason: 'read' });
    assert.equal(failed[section === 'files' ? 'actions' : 'files'].kind, 'checked');
    assert.equal(sameContinuityEvidence(complete, failed), false);
  }
  source.publish(legacy);
  const recovered = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(complete, recovered), false);
  assert.equal(sameContinuityEvidence(recovered, recovered), true);
});

test('accepted demo rejects corrupt selected files and malformed actions before filtering', async () => {
  const valid: ClubData = { ...club, members: [actor, owner], positions, boardFiles: [file], actionItems: [action] };
  const source = createDemoGuestPassSource(valid);
  const reader = createDemoOfficerContinuityReader({ source, lifetime: createDemoHomeSafeLifetime(actor, valid.members), now: () => now, digest });
  for (const fault of [
    { boardFiles: [{ ...file, addedAt: '2026-02-30T02:00:00Z' }] },
    { boardFiles: [{ ...file, name: undefined }] },
    { boardFiles: [{ ...file, role: 'forged' }] },
    { boardFiles: {} },
  ]) {
    source.publish({ ...valid, ...fault } as unknown as ClubData);
    const result = await reader.read(seat, noop);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.files.kind, 'unavailable');
    assert.equal(result.actions.kind, 'checked');
  }
  for (const fault of [
    { actionItems: [{ ...action, chapterId: other.id, dueOn: '2026-02-30' }] },
    { actionItems: [{ ...action, doneOn: '2026-13-04' }] },
    { actionItems: [{ ...action, ownerId: null }] },
    { actionItems: [{ ...action, title: '  ' }] },
    { actionItems: [{ ...action, meetingId: undefined }] },
    { actionItems: {} },
  ]) {
    source.publish({ ...valid, ...fault } as unknown as ClubData);
    const result = await reader.read(seat, noop);
    assert.equal(result.kind, 'allowed');
    assert.equal(result.actions.kind, 'unavailable');
    assert.equal(result.files.kind, 'checked');
  }
});

function stagePause() {
  let reached!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { reached = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  return { entered, release, hold: () => { reached(); return held; } };
}

test('a changed action title revokes its capture while the owner lookup is pending', async () => {
  const { reader, sources } = fixture();
  const before = await reader.read(seat, noop);
  const wait = stagePause();
  const oldNames = sources.names;
  assert.equal(sameContinuityEvidence(before, before), true);
  sources.actions = async () => [{ ...action, title: 'Different title' }];
  sources.names = async ids => { await wait.hold(); return oldNames(ids); };
  const pending = reader.read(seat, noop);
  await wait.entered;
  try {
    assert.equal(sameContinuityEvidence(before, before), false);
    sources.actions = async () => [action];
    sources.names = oldNames;
    const recovered = await reader.read(seat, noop);
    assert.equal(sameContinuityEvidence(before, recovered), false);
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
  } finally { wait.release(); }
  assert.equal((await pending).kind, 'retired');
});

for (const stage of ['file ID', 'resolved owner name'] as const) {
  test('a changed ' + stage + ' retires the previous capture before hashing completes', async () => {
    const { sources } = fixture();
    const wait = stagePause();
    const oldNames = sources.names;
    const target = stage === 'file ID' ? 'board_files' : 'action_items';
    let hold = false;
    const reader = createOfficerContinuityReader({
      dataset: 'demo', open: async () => sources, now: () => now,
      digest: async input => {
        if (hold && JSON.parse(input)[3] === target) await wait.hold();
        return digest(input);
      },
    });
    const before = await reader.read(seat, noop);
    assert.equal(sameContinuityEvidence(before, before), true);
    if (stage === 'file ID') sources.files = async () => [{ ...file, id: 'replacement' }];
    else sources.names = async ids => ids.includes(owner.id)
      ? new Map([[owner.id, { fullName: 'Different owner name', roadName: null }]]) : oldNames(ids);
    hold = true;
    const pending = reader.read(seat, noop);
    await wait.entered;
    try {
      assert.equal(sameContinuityEvidence(before, before), false);
      hold = false;
      sources.files = async () => [file];
      sources.names = oldNames;
      const recovered = await reader.read(seat, noop);
      assert.equal(sameContinuityEvidence(before, recovered), false);
      assert.equal(sameContinuityEvidence(recovered, recovered), true);
    } finally { wait.release(); }
    assert.equal((await pending).kind, 'retired');
  });
}

test('a file collision overlapping the action digest suppresses both public reference sections', async () => {
  const { sources } = fixture({ files: async () => [file, { ...file, id: 'second-file' }] });
  let collide = false;
  const reader = createOfficerContinuityReader({
    dataset: 'demo', open: async () => sources, now: () => now, digest: input => digest(collide ? 'all share this' : input),
  });
  const before = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(before, before), true);
  collide = true;
  const conflicted = await reader.read(seat, noop);
  assert.equal(conflicted.kind, 'allowed');
  assert.deepEqual(conflicted.files, { kind: 'unavailable', reason: 'references' });
  assert.deepEqual(conflicted.actions, { kind: 'unavailable', reason: 'references' });
  assert.equal(conflicted.duties.kind, 'checked');
  assert.equal(sameContinuityEvidence(before, before), false);
  assert.equal(sameContinuityEvidence(conflicted, conflicted), false);
  collide = false;
  const recovered = await reader.read(seat, noop);
  assert.equal(sameContinuityEvidence(before, recovered), false);
  assert.equal(sameContinuityEvidence(recovered, recovered), true);
});

for (const failure of ['rejection', 'validation failure'] as const) {
  test('a digest ' + failure + ' retires the capture while another digest remains pending', async () => {
    const second = { ...file, id: 'second-file' };
    const { sources } = fixture({ files: async () => [file, second] });
    const sibling = stagePause();
    let interrupt = false;
    const reader = createOfficerContinuityReader({
      dataset: 'demo', open: async () => sources, now: () => now,
      digest: async input => {
        if (interrupt) {
          const id = JSON.parse(input)[6];
          if (id === file.id) {
            if (failure === 'rejection') throw new Error('Synthetic digest failure');
            return 'not valid Base64';
          }
          if (id === second.id) await sibling.hold();
        }
        return digest(input);
      },
    });
    const before = await reader.read(seat, noop);
    assert.equal(sameContinuityEvidence(before, before), true);
    interrupt = true;
    const pending = reader.read(seat, noop);
    await sibling.entered;
    // Let rejection/validation handlers run while the second digest is still held.
    await new Promise<void>(resolve => setImmediate(resolve));
    let recovered;
    try {
      assert.equal(sameContinuityEvidence(before, before), false);
      interrupt = false;
      recovered = await reader.read(seat, noop);
      assert.equal(sameContinuityEvidence(before, recovered), false);
      assert.equal(sameContinuityEvidence(recovered, recovered), true);
    } finally { sibling.release(); }
    assert.equal((await pending).kind, 'retired');
    assert.equal(sameContinuityEvidence(recovered, recovered), true);
  });
}
