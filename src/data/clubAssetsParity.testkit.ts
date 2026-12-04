import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { ClubData } from '../domain/types';
import { createClubAssetDemo } from './clubAssets/clubAssetDemo';
import { BUS_ID, parseCommand, parseDetail, parsePage, recordAccessOf, type AcceptedPage, type AssetPage, type RecordPage, type AssetDraft, type AssetStream, type ClubAssetsPort, type Mode, type BusinessCode, type Op } from './clubAssets/clubAssetContract';
import type { ParityCase } from './parityFixture.testkit';

interface Step {
  as: string;
  op: Op | 'erase';
  expected?: number | null;
  input?: Record<string, string | null | boolean | number>;
  key?: number;
  revision?: number;
  costVersion?: number;
  facts?: Record<string, unknown>;
  refusal?: BusinessCode;
  settled?: boolean;
}
const asset = '12041111-0000-4000-8000-000000000111';
const read = '12041111-0000-4000-8000-000000000112';
const request = (i: number) => '12041111-0000-4000-8000-' + String(1000 + i).padStart(12, '0');
function steps(c: ParityCase): Step[] {
  assert.ok(Array.isArray(c.steps) && c.steps.length > 0);
  const result = c.steps as Step[];
  assert.equal(result.at(-1)?.as, c.as);
  return result;
}
function factsMatch(actual: unknown, expected: Record<string, unknown>) {
  assert.ok(actual && typeof actual === 'object');
  for (const [k, v] of Object.entries(expected)) {
    const field: unknown = (actual as Record<string, unknown>)[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) factsMatch(field, v as Record<string, unknown>);
    else assert.deepEqual(field, v);
  }
}
export async function clubAssetAnswer(c: ParityCase, data: ClubData, today: string, pairs: readonly { blocker: string; blocked: string }[]): Promise<string | null> {
  let actorId = '', pending = '', taskId = '', workId = '';
  const identityIds = new Set(data.members.map(m => m.id));
  const store = createClubAssetDemo({
    rawContext: () => ({ actorId, data, identityIds, labels: [], blocks: pairs.map(p => ({ blockerId: p.blocker, blockedId: p.blocked })), busMeter: null }),
    now: () => today + 'T01:00:00Z', newId: randomUUID, digest: async b => createHash('sha256').update(b).digest('hex'),
  });
  const all = steps(c);
  for (const [i, s] of all.entries()) {
    actorId = s.as;
    if (s.op === 'erase') { identityIds.delete(actorId); store.eraseAccount(actorId); continue; }
    const input = Object.fromEntries(Object.entries(s.input ?? {}).map(([k, v]) => [k, v === '@offer' ? pending : v === '@task' ? taskId : v === '@work' ? workId : v === '@day' ? today : v]));
    const command = parseCommand({ assetId: asset, requestId: request(s.key ?? i), op: s.op, expected: s.expected ?? null, input }, 'demo');
    let out;
    try { out = await store.apply(command, () => { }); }
    catch (error) { if (i === all.length - 1 && error instanceof Error && error.message === 'UNAVAILABLE') return error.message; throw error; }
    if ('settled' in out) { assert.equal(s.settled, true); continue; }
    if (!out.ok) {
      if (s.refusal) { assert.equal(out.code, s.refusal); continue; }
      assert.equal(i, all.length - 1); return out.code;
    }
    assert.ok(!s.settled && !s.refusal);
    if ('costVersion' in out) { assert.equal(out.costVersion, s.costVersion); assert.equal(out.workId, workId); continue; }
    assert.ok('revision' in out);
    assert.equal(out.revision, s.revision);
    const d = parseDetail(await store.detail(asset, read, () => { }), asset, read).asset;
    assert.ok(d);
    if (d.pending) pending = d.pending.id;
    if (s.op === 'add_task' || s.op === 'flag') {
      const rows = (await store.records(asset, 'open', { read, cursor: null, limit: 50 }, () => {})).items;
      const created = rows.filter(r => r.tag === 'task' && r.type === input.type);
      assert.equal(created.length, 1); taskId = created[0].id;
    }
    if (s.op === 'finish_task' || s.op === 'log_work') {
      const rows = (await store.records(asset, 'work', { read, cursor: null, limit: 50 }, () => {})).items;
      const created = rows.filter(r => r.tag === 'work' && !r.voided && r.taskId === (s.op === 'finish_task' ? taskId : null));
      assert.equal(created.length, 1); workId = created[0].id;
    }
    if (s.facts) factsMatch(d, s.facts);
  }
  return null;
}

