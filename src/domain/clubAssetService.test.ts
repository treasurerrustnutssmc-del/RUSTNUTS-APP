import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { EMPTY_DATA } from '../data/clubContext';
import type { Member, Position } from './types';
import { assetDecision, projectDetail, projectRecords, serviceCue } from './clubAssets';
import { serviceDecision } from './clubAssetService';
import { BUS_ID, decisionOutcome, pageOf, parseDetail, visibleOutcome, type ServiceCommand, type Working, type Decision } from '../data/clubAssets/clubAssetContract';

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const day = '2026-12-04', at = day + 'T06:00:00Z';
const members: Member[] = ['board', 'custodian'].map(name => ({ id: name, fullName: name, roadName: null, chapterId: 'c', status: 'full', approval: 'approved', joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false }));
const positions: Position[] = [{ id: 'seat', memberId: 'board', chapterId: 'c', role: 'treasurer', startedOn: day, endedOn: null }];
function decision(actor: string, busMeter: {
  km: number;
  on: string;
} | null = null) {
  let n = 5;
  return assetDecision({ data: { ...EMPTY_DATA, members, positions }, identityIds: new Set(members.map(x => x.id)), blocks: [], labels: [], busMeter }, actor, at, () => id(n++));
}
const base: Working = {
subject: { id: id(1), source: 'managed', kind: 'vehicle', label: 'Training trailer', status: 'active', revision: 2, createdAt: at },
  position: { assetId: id(1), custodianId: 'custodian', place: 'store', holderId: null, returnOn: null, held: false, meterOn: null, meterKm: null }, offers: [], tasks: [], work: []
};
type ScenarioInput<C extends ServiceCommand> = C extends ServiceCommand ? Pick<C, 'op' | 'input'> : never;
function run(w: Working, d: Decision, draft: ScenarioInput<ServiceCommand>) {
  return serviceDecision(w, { requestId: id(2), assetId: w.subject!.id, expected: draft.op === 'set_work_cost' ? null : 2, ...draft } as ServiceCommand, d);
}
function ok(r: ReturnType<typeof run>) { assert.equal(r.kind, 'public'); return r; }
test('date and kilometre triggers use OR, with missing meter secondary to a due date', () => {
  for (const [on, km, meter, expected] of [
    [day, null, null, 'due'], ['2026-12-03', null, null, 'due'], ['2026-12-05', null, null, 'scheduled'],
    [day, 800, null, 'due'], [null, 800, null, 'needs_reading'], ['2026-12-05', 800, 800, 'due'], [null, 800, 799, 'scheduled'],
  ] as const)
    assert.equal(serviceCue(on, km, meter === null ? null : { km: meter, on: day }, day), expected);
});
test('operator price correction leaves the entire custodian traversal, reply and next unrelated write identical', () => {
  const board = decision('board'), keeper = decision('custodian');
  const logged = ok(run(base, keeper, { op: 'log_work', input: { type: 'repair', performedOn: day, note: 'Training stand', costCents: null } })).next;
  const second = ok(run(logged, keeper, { op: 'log_work', input: { type: 'inspection', performedOn: day, note: '', costCents: null } })).next;
  const workId = second.work[0].id;
  const cmd = { requestId: id(2), op: 'set_work_cost', expected: null, assetId: id(1), input: { workId, expectedCostVersion: 1, costCents: 0 } } as const;
  const corrected = serviceDecision(second, cmd, board);
  assert.equal(corrected.kind, 'cost');
  assert.equal(corrected.costVersion, 2);
  assert.equal(corrected.next.subject, second.subject);
  const q = { kind: 'records', mode: 'demo', actorId: 'custodian', read: id(8), cursor: null, limit: 1, day, assetId: id(1), stream: 'work', assetRevision: 2 } as const;
  const reads = (w: Working) => pageOf(q, projectRecords(w, [], keeper, 'work'));
  assert.deepEqual(reads(second), reads(corrected.next));
  assert.ok(reads(second).nextCursor);
  assert.deepEqual(projectDetail(second, keeper), projectDetail(corrected.next, keeper));
  assert.notDeepEqual(projectRecords(second, [], board, 'work'), projectRecords(corrected.next, [], board, 'work'));
  const edit = { op: 'flag', input: { type: 'damaged' } } as const;
  const plain = ok(run(second, decision('custodian'), edit)), priced = ok(run(corrected.next, decision('custodian'), edit));
  assert.deepEqual(plain.events, priced.events);
  assert.deepEqual(projectDetail(plain.next, keeper), projectDetail(priced.next, keeper));
  assert.deepEqual(visibleOutcome({ v: 1, requestId: id(2), op: 'set_work_cost', ok: true, assetId: id(1), workId, costVersion: 2 }, false, true), { v: 1, settled: true });
  assert.deepEqual(visibleOutcome({ v: 1, requestId: id(2), op: 'set_work_cost', ok: false, code: 'STALE' }, false, true), { v: 1, settled: true });
});
test('Bus uses only the supplied effective reading and keeps dated completion after reopening', () => {
  const w: Working = { ...base, position: null, subject: { ...base.subject!, id: BUS_ID, source: 'rusty_bus', kind: 'vehicle', label: 'Rusty Bus', status: 'active' } };
  const d = decision('board', { km: 900, on: '2019-01-01' });
  const added = ok(run(w, d, { op: 'add_task', input: { type: 'routine', dueOn: null, dueKm: 800, instruction: 'Training inspection' } })).next;
  assert.equal(projectDetail(added, d)?.leadCue, 'service_due');
  assert.equal(projectDetail(added, decision('board'))?.leadCue, 'reading_needed');
  assert.equal(projectDetail(added, d)?.place, null);
  assert.equal(run(added, d, { op: 'log_work', input: { type: 'repair', performedOn: day, note: '', costCents: null } }).kind, 'refused');
  const done = ok(run(added, d, { op: 'finish_task', input: { taskId: id(5), performedOn: '2026-12-02', note: 'Observed', costCents: null } }));
  assert.equal(done.next.work.length, 0);
  assert.equal(done.next.tasks[0].completionNote, 'Observed');
  const reopened = ok(run(done.next, d, { op: 'reopen', input: { taskId: id(5) } }));
  assert.equal(reopened.next.tasks[0].completionNote, null);
  assert.deepEqual(done.events[0].change, { kind: 'decision', on: '2026-12-02', reason: 'service_done' });
});
test('managed completion links one real work row, void reopens it, flags never manufacture work', () => {
  const d = decision('board');
  const added = ok(run(base, d, { op: 'add_task', input: { type: 'inspection', instruction: 'Check', dueKm: 0, dueOn: null } }));
  const taskId = added.next.tasks[0].id;
  const done = ok(run(added.next, d, { op: 'finish_task', input: { taskId, performedOn: day, note: '', costCents: 0 } }));
  assert.equal(done.next.work[0].taskId, taskId);
  assert.equal(run(done.next, d, { op: 'reopen', input: { taskId } }).kind, 'refused');
  const voided = ok(run(done.next, d, { op: 'void_work', input: { workId: done.next.work[0].id } }));
  assert.deepEqual(voided.events.map(e => e.action), ['void_work', 'reopen']);
  assert.equal(voided.next.tasks[0].state, 'open');
  const flag = ok(run(base, d, { op: 'flag', input: { type: 'other' } }));
  assert.equal(run(flag.next, d, { op: 'flag', input: { type: 'other' } }).kind, 'refused');
  const resolved = ok(run(flag.next, d, { op: 'resolve_flag', input: { taskId: flag.next.tasks[0].id, on: day, reason: 'found' } }));
  assert.equal(resolved.next.work.length, 0);
});

