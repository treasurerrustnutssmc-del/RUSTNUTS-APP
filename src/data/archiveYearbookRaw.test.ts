import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createClubYearReportSource,
  type ClubYearReportQuery,
  type ClubYearReportReader,
} from './clubYearReportSource';
import { createClubYearReportDemoSource } from './clubYearReportDemoSource';
import type { Member } from '../domain/types';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const today = '2026-12-04';
const actor = { id: id(1), approval: 'approved', status: 'full' } as Member;
const seat = {
  id: id(2),
  member_id: actor.id,
  chapter_id: null,
  role: 'nec_chair',
  started_on: '2019-01-01',
  ended_on: null,
  acting_until: null,
  covers: null,
};
const event = {
  id: id(3),
  happened_on: '2021-03-08',
  precision: 'month',
  title: 'Autumn',
  story: null,
  added_by: null,
  archived_at: null,
};
const honour = {
  id: id(4),
  member_id: id(5),
  name: null,
  honour: 'Service',
  year: 2021,
  note: null,
  added_by: null,
  archived_at: null,
};
type Group = 'actor' | 'positions' | 'club_history' | 'club_honours' | 'names';
function live(
  group?: Group,
  patch?: Record<string, unknown>,
  override?: (q: ClubYearReportQuery) => Awaited<ReturnType<ClubYearReportReader>> | undefined,
) {
  const rows = {
    actor: [actor],
    positions: [seat],
    club_history: [event],
    club_honours: [honour],
    names: [],
  };
  return createClubYearReportSource({
    member: actor,
    validation: 'yearbook',
    open: async () => async (q) => {
      const custom = override?.(q);
      if (custom) return custom;
      const key = q.table === 'members' ? (q.ids ? 'names' : 'actor') : q.table;
      const result = group === key ? [{ ...rows[key][0], ...patch }] : rows[key];
      return { rows: result, count: result.length };
    },
  });
}
const read = (s: ReturnType<typeof live>) => s.read(2021, today, () => {});
test('strict annual source preserves monthly precision, a former recorder and an absent readable recipient', async () => {
  const r = await read(live());
  assert.equal(r.entries[0].date, 'March 2021');
  assert.equal(r.entries[0].recordedBy, null);
  assert.equal(r.honours[0].recipient, 'A former member');
});

test('a direct legacy honour validates its alternate name and hashes only the printed recipient', async () => {
  async function loadName(name: string | null) {
    let requested = false;
    const source = live('club_honours', { name: 'Literal' }, (q) => {
      if (q.table !== 'members' || !q.ids) return;
      requested = q.ids.includes(id(5));
      return {
        rows: name === null ? [] : [{ id: id(5), full_name: name, road_name: null }],
        count: name === null ? 0 : 1,
      };
    });
    const edition = await source.readEdition(2021, today, () => {});
    assert.ok(requested);
    assert.equal(edition.report.honours[0].recipient, 'Literal');
    return edition.digest;
  }
  assert.equal(await loadName('Readable'), await loadName(null));
  assert.equal(await loadName('Another valid name'), await loadName(null));
  await assert.rejects(loadName('\t'));
  await assert.rejects(
    live('club_honours', { name: 'Literal', member_id: 42 }).readEdition(2021, today, () => {}),
  );
});
test('annual-only size status follows a complete strict read, with exact count and current keeper', async () => {
  const original = demo();
  const history = Array.from({ length: 2100 }, (_, i) => ({
    ...original.history[0],
    id: 'event' + i,
    happenedOn: '2021-03-04',
    story: 's'.repeat(1000),
  }));
  const source = { ...original, history };
  const strict = createClubYearReportDemoSource(actor.id, () => source, { validation: 'yearbook' });
  await assert.rejects(
    strict.readEdition(2021, today, () => {}),
    /exceeds 2 MiB/,
  );
  source.history[2099].title = '';
  await assert.rejects(
    strict.readEdition(2021, today, () => {}),
    /complete/,
  );
  source.history[2099].title = 'Last';
  source.positions = [];
  await assert.rejects(
    strict.readEdition(2021, today, () => {}),
    /access/,
  );
});
for (const [group, field, value] of [
  ['actor', 'id', id(9)],
  ['actor', 'approval', 'ok'],
  ['actor', 'status', 'private'],
  ['positions', 'role', 'bad'],
  ['positions', 'member_id', null],
  ['positions', 'started_on', '2021-02-30'],
  ['positions', 'covers', true],
  ['positions', 'acting_until', 'bad'],
  ['positions', 'chapter_id', false],
  ['positions', 'ended_on', ''],
  ['club_history', 'precision', 'approximate'],
  ['club_history', 'happened_on', '2020-12-31'],
  ['club_history', 'happened_on', '2021-02-31'],
  ['club_history', 'story', false],
  ['club_history', 'added_by', 7],
  ['club_history', 'archived_at', today],
  ['club_honours', 'year', undefined],
  ['club_honours', 'year', '2021'],
  ['club_honours', 'year', 2020],
  ['club_honours', 'name', false],
  ['club_honours', 'note', false],
  ['club_honours', 'member_id', 'bad'],
  ['club_honours', 'added_by', undefined],
  ['club_honours', 'archived_at', today],
  ['names', 'id', id(9)],
] as const)
  test('strict annual rejects ' + group + '.' + field + ' = ' + String(value), async () => {
    await assert.rejects(
      read(
        live(group, {
          ...(group === 'names' ? { full_name: 'Secret', road_name: null } : {}),
          [field]: value,
        }),
      ),
    );
  });
