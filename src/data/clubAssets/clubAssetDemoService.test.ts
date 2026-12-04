import { busProjectionMatrix, serviceProjectionMatrix } from '../clubAssetsParity.testkit';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { EMPTY_DATA } from '../clubContext';
import type { Member, Position } from '../../domain/types';
import { createClubAssetDemo } from './clubAssetDemo';
import { BUS_ID, parseCommand, parseDetail, parsePage, recordAccessOf, type AssetDraft, type AssetStream } from './clubAssetContract';

const day = '2026-12-04', guard = () => { }, read = randomUUID(), q = { read, cursor: null, limit: 50 };
function fixture() {
  const members: Member[] = ['board', 'other', 'keeper', 'reader'].map(id => ({
    id, fullName: id, roadName: null, chapterId: 'west', status: 'full', approval: 'approved',
    joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false,
  }));
  const positions: Position[] = [{ id: 'seat', memberId: 'board', role: 'treasurer', chapterId: 'west', startedOn: day, endedOn: null },
  { id: 'second', memberId: 'other', role: 'secretary', chapterId: 'west', startedOn: day, endedOn: null }];
  const raw = { actorId: 'board', data: { ...EMPTY_DATA, members, positions }, identityIds: new Set(members.map(m => m.id)), blocks: [], labels: [], busMeter: null };
  const io = {
    rawContext: () => ({ ...raw, data: { ...raw.data } }), now: () => day + 'T01:00:00Z', newId: randomUUID,
    digest: async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  };
  const store = createClubAssetDemo(io);
  const a = randomUUID();
  const apply = (draft: AssetDraft, key: string = randomUUID()) => store.apply(parseCommand({ ...draft, requestId: key }, 'demo'), guard);
  const detail = async (asset: string = a) => parseDetail(await store.detail(asset, read, guard), asset, read);
  async function records(stream: AssetStream, asset: string = a) {
    const access = recordAccessOf(await detail(asset));
    return parsePage(await store.records(asset, stream, q, guard), { kind: 'records', mode: 'demo', actorId: raw.actorId, assetId: asset, stream, assetRevision: access.assetRevision, ...q }, access);
  }
  return { raw, store, io, a, apply, detail, records };
}
test('one queue completes, masks, privately corrects, voids and recompletes the same task', async () => {
  const { raw, store, a: assetId, apply, detail, records } = fixture();
  await apply({ assetId, op: 'register', expected: null, input: { kind: 'vehicle', label: 'Training van' } });
  await apply({ assetId, op: 'appoint', expected: 1, input: { memberId: 'keeper' } });
  const schedule = { type: 'routine' as const, instruction: 'Inspect belt', dueOn: null, dueKm: 800 };
  const added = await apply({ assetId, op: 'add_task', expected: 2, input: schedule });
  assert.ok('revision' in added && added.revision === 3, JSON.stringify(added));
  assert.equal((await detail()).asset?.needsReading, 1);
  await apply({ assetId, op: 'set_meter', expected: 3, input: { on: day, km: 800 } });
  assert.equal((await detail()).asset?.dueServices, 1);
  const taskId = (await records('open')).items[0].id;
  raw.actorId = 'reader';
  const open = (await records('open')).items[0];
  assert.ok(open.tag === 'task' && open.instruction === null);
  raw.actorId = 'keeper';
  const finish = { assetId, op: 'finish_task' as const, expected: 4, input: { taskId, performedOn: day, note: 'Synthetic note', costCents: 0 } };
  assert.deepEqual((await apply(finish) as { code: string }).code, 'UNAVAILABLE');
  const noCost = { ...finish, input: { ...finish.input, costCents: null } }, key = randomUUID();
  const success = await apply(noCost, key);
  assert.ok('revision' in success && success.revision === 5);
  assert.deepEqual(await apply(noCost, key), success);
  const before = await records('work'), row = before.items[0];
  assert.ok(row.tag === 'work');
  assert.deepEqual(row.cost, { visibility: 'hidden' });
  const beforeDetail = await detail();
  let notices = 0;
  store.subscribe(() => notices++, guard);
  raw.actorId = 'other';
  const cost = { assetId, op: 'set_work_cost' as const, expected: null, input: { workId: row.id, expectedCostVersion: 1, costCents: 0 } };
  let operatorNotices = 0;
  store.subscribe(() => operatorNotices++, guard);
  const k = randomUUID(), saved = await apply(cost, k);
  assert.ok('costVersion' in saved && saved.costVersion === 2);
  assert.deepEqual(await apply(cost, k), saved);
  assert.equal(operatorNotices, 1);
  const priced = (await records('work')).items[0];
  assert.ok(priced.tag === 'work');
  assert.deepEqual(priced.cost, { visibility: 'operator', cents: 0, costVersion: 2 });
  raw.actorId = 'keeper';
  assert.deepEqual(await detail(), beforeDetail);
  assert.deepEqual(await records('work'), before);
  assert.equal(notices, 0);
  await apply({ assetId, op: 'set_meter', expected: 5, input: { on: day, km: 801 } });
  assert.equal(notices, 1);
  raw.actorId = 'board';
  await apply({ assetId, op: 'void_work', expected: 6, input: { workId: row.id } });
  assert.equal((await records('open')).items[0].id, taskId);
  await apply({ ...noCost, expected: 7 });
  assert.equal((await records('work')).items.length, 2);
  store.eraseAccount('keeper');
  const work = (await records('work')).items;
  assert.ok(work.some(r => r.tag === 'work' && r.voided && r.note === null));
  assert.equal((await detail()).asset?.label, 'Training van');
});
test('Bus completion and reopen preserve dated decisions and isolate ordinary access', async () => {
  const { raw, apply, detail, records, store } = fixture(), assetId = BUS_ID;
  await apply({ assetId, op: 'add_task', expected: 1, input: { type: 'inspection', instruction: 'Synthetic instruction', dueOn: day, dueKm: null } });
  const service = (await records('open', assetId)).items[0];
  assert.ok(service);
  raw.actorId = 'other';
  await apply({ assetId, op: 'finish_task', expected: 2, input: { taskId: service.id, performedOn: '2026-12-01', note: 'Other writer', costCents: null } });
  assert.equal((await records('closed', assetId)).items.length, 1);
  raw.actorId = 'board';
  store.eraseAccount('other');
  const completed = (await records('closed', assetId)).items[0];
  assert.ok(completed.tag === 'task');
  assert.equal(completed.completionNote, null);
  assert.equal(completed.instruction, 'Synthetic instruction');
  await apply({ assetId, op: 'reopen', expected: 4, input: { taskId: service.id } });
  const events = (await records('decisions', assetId)).items;
  assert.ok(events.some(e => e.tag === 'event' && e.action === 'finish_task' && e.change.on === '2026-12-01' && e.actorLabel === 'Former member'));
  assert.ok(events.some(e => e.tag === 'event' && e.action === 'reopen' && e.change.on === day));
  raw.actorId = 'reader';
  await assert.rejects(records('decisions', assetId), /UNAVAILABLE/);
  await assert.rejects(records('work', assetId), /UNAVAILABLE/);
  assert.equal((await detail(assetId)).asset?.dueServices, 1);
  raw.actorId = 'board';
  await apply({ assetId, op: 'finish_task', expected: 5, input: { taskId: service.id, performedOn: day, note: '', costCents: null } });
  const blank = (await records('closed', assetId)).items[0];
  assert.ok(blank.tag === 'task' && blank.completionNote === null);
});