test('same-day role and Bus cue changes restart traversals only when visible and unavailable meters stay local', () => {
  const w: Working = { ...base, position: null, subject: { ...base.subject!, id: BUS_ID, source: 'rusty_bus', kind: 'vehicle', label: 'Rusty Bus', status: 'active' } };
  const d = decision('board', { km: 900, on: '2019-01-01' }), empty = decision('board', { km: 999, on: 'infinity' });
  const added = ok(run(w, d, { op: 'add_task', input: { type: 'routine', dueOn: null, dueKm: 800, instruction: 'Training' } })).next;
  const another = ok(run(added, d, { op: 'flag', input: { type: 'other' } })).next;
  const q = { kind: 'records', mode: 'demo', actorId: 'board', read: id(8), cursor: null, limit: 1, day, assetId: BUS_ID, stream: 'open', assetRevision: 2 } as const;
  const first = pageOf(q, projectRecords(another, [], d, 'open'));
  assert.throws(() => pageOf({ ...q, cursor: first.nextCursor }, projectRecords(another, [], empty, 'open')), /VIEW_CHANGED/);
  assert.equal(projectDetail(another, empty)?.meter, null);
  assert.equal(projectDetail(base, empty)?.id, id(1));
  const erasure = { id: id(14), assetId: BUS_ID, at, revision: 2, ordinal: 0, actorId: null, action: 'identity_removed', relatedId: null, change: { kind: 'none' } } as const;
  assert.deepEqual(projectRecords(another, [erasure], d, 'decisions'), []);
});
test('malformed service input is rejected before being dereferenced', () => {
  const bad = { assetId: id(1), requestId: id(2), expected: 2, op: 'log_work', input: null };
  assert.deepEqual(serviceDecision(base, bad as unknown as ServiceCommand, decision('board')), { kind: 'refused', code: 'INVALID' });
});

