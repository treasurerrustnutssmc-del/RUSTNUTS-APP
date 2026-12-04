import { boardFileKind } from './boardFiles';
import { formatAuDate, isRealIsoDate } from './dates';
import { ROLE_LABEL } from './labels';
import type { MaintenanceExportAssets } from './maintenanceExport';
import {
  continuityTimestamp, parseContinuityFolder, type ContinuityActionRow, type ContinuityAllowed,
  type ContinuityFileRow, type ContinuityRead,
} from './officerContinuity';
import { melbourneDateShown, melbourneTime } from './rides';

export const CONTINUITY_INDEX_TITLE = 'Officer handover index';
export const CONTINUITY_INDEX_FILENAME = 'Officer-handover-index.pdf';
export const CONTINUITY_REFERENCE_MISSING = 'This reference can’t be matched in your current view.';
const FULL_REFERENCE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

type IndexRow = Readonly<{ reference: string; detail: string }>;
type IndexSection = Readonly<{ heading: string; count: number | null; coverage: string; rows: readonly IndexRow[] }>;
export type ContinuityIndex = Readonly<{
  title: string;
  scope: string;
  environment: string;
  checked: string;
  sections: readonly IndexSection[];
  instructions: string;
  custodian: string;
  support: string;
}>;

export const continuityCheckedTime = (time: string) => {
  const stamp = continuityTimestamp(time);
  return stamp ? `Checked ${melbourneDateShown(stamp)} · ${melbourneTime(stamp)} Melbourne time` : null;
};

function chapterLabel(read: ContinuityAllowed) {
  if (read.folder.chapterId === null) return 'National';
  return read.chapterName === 'West' || read.chapterName === 'North' ? read.chapterName : 'Selected chapter';
}

function indexRows<Row extends { reference: string }>(
  rows: readonly Row[], used: Set<string>, detailOf: (row: Row) => string | null,
): IndexRow[] | null {
  const output: IndexRow[] = [];
  for (const row of rows) {
    const detail = detailOf(row);
    if (!detail || !FULL_REFERENCE.test(row.reference) || used.has(row.reference)) return null;
    used.add(row.reference);
    output.push({ reference: row.reference, detail });
  }
  return output;
}

function checkedSection(heading: string, rows: IndexRow[]): IndexSection {
  return { heading, rows, count: rows.length, coverage: `${rows.length} checked ${rows.length === 1 ? 'record' : 'records'}` };
}

/** Project transferable fields only. The caller separately qualifies the original source capture. */
export function makeContinuityIndex(read: ContinuityRead): ContinuityIndex | null {
  if (read.kind !== 'allowed' || (read.dataset !== 'live' && read.dataset !== 'demo')
      || !parseContinuityFolder(read.folder, read.dataset) || read.files.kind !== 'checked') return null;
  const role = read.folder.role;
  if (role === null ? read.duties.kind !== 'inapplicable' : read.duties.kind !== 'checked') return null;
  const checked = continuityCheckedTime(read.files.checkedAt);
  if (!checked) return null;
  const used = new Set<string>();
  const files = indexRows(read.files.rows, used, row => {
    const stamp = continuityTimestamp(row.addedAt);
    return stamp ? `${boardFileKind(row.name, null)?.label ?? 'File'} · Added ${melbourneDateShown(stamp)}` : null;
  });
  if (!files) return null;
  const sections = [checkedSection(role === null ? 'Shared paperwork' : 'Seat paperwork', files)];
  const heading = 'Open meeting actions';
  if (role === null && read.actions.kind === 'inapplicable') {
    sections.push({ heading, count: null, coverage: 'No meeting-action scope for Club info.', rows: [] });
  } else if (role !== null && read.actions.kind === 'outsideAccess') {
    sections.push({ heading, count: null, coverage: 'Meeting actions are outside your access for this scope.', rows: [] });
  } else if (role !== null && read.actions.kind === 'checked') {
    const actions = indexRows(read.actions.rows, used, row => {
      if (row.dueOn === null) return 'Open · No date set';
      return isRealIsoDate(row.dueOn) ? `Open · Due ${formatAuDate(row.dueOn)}` : null;
    });
    if (!actions) return null;
    sections.push(checkedSection(heading, actions));
  } else {
    return null;
  }
  return {
    title: CONTINUITY_INDEX_TITLE,
    scope: role === null ? 'Club info' : `${chapterLabel(read)} · ${ROLE_LABEL[role]}`,
    environment: read.dataset === 'demo' ? 'Fictional club' : 'Live club',
    checked,
    sections,
    instructions: 'Open this folder’s Handover preview, refresh it and find the full record reference.',
    custodian: 'For club records, contact the designated club custodian.',
    support: 'App support: apps@rustnutssmc.com.au',
  };
}