test('service record, capability, pagination and hidden-money matrix on the demo port', async () => {
  const { raw, store } = fixture();
  await serviceProjectionMatrix(who => {
    raw.actorId = who;
    return store;
  }, 'demo', day, 'board', 'keeper', 'reader');
});

test('Bus readings, invalidated continuations and decision streams through the demo adapter', async () => {
  const { raw, store } = fixture();
  function seed(reverse: boolean) {
    const rows = [['2020-01-01 BC', 100], ['2019-01-01', 900]] as const;
    raw.data.busKm = rows.map(([readOn, km]) => ({ readOn, km, id: randomUUID(), loggedAt: day + 'T01:00:00Z', bookingId: null, note: '', loggedBy: null, struckAt: null, struckBy: null }));
    if (reverse) raw.data.busKm.reverse();
  }
  await busProjectionMatrix(who => {
    raw.actorId = who;
    return store;
  }, 'demo', day, 'board', 'reader', seed, () => {
    raw.data.busKm = raw.data.busKm!.map(row => row.km === 900 ? { ...row, struckAt: day + 'T02:00:00Z' } : row);
  });
});

test('custody and service compete in the same queue with no orphan work', async () => {
  for (const completingFirst of [true, false]) {
    const { a: assetId, apply, records, detail } = fixture();
    await apply({ assetId, op: 'register', expected: null, input: { kind: 'equipment', label: 'Synthetic tool' } });
    await apply({ assetId, op: 'add_task', expected: 1, input: { type: 'routine', instruction: '', dueOn: day, dueKm: null } });
    const taskId = (await records('open')).items[0].id;
    const completion: AssetDraft = { assetId, op: 'finish_task', expected: 2, input: { taskId, performedOn: day, note: '', costCents: null } };
    const holding: AssetDraft = { assetId, op: 'set_hold', expected: 2, input: { held: true } };
    const [won, lost] = await Promise.all((completingFirst ? [completion, holding] : [holding, completion]).map(d => apply(d)));
    assert.ok('revision' in won && won.revision === 3);
    assert.ok('code' in lost && lost.code === 'STALE');
    assert.equal((await records('work')).items.length, completingFirst ? 1 : 0);
    assert.equal((await records('custody')).items.length, 3);
    assert.equal((await detail()).asset?.dueServices, completingFirst ? 0 : 1);
  }
});

