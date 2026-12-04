import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { AlbumOriginal } from '../data/albumExportPorts';
import type { Block } from './chat';
import type { GalleryItem } from './gallery';
import { canReadGalleryItem, galleryRemovalActorProblem, type GalleryRemovalOpenRef } from './galleryRemoval';
import { clubYearReportAllowed, clubYearReportYear } from './clubYearReport';
import type { Member, Position } from './types';
import { isRealIsoDate } from './dates';
import { historyDateLabel, type HistoryPrecision } from './social/history';
export type ArchiveDate = {
  on: string;
  precision: HistoryPrecision;
} | null;
export interface ArchiveStop {
  planVersion: string;
  index: number;
}
export interface ReviewedStop extends ArchiveStop {
  rideId: string;
  name: string;
  kind: string;
}
export interface ArchiveInput {
  date: ArchiveDate;
  time: string | null;
  photoCredit: string | null;
  source: string | null;
  accountKind: 'document' | 'recollection' | null;
  account: string | null;
  narrator: string | null;
  rideVisible: boolean;
  order: number | null;
  stop: ArchiveStop | null;
  historyOffer: boolean;
  pdfAllowed: boolean;
}
export interface SourceWitness {
  galleryId: string;
  uploadedBy: string;
  kind: 'photo';
  path: string;
  postedAt: string;
  rideId: string | null;
  rideTitle: string | null;
  caption: string | null;
  objectKey: string;
  stop: ReviewedStop | null;
}
export type ArchiveSelectionRef = {
  galleryId: string;
  ownerVersion: string;
  placementVersion: string;
  historyId: string;
};
export type ArchiveRef = {
  scope: 'own';
  galleryId: string;
} | {
  scope: 'offer';
  galleryId: string;
  ownerVersion: string;
  placementVersion: string | null;
  historyId: string | null;
} | ({
  scope: 'entry';
} & ArchiveSelectionRef) | {
  scope: 'ride';
  galleryId: string;
  ownerVersion: string;
  rideId: string;
};
export type ArchiveScope = 'ride' | 'history' | 'pdf';
export type ArchiveOwnerCommand = {
  op: 'write';
  input: ArchiveInput;
  witness: SourceWitness | null;
  affirmed: ArchiveScope[];
} | {
  op: 'reduce';
  remove: ArchiveScope[];
} | {
  op: 'clear';
};
export type ArchiveSave = {
  galleryId: string;
  expected: string | null;
  change: string;
  command: ArchiveOwnerCommand;
};
export type ArchivePlacement = {
  galleryId: string;
  ownerVersion: string;
  expected: string | null;
  change: string;
  historyId: string | null;
};
export type ArchiveActor = {
  id: string;
  eligible: boolean;
  keeper: boolean;
  canRead: (galleryId: string) => boolean;
};
/** Capture from the current demo stores on each operation. Report-review access is intentionally separate. */
export function archiveActorFor(context: {
  today: string;
  me: Member | null;
  positions: Position[];
  authExists: boolean;
  gallery: (id: string) => GalleryItem | undefined;
  blocks: Block[];
  ownOpenReports: GalleryRemovalOpenRef[];
}): ArchiveActor {
  const { me, positions, authExists, gallery, blocks, ownOpenReports } = context;
  const eligible = galleryRemovalActorProblem(me, authExists) === null;
  return { id: me?.id ?? '', eligible, keeper: eligible && clubYearReportAllowed(me, positions.filter(p => !p.actingUntil || p.actingUntil >= context.today)),
    canRead: id => canReadGalleryItem(me, gallery(id), blocks, ownOpenReports, authExists) };
}
type Proof = {
  version: string;
  kind: string;
  change: string | null;
  expected: string | null;
  digest: string;
};
type Material = Proof & {
  input: ArchiveInput | null;
  witness: SourceWitness | null;
};
type Placement = Proof & {
  ownerVersion: string;
  historyId: string | null;
};
export type ArchiveSource = Omit<SourceWitness, 'stop' | 'objectKey' | 'kind'> & {
  kind: 'photo' | 'video';
  stops: ReviewedStop[];
};
export interface ArchiveState {
  today: string;
  freshVersion: () => string;
  sources: Readonly<Record<string, ArchiveSource>>;
  history: Readonly<Record<string, {
    id: string;
    title: string;
    happenedOn: string;
    archived: boolean;
  }>>;
  materials: Readonly<Record<string, Material>>;
  placements: Readonly<Record<string, Placement>>;
}
/** Called only for a confirmed removal or erasure from the authoritative demo store. */
export function forgetArchiveSource(state: ArchiveState, id: string): ArchiveState {
  const materials = { ...state.materials }, placements = { ...state.placements }, sources = { ...state.sources };
  delete materials[id];
  delete placements[id];
  delete sources[id];
  return { ...state, materials, placements, sources };
}
type Scalar = null | string | number | boolean | Scalar[];
const scopes: ArchiveScope[] = ['ride', 'history', 'pdf'];
const inputKeys = 'date time photoCredit source accountKind account narrator rideVisible order stop historyOffer pdfAllowed';
const witnessKeys = 'galleryId uploadedBy kind path postedAt rideId rideTitle caption objectKey stop';
function requireArchive(condition: unknown): asserts condition {
  if (!condition)
    throw new Error('Archive details are invalid or no longer available.');
}
function exact(v: unknown, keys: string): v is Record<string, unknown> {
  if (!v || Array.isArray(v) || typeof v !== 'object')
    return false;
  const names = keys.split(' ');
  return Object.keys(v).length === names.length && names.every(k => Object.prototype.hasOwnProperty.call(v, k));
}
function literal(value: unknown, max: number): string | null {
  requireArchive(value === null || typeof value === 'string');
  if (value === null)
    return null;
  // Reject C0, DEL/C1 and Unicode bidi overrides/isolates before trimming.
  requireArchive(![...value].some(ch => { const n = ch.codePointAt(0)!; return n < 32 || n >= 127 && n <= 159 || n >= 8234 && n <= 8238 || n >= 8294 && n <= 8297; }));
  const trimmed = value.trim();
  requireArchive([...trimmed].length <= max);
  return trimmed || null;
}
const integer = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const instant = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v) && isRealIsoDate(v.slice(0, 10));
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export function cleanArchive(value: unknown, today: string, rideId: string | null): ArchiveInput {
  requireArchive(exact(value, inputKeys));
  const { date, time, rideVisible, historyOffer, pdfAllowed, order, stop } = value;
  if (date !== null) {
    requireArchive(exact(date, 'on precision') && typeof date.on === 'string' && isRealIsoDate(date.on) && date.on <= today);
    requireArchive(date.precision === 'day' || date.precision === 'month' && date.on.endsWith('-01') || date.precision === 'year' && date.on.endsWith('-01-01'));
  }
  requireArchive(time === null || typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) && date?.precision === 'day');
  requireArchive(typeof rideVisible === 'boolean' && typeof historyOffer === 'boolean' && typeof pdfAllowed === 'boolean');
  requireArchive((!pdfAllowed || historyOffer) && (!rideVisible || rideId !== null));
  requireArchive(order === null || rideVisible && integer(order, 1, 999));
  requireArchive(stop === null || rideVisible && exact(stop, 'planVersion index') && instant(stop.planVersion) && integer(stop.index, 0, 14));
  const account = literal(value.account, 1000), narrator = literal(value.narrator, 80);
  const kind = value.accountKind;
  requireArchive(kind === null || kind === 'document' || kind === 'recollection');
  requireArchive(!account || kind !== null && (!narrator || kind === 'recollection'));
  return { date: date && { on: date.on as string, precision: date.precision as HistoryPrecision }, time, photoCredit: literal(value.photoCredit, 80), source: literal(value.source, 160),
    accountKind: account ? kind : null, account, narrator: account ? narrator : null, rideVisible, order, stop: stop && { index: stop.index as number, planVersion: stop.planVersion as string }, historyOffer, pdfAllowed };
}
export function archiveDateLabel(date: ArchiveDate) {
  return date ? historyDateLabel({ happenedOn: date.on, precision: date.precision }) : 'Capture date unknown';
}
type Sequence = Pick<ArchiveInput, 'order' | 'date' | 'time'> & {
  galleryId: string;
};
function cmp(a: string | number | null, b: string | number | null): number {
  if (a === b)
    return 0;
  if (a === null || b === null)
    return a === null ? 1 : -1;
  return a < b ? -1 : 1;
}
export function compareArchiveRide(a: Sequence, b: Sequence) {
  return cmp(a.order, b.order) || cmp(a.date?.on ?? null, b.date?.on ?? null) || cmp(a.time, b.time) || cmp(a.galleryId, b.galleryId);
}
export function archiveTupleBytes(value: Scalar): Uint8Array {
  let tag: string, payload: Uint8Array;
  const utf8 = new TextEncoder();
  if (Array.isArray(value)) {
    tag = 'A';
    const children = value.map(archiveTupleBytes);
    payload = new Uint8Array(children.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const child of children) {
      payload.set(child, offset);
      offset += child.length;
    }
  }
  else if (value === null) {
    tag = 'N';
    payload = new Uint8Array();
  }
  else if (typeof value === 'boolean') {
    tag = 'B';
    payload = Uint8Array.of(value ? 1 : 0);
  }
  else {
    tag = typeof value === 'string' ? 'S' : 'I';
    payload = utf8.encode(String(value));
  }
  const result = new Uint8Array(payload.length + 5);
  result[0] = tag.charCodeAt(0);
  new DataView(result.buffer).setUint32(1, payload.length, false);
  result.set(payload, 5);
  return result;
}
export const archiveTupleDigest = (tuple: Scalar) => bytesToHex(sha256(archiveTupleBytes(tuple)));
function scopeSet(v: unknown): ArchiveScope[] {
  requireArchive(Array.isArray(v) && v.every(s => scopes.includes(s)) && new Set(v).size === v.length);
  return scopes.filter(s => v.includes(s));
}
export type ArchiveObjectKey = string;
function checkedObjectKey(objectKey: string): ArchiveObjectKey {
  requireArchive(typeof objectKey === 'string' && objectKey.length > 0 && [...objectKey].length <= 1024);
  const k: unknown = JSON.parse(objectKey);
  requireArchive(Array.isArray(k) && JSON.stringify(k) === objectKey && ['live', 'demo-bundled', 'demo-file'].includes(k[0]) &&
    typeof k[1] === 'string' && k[1].length > 0 && integer(k[2], 1, Number.MAX_SAFE_INTEGER) &&
    (k[3] === null || typeof k[3] === 'string' && k[3] === k[3].toLowerCase()) &&
    (k[0] === 'live' ? k.length === 7 && (k[4] === 'version' && typeof k[5] === 'string' && /^[A-Za-z0-9_.-]+$/.test(k[5]) && (k[6] === null || typeof k[6] === 'string' && /^"[!#-~]+"$/.test(k[6])) ||
      k[4] === 'strong-etag' && k[5] === null && typeof k[6] === 'string' && /^"[!#-~]+"$/.test(k[6])) : k.length === 5 && typeof k[4] === 'string' && !!k[4]) &&
    k.every(v => typeof v !== 'string' || !/(?:https?|blob|file|content|data):/i.test(v)));
  return objectKey;
}
export function archiveObjectKey(original: AlbumOriginal): ArchiveObjectKey {
  const mime = original.contentType?.trim().toLowerCase() || null;
  const values: (string | number | null)[] = [original.kind, original.objectId, original.bytes, mime];
  if (original.kind === 'live') {
    const v = original.version;
    values.push(v.kind, v.kind === 'version' ? v.versionId : null, v.strongETag);
  }
  else
    values.push(original.revision);
  return checkedObjectKey(JSON.stringify(values));
}
function checkedWitness(w: SourceWitness) {
  requireArchive(exact(w, witnessKeys) && w.kind === 'photo' && instant(w.postedAt)
    && [w.galleryId, w.uploadedBy, w.path].every(s => typeof s === 'string' && !!s)
    && [w.rideId, w.rideTitle, w.caption].every(s => s === null || typeof s === 'string'));
  checkedObjectKey(w.objectKey);
  const s = w.stop;
  requireArchive(s === null || exact(s, 'rideId planVersion index name kind') && s.rideId === w.rideId && instant(s.planVersion) &&
    integer(s.index, 0, 14) && typeof s.name === 'string' && !!s.name && ['fuel', 'coffee', 'lunch', 'regroup', 'other'].includes(s.kind));
  return { ...w, stop: w.stop && { ...w.stop } };
}
function canonical(command: ArchiveOwnerCommand, today: string): ArchiveOwnerCommand {
  if (command.op === 'clear') {
    requireArchive(exact(command, 'op'));
    return { op: 'clear' };
  }
  if (command.op === 'reduce') {
    requireArchive(exact(command, 'op remove'));
    const remove = scopeSet(command.remove);
    requireArchive(remove.length > 0);
    return { op: 'reduce', remove };
  }
  requireArchive(command.op === 'write' && exact(command, 'op input witness affirmed'));
  const w = command.witness === null ? null : checkedWitness(command.witness);
  const i = cleanArchive(command.input, today, w?.rideId ?? null), affirmed = scopeSet(command.affirmed);
  const enabled = scopes.filter(s => s === 'ride' ? i.rideVisible : s === 'history' ? i.historyOffer : i.pdfAllowed);
  requireArchive(enabled.join() === affirmed.join() && (!affirmed.length || w !== null));
  requireArchive((i.stop === null && (!w?.stop || !affirmed.length)) || (i.stop && w?.stop && i.stop.planVersion === w.stop.planVersion && i.stop.index === w.stop.index));
  return { op: 'write', input: i, witness: w, affirmed };
}
function stopTuple(s: ReviewedStop | null): Scalar { return s && [s.rideId, s.planVersion, s.index, s.name, s.kind]; }
function operands(c: ArchiveOwnerCommand): Scalar {
  if (c.op === 'clear')
    return [];
  if (c.op === 'reduce')
    return [c.remove];
  const i = c.input, w = c.witness;
  return [[i.date && [i.date.on, i.date.precision], i.time, i.photoCredit, i.source, i.accountKind, i.account, i.narrator,
      i.rideVisible, i.order, i.stop && [i.stop.planVersion, i.stop.index], i.historyOffer, i.pdfAllowed],
    w && [w.galleryId, w.uploadedBy, w.kind, w.path, w.postedAt, w.rideId, w.rideTitle, w.caption, w.objectKey, stopTuple(w.stop)], c.affirmed];
}
function proof(actor: ArchiveActor, id: string, owner: string | null, kind: string, change: string | null, expected: string | null, args: Scalar) {
  requireArchive((change === null || uuid(change)) && (expected === null || uuid(expected)) && (owner === null || uuid(owner)));
  return { kind, change, expected, digest: archiveTupleDigest([1, actor.id, id, owner, kind, change, expected, args]) };
}
type Evidence = Omit<Proof, 'version'>;
function matched(row: Proof | undefined, p: Evidence) { return !!row && row.change === p.change && row.expected === p.expected && row.kind === p.kind && row.digest === p.digest; }
function replay(row: Proof | undefined, p: Evidence) {
  if (row && row.change === p.change) {
    requireArchive(matched(row, p));
    return row.version;
  }
  requireArchive((row?.version ?? null) === p.expected);
  return null;
}
function currentSource(state: ArchiveState, actor: ArchiveActor, id: string) {
  const s = state.sources[id];
  return actor.eligible && actor.canRead(id) && s?.kind === 'photo' && s.galleryId === id ? s : null;
}
function sameBase(w: SourceWitness, s: ArchiveSource) {
  return w.galleryId === s.galleryId && w.uploadedBy === s.uploadedBy && w.kind === s.kind && w.path === s.path &&
    w.postedAt === s.postedAt && w.rideId === s.rideId && w.rideTitle === s.rideTitle && w.caption === s.caption;
}
function sameStop(w: SourceWitness, s: ArchiveSource) {
  return !w.stop || s.stops.some(t => JSON.stringify(stopTuple(t)) === JSON.stringify(stopTuple(w.stop)));
}
function active(state: ArchiveState, id: string | null) { return id !== null && !!state.history[id] && !state.history[id].archived; }
function nextVersion(state: ArchiveState) { const v = state.freshVersion(); requireArchive(uuid(v)); return v; }
// PostgreSQL's typed UUID RPC parameters accept case-insensitive input. Demo fixture IDs
// may be ordinary strings, so preserve their spelling when they aren't UUIDs.
function canonicalId(id: string): string {
  return uuid(id.toLowerCase()) ? id.toLowerCase() : id;
}
function canonicalSave(request: ArchiveSave): ArchiveSave {
  return { ...request, galleryId: canonicalId(request.galleryId), change: canonicalId(request.change),
    expected: request.expected === null ? null : canonicalId(request.expected) };
}
export function applyArchiveSave(state: ArchiveState, actor: ArchiveActor, request: ArchiveSave) {
  const r = canonicalSave(request);
  const id = r.galleryId, s = currentSource(state, actor, id);
  requireArchive(s && s.uploadedBy === actor.id && uuid(r.change));
  const c = canonical(r.command, state.today), old = state.materials[id], link = state.placements[id];
  const p = proof(actor, id, null, c.op, r.change, r.expected, operands(c));
  const retry = replay(old, p);
  if (retry)
    return { state, version: retry };
  let input: ArchiveInput | null = null, witness: SourceWitness | null = null;
  if (c.op === 'write') {
    input = c.input;
    witness = c.witness;
    requireArchive(witness ? sameBase(witness, s) && sameStop(witness, s) : !old?.witness);
    const hasText = !!(input.account || input.photoCredit || input.source);
    requireArchive(old?.kind === 'clear' ? hasText : c.affirmed.length > 0 || input.date || hasText);
    if (!c.affirmed.length && witness)
      requireArchive(old?.witness && old.witness.objectKey === witness.objectKey && sameBase(old.witness, s) && JSON.stringify(stopTuple(old.witness.stop)) === JSON.stringify(stopTuple(witness.stop)));
  }
  else if (c.op === 'reduce') {
    requireArchive(old?.input);
    input = { ...old.input };
    witness = old.witness;
    if (c.remove.includes('ride'))
      input.rideVisible = false;
    if (c.remove.includes('history'))
      input.historyOffer = false;
    if (c.remove.includes('pdf'))
      input.pdfAllowed = false;
    if (!witness || !sameBase(witness, s)) {
      input.rideVisible = false;
      input.historyOffer = false;
    }
    if (!input.rideVisible) {
      input.order = null;
      input.stop = null;
    }
    if (!input.historyOffer)
      input.pdfAllowed = false;
  }
  else
    requireArchive(old?.input);
  const version = nextVersion(state);
  if (input?.date)
    Object.freeze(input.date);
  if (input?.stop)
    Object.freeze(input.stop);
  if (witness?.stop)
    Object.freeze(witness.stop);
  const material: Material = { ...p, version, input: input && Object.freeze(input), witness: witness && Object.freeze(witness) };
  let placements = state.placements;
  if (link?.historyId) {
    const target = c.op === 'reduce' && input?.historyOffer && active(state, link.historyId) ? link.historyId : null;
    const auto = proof(actor, id, version, target ? 'owner-carry' : 'owner-invalidate', null, link.version, [target]);
    placements = { ...placements, [id]: { ...auto, version: nextVersion(state), ownerVersion: version, historyId: target } };
  }
  return { version, state: { ...state, materials: { ...state.materials, [id]: material }, placements } };
}
function canonicalPlacement(request: ArchivePlacement): ArchivePlacement {
  return { ...request, galleryId: canonicalId(request.galleryId), ownerVersion: canonicalId(request.ownerVersion),
    change: canonicalId(request.change), expected: request.expected === null ? null : canonicalId(request.expected),
    historyId: request.historyId === null ? null : canonicalId(request.historyId) };
}
export function applyArchivePlacement(state: ArchiveState, actor: ArchiveActor, request: ArchivePlacement) {
  const r = canonicalPlacement(request);
  const id = r.galleryId, s = currentSource(state, actor, id), m = state.materials[id], link = state.placements[id];
  requireArchive(s && actor.keeper && m?.input?.historyOffer && m.version === r.ownerVersion && uuid(r.change));
  requireArchive(m.witness && sameBase(m.witness, s));
  const kind = r.historyId === null ? 'unlink' : 'link';
  const p = proof(actor, id, r.ownerVersion, kind, r.change, r.expected, [r.historyId]);
  const retry = replay(link, p);
  if (retry) {
    requireArchive(r.historyId === null || active(state, r.historyId));
    return { state, version: retry };
  }
  if (r.historyId !== null)
    requireArchive(active(state, r.historyId) && sameStop(m.witness, s));
  else
    requireArchive(link?.historyId);
  const version = nextVersion(state);
  return { version, state: { ...state, placements: { ...state.placements, [id]: { ...p, version, ownerVersion: m.version, historyId: r.historyId } } } };
}
type Shared = Pick<ArchiveInput, 'date' | 'time' | 'photoCredit' | 'source' | 'accountKind' | 'account' | 'narrator'> & {
  caption: string | null;
  objectKey: string;
};
export type ArchiveOwnDetail = {
  scope: 'own';
  galleryId: string;
  ownerVersion: string | null;
  state: 'absent' | 'cleared' | 'bound' | 'unbound-private';
  input: ArchiveInput | null;
  witness: SourceWitness | null;
  controls: Pick<ArchiveInput, 'rideVisible' | 'historyOffer' | 'pdfAllowed'> | null;
};
type Pending = ArchiveSave | ArchivePlacement;
function currentTarget(state: ArchiveState, p: Placement | undefined) { return p && active(state, p.historyId) ? p.historyId : null; }
export type ArchiveRideDetail = Extract<ArchiveRef, {
  scope: 'ride';
}> & Shared & {
  order: number | null;
  stop: ReviewedStop | null;
  rideTitle: string | null;
};
export type ArchiveEntryDetail = Extract<ArchiveRef, {
  scope: 'entry';
}> & Shared;
export type ArchiveOfferDetail = Extract<ArchiveRef, {
  scope: 'offer';
}> & Shared;
export type ArchiveDetail = ArchiveOwnDetail | ArchiveRideDetail | ArchiveEntryDetail | ArchiveOfferDetail;
export function archiveDetail<R extends ArchiveRef>(state: ArchiveState, actor: ArchiveActor, ref: R): Extract<ArchiveDetail, {
  scope: R['scope'];
}> | null;
export function archiveDetail(state: ArchiveState, actor: ArchiveActor, ref: ArchiveRef): ArchiveDetail | null {
  const id = ref.galleryId, s = currentSource(state, actor, id), m = state.materials[id], p = state.placements[id];
  if (!s)
    return null;
  if (ref.scope === 'own') {
    if (!exact(ref, 'scope galleryId') || s.uploadedBy !== actor.id)
      return null;
    const disclose = !m?.witness || sameBase(m.witness, s);
    const controls = m?.input ? { rideVisible: m.input.rideVisible, historyOffer: m.input.historyOffer, pdfAllowed: m.input.pdfAllowed } : null;
    return { scope: 'own' as const, galleryId: id, ownerVersion: m?.version ?? null,
      state: !m ? 'absent' : !m.input ? 'cleared' : m.witness ? 'bound' : 'unbound-private', controls, input: disclose ? m?.input ?? null : null, witness: disclose && m?.witness ? { ...m.witness, stop: sameStop(m.witness, s) ? m.witness.stop : null } : null };
  }
  const i = m?.input, w = m?.witness;
  if (!i || !w || m.version !== ref.ownerVersion || !sameBase(w, s))
    return null;
  const shared: Shared = { caption: w.caption, objectKey: w.objectKey, date: i.date, time: i.time, photoCredit: i.photoCredit,
    source: i.source, accountKind: i.accountKind, account: i.account, narrator: i.narrator };
  if (ref.scope === 'ride') {
    if (!exact(ref, 'scope galleryId ownerVersion rideId') || !i.rideVisible || ref.rideId !== s.rideId || !s.rideId)
      return null;
    return { ...ref, ...shared, rideTitle: s.rideTitle, order: i.order, stop: i.stop && sameStop(w, s) ? w.stop : null };
  }
  if (!exact(ref, 'scope galleryId ownerVersion placementVersion historyId') || !i.historyOffer ||
    ref.placementVersion !== (p?.version ?? null) || ref.historyId !== currentTarget(state, p))
    return null;
  if (ref.scope === 'offer' && actor.keeper || ref.scope === 'entry' && ref.historyId !== null && p?.ownerVersion === m.version)
    return { ...ref, ...shared };
  return null;
}
export function archivePending(state: ArchiveState, actor: ArchiveActor, ref: ArchiveRef, r: Pending) {
  const detail = archiveDetail(state, actor, ref);
  if (!detail || (ref.scope !== 'own' && ref.scope !== 'offer'))
    return null;
  let version: string | null = null;
  try {
    const id = ref.galleryId;
    if (ref.scope === 'own' && 'command' in r && exact(r, 'galleryId expected change command')) {
      r = canonicalSave(r);
      requireArchive(r.galleryId === id && uuid(r.change));
      const c = canonical(r.command, state.today), m = state.materials[id];
      if (matched(m, proof(actor, id, null, c.op, r.change, r.expected, operands(c))))
        version = m.version;
    }
    else if (ref.scope === 'offer' && 'historyId' in r && exact(r, 'galleryId ownerVersion expected change historyId')) {
      r = canonicalPlacement(r);
      requireArchive(r.galleryId === id && uuid(r.change) && r.ownerVersion === ref.ownerVersion && r.historyId === ref.historyId);
      const p = state.placements[id];
      if (matched(p, proof(actor, id, r.ownerVersion, r.historyId === null ? 'unlink' : 'link', r.change, r.expected, [r.historyId])))
        version = p.version;
    }
  }
  catch { /* A malformed pending command cannot confirm an effect. */ }
  return { detail, receipt: { status: version ? 'matched' : 'unconfirmed', version } };
}
const yearValid = (year: number, today: string) => Number.isInteger(year) && clubYearReportYear(String(year), today) === year;
export function archiveCheck(state: ArchiveState, actor: ArchiveActor, year: number, pairs: ArchiveSelectionRef[]) {
  if (!actor.eligible || !actor.keeper || !yearValid(year, state.today) || !Array.isArray(pairs) || pairs.length > 8)
    return null;
  const rows = [], seen = new Set<string>();
  let previous: string[] | null = null;
  for (const pair of pairs) {
    if (!exact(pair, 'galleryId ownerVersion placementVersion historyId') || seen.has(pair.galleryId))
      return null;
    const row = archiveDetail(state, actor, { scope: 'entry', ...pair }), h = state.history[pair.historyId];
    const key = [h?.happenedOn, pair.historyId, pair.galleryId];
    if (!row || !state.materials[pair.galleryId]?.input?.pdfAllowed || Number(h?.happenedOn.slice(0, 4)) !== year || previous !== null && compareKey(key, previous) <= 0)
      return null;
    seen.add(pair.galleryId);
    previous = key;
    rows.push(row);
  }
  return rows;
}
export type ArchivePageScope = 'offers' | 'entry' | 'ride' | 'yearbook' | 'targets';
export type ArchiveCursor = {
  scope: ArchivePageScope;
  target: string | null;
  year: number | null;
  query: string | null;
  key: (number | string)[];
};
type PageRow = {
  ref: ArchiveRef;
  key: (string | number)[];
} | {
  id: string;
  title: string;
  happenedOn: string;
  key: (string | number)[];
};
function compareKey(a: (number | string)[], b: (number | string)[]) {
  for (let i = 0; i < a.length; i++) {
    const diff = cmp(a[i], b[i]);
    if (diff)
      return diff;
  }
  return 0;
}
function windowRows(rows: PageRow[], scope: ArchivePageScope, target: string | null, year: number | null, query: string | null, after: ArchiveCursor | null, limit: number) {
  requireArchive(integer(limit, 1, 25));
  const types = scope === 'ride' ? ['number', 'string', 'string', 'string'] : scope === 'yearbook' ? ['string', 'string', 'string'] : scope === 'targets' ? ['string', 'string'] : ['string'];
  if (after)
    requireArchive(exact(after, 'scope target year query key') && after.scope === scope && after.target === target && after.year === year &&
      after.query === query && Array.isArray(after.key) && after.key.length === types.length && after.key.every((x, i) => typeof x === types[i]));
  const sorted = rows.filter(row => !after || compareKey(row.key, after.key) > 0).sort((a, b) => compareKey(a.key, b.key));
  const page = sorted.slice(0, limit);
  return { rows: page, next: sorted.length > limit ? { scope, target, year, query, key: page[page.length - 1].key } : null };
}
export function archivePage(state: ArchiveState, actor: ArchiveActor, scope: Exclude<ArchivePageScope, 'targets'>, target: string | null, year: number | null, after: ArchiveCursor | null, limit: number) {
  requireArchive(scope === 'offers' && target === null && year === null || scope === 'entry' && target !== null && year === null ||
    scope === 'ride' && target !== null && year === null || scope === 'yearbook' && target === null && year !== null && yearValid(year, state.today));
  const rows: PageRow[] = [];
  for (const [id, m] of Object.entries(state.materials)) {
    const p = state.placements[id], historyId = currentTarget(state, p);
    const common = { galleryId: id, ownerVersion: m.version, placementVersion: p?.version ?? null, historyId };
    let ref: ArchiveRef, key: (string | number)[] = [id];
    if (scope === 'offers')
      ref = { scope: 'offer', ...common };
    else if (scope === 'ride') {
      ref = { scope: 'ride', galleryId: id, ownerVersion: m.version, rideId: target! };
      key = [m.input?.order ?? 1000, m.input?.date?.on ?? '9999-12-32', m.input?.time ?? '99:99', id];
    }
    else {
      if (!p || !historyId || (scope === 'entry' && historyId !== target))
        continue;
      ref = { scope: 'entry', ...common, historyId, placementVersion: p.version };
      if (scope === 'yearbook') {
        if (!actor.keeper || !m.input?.pdfAllowed || Number(state.history[historyId].happenedOn.slice(0, 4)) !== year)
          continue;
        key = [state.history[historyId].happenedOn, historyId, id];
      }
    }
    if (archiveDetail(state, actor, ref))
      rows.push({ ref, key });
  }
  return windowRows(rows, scope, target, year, null, after, limit);
}
export function archiveTargets(state: ArchiveState, actor: ArchiveActor, query: string, after: ArchiveCursor | null, limit: number) {
  requireArchive(typeof query === 'string' && [...query].length <= 80);
  const q = query.trim().toLowerCase();
  const rows: PageRow[] = actor.eligible && actor.keeper ? Object.values(state.history).filter(h => !h.archived && h.title.toLowerCase().includes(q))
    .map(h => ({ id: h.id, title: h.title, happenedOn: h.happenedOn, key: [h.happenedOn, h.id] })) : [];
  return windowRows(rows, 'targets', null, null, q, after, limit);
}
export function archiveStops(state: ArchiveState, actor: ArchiveActor, id: string) {
  const s = currentSource(state, actor, id);
  return s && s.uploadedBy === actor.id ? s.stops.map(({ rideId, planVersion, index, name, kind }) => ({ rideId, planVersion, index, name, kind })) : [];
}
