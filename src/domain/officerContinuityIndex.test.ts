import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createOfficerContinuityReader } from '../data/officerContinuitySource';
import type { ActionItem, Position } from './types';

const digest = async (value: string) => createHash('sha256').update(value).digest('base64');
const now = '2026-12-04T14:15:00Z';
const west = { id: 'ed1f12a0-d16e-41c8-91b1-21824e000001', name: 'West' };
const north = { id: 'ed1f12a0-d16e-41c8-91b1-21824e000002', name: 'North' };
const folder = { chapterId: west.id, role: 'secretary' } as const;
const a = 'ed1f12a0-d16e-41c8-91b1-21824e000003';
const b = 'ed1f12a0-d16e-41c8-91b1-21824e000004';
const holder = 'ed1f12a0-d16e-41c8-91b1-21824e000005';
const fileA = { ...folder, id: a, name: 'PRIVATE-filename.pdf', addedAt: now };
const actionA: ActionItem = {
  chapterId: west.id, id: a, title: 'PRIVATE-action <script>alert(1)</script>', ownerId: holder,
  meetingId: null, dueOn: null, doneOn: null,
};
const fixture = {
  chapter: west,
  member: { id: holder, chapterId: west.id, approval: 'approved' as const, status: 'full' as const },
  files: [fileA, { ...fileA, id: b }],
  actions: [actionA, { ...actionA, id: b }],
};
function read(data = fixture, options: { dataset?: 'live' | 'demo'; collision?: boolean; scope?: typeof folder } = {}) {
  const { scope = folder, dataset = 'demo', collision = false } = options;
  const positions: Position[] = [{
    id: 'ed1f12a0-d16e-41c8-91b1-21824e000006', memberId: data.member.id, role: 'secretary',
    chapterId: data.member.chapterId, startedOn: '2025-01-01', endedOn: null,
  }];
  return createOfficerContinuityReader({
    dataset, now: () => now,
    digest: collision ? async () => 'A'.repeat(43) + '=' : digest,
    open: async () => ({
      authority: async () => ({ member: data.member, chapter: data.chapter, positions, day: {} }),
      files: async () => data.files,
      actions: async () => data.actions,
      names: async ids => new Map(ids.map(id => [id, { fullName: 'PRIVATE-name', roadName: 'PRIVATE-road-name' }])),
    }),
  }).read(scope, () => {});
}