const lit = (v: string) => "'" + v.replaceAll("'", "''") + "'";
const identity = (who: string) => 'md5(' + lit('m:' + who) + ')::uuid';
function sqlStep(s: Step, i: number): string {
  const inputs = Object.entries(s.input ?? {}).map(([k, v]) => {
    const value = (k === 'memberId' || k === 'recipientId') && typeof v === 'string' ? identity(v) : v === '@offer' ?
      "current_setting('parity.g04_offer')::uuid" : v === '@task' ? "current_setting('parity.g04_task')::uuid" :
      v === '@work' ? "current_setting('parity.g04_work')::uuid" : v === '@day' ? 'private.club_date()' : lit(JSON.stringify(v)) + '::jsonb';
    return lit(k) + ',' + value;
  });
  return 'pg_temp.g04_step(' + [lit(request(s.key ?? i)), lit(s.op), s.expected ?? 'null', 'jsonb_build_object(' + inputs.join(',') + ')',
  s.costVersion ?? s.revision ?? 'null', lit(JSON.stringify(s.facts ?? {})) + '::jsonb', s.refusal ? lit(s.refusal) : 'null', s.settled ? 'true' : 'false'].join(',') + ')';
}
export const clubAssetParityFunction = `create function pg_temp.g04_step(k uuid,op text,expected int,b jsonb,rev int,facts jsonb,
  refusal text,settled boolean) returns void language plpgsql as $g04$
  declare a uuid:='${asset}'; r jsonb; d jsonb; begin
    r:=public.club_asset_apply_v1(k,op,a,expected,b);
    if settled then if r<>'{"v":1,"settled":true}' then raise exception 'expected opaque fence'; end if;return; end if;
    if refusal is not null then if r->>'code' is distinct from refusal then raise exception 'expected refusal %, got %',refusal,r; end if;return;end if;
    if r?'code' then raise exception '%',r->>'code';end if;
    if op='set_work_cost' then
      if r<>jsonb_build_object('v',1,'requestId',k,'op',op,'ok',true,'assetId',a,'workId',b->'workId','costVersion',rev) then raise exception 'unexpected cost acknowledgement %',r;end if;return;
    end if;
    if r<>jsonb_build_object('v',1,'requestId',k,'op',op,'ok',true,'assetId',a,'revision',rev) then raise exception 'unexpected acknowledgement %',r;end if;
    d:=public.club_asset_detail_v1(a,'${read}')->'asset';
    if d is null or not(d @> facts) then raise exception 'wrong projected facts % for %',d,facts;end if;
    if op in ('add_task','flag') then
      perform set_config('parity.g04_task',(select r2->>'id' from jsonb_array_elements(public.club_asset_records_v1(a,'open','${read}',null,50)->'items') r2 where r2->>'type'=b->>'type'),true);
    end if;
    if op in ('finish_task','log_work') then
      perform set_config('parity.g04_work',(select r2->>'id' from jsonb_array_elements(public.club_asset_records_v1(a,'work','${read}',null,50)->'items') r2
        where r2->>'voided'='false' and r2->>'taskId' is not distinct from (b->>'taskId')),true);
    end if;
    if d#>>'{pending,id}' is not null then perform set_config('parity.g04_offer',d#>>'{pending,id}',true);end if;
  end $g04$;
  grant execute on function pg_temp.g04_step(uuid,text,int,jsonb,int,jsonb,text,boolean) to authenticated;`;
