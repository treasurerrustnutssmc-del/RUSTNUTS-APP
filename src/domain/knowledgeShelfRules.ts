import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { canSeeMember, isApprovedMember } from './access';
import { settleActing } from './acting';
import { folderLabel, isBoardFolder, readsBoardFiles } from './boardFiles';
import { charCount, trimWords, type Block } from './chat';
import { isRealIsoDate } from './dates';
import { documentReadingControls } from './documentReadingControls';
import { documentBanner, markReviewedProblem, publishesDocument, readsDocument, reviewState, signDocumentProblem, stateLabel, versionState } from './documents';
import { KNOWLEDGE_CONCERNS, type KnowledgeAttributedEntry, type KnowledgeCommand, type KnowledgeCommandResult,
  type KnowledgeDocumentRead, type KnowledgeDocumentRow, type KnowledgeEntryRead, type KnowledgeFileDetail, type KnowledgeKind,
  type KnowledgePage, type KnowledgeQueue, type KnowledgeRead, type KnowledgeReportReview, type KnowledgeReportSummary,
  type KnowledgeRow, type KnowledgeSearch, type KnowledgeVersion, type KnowledgeWords } from './knowledgeShelf';
import { AGREE_FIRST, hasAgreedPostingRules } from './postingRules';
import { displayName, FORMER_MEMBER } from './profile';
import { isAnyBoard } from './social/help';
import type { ClubData, ClubDocument, DocumentVersion, Member } from './types';

type Validation<T> = { valid: true; value: T } | { valid: false };
const valid = <T>(value: T): Validation<T> => ({ valid: true, value });
const invalid = { valid: false } as const;
const unavailable = { status: 'unavailable' } as const;
const ready = <T>(value: T) => ({ status: 'ready' as const, value });
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
// JSONB strings cannot contain NUL or unpaired surrogates. A surrogate pair counts as one code point.
const sqlText = (v: unknown): v is string => typeof v === 'string' && !/[\u0000\uD800-\uDFFF]/u.test(v);
const opaqueId = (v: unknown): v is string => sqlText(v) && v.length > 0;
const positiveInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
const day = (v: unknown): v is string => typeof v === 'string' && v.length === 10 && isRealIsoDate(v);
const words = (v: unknown, min: number, max = Infinity): string | null => {
  if (!sqlText(v)) return null;
  const clean = trimWords(v);
  const length = charCount(clean);
  return length >= min && length <= max ? clean : null;
};