test('the printable view allows only safe labels, dates, counts and complete references, even with malicious source text', async () => {
  const { makeContinuityIndex, continuityIndexHtml } = await import('./officerContinuityIndex');
  const privateText = 'PRIVATE https://host.invalid/key?secret=secret <img onerror="ballot">';
  const model = makeContinuityIndex(await read({
    ...fixture, chapter: { ...west, name: privateText }, files: [
      { ...fileA, name: privateText + '.unknown', storagePath: privateText, ballot: privateText } as typeof fileA,
      { ...fileA, id: b },
    ],
  }));
  assert.ok(model);
  assert.equal(model.scope, 'Selected chapter · Secretary');
  assert.equal(model.checked, 'Checked 05/12/2026 · 1:15 am Melbourne time');
  assert.deepEqual(model.sections.map(section => [section.heading, section.count]), [
    ['Seat paperwork', 2], ['Open meeting actions', 2],
  ]);
  assert.deepEqual(model.sections[0].rows.map(row => row.detail), ['File · Added 05/12/2026', 'PDF · Added 05/12/2026']);
  assert.deepEqual(model.sections[1].rows.map(row => row.detail), ['Open · No date set', 'Open · No date set']);
  const html = continuityIndexHtml(model, { logoSrc: 'https://host.invalid/key?secret=secret', fontSrc: '")><script>PRIVATE</script>' });
  for (const value of [JSON.stringify(model), html]) {
    assert.doesNotMatch(value, /PRIVATE|privateKey|authorityKey|secret=|ballot|<script>|onerror|ed1f12a0/);
  }
  assert.equal((html.match(/class="reference"/g) ?? []).length, 4);
  assert.match(html, /apps@rustnutssmc.com.au/);
  assert.match(html, /overflow-wrap:anywhere/);
  assert.match(html, /break-inside:avoid/);
  assert.match(continuityIndexHtml({ ...model, scope: String.fromCharCode(60, 38, 34, 39) }, { logoSrc: null, fontSrc: null }), /&lt;&amp;&quot;&#39;/);
});

test('the same full references find distinct identical rows for a successor after reordering, rename and removal', async () => {
  const { makeContinuityIndex, matchContinuityReference } = await import('./officerContinuityIndex');
  const original = await read();
  const model = makeContinuityIndex(original);
  assert.ok(model);
  const [first, second] = model.sections[0].rows.map(row => row.reference);
  const [actionFirst, actionSecond] = model.sections[1].rows.map(row => row.reference);
  assert.equal(new Set([first, second, actionFirst, actionSecond]).size, 4);
  for (const value of [first, second, actionFirst, actionSecond]) assert.match(value, /^[A-Za-z0-9_-]{43}$/);
  const newer = await read({
    ...fixture, member: { ...fixture.member, id: b },
    files: [{ ...fileA, id: holder, addedAt: '2026-12-06T02:00:00Z' }, { ...fileA, name: 'Renamed.pdf' }],
    actions: [{ ...actionA, id: b, doneOn: '2026-12-04' }, { ...actionA, title: 'Retitled' }],
  });
  assert.equal(matchContinuityReference(newer, first)?.kind, 'file');
  assert.deepEqual(matchContinuityReference(newer, first), { kind: 'file', row: { reference: first, name: 'Renamed.pdf', addedAt: now } });
  assert.ok(matchContinuityReference(newer, actionFirst));
  for (const reference of [second, actionSecond, first.slice(0, 12), first.toUpperCase(), first + ' ']) {
    assert.equal(matchContinuityReference(newer, reference), null);
  }
  assert.equal(matchContinuityReference(await read(fixture, { dataset: 'live' }), first), null);
  const nextScope = { chapterId: north.id, role: 'secretary' } as const;
  const other = await read({
    ...fixture, member: { ...fixture.member, chapterId: north.id }, chapter: north,
    files: [{ ...fileA, ...nextScope }], actions: [],
  }, { scope: nextScope });
  assert.equal(matchContinuityReference(other, first), null);
  assert.equal(matchContinuityReference(await read({ ...fixture, member: { ...fixture.member, chapterId: north.id } }), actionFirst), null);
});

test('a full-digest collision removes matching and the printable model', async () => {
  const { makeContinuityIndex, matchContinuityReference } = await import('./officerContinuityIndex');
  const view = await read(fixture, { collision: true });
  assert.equal(makeContinuityIndex(view), null);
  assert.equal(matchContinuityReference(view, 'A'.repeat(43)), null);
});

test('a long complete index emits every record, with line wrapping and no fictitious count for excluded actions', async () => {
  const { makeContinuityIndex, continuityIndexHtml } = await import('./officerContinuityIndex');
  const files = Array.from({ length: 139 }, (_, i) => ({
    ...fileA, id: a.slice(0, -4) + String(i).padStart(4, '0'), name: 'Group report ' + i + '.pdf',
  }));
  const model = makeContinuityIndex(await read({ ...fixture, files, member: { ...fixture.member, chapterId: north.id } }));
  assert.ok(model);
  assert.equal(model.sections[0].count, 139);
  assert.equal(model.sections[1].count, null);
  assert.equal(model.sections[1].rows.length, 0);
  const html = continuityIndexHtml(model, { logoSrc: 'data:image/png;base64,YWJj', fontSrc: 'data:font/ttf;base64,YWJj' });
  assert.equal((html.match(/class="reference">[A-Za-z0-9_-]{43}<\/code>/g) ?? []).length, 139);
  assert.match(html, /139 checked records/);
  assert.match(html, /Meeting actions are outside your access for this scope/);
  assert.doesNotMatch(html, /0 checked records|Group report/);
  assert.match(html, /src="data:image\/png;base64,YWJj"/);
  assert.match(html, /overflow-wrap:anywhere/);
  assert.match(html, /break-inside:avoid/);
});