test('strict annual rejects null/zero and a later failed page while accepting []/zero', async () => {
  for (const table of ['club_history', 'club_honours', 'positions', 'members']) {
    await assert.rejects(
      read(live(undefined, {}, (q) => (q.table === table ? { rows: null, count: 0 } : undefined))),
    );
  }
  assert.equal(
    (
      await read(
        live(undefined, {}, (q) => (q.table === 'club_history' ? { rows: [], count: 0 } : undefined)),
      )
    ).entries.length,
    0,
  );
  await assert.rejects(
    read(
      live(undefined, {}, (q) =>
        q.table === 'club_history' ? { rows: q.offset ? [] : [event], count: 2 } : undefined,
      ),
    ),
  );
});
const demo = () => ({
  ready: true,
  me: actor,
  members: [],
  positions: [
    {
      id: 'seat',
      memberId: actor.id,
      chapterId: null,
      role: 'nec_chair' as const,
      startedOn: '2019-01-01',
      endedOn: null,
    },
  ],
  history: [
    {
      id: 'a',
      title: 'Autumn',
      happenedOn: '2020-03-17',
      precision: 'month' as const,
      story: null,
      addedBy: '',
      archivedAt: null,
    },
  ],
  honours: [
    {
      id: 'h',
      honour: 'Service',
      memberId: null,
      name: null,
      note: null,
      year: 2021,
      addedBy: '',
      archivedAt: null,
    },
  ],
});
test('demo validates whole typed source before filtering, permits older optional acting fields', async () => {
  for (const [group, patch] of [
    ['honours', { year: '2020' }],
    ['history', { story: 7 }],
    ['history', { archivedAt: 'bad' }],
    ['positions', { role: 'unknown' }],
    ['members', { id: 'x', fullName: 7, roadName: null }],
  ] as const) {
    const source = demo();
    Object.assign(source[group], { 0: { ...source[group][0], ...patch }, length: 1 });
    await assert.rejects(
      read(createClubYearReportDemoSource(actor.id, () => source, { validation: 'yearbook' })),
      group,
    );
  }
  const source = demo();
  const strict = createClubYearReportDemoSource(actor.id, () => source, { validation: 'yearbook' });
  assert.equal((await read(strict)).entries.length, 0);
  Object.assign(source, { history: null });
  await assert.rejects(read(strict));
});
test('a typed demo legacy honour binds the literal and still validates its alternate reference', async () => {
  const source = demo();
  const alternate = { ...actor, id: 'alternate', fullName: 'Guest Example', roadName: null };
  Object.assign(source, { members: [alternate] });
  const row = source.honours[0];
  Object.assign(row, { memberId: alternate.id, name: 'Literal' });
  const strict = createClubYearReportDemoSource(actor.id, () => source, { validation: 'yearbook' });
  const edition = () => strict.readEdition(2021, today, () => {});
  const first = await edition();
  assert.equal(first.report.honours[0].recipient, 'Literal');
  alternate.fullName = 'Other Example';
  assert.equal((await edition()).digest, first.digest);
  alternate.fullName = '\t';
  await assert.rejects(edition(), /complete/);
  alternate.fullName = 'Guest Example';
  Object.assign(row, { memberId: [] });
  await assert.rejects(edition(), /complete/);
});
test('strict demo annual bounds apply to the queried year after validating other years', async () => {
  const source = demo();
  source.history = Array.from({ length: 10001 }, (_, i) => ({ ...source.history[0], id: 'e' + i }));
  const strict = createClubYearReportDemoSource(actor.id, () => source, { validation: 'yearbook' });
  assert.equal((await read(strict)).entries.length, 0);
  for (const e of source.history) e.happenedOn = '2021-03-17';
  await assert.rejects(read(strict));
});
test('strict demo rejects malformed readiness', async () => {
  const s = demo();
  Object.assign(s, { ready: 'yes' });
  await assert.rejects(read(createClubYearReportDemoSource(actor.id, () => s, { validation: 'yearbook' })));
});