test('a successful cost receipt and its notification recheck the current office', async () => {
  const { a: assetId, raw, store, apply, records, io } = fixture();
  await apply({ assetId, op: 'register', expected: null, input: { kind: 'vehicle', label: 'Test cart' } });
  await apply({ assetId, op: 'log_work', expected: 1, input: { type: 'other', performedOn: day, note: '', costCents: null } });
  const workId = (await records('work')).items[0].id;
  const command = { assetId, op: 'set_work_cost' as const, expected: null, input: { workId, expectedCostVersion: 1, costCents: 0 } };
  let notices = 0, samples = 0;
  store.subscribe(() => { notices++; }, guard);
  io.now = () => {
    if (++samples === 3) raw.data.positions = raw.data.positions.filter(p => p.memberId !== 'board');
    return day + 'T01:00:00Z';
  };
  const key = randomUUID(), receipt = await apply(command, key);
  assert.ok('costVersion' in receipt && receipt.costVersion === 2);
  assert.equal(notices, 0);
  assert.deepEqual(await apply(command, key), { v: 1, settled: true });
  assert.deepEqual(await apply({ ...command, input: { ...command.input, costCents: 3 } }, key), { v: 1, settled: true });
});

function changeOfficeAtSample(f: ReturnType<typeof fixture>, sample: number, gain: boolean) {
  const offices = f.raw.data.positions;
  const withoutBoard = offices.filter(p => p.memberId !== 'board');
  f.raw.data.positions = gain ? withoutBoard : offices;
  let calls = 0;
  f.io.now = () => {
    if (++calls === sample) f.raw.data.positions = gain ? offices : withoutBoard;
    return day + 'T01:00:00Z';
  };
}

for (const gain of [true, false]) {
  test(`a Bus service command uses the office ${gain ? 'gained' : 'lost'} at the decision sample`, async () => {
    const f = fixture();
    changeOfficeAtSample(f, 2, gain);
    const key = randomUUID();
    const command: AssetDraft = { assetId: BUS_ID, op: 'add_task', expected: 1,
      input: { type: 'inspection', instruction: '', dueOn: day, dueKm: null } };
    const reply = await f.apply(command, key);
    if (gain) assert.ok('revision' in reply && reply.revision === 2);
    else assert.ok('code' in reply && reply.code === 'UNAVAILABLE');
    assert.deepEqual(await f.apply(command, key), reply);
    assert.equal((await f.detail(BUS_ID)).asset?.revision, gain ? 2 : 1);
    assert.equal((await f.records('open', BUS_ID)).items.length, gain ? 1 : 0);
  });

  for (const changed of [false, true]) {
    test(`private cost recovery checks the office ${gain ? 'gained' : 'lost'} at the sample on a ${changed ? 'changed' : 'matching'} retry`, async () => {
      const f = fixture(), assetId = f.a;
      await f.apply({ assetId, op: 'register', expected: null, input: { kind: 'equipment', label: 'Test tool' } });
      await f.apply({ assetId, op: 'log_work', expected: 1, input: { type: 'other', performedOn: day, costCents: null, note: '' } });
      const workId = (await f.records('work')).items[0].id, key = randomUUID();
      const command = { assetId, op: 'set_work_cost' as const, expected: null, input: { workId, expectedCostVersion: 1, costCents: 0 } };
      const saved = await f.apply(command, key);
      assert.ok('costVersion' in saved && saved.costVersion === 2);
      changeOfficeAtSample(f, 2, gain);
      const retry = await f.apply(changed ? { ...command, input: { ...command.input, costCents: 3 } } : command, key);
      if (!gain) assert.deepEqual(retry, { v: 1, settled: true });
      else if (changed) assert.ok('code' in retry && retry.code === 'KEY_REUSED');
      else assert.deepEqual(retry, saved);
      assert.equal((await f.detail()).asset?.revision, 2);
    });
  }

  test(`cold work records project only the amount allowed by the office ${gain ? 'gained' : 'lost'} at the read sample`, async () => {
    const f = fixture(), assetId = f.a;
    await f.apply({ assetId, op: 'register', expected: null, input: { kind: 'equipment', label: 'Synthetic gear' } });
    await f.apply({ assetId, op: 'appoint', expected: 1, input: { memberId: 'board' } });
    await f.apply({ assetId, op: 'log_work', expected: 2, input: { type: 'other', performedOn: day, costCents: 72, note: '' } });
    changeOfficeAtSample(f, 1, gain);
    // The caller is also the custodian and always retains the work stream.
    const page = await f.store.records(assetId, 'work', q, guard), row = page.items[0];
    assert.ok(row.tag === 'work');
    assert.deepEqual(row.cost, gain ? { visibility: 'operator', cents: 72, costVersion: 1 } : { visibility: 'hidden' });
    assert.equal((await f.detail()).asset?.viewer.operator, gain);
  });
}