type ReferenceMatch = { kind: 'file'; row: ContinuityFileRow } | { kind: 'action'; row: ContinuityActionRow };

/** Match the entire case-sensitive reference against the checked rows for this read only. */
export function matchContinuityReference(read: ContinuityRead, reference: string): ReferenceMatch | null {
  if (read.kind !== 'allowed' || !FULL_REFERENCE.test(reference)) return null;
  const files = read.files.kind === 'checked' ? read.files.rows.filter(row => row.reference === reference) : [];
  const actions = read.actions.kind === 'checked' ? read.actions.rows.filter(row => row.reference === reference) : [];
  if (files.length + actions.length !== 1) return null;
  return files.length === 1 ? { kind: 'file', row: files[0] } : { kind: 'action', row: actions[0] };
}

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, char => htmlEntities[char]);

function bundledAsset(value: string | null, mime: string, file: RegExp) {
  if (!value) return null;
  if (value.startsWith(`data:${mime};base64,`) && /^[A-Za-z0-9+/]+={0,2}$/.test(value.split(',')[1] ?? '')) {
    return value.split(',').length === 2 ? value : null;
  }
  try {
    const src = new URL(value);
    return /^https?:$/.test(src.protocol) && !src.username && !src.password && !src.hash && !src.search
      && file.test(src.pathname) ? src.href : null;
  } catch {
    return null;
  }
}

export function continuityIndexHtml(index: ContinuityIndex, assets: MaintenanceExportAssets): string {
  const logo = bundledAsset(assets.logoSrc, 'image/png', /\/logo(?:\.[a-f0-9]+)?\.png$/i);
  const font = bundledAsset(assets.fontSrc, 'font/ttf', /\/RustnutsStencil-Regular(?:\.[a-f0-9]+)?\.ttf$/i);
  const sections = index.sections.map(section => `
<section><h2>${escape(section.heading)}</h2><p>${escape(section.coverage)}</p>
${section.rows.length ? '<ul>' + section.rows.map(row =>
    `<li><span>${escape(row.detail)}</span> <code class="reference">${escape(row.reference)}</code></li>`,
  ).join('') + '</ul>' : ''}</section>`).join('');
  return `<!DOCTYPE html>
<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(index.title)}</title><style>
${font ? `@font-face{font-family:ClubStencil;src:url("${escape(font)}")}` : ''}
@page{size:A4;margin:14mm} *{box-sizing:border-box}
body{margin:0;padding:3mm;font:11pt/1.45 system-ui,sans-serif;color:#191613;background:#fff}
h1,h2{font-family:ClubStencil,system-ui,sans-serif;line-height:1.25;break-after:avoid}
h1{margin:.35rem 0;font-size:23pt} h2{margin:1.2rem 0 .3rem;font-size:15pt}
p{margin:.2rem 0 .5rem} img{display:block;width:72px;height:auto;margin-bottom:.75rem}
ul{list-style:none;padding:0;margin:0} li{border-bottom:1px solid #ccc;padding:.4rem 0;break-inside:avoid}
.reference{display:block;font-size:10pt;word-break:break-word;overflow-wrap:anywhere}
footer{margin-top:1.2rem;padding-top:.6rem;border-top:1px solid #555;break-inside:avoid}
</style></head><body>
${logo ? `<img src="${escape(logo)}" alt="Rustnuts SMC logo">` : ''}
<h1>${escape(index.title)}</h1><p><strong>${escape(index.scope)}</strong></p>
<p>${escape(index.environment)}</p><p>${escape(index.checked)}</p>
${sections}
<footer><p>${escape(index.instructions)}</p><p>${escape(index.custodian)}</p><p>${escape(index.support)}</p></footer>
</body></html>`;
}
