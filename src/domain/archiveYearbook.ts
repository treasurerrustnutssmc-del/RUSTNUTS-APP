import { isAlbumId, type AlbumMode } from './albumExport';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { HistoryEntry } from './social/history';
import { archiveDateLabel, type ArchiveEntryDetail, type ArchiveSelectionRef } from './archiveMaterial';
import {
  escapeReportText as esc,
  safeReportAsset,
  type ClubYearReport,
  type ClubYearReportAssets,
} from './clubYearReport';
import { formatAuDate } from './dates';

export type YearbookWords = Pick<
  ArchiveEntryDetail,
  'caption' | 'date' | 'time' | 'photoCredit' | 'source' | 'accountKind' | 'account' | 'narrator'
>;
export type YearbookFigure = YearbookWords & {
  historyId: string;
  width: number;
  height: number;
  src: string;
};
export type FigureManifest = readonly Readonly<{
  slot: number;
  width: number;
  height: number;
  src: string;
}>[];
export type YearbookIssue = Readonly<{ html: string; manifest: FigureManifest }>;
export const YEARBOOK_TITLE = 'Illustrated yearbook';
export const YEARBOOK_MAX_PHOTOS = 8;
export const YEARBOOK_MAX_PIXELS = 12_000_000;
export class YearbookLimit extends Error {}
const jpegPrefix = 'data:image/jpeg;base64,';
const markupLimit = 2 * 1024 * 1024;

export class YearbookAnnualLimit extends YearbookLimit {
  constructor(readonly measurement: 'fields' | 'markup') {
    super('The yearbook text exceeds 2 MiB. Refresh the yearbook or return to the text report.');
  }
}
export type YearbookEdition = {
  report: ClubYearReport;
  digest: string;
  days: Readonly<Record<string, string>>;
};
const H = (value: string) => bytesToHex(sha256(new TextEncoder().encode(value)));
const rowHash = (fields: readonly (string | null)[]) =>
  H(fields.map((field) => (field === null ? '-' : H(field))).join('.'));
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface YearbookRequest {
  v: 1;
  year: number;
  edition: string;
  selection: string;
  pairs: ArchiveSelectionRef[];
}
export function parseYearbookRequest(value: unknown, mode: AlbumMode, day: string): YearbookRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const exact = (row: object, keys: string[]) =>
    Object.keys(row).length === keys.length && keys.every((k) => Object.hasOwn(row, k));
  const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const id = (v: unknown, m: AlbumMode) => isAlbumId(v, m) && (m === 'demo' || v === v.toLowerCase());
  if (
    !exact(r, ['v', 'year', 'edition', 'selection', 'pairs']) ||
    r.v !== 1 ||
    typeof r.year !== 'number' ||
    !Number.isInteger(r.year) ||
    r.year < 2019 ||
    r.year > Number(day.slice(0, 4)) ||
    !digest(r.edition) ||
    !digest(r.selection) ||
    !Array.isArray(r.pairs) ||
    r.pairs.length > 8
  )
    return null;
  const seen = new Set<string>();
  for (const pair of r.pairs) {
    if (
      !pair ||
      typeof pair !== 'object' ||
      !exact(pair, ['galleryId', 'ownerVersion', 'placementVersion', 'historyId']) ||
      !id(pair.galleryId, mode) ||
      !id(pair.historyId, mode) ||
      !id(pair.ownerVersion, 'live') ||
      !id(pair.placementVersion, 'live') ||
      seen.has(pair.galleryId)
    )
      return null;
    seen.add(pair.galleryId);
  }
  return new TextEncoder().encode(JSON.stringify({ p_request: r })).length <= 8192
    ? (value as YearbookRequest)
    : null;
}

export function yearbookSelectionDigest(year: number, rows: readonly ArchiveEntryDetail[]) {
  const hashes = rows.map((r) =>
    rowHash([
      r.scope,
      r.galleryId,
      r.ownerVersion,
      r.placementVersion,
      r.historyId,
      r.caption,
      r.objectKey,
      r.date?.on ?? null,
      r.date?.precision ?? null,
      r.time,
      r.photoCredit,
      r.source,
      r.accountKind,
      r.account,
      r.narrator,
    ]),
  );
  return H(
    ['rustnuts-yearbook-selection-v1', String(year), String(rows.length), H(hashes.join(''))].join('|'),
  );
}
function snapshotReport(source: ClubYearReport): ClubYearReport {
  const entries = source.entries.map((entry) => Object.freeze({ ...entry })),
    honours = source.honours.map((h) => Object.freeze({ ...h }));
  Object.freeze(entries);
  Object.freeze(honours);
  return Object.freeze({ year: source.year, preparedOn: source.preparedOn, entries, honours });
}