export function clubAssetCaseSetup(c: ParityCase): string[] {
  return steps(c).slice(0, -1).map((s, i) => s.op === 'erase' ?
    'delete from auth.users where id=' + identity(s.as) + ';' :
    'set local role authenticated;select set_config(\'request.jwt.claim.sub\',' + identity(s.as) + '::text,true);select ' + sqlStep(s, i) + ';reset role;');
}
export function clubAssetCaseCall(c: ParityCase): string {
  const all = steps(c);
  return sqlStep(all[all.length - 1], all.length - 1);
}

// Runs unchanged through the real demo store and role-bound PostgreSQL V1 entry points.
export async function serviceProjectionMatrix(portFor: (who: string) => ClubAssetsPort, mode: Mode, day: string,
  board: string, keeper: string, member: string) {
  const a = randomUUID(), read = randomUUID(), guard = () => { };
  const apply = (who: string, draft: AssetDraft) => portFor(who).apply(parseCommand({ ...draft, requestId: randomUUID() }, mode), guard);
  const detail = async (who: string, assetId = a) => parseDetail(await portFor(who).detail(assetId, read, guard), assetId, read);
  async function records(who: string, stream: AssetStream, limit = 50, prior?: AcceptedPage<RecordPage>) {
    const cursor = prior?.nextCursor ?? null;
    const access = recordAccessOf(await detail(who));
    const q = { kind: 'records' as const, mode, actorId: who, assetId: a, stream, assetRevision: access.assetRevision, read, limit, cursor };
    return parsePage(await portFor(who).records(a, stream, q, guard), q, access, prior);
  }
  async function cards(who: string, prior?: AcceptedPage<AssetPage>) {
    const cursor = prior?.nextCursor ?? null;
    const q = {
      kind: 'assets' as const, mode, actorId: who, read, limit: 1, cursor, filter: 'mine' as const,
      canAdd: who === board, canReadRetired: who === board
    };
    return parsePage(await portFor(who).page('mine', q, guard), q, undefined, prior);
  }
  async function saved(who: string, draft: AssetDraft, revision: number) {
    const r = await apply(who, draft);
    assert.ok('revision' in r && r.revision === revision, JSON.stringify(r));
  }
  await saved(board, { assetId: a, op: 'register', expected: null, input: { kind: 'vehicle', label: 'Training ' + a } }, 1);
  await saved(board, { assetId: a, op: 'appoint', expected: 1, input: { memberId: keeper } }, 2);
  const schedule = { type: 'repair' as const, instruction: 'Private training instruction', dueOn: day, dueKm: 800 };
  await saved(keeper, { assetId: a, op: 'add_task', expected: 2, input: schedule }, 3);
  const task = (await records(member, 'open')).items[0];
  assert.ok(task.tag === 'task' && task.cue === 'due' && task.instruction === null);
  assert.equal((await detail(member)).asset?.dueServices, 1);
  for (const stream of ['closed', 'work', 'custody', 'decisions'] as const)
    await assert.rejects(records(member, stream), /UNAVAILABLE/);
  for (let i = 0; i < 2; i++)
    await saved(keeper, { assetId: a, op: 'log_work', expected: 3 + i, input: { type: 'repair', note: 'Training work', performedOn: day, costCents: null } }, 4 + i);
  const cold = await records(keeper, 'work', 1), next = cold.nextCursor;
  assert.ok(next);
  const masked = cold.items[0];
  assert.ok(masked.tag === 'work');
  assert.deepEqual(masked.cost, { visibility: 'hidden' });
  const restricted = await detail(keeper), activities = await records(keeper, 'custody'), page = await cards(keeper);
  let last = await records(board, 'work', 1);
  const operatorRecord = last.items[0];
  assert.ok(operatorRecord.tag === 'work' && operatorRecord.cost.visibility === 'operator' && operatorRecord.cost.cents === null);
  for (const [index, costCents] of [0, 1, 10000000, null].entries()) {
    const correction = { assetId: a, op: 'set_work_cost' as const, expected: null, input: { workId: masked.id, expectedCostVersion: index + 1, costCents } };
    const denied = await apply(keeper, correction);
    assert.ok('code' in denied && denied.code === 'UNAVAILABLE');
    const outcome = await apply(board, correction);
    assert.ok('costVersion' in outcome && outcome.costVersion === index + 2);
    assert.deepEqual(await records(keeper, 'work', 1), cold);
    assert.deepEqual(await detail(keeper), restricted);
    assert.deepEqual(await records(keeper, 'custody'), activities);
    assert.deepEqual(await cards(keeper), page);
    assert.equal((await records(keeper, 'work', 1, cold)).nextCursor, null);
    assert.ok(last.nextCursor);
    await assert.rejects(records(board, 'work', 1, last), /VIEW_CHANGED/);
    const current = await records(board, 'work', 1);
    assert.notEqual(current.view, last.view);
    const row = current.items[0];
    assert.ok(row.tag === 'work');
    assert.deepEqual(row.cost, { visibility: 'operator', cents: costCents, costVersion: index + 2 });
    last = current;
  }
  await saved(keeper, { assetId: a, op: 'set_meter', expected: 5, input: { km: 875, on: day } }, 6);
  // Arrange visible nominations alternating with unrelated active and retired subjects on both sides.
  const ordered = Array.from({ length: 6 }, () => randomUUID()).sort(), visible = [ordered[1], ordered[4]];
  for (const [i, assetId] of ordered.entries()) {
    await saved(board, { assetId, op: 'register', expected: null, input: { kind: 'equipment', label: 'Training ' + assetId } }, 1);
    if (visible.includes(assetId)) {
      await saved(board, { assetId, op: 'offer', expected: 1, input: { recipientId: member, dueOn: null } }, 2);
    } else if (i === 2 || i === 5) {
      await saved(board, { assetId, op: 'receive_store', expected: 1, input: {} }, 2);
      await saved(board, { assetId, op: 'retire', expected: 2, input: {} }, 3);
      assert.equal((await detail(member, assetId)).asset, null);
    }
  }
  const first = await cards(member);
  assert.ok(first.nextCursor);
  const final = await cards(member, first);
  assert.equal(final.after, first.nextCursor);
  assert.equal(final.nextCursor, null);
  assert.deepEqual([...first.items, ...final.items].map(card => card.id), visible);
  assert.equal(first.canAdd, false);
  assert.equal(first.canReadRetired, false);
  const retiring = visible[0];
  const offer = (await detail(board, retiring)).asset?.pending;
  assert.ok(offer);
  await saved(board, { assetId: retiring, op: 'cancel_offer', expected: 2, input: { offerId: offer.id } }, 3);
  await saved(board, { assetId: retiring, op: 'receive_store', expected: 3, input: {} }, 4);
  await saved(board, { assetId: retiring, op: 'retire', expected: 4, input: {} }, 5);
  await assert.rejects(cards(member, first), /VIEW_CHANGED/);
  const remainder = await cards(member);
  assert.deepEqual(remainder.items.map(r => r.id), [visible[1]]);
  assert.equal(remainder.nextCursor, null);
  const picker = { kind: 'people' as const, mode, actorId: board, assetId: a, assetRevision: 6, read, limit: 1, cursor: null, purpose: 'custodian' as const, query: '' };
  const candidates = parsePage(await portFor(board).people(a, 'custodian', '', picker, guard), picker);
  assert.ok(candidates.nextCursor);
  const second = { ...picker, cursor: candidates.nextCursor, query: '  ' };
  parsePage(await portFor(board).people(a, 'custodian', '  ', second, guard), second, undefined, candidates);
  await assert.rejects(portFor(board).people(a, 'custodian', 'different', second, guard), /INVALID/);
  const emptyQuery = { ...picker, query: 'no synthetic candidate uses this entire name' };
  const nobody = parsePage(await portFor(board).people(a, 'custodian', emptyQuery.query, emptyQuery, guard), emptyQuery);
  assert.deepEqual([nobody.read, nobody.after, nobody.nextCursor, nobody.items], [read, null, null, []]);
  const concealed = (await records(member, 'open')).items[0];
  assert.ok(concealed.tag === 'task' && concealed.instruction === null);
}

