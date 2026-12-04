import assert from 'node:assert/strict';
import test from 'node:test';
import {
  YearbookAnnualLimit,
  yearbookEdition,
  yearbookSelectionDigest,
  makeYearbookIssue,
  type YearbookFigure,
} from './archiveYearbook';
import type { ClubYearReport } from './clubYearReport';
const report: ClubYearReport = {
  year: 2021,
  preparedOn: '2026-12-04',
  entries: ['March 2021', '2021'].map((date, i) => ({
    id: 'private-entry-' + i,
    date,
    title: 'Event ' + i,
    recordedBy: 'Keeper <K>',
    story: 'Story',
  })),
  honours: [
    { id: 'private-honour', honour: 'Club service', recipient: 'Guest "G"', note: null, recordedBy: null },
  ],
};
const src = 'data:image/jpeg;base64,/9j/2Q==';
const pic = (i: number): YearbookFigure => ({
  historyId: 'private-entry-' + i,
  width: 123,
  height: 216,
  src,
  caption: 'Gallery <' + i + '>',
  date: i ? null : { on: '1965-01-01', precision: 'year' },
  time: null,
  source: 'Album',
  photoCredit: i ? null : 'A & B',
  narrator: null,
  account: null,
  accountKind: null,
});
const assets = { logoSrc: 'data:image/png;base64,AAAA', fontSrc: null };
test('illustrated issue groups figures under their recorded entry and escapes all printable fields', () => {
  const issue = makeYearbookIssue(report, [pic(1), pic(0)], assets);
  assert.deepEqual(
    issue.manifest,
    [1, 2].map((slot) => ({ slot, width: 123, height: 216, src })),
  );
  assert.ok(Object.isFrozen(issue) && Object.isFrozen(issue.manifest) && Object.isFrozen(issue.manifest[0]));
  assert.match(
    issue.html,
    /March 2021[\s\S]*Event 0[\s\S]*data-yearbook-slot="1"[\s\S]*Gallery &lt;0&gt;[\s\S]*1965[\s\S]*A &amp; B[\s\S]*Event 1[\s\S]*Capture date unknown[\s\S]*Club service[\s\S]*Guest &quot;G&quot;/,
  );
  assert.doesNotMatch(issue.html, /private-entry|private-honour/);
  assert.equal(issue.html.split(src).length - 1, 2);
});
test('every figure requires exactly one target and a bounded inline JPEG with valid dimensions', () => {
  for (const r of [
    { ...report, entries: [] },
    { ...report, entries: [...report.entries, report.entries[0]] },
  ])
    assert.throws(() => makeYearbookIssue(r, [pic(0)], assets));
  for (const f of [{ src: 'https://private.invalid/media' }, { width: 2049 }, { height: 2049 }, { width: 0 }])
    assert.throws(() => makeYearbookIssue(report, [{ ...pic(0), ...f }], assets));
  assert.throws(() => makeYearbookIssue(report, [], assets));
  assert.throws(() =>
    makeYearbookIssue(
      report,
      Array.from({ length: 9 }, () => pic(0)),
      assets,
    ),
  );
});
test('UTF-8 markup cap is inclusive, excluding only inline photographic and artwork payloads', () => {
  const r = structuredClone(report);
  r.entries[0].story = 'é';
  const { html } = makeYearbookIssue(r, [pic(0)], assets);
  const markup = Buffer.byteLength(html) - '/9j/2Q=='.length - 'AAAA'.length;
  r.entries[0].story += 'x'.repeat(2 * 1024 * 1024 - markup);
  assert.ok(makeYearbookIssue(r, [pic(0)], assets));
  r.entries[0].story += 'x';
  assert.throws(() => makeYearbookIssue(r, [pic(0)], assets));
});
test('the annual raw field bound admits exactly 2 MiB to markup measurement and stops at the next byte', () => {
  const r: ClubYearReport = { year: 2021, preparedOn: '2026-12-04', honours: [], entries: [] };
  const raw: Parameters<typeof yearbookEdition>[1][number][] = [];
  let remaining = 2097152;
  for (let i = 0; remaining > 0; i++) {
    const title = 'X',
      size = Math.min(1000, remaining - 1);
    r.entries.push({ id: 'e' + i, date: 'March 2021', title, recordedBy: null, story: 'x'.repeat(size) });
    raw.push({ id: 'e' + i, happenedOn: '2021-03-01', precision: 'month' as const, archivedAt: null });
    remaining -= 1 + size;
  }
  assert.throws(
    () => yearbookEdition(r, raw),
    (e: unknown) => e instanceof YearbookAnnualLimit && e.measurement === 'markup',
  );
  r.entries.at(-1)!.story += 'x';
  assert.throws(
    () => yearbookEdition(r, raw),
    (e: unknown) => e instanceof YearbookAnnualLimit && e.measurement === 'fields',
  );
});
test('joint edition and private selection bind independent SHA-256 vectors and the full object key', () => {
  const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
  const empty: ClubYearReport = { year: 2021, preparedOn: '2021-12-04', entries: [], honours: [] };
  assert.equal(
    yearbookEdition(empty, []).digest,
    '86eaeda8299974f3975d6016864d6ba5b8df299f50a4c290f0a92d21178642c3',
  );
  empty.honours.push({
    id: id(21),
    recipient: 'María · 道',
    honour: 'Road|captain',
    note: 'Line.\n&',
    recordedBy: null,
  });
  assert.equal(
    yearbookEdition(empty, []).digest,
    '08729df90dbb5f995b7c40837d2e65eb8e7f94652fd094bd5b5fadb95a39f559',
  );
  const detail = {
    scope: 'entry' as const,
    galleryId: id(11),
    ownerVersion: id(12),
    placementVersion: id(13),
    historyId: id(14),
    caption: 'Original',
    objectKey: '["live","synthetic",100,"image/jpeg","version","one",null]',
    date: null,
    time: null,
    photoCredit: null,
    source: null,
    accountKind: null,
    account: null,
    narrator: null,
  };
  assert.equal(
    yearbookSelectionDigest(2021, [detail]),
    '7a950f8012c888d5e1acf7ff6c2eff8f4e7fea7cc620204df0e3309fa093b478',
  );
  assert.notEqual(
    yearbookSelectionDigest(2021, [detail]),
    yearbookSelectionDigest(2021, [{ ...detail, objectKey: detail.objectKey.replace('one', 'two') }]),
  );
});