test('managed meters need actual monotonic readings unless an operator explicitly corrects them', () => {
  const keeper = decision('custodian'), board = decision('board');
  const logged = ok(run(base, keeper, { op: 'set_meter', input: { km: 100, on: day } }));
  for (const input of [{ km: 100, on: day }, { km: 99, on: day }, { km: 101, on: '2026-12-03' }, { km: 101, on: '2026-12-05' }])
    assert.equal(run(logged.next, keeper, { op: 'set_meter', input }).kind, 'refused');
  assert.equal(run(logged.next, keeper, { op: 'correct_meter', input: { km: null, on: null } }).kind, 'refused');
  const clear = ok(run(logged.next, board, { op: 'correct_meter', input: { km: null, on: null } }));
  assert.deepEqual(clear.events[0].change, { kind: 'reading', fromOn: day, fromKm: 100, toOn: null, toKm: null });
  assert.equal(projectDetail(clear.next, keeper)?.meter, null);
});
test('a same-day role or displayed name change invalidates the catalogue cursor', () => {
  const observer = decision('custodian'), rows = [base, { ...base, subject: { ...base.subject!, id: id(3) } }];
  const query = { kind: 'assets', mode: 'demo', actorId: 'custodian', read: id(8), cursor: null, limit: 1, day, filter: 'all', canAdd: false, canReadRetired: false } as const;
  const cards = rows.map(w => {
    const detail = projectDetail(w, observer)!;
    const { id, source, kind, label, revision, status, custodianLabel, holderLabel, mine, canReadHeldReturn, attention, leadCue } = detail;
    return { id, source, kind, label, revision, status, custodianLabel, holderLabel, mine, canReadHeldReturn, attention, leadCue };
  });
  const first = pageOf(query, cards), next = { ...query, cursor: first.nextCursor };
  assert.throws(() => pageOf({ ...next, canAdd: true, canReadRetired: true }, cards), /VIEW_CHANGED/);
  assert.throws(() => pageOf(next, cards.map(c => ({ ...c, custodianLabel: 'New directory name' }))), /VIEW_CHANGED/);
});


test('the exact same optimistic public command gets the same acknowledgement with and without a private price correction', () => {
  const board = decision('board'), keeper = decision('custodian');
  const work = ok(run(base, keeper, { op: 'log_work', input: { type: 'repair', performedOn: day, note: '', costCents: null } })).next.work[0];
  const original: Working = { ...base, subject: { ...base.subject!, revision: 3 }, work: [work] };
  const cost = { assetId: id(1), requestId: id(20), expected: null, op: 'set_work_cost', input: { workId: work.id, costCents: 0, expectedCostVersion: 1 } } as const;
  const change = serviceDecision(original, cost, board);
  assert.equal(change.kind, 'cost');
  assert.deepEqual(decisionOutcome(cost, change), { v: 1, requestId: id(20), assetId: id(1), op: 'set_work_cost', ok: true, workId: work.id, costVersion: 2 });
  const c = { op: 'set_meter', expected: 3, assetId: id(1), requestId: id(21), input: { km: 100, on: day } } as const;
  const ack = (w: Working) => decisionOutcome(c, serviceDecision(w, c, keeper));
  assert.deepEqual(ack(original), { v: 1, requestId: id(21), assetId: id(1), op: 'set_meter', ok: true, revision: 4 });
  assert.equal(JSON.stringify(ack(original)), JSON.stringify(ack(change.next)));
  const q = { kind: 'records', mode: 'demo', actorId: 'board', read: id(22), cursor: null, limit: 1, day, assetId: id(1), stream: 'work', assetRevision: 3 } as const;
  const other = { ...work, id: id(23) };
  const before = pageOf(q, projectRecords({ ...original, work: [work, other] }, [], board, 'work'));
  assert.throws(() => pageOf({ ...q, cursor: before.nextCursor }, projectRecords({ ...change.next, work: [...change.next.work, other] }, [], board, 'work')), /VIEW_CHANGED/);
});