export async function busProjectionMatrix(portFor: (who: string) => ClubAssetsPort, mode: Mode, day: string, board: string, member: string,
  seedReadings: (reverse: boolean) => void, strikeAD: () => void) {
  const read = randomUUID(), guard = () => { }, assetId = BUS_ID;
  const detail = async (who: string) => parseDetail(await portFor(who).detail(assetId, read, guard), assetId, read);
  const records = async (who: string, stream: AssetStream, limit = 50, prior?: AcceptedPage<RecordPage>) => {
    const access = recordAccessOf(await detail(who));
    const q = { kind: 'records' as const, mode, actorId: who, assetId, stream, read, limit, cursor: prior?.nextCursor ?? null, assetRevision: access.assetRevision };
    return parsePage(await portFor(who).records(assetId, stream, q, guard), q, access, prior);
  };
  let revision = (await detail(board)).asset!.revision;
  async function save(draft: AssetDraft) {
    const result = await portFor(board).apply(parseCommand({ ...draft, requestId: randomUUID() }, mode), guard);
    assert.ok('revision' in result && result.revision === ++revision, JSON.stringify(result));
  }
  for (const type of ['inspection', 'routine'] as const)
    await save({ assetId, expected: revision, op: 'add_task', input: { type, instruction: 'Private schedule', dueOn: null, dueKm: 800 } });
  for (const reverse of [false, true]) {
    seedReadings(reverse);
    const before = (await detail(member)).asset!;
    assert.deepEqual(before.meter, { km: 900, on: '2019-01-01' });
    assert.equal(before.dueServices, 2);
    const first = await records(member, 'open', 1);
    assert.ok(first.nextCursor);
    const last = await records(member, 'open', 1, first);
    assert.equal(last.nextCursor, null);
    for (const task of [...first.items, ...last.items]) assert.ok(task.tag === 'task' && task.cue === 'due' && task.instruction === null);
    strikeAD();
    await assert.rejects(records(member, 'open', 1, first), /VIEW_CHANGED/);
    const after = (await detail(member)).asset!;
    assert.deepEqual([after.revision, after.meter, after.needsReading], [revision, null, 2]);
    const page = await records(member, 'open');
    assert.ok(page.items.every(r => r.tag === 'task' && r.cue === 'needs_reading'));
  }
  const taskId = (await records(board, 'open')).items[0].id;
  const input = { taskId, performedOn: '2019-01-01', note: 'Private completion', costCents: null };
  const denied = await portFor(board).apply(parseCommand({ assetId, op: 'finish_task', expected: revision, requestId: randomUUID(), input: { ...input, costCents: 0 } }, mode), guard);
  assert.ok('code' in denied && denied.code === 'UNAVAILABLE');
  await save({ assetId, op: 'finish_task', expected: revision, input });
  const closed = (await records(board, 'closed')).items[0];
  assert.ok(closed.tag === 'task' && closed.completionNote === input.note);
  await save({ assetId, op: 'reopen', expected: revision, input: { taskId } });
  const decisions = (await records(board, 'decisions')).items;
  assert.ok(decisions.some(e => e.tag === 'event' && e.action === 'finish_task' && e.change.on === input.performedOn));
  assert.ok(decisions.some(e => e.tag === 'event' && e.action === 'reopen' && e.change.on === day));
  assert.equal((await records(board, 'closed')).nextCursor, null);
  for (const stream of ['decisions', 'closed', 'work', 'custody'] as const) await assert.rejects(records(member, stream), /UNAVAILABLE/);
  await assert.rejects(records(board, 'work'), /UNAVAILABLE/);
}