/** Preserve the supplied destination. Only the DNS hostname used for display is lowercased. */
export function knowledgeDestination(url: unknown): { url: string; domain: string } | null {
  if (typeof url !== 'string' || url.length > 2048 || /[^\x21-\x7e]/.test(url)) return null;
  const match = /^https:\/\/([a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?([/?#][a-zA-Z0-9._~!$&'()*+,;=:@/?#%-]*)?$/.exec(url);
  if (!match || /%(?![a-fA-F0-9]{2})/.test(url)) return null;
  const host = match[1].toLowerCase();
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 || !/^[a-z]{2,63}$/.test(labels[labels.length - 1])) return null;
  if (labels.some(l => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l) || l.startsWith('xn--'))) return null;
  if (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === host && !parsed.username && !parsed.password ? { url, domain: host } : null;
  } catch { return null; }
}

export function validateKnowledgeDraft(raw: unknown): Validation<KnowledgeWords> {
  if (!record(raw)) return invalid;
  const title = words(raw.title, 1, 100);
  if (title === null) return invalid;
  if (raw.kind === 'tip') {
    const note = words(raw.note, 1, 1000);
    return note !== null && keys(raw, ['kind', 'title', 'note']) ? valid({ kind: 'tip', title, note }) : invalid;
  }
  if (raw.kind !== 'reference' || !keys(raw, ['kind', 'title', 'note', 'sourceLabel', 'sourceDate', 'url'])) return invalid;
  const sourceLabel = words(raw.sourceLabel, 1);
  const destination = knowledgeDestination(raw.url);
  const note = 'note' in raw ? words(raw.note, 0, 1000) : '';
  const sourceDate = 'sourceDate' in raw ? raw.sourceDate : null;
  if (!sourceLabel || !destination || note === null || !(sourceDate === null || day(sourceDate))) return invalid;
  return valid({ kind: 'reference', title, note, sourceLabel, url: destination.url, sourceDate });
}

type WithDraft = Extract<KnowledgeCommand, { operation: 'create' | 'correct' }>;
type NormalisedCommand = Exclude<KnowledgeCommand, WithDraft> | (WithDraft & { draft: KnowledgeWords });

export function validateKnowledgeCommand(raw: unknown): Validation<NormalisedCommand> {
  if (!record(raw)) return invalid;
  const { operation, entryId, expectedRevision, requestId, reportId, versionId, documentId, concern } = raw;
  const only = (...fields: string[]) => keys(raw, ['operation', ...fields]);
  switch (operation) {
    case 'create':
    case 'correct': {
      const draft = validateKnowledgeDraft(raw.draft);
      if (!draft.valid || !opaqueId(requestId)) return invalid;
      if (operation === 'create') return only('requestId', 'draft') ? valid({ operation, requestId, draft: draft.value }) : invalid;
      const explanation = words(raw.explanation, 1, 240);
      return only('requestId', 'entryId', 'expectedRevision', 'draft', 'explanation') && opaqueId(entryId) && positiveInt(expectedRevision) && explanation
        ? valid({ operation, requestId, entryId, expectedRevision, draft: draft.value, explanation }) : invalid;
    }
    case 'withdraw':
      return only('entryId', 'expectedRevision', 'requestId') && opaqueId(entryId) && positiveInt(expectedRevision) && opaqueId(requestId)
        ? valid({ operation, requestId, entryId, expectedRevision }) : invalid;
    case 'report':
      return only('entryId', 'expectedRevision', 'concern') && opaqueId(entryId) && positiveInt(expectedRevision)
        && (concern === KNOWLEDGE_CONCERNS[0] || concern === KNOWLEDGE_CONCERNS[1]) ? valid({ operation, entryId, expectedRevision, concern }) : invalid;
    case 'dismiss':
      return only('reportId') && opaqueId(reportId) ? valid({ operation, reportId }) : invalid;
    case 'remove':
      return only('reportId', 'expectedRevision') && opaqueId(reportId) && positiveInt(expectedRevision)
        ? valid({ operation, reportId, expectedRevision }) : invalid;
    case 'review':
    case 'sign':
      return only('documentId', 'versionId') && opaqueId(documentId) && opaqueId(versionId) ? valid({ operation, documentId, versionId }) : invalid;
    default:
      return invalid;
  }
}

const rank: Record<KnowledgeKind, number> = { document: 0, board_file: 1, tip: 2, reference: 3 };
type Order = { at: string; rank: number; id: string };
function instantKey(at: string): string | null {
  const m = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,6}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(at);
  if (!m || m[0] !== at || !day(m[1])) return null;
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  const utc = new Date(ms);
  if (utc.getUTCFullYear() < 1 || utc.getUTCFullYear() > 9999) return null;
  // Date supplies the UTC seconds and milliseconds. Retain the remaining PostgreSQL microseconds.
  return utc.toISOString().slice(0, -1) + (m[5] ?? '').padEnd(6, '0').slice(3) + 'Z';
}
function decodeCursor(cursor: string): { digest: string; order: Order } | null {
  const parts = cursor.split('|');
  const [version, digest, at, kindRank, idHex] = parts;
  if (parts.length !== 5 || version !== 'ks1' || !/^[a-f0-9]{64}$/.test(digest) || digest.length !== 64 || !instantKey(at)
    || !['0', '1', '2', '3'].includes(kindRank) || !idHex || /[^0-9a-f]/.test(idHex) || idHex.length % 2) return null;
  try {
    const id = decodeURIComponent(idHex.replace(/../g, '%$&'));
    return opaqueId(id) ? { digest, order: { at, rank: Number(kindRank), id } } : null;
  } catch { return null; }
}

export function normaliseKnowledgeSearch(raw: unknown): Validation<KnowledgeSearch> {
  if (!record(raw) || !keys(raw, ['scope', 'query', 'kind', 'cursor', 'limit'])) return invalid;
  const { scope, kind } = raw;
  const query = words(raw.query, 0, 80);
  const cursor = 'cursor' in raw ? raw.cursor : null;
  const limit = 'limit' in raw ? raw.limit : 20;
  if (scope !== 'shelf' && scope !== 'mine' || query === null || charCount(query) === 1) return invalid;
  if (kind !== 'all' && kind !== 'document' && kind !== 'board_file' && kind !== 'tip' && kind !== 'reference') return invalid;
  if (scope === 'mine' && (kind === 'board_file' || kind === 'document')) return invalid;
  if (!(cursor === null || typeof cursor === 'string' && decodeCursor(cursor)) || !positiveInt(limit) || limit > 40) return invalid;
  return valid({ scope, query, kind, cursor, limit });
}
function contextDigest(actor: string, q: KnowledgeSearch): string {
  // Concatenated UTF-8 octet-length-prefixed fields make SQL independent of JSON whitespace/escaping.
  const material = ['ks1', actor, q.scope, q.query, q.kind].map(s => utf8ToBytes(s).length + ':' + s).join('');
  return bytesToHex(sha256(utf8ToBytes(material)));
}
function ordering(row: KnowledgeRow): Order {
  if (row.kind === 'document') return { at: row.publishedAt, rank: rank.document, id: row.versionId };
  if (row.kind === 'board_file') return { at: row.addedAt, rank: rank.board_file, id: row.fileId };
  return { at: row.correctedAt ?? row.sharedAt, rank: rank[row.kind], id: row.entryId };
}
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function compareOrder(a: Order, b: Order): number {
  return compare(instantKey(b.at)!, instantKey(a.at)!) || a.rank - b.rank
    || compare(bytesToHex(utf8ToBytes(a.id)), bytesToHex(utf8ToBytes(b.id)));
}

/** In-memory source state only. Auth-backed presence is independent of a retained Member row. */
type EntryBase = { id: string; authorId: string; revision: number };
type ActiveEntry = EntryBase & { state: 'active'; draft: KnowledgeWords; sharedAt: string; correctedAt: string | null; latestExplanation: string | null };
export type KnowledgeStoredEntry = ActiveEntry | (EntryBase & { state: 'withdrawn' | 'removed' });
export interface KnowledgeStoredReport extends KnowledgeReportSummary {
  entryId: string; reporterId: string; outcome: 'removed' | 'dismissed' | 'withdrawn' | null;
}
export interface KnowledgeSources {
  actorId: string | null; extantAccountIds: readonly string[]; data: ClubData; clubDay: string;
  entries: readonly KnowledgeStoredEntry[]; reports: readonly KnowledgeStoredReport[]; blocks: readonly Block[];
}
function eligible(s: KnowledgeSources, id: string | null): Member | null {
  if (!id || !s.extantAccountIds.includes(id)) return null;
  const m = s.data.members.find(person => person.id === id) ?? null;
  return isApprovedMember(m) ? m : null;
}
function activeAuthor(s: KnowledgeSources, entry: KnowledgeStoredEntry | undefined): Member | null {
  return entry?.state === 'active' ? eligible(s, entry.authorId) : null;
}
function hidden(s: KnowledgeSources, viewer: string, entry: ActiveEntry): boolean {
  return s.blocks.some(b => b.blockerId === viewer && b.blockedId === entry.authorId || b.blockedId === viewer && b.blockerId === entry.authorId)
    || s.reports.some(r => r.reporterId === viewer && r.entryId === entry.id && r.outcome === null);
}
function entryRow(entry: ActiveEntry, author: Member) {
  return { kind: entry.draft.kind, entryId: entry.id, revision: entry.revision, title: entry.draft.title, authorLabel: displayName(author),
    sharedAt: entry.sharedAt, correctedAt: entry.correctedAt };
}
function attributed(entry: ActiveEntry, author: Member): KnowledgeAttributedEntry {
  return { ...entryRow(entry, author), ...entry.draft, latestExplanation: entry.latestExplanation };
}
export function knowledgeEntry(s: KnowledgeSources, id: string, expectedRevision: number | null): KnowledgeEntryRead {
  const viewer = eligible(s, s.actorId);
  const entry = s.entries.find(e => e.id === id);
  const author = activeAuthor(s, entry);
  if (!viewer || !author || entry?.state !== 'active' || hidden(s, viewer.id, entry)) return unavailable;
  if (expectedRevision !== null && !positiveInt(expectedRevision)) return unavailable;
  if (expectedRevision !== null && entry.revision !== expectedRevision) return { status: 'changed' };
  const own = viewer.id === entry.authorId;
  return ready({ ...attributed(entry, author), actions: { canCorrect: own && hasAgreedPostingRules(viewer), canWithdraw: own, canReport: !own } });
}

/** The existing label formatter only reads commencesOn, though its source signature takes a whole version. */
export function knowledgeDocumentStateLabel(row: KnowledgeDocumentRow): string {
  return stateLabel(row.state, { commencesOn: row.stateCommencesOn } as DocumentVersion);
}

function documentRow(doc: ClubDocument, v: DocumentVersion, data: ClubData, clubDay: string): KnowledgeDocumentRow | null {
  const state = versionState(v, data, clubDay);
  const base = { kind: 'document' as const, documentId: doc.id, versionId: v.id, documentKind: doc.kind, title: doc.title,
    label: v.label, publishedAt: v.publishedAt };
  return state === 'upcoming' ? day(v.commencesOn) ? { ...base, state, stateCommencesOn: v.commencesOn } : null
    : { ...base, state, stateCommencesOn: null };
}
export function knowledgePage(s: KnowledgeSources, raw: unknown): KnowledgeRead<KnowledgePage> {
  const viewer = eligible(s, s.actorId);
  const checked = normaliseKnowledgeSearch(raw);
  if (!viewer || !checked.valid || !day(s.clubDay)) return unavailable;
  const q = checked.value;
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  const digest = contextDigest(viewer.id, q);
  if (cursor && cursor.digest !== digest) return unavailable;
  const data = settleActing(s.data, s.clubDay);
  const canReadBoardFiles = readsBoardFiles(viewer, data.positions);
  const query = q.query.toLowerCase();
  const matches = (...fields: string[]) => fields.some(f => f.toLowerCase().includes(query));
  const wants = (kind: KnowledgeKind) => q.kind === 'all' || q.kind === kind;
  const rows: KnowledgeRow[] = [];
  if (q.scope === 'shelf' && wants('document')) {
    const docs = new Map((data.documents ?? []).filter(d => readsDocument(viewer, d)).map(d => [d.id, d]));
    for (const v of data.documentVersions ?? []) {
      const doc = docs.get(v.documentId);
      if (doc && matches(doc.title, v.label, v.whatChanged)) {
        const row = documentRow(doc, v, data, s.clubDay);
        if (!row) return unavailable;
        rows.push(row);
      }
    }
  }
  if (q.scope === 'shelf' && wants('board_file') && canReadBoardFiles) {
    for (const f of data.boardFiles ?? []) {
      if (isBoardFolder(f, data) && matches(f.name)) rows.push({ kind: 'board_file', fileId: f.id, folder: folderLabel(f, data), title: f.name, addedAt: f.addedAt });
    }
  }
  for (const entry of s.entries) {
    if (entry.state !== 'active' || !wants(entry.draft.kind) || q.scope === 'mine' && entry.authorId !== viewer.id) continue;
    const author = activeAuthor(s, entry);
    if (!author || hidden(s, viewer.id, entry)) continue;
    const { draft } = entry;
    if (matches(draft.title, draft.note, draft.kind === 'reference' ? draft.sourceLabel : '')) rows.push(entryRow(entry, author));
  }
  const keyed = rows.map(row => ({ row, order: ordering(row) }));
  if (keyed.some(k => !instantKey(k.order.at) || !opaqueId(k.order.id))) return unavailable;
  const window = keyed.filter(k => !cursor || compareOrder(k.order, cursor.order) > 0)
    .sort((a, b) => compareOrder(a.order, b.order)).slice(0, q.limit + 1);
  const page = window.slice(0, q.limit);
  const last = page.at(-1)?.order;
  const nextCursor = window.length > q.limit && last
    ? ['ks1', digest, last.at, last.rank, bytesToHex(utf8ToBytes(last.id))].join('|') : null;
  return ready({ scope: q.scope, query: q.query, kind: q.kind, clubDay: s.clubDay, canReadBoardFiles, rows: page.map(k => k.row), nextCursor });
}

export function knowledgeFile(s: KnowledgeSources, id: string): KnowledgeRead<KnowledgeFileDetail> {
  const viewer = eligible(s, s.actorId);
  if (!viewer || !day(s.clubDay)) return unavailable;
  const data = settleActing(s.data, s.clubDay);
  if (!readsBoardFiles(viewer, data.positions)) return unavailable;
  const f = data.boardFiles?.find(file => file.id === id);
  return f && isBoardFolder(f, data) ? ready({ fileId: f.id, name: f.name, folder: folderLabel(f, data), addedAt: f.addedAt, path: f.path }) : unavailable;
}

function versionMetadata(v: DocumentVersion): KnowledgeVersion {
  const { id, number, label, publishedAt, approvingBody, approvedOn, commencesOn } = v;
  return { id, number, label, publishedAt, approvingBody, approvedOn, commencesOn };
}
export function knowledgeDocument(s: KnowledgeSources, id: string, versionId: string): KnowledgeDocumentRead {
  const viewer = eligible(s, s.actorId);
  const { clubDay } = s;
  if (!viewer || !day(clubDay)) return unavailable;
  const data = settleActing(s.data, clubDay);
  const doc = data.documents?.find(d => d.id === id);
  const open = data.documentVersions?.find(v => v.id === versionId && v.documentId === id);
  if (!doc || !readsDocument(viewer, doc) || !open || typeof open.body !== 'string') return unavailable;
  const chapter = data.chapters.find(c => c.id === doc.chapterId);
  if (doc.chapterId !== null && !chapter) return unavailable;
  const controls = documentReadingControls(viewer, doc, open, data, clubDay);
  const { state, currentVersionId, asked, signed, due } = controls.publisher;
  const banner = documentBanner(open, data, clubDay);
  const by = data.members.find(m => m.id === open.publishedBy && s.extantAccountIds.includes(m.id) && canSeeMember(viewer, m, data.positions));
  return ready({ clubDay, documentId: id, documentKind: doc.kind, title: doc.title, chapterLabel: chapter?.name ?? null,
    asksSignOff: doc.asksSignOff, reviewMonths: doc.reviewMonths, reviewedOn: doc.reviewedOn,
    selected: { ...versionMetadata(open), body: open.body, freshSignOff: open.freshSignOff, whatChanged: open.whatChanged,
      publisherLabel: by ? displayName(by) : open.publishedBy ? FORMER_MEMBER : null },
    versions: controls.versions.map(v => ({ ...versionMetadata(v.version), state: v.state })), state, inForceId: currentVersionId ?? null,
    banner: banner ? { kind: banner.kind, targetId: banner.target.id, state: banner.state } : null,
    signStatus: controls.signoff.status, signedAt: controls.signoff.mine?.signedAt ?? null, canSave: true,
    canSign: signDocumentProblem(viewer, versionId, data, clubDay) === null,
    publisher: publishesDocument(viewer, doc.chapterId, data.positions) ? {
      currentVersionId: currentVersionId ?? null, reviewDueOn: due, reviewStatus: reviewState(doc, data, clubDay), asked, signed, canPublish: true,
      canRecordApproval: open.approvedOn === null && state !== 'superseded',
      canReview: markReviewedProblem(viewer, id, data, clubDay) === null, canShowSignoffs: doc.asksSignOff,
    } : null,
  });
}

/** A knowledge report follows the existing any-board content-report scope. */
function moderates(s: KnowledgeSources): boolean {
  const viewer = eligible(s, s.actorId);
  return !!viewer && day(s.clubDay) && isAnyBoard(viewer, settleActing(s.data, s.clubDay).positions);
}
function openReport(s: KnowledgeSources, report: KnowledgeStoredReport) {
  if (report.outcome !== null || !s.extantAccountIds.includes(report.reporterId)) return undefined;
  const target = s.entries.find(e => e.id === report.entryId);
  return target?.state === 'active' && s.extantAccountIds.includes(target.authorId) ? target : undefined;
}
export function knowledgeReportReview(s: KnowledgeSources, reportId: string): KnowledgeRead<KnowledgeReportReview> {
  if (!moderates(s)) return unavailable;
  const report = s.reports.find(r => r.id === reportId);
  const target = report && openReport(s, report);
  if (!report || !target) return unavailable;
  const author = activeAuthor(s, target);
  return author ? ready<KnowledgeReportReview>({ state: 'active', reportId, reportedRevision: report.reportedRevision, currentRevision: target.revision,
    entry: attributed(target, author), actions: ['dismiss', 'remove'] })
    : ready<KnowledgeReportReview>({ state: 'entry_unavailable', reportId, actions: ['dismiss'] });
}
export function knowledgeQueue<T>(s: KnowledgeSources, ordinary: T[]): KnowledgeQueue<T> {
  if (!moderates(s)) return { ordinary, knowledge: { status: 'unavailable', rows: [] } };
  const rows = s.reports.filter(r => openReport(s, r))
    .map(({ id, kind, reportedRevision, concern, createdAt }) => ({ id, kind, reportedRevision, concern, createdAt }))
    .sort((a, b) => compare(instantKey(b.createdAt)!, instantKey(a.createdAt)!) || compare(a.id, b.id));
  return { ordinary, knowledge: { status: 'ready', rows } };
}

interface KnowledgeTransition {
  result: KnowledgeCommandResult;
  entries: readonly KnowledgeStoredEntry[];
  reports: readonly KnowledgeStoredReport[];
}
type Allocation = { allocatedId: string; now: string };

/** A pure single mutation. The caller supplies trusted allocation/time and owns request receipts and canonical document delegates. */
export function transitionKnowledge(s: KnowledgeSources, raw: unknown, allocation: Allocation): KnowledgeTransition {
  const finish = (result: KnowledgeCommandResult, entries = s.entries, reports = s.reports): KnowledgeTransition => ({ result, entries, reports });
  const viewer = eligible(s, s.actorId);
  if (!viewer || !day(s.clubDay)) return finish(unavailable);
  const checked = validateKnowledgeCommand(raw);
  if (!checked.valid || !instantKey(allocation.now)) return finish({ status: 'invalid' });
  const c = checked.value;
  const applied = { status: 'applied' } as const;
  const consent = { status: 'refused', reason: AGREE_FIRST } as const;
  const terminate = (entry: ActiveEntry, state: 'removed' | 'withdrawn') => finish(applied,
    s.entries.map(e => e.id === entry.id ? { id: e.id, authorId: e.authorId, revision: Math.min(e.revision + 1, 2147483647), state } : e),
    s.reports.map(r => r.entryId === entry.id && r.outcome === null ? { ...r, outcome: state } : r));
  if (c.operation === 'sign' || c.operation === 'review') return finish({ status: 'invalid' });
  if (c.operation === 'create') {
    if (!hasAgreedPostingRules(viewer)) return finish(consent);
    if (!opaqueId(allocation.allocatedId) || s.entries.some(e => e.id === allocation.allocatedId)) return finish({ status: 'conflict' });
    return finish(applied, [...s.entries, { id: allocation.allocatedId, authorId: viewer.id, revision: 1, state: 'active',
      draft: c.draft, sharedAt: allocation.now, correctedAt: null, latestExplanation: null }]);
  }
  if (c.operation === 'remove' || c.operation === 'dismiss') {
    const review = knowledgeReportReview(s, c.reportId);
    if (review.status !== 'ready') return finish(unavailable);
    if (c.operation === 'dismiss') {
      const target = s.reports.find(r => r.id === c.reportId)!.entryId;
      return finish(applied, s.entries, s.reports.map(r =>
        r.entryId === target && r.outcome === null ? { ...r, outcome: 'dismissed' } : r));
    }
    if (review.value.state !== 'active') return finish(unavailable);
    if (review.value.currentRevision !== c.expectedRevision) return finish({ status: 'conflict' });
    const targetId = review.value.entry.entryId;
    return terminate(s.entries.find((e): e is ActiveEntry => e.id === targetId && e.state === 'active')!, 'removed');
  }
  const entry = s.entries.find(e => e.id === c.entryId);
  if (entry?.state !== 'active' || !activeAuthor(s, entry) || hidden(s, viewer.id, entry)) return finish(unavailable);
  const own = viewer.id === entry.authorId;
  if (c.operation === 'report' ? own : !own) return finish(unavailable);
  if (c.expectedRevision !== entry.revision) return finish({ status: 'conflict' });
  if (c.operation === 'withdraw') return terminate(entry, 'withdrawn');
  if (c.operation === 'report') {
    if (!opaqueId(allocation.allocatedId) || s.reports.some(r => r.id === allocation.allocatedId)) return finish({ status: 'conflict' });
    return finish(applied, s.entries, [...s.reports, { id: allocation.allocatedId, kind: 'knowledge_entry', entryId: entry.id,
      reporterId: viewer.id, reportedRevision: c.expectedRevision, concern: c.concern, createdAt: allocation.now, outcome: null }]);
  }
  if (!hasAgreedPostingRules(viewer)) return finish(consent);
  if (c.draft.kind !== entry.draft.kind) return finish({ status: 'invalid' });
  if (entry.revision === 2147483647) return finish({ status: 'conflict' });
  const updated: ActiveEntry = { ...entry, draft: c.draft, correctedAt: allocation.now,
    latestExplanation: c.explanation, revision: entry.revision + 1 };
  return finish(applied, s.entries.map(e => e.id === entry.id ? updated : e));
}