for (const source of ['managed', 'rusty_bus'] as const) {
  test(source + ' reopens only flags whose reporter/category is free on that asset', () => {
    const operator = decision('board'), reporter = decision('custodian');
    const start: Working = source === 'managed' ? base : { ...base, subject: { id: BUS_ID, label: 'Rusty Bus', kind: 'vehicle', source, status: 'active', createdAt: at, revision: 2 }, position: null };
    const flagged = ok(run(start, reporter, { op: 'flag', input: { type: 'damaged' } })).next;
    const taskId = flagged.tasks[0].id;
    const closed = ok(source === 'managed' ? run(flagged, operator, { op: 'resolve_flag', input: { taskId, on: day, reason: 'checked' } }) :
      run(flagged, operator, { op: 'dismiss', input: { taskId, reason: 'duplicate' } })).next;
    const again = ok(run(closed, reporter, { op: 'flag', input: { type: 'damaged' } })).next;
    assert.notEqual(again.tasks[1].id, taskId);
    assert.deepEqual(run(again, operator, { op: 'reopen', input: { taskId } }), { kind: 'refused', code: 'STATE' });
    assert.equal(projectDetail(again, operator)?.actions.includes('reopen'), false);
    for (const change of [{ type: 'missing_part' as const }, { authorId: 'board' }, { authorId: null }]) {
      const other: Working = { ...again, tasks: again.tasks.map(t => t.kind === 'flag' && t.state === 'open' ? { ...t, ...change } : t) };
      assert.equal(run(other, operator, { op: 'reopen', input: { taskId } }).kind, 'public');
      assert.ok(projectDetail(other, operator)?.actions.includes('reopen'));
    }
    const anotherClosed = closed.tasks[0];
    if (anotherClosed.kind !== 'flag') assert.fail('expected a closed flag');
    const mixed: Working = { ...again, tasks: [...again.tasks, { ...anotherClosed, id: id(70), type: 'missing_part' }] };
    assert.ok(projectDetail(mixed, operator)?.actions.includes('reopen'));
    assert.equal(run(mixed, operator, { op: 'reopen', input: { taskId: id(70) } }).kind, 'public');
    const scrubbed: Working = { ...again, tasks: again.tasks.map(t => ({ ...t, authorId: null })) };
    assert.equal(run(scrubbed, operator, { op: 'reopen', input: { taskId } }).kind, 'public');
  });
}

test('an external service operator has staff scope and no held-return or handover relationship', () => {
  const bus: Working = { ...base, position: null, subject: { ...base.subject!, id: BUS_ID, label: 'Rusty Bus', source: 'rusty_bus', kind: 'vehicle', status: 'active' } };
  const asset = projectDetail(bus, decision('board'))!;
  const reply = { v: 1, read: id(40), day, assetId: BUS_ID, asset };
  assert.deepEqual(parseDetail(reply, BUS_ID, reply.read).asset?.viewer, { operator: true, staff: true, holder: false, pendingRole: 'none' });
  assert.equal(asset.canReadHeldReturn, false);
  for (const corrupt of [{ canReadHeldReturn: true }, { viewer: { ...asset.viewer, staff: false } }, { viewer: { ...asset.viewer, holder: true } }, { viewer: { ...asset.viewer, pendingRole: 'sender' } }])
    assert.throws(() => parseDetail({ ...reply, asset: { ...asset, ...corrupt } }, BUS_ID, reply.read), /INVALID/);
});