export function yearbookEdition(
  report: ClubYearReport,
  history: readonly Pick<HistoryEntry, 'id' | 'happenedOn' | 'precision' | 'archivedAt'>[],
): YearbookEdition {
  const rows = history.filter((r) => r.archivedAt === null && r.happenedOn.startsWith(report.year + '-'));
  const raw = new Map(rows.map((row) => [row.id, row]));
  const days: Record<string, string> = Object.create(null);
  if (raw.size !== rows.length || rows.length !== report.entries.length)
    throw new Error('The complete club year could not be read.');
  const ids = new Set<string>();
  let size = 0;
  function measure(fields: (string | null)[]) {
    for (const field of fields)
      if (field)
        for (const c of field) {
          const code = c.codePointAt(0)!;
          size += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
          if (size > markupLimit) throw new YearbookAnnualLimit('fields');
        }
  }
  for (const entry of report.entries) {
    const row = raw.get(entry.id);
    if (!row || ids.has(entry.id)) throw new Error('The complete club year could not be read.');
    ids.add(entry.id);
    days[entry.id] = row.happenedOn;
    measure([entry.title, entry.story, entry.recordedBy]);
  }
  ids.clear();
  for (const honour of report.honours) {
    if (ids.has(honour.id)) throw new Error('The complete club year could not be read.');
    ids.add(honour.id);
    measure([honour.honour, honour.recipient, honour.note, honour.recordedBy]);
  }
  renderYearbook(report, [], { fontSrc: null, logoSrc: null }, true);
  const year = String(report.year);
  const entries = [...report.entries]
    .sort((a, b) => ordinal(a.id, b.id))
    .map((e) => {
      const r = raw.get(e.id)!;
      return rowHash([e.id, r.happenedOn, r.precision, e.title, e.story, e.recordedBy]);
    });
  const honours = [...report.honours]
    .sort((a, b) => ordinal(a.id, b.id))
    .map((h) => rowHash([h.id, year, h.recipient, h.honour, h.note, h.recordedBy]));
  return Object.freeze({
    report: snapshotReport(report),
    digest: H(
      [
        'rustnuts-yearbook-edition-v1',
        year,
        String(entries.length),
        H(entries.join('')),
        String(honours.length),
        H(honours.join('')),
      ].join('|'),
    ),
    days: Object.freeze(days),
  });
}

const style =
  '@page{size:A4;margin:16mm}*{box-sizing:border-box}body{margin:0;color:#181717;font:11pt/1.5 Arial,sans-serif}h1,h2,h3,.date{font-family:RustnutsStencil,Arial,sans-serif;font-weight:normal;break-after:avoid}h1{font-size:26pt}h2{font-size:18pt;border-bottom:1px solid #999}h3{font-size:14pt;margin:4pt 0}p,figcaption{white-space:pre-wrap;overflow-wrap:anywhere;orphans:3;widows:3;margin:4pt 0}article{padding:9pt 0;border-bottom:1px solid #ccc}figure{margin:12pt 0;break-inside:avoid;page-break-inside:avoid}figure img{display:block;max-width:100%;max-height:145mm;width:auto;height:auto;object-fit:contain}figcaption,.meta,footer{font-size:10pt}.logo{width:100pt;height:auto}footer{margin-top:18pt}';
export function makeYearbookIssue(
  report: ClubYearReport,
  figures: readonly YearbookFigure[],
  assets: ClubYearReportAssets,
): YearbookIssue {
  return renderYearbook(report, figures, assets, false);
}
function renderYearbook(
  report: ClubYearReport,
  figures: readonly YearbookFigure[],
  assets: ClubYearReportAssets,
  minimum: true,
): void;
function renderYearbook(
  report: ClubYearReport,
  figures: readonly YearbookFigure[],
  assets: ClubYearReportAssets,
  minimum: false,
): YearbookIssue;
function renderYearbook(
  report: ClubYearReport,
  figures: readonly YearbookFigure[],
  assets: ClubYearReportAssets,
  minimum: boolean,
): YearbookIssue | void {
  if ((!minimum && !figures.length) || figures.length > YEARBOOK_MAX_PHOTOS)
    throw new YearbookLimit('Choose one to eight photographs.');
  const targets = new Map<string, number>();
  for (const entry of report.entries) targets.set(entry.id, (targets.get(entry.id) ?? 0) + 1);
  let pixels = 0;
  for (const f of figures) {
    if (targets.get(f.historyId) !== 1)
      throw new Error('The linked history entry changed. Refresh the yearbook.');
    if (
      ![f.width, f.height].every((n) => Number.isInteger(n) && n > 0 && n <= 2048) ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(f.src)
    )
      throw new YearbookLimit('A selected photograph cannot be illustrated.');
    pixels += f.width * f.height;
  }
  if (pixels > YEARBOOK_MAX_PIXELS)
    throw new YearbookLimit(
      'The photographs exceed 12 million pixels. Remove a photograph and prepare again.',
    );
  const parts: string[] = [];
  const manifest: FigureManifest[number][] = [];
  let size = 0;
  const encoder = new TextEncoder();
  function add(text: string) {
    size += encoder.encode(text).length;
    if (size > markupLimit && minimum) throw new YearbookAnnualLimit('markup');
    if (size > markupLimit) throw new YearbookLimit('The yearbook text exceeds 2 MiB.');
    if (!minimum) parts.push(text);
  }
  function asset(src: string) {
    const at = src.startsWith('data:') ? src.indexOf(',') : -1;
    if (at < 0) add(esc(src));
    else {
      add(src.slice(0, at + 1));
      parts.push(src.slice(at + 1));
    }
  }
  const para = (s: string | null, css = '') => {
    if (s) add('<p' + (css ? ' class="' + css + '"' : '') + '>' + esc(s) + '</p>');
  };
  const title = YEARBOOK_TITLE + ' ' + report.year;
  add(
    '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      title +
      '</title><style>' +
      style,
  );
  const font = safeReportAsset(assets.fontSrc, 'font/ttf');
  const logo = safeReportAsset(assets.logoSrc, 'image/png');
  if (font) {
    add("@font-face{font-family:RustnutsStencil;src:url('");
    asset(font);
    add("') format('truetype')}");
  }
  add('</style></head><body>');
  if (logo) {
    add('<img class="logo" alt="Rustnuts SMC logo" src="');
    asset(logo);
    add('">');
  }
  add('<h1>' + title + '</h1>');
  para('Prepared ' + formatAuDate(report.preparedOn));
  para(
    (minimum ? 1 : figures.length) +
      ' selected ' +
      (minimum || figures.length === 1 ? 'photograph' : 'photographs'),
    'meta',
  );
  add('<h2>History (' + report.entries.length + ')</h2>');
  for (const entry of report.entries) {
    add('<article>');
    para(entry.date, 'date');
    add('<h3>' + esc(entry.title) + '</h3>');
    para(entry.story);
    if (entry.recordedBy) para('Recorded by ' + entry.recordedBy, 'meta');
    for (const f of figures.filter((f) => f.historyId === entry.id)) {
      const slot = manifest.length + 1;
      manifest.push(Object.freeze({ slot, width: f.width, height: f.height, src: f.src }));
      add(
        '<figure data-yearbook-slot="' +
          slot +
          '"><img width="' +
          f.width +
          '" height="' +
          f.height +
          '" alt="' +
          esc(f.caption || 'Archive photograph') +
          '" src="' +
          jpegPrefix,
      );
      parts.push(f.src.slice(jpegPrefix.length));
      add('"><figcaption>');
      para(f.caption || 'No gallery caption');
      para([archiveDateLabel(f.date), f.time].filter(Boolean).join(' · '));
      para(f.photoCredit ? 'Photographer · ' + f.photoCredit : 'Photographer unrecorded');
      if (f.source) para('Source · ' + f.source);
      if (f.account) {
        para(f.accountKind === 'recollection' ? 'Recollection' : 'Document account');
        para(f.account);
      }
      if (f.narrator) para('Narrator · ' + f.narrator);
      add('</figcaption></figure>');
    }
    add('</article>');
  }
  add('<h2>Honours (' + report.honours.length + ')</h2>');
  if (!report.honours.length) para('No honours recorded for ' + report.year + '.');
  for (const h of report.honours) {
    add('<article><h3>' + esc(h.honour) + '</h3>');
    para(h.recipient);
    para(h.note);
    if (h.recordedBy) para('Recorded by ' + h.recordedBy, 'meta');
    add('</article>');
  }
  add('<footer>Private club yearbook. People who receive a copy may keep it.</footer></body></html>');
  if (minimum) return;
  return Object.freeze({ html: parts.join(''), manifest: Object.freeze(manifest) });
}
