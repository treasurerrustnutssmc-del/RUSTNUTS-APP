import type { PickedMedia } from './chat';
import type { GalleryAttempt, GalleryFile, GalleryGuard, GalleryReceipt } from './gallerySubmission';
import { CAPTION_MAX } from './sitePhotos';

const MIB = 1024 * 1024;
export const GALLERY_UPLOAD_LIMITS = Object.freeze({ files: 10, preparedFileBytes: 50 * MIB,
  rawPhotoBytes: 100 * MIB, preparedBatchBytes: 512 * MIB, deviceBytes: 1024 * MIB,
  diskReserveBytes: 64 * MIB, recordBytes: 128 * 1024, journalBytes: 8 * MIB,
  records: 256, labelLength: 120, dimension: 65_535, videoMs: 60_000, generation: 9_999_999_999 });
export type GalleryUploadDigest = (text: string) => Promise<string>;
export type GalleryUploadNamespace = Readonly<{ project: string; mode: 'live'; ownerId: string }>;
export type GalleryBodyMime = 'image/jpeg' | 'video/mp4' | 'video/quicktime';
export type GalleryObjectRole = 'main' | 'poster';
export interface GalleryPreparedBody {
  basename: string; mimeType: GalleryBodyMime; bytes: number; sha256: string;
  width: number; height: number; durationMs: number | null;
}
export interface GalleryPreparedFile {
  id: string; label: string; kind: 'photo' | 'video'; main: GalleryPreparedBody; poster: GalleryPreparedBody | null;
}
export interface GalleryUploadObjectPlan {
  readonly fileId: string; readonly role: GalleryObjectRole; readonly remotePath: string; readonly body: GalleryPreparedBody;
}
export interface GalleryUploadPlan {
  readonly version: 1; readonly namespace: GalleryUploadNamespace; readonly batchId: string; readonly draftId: string;
  readonly createdAt: string; readonly requireRecentAlbum: boolean; readonly attempt: GalleryAttempt;
  readonly files: readonly GalleryPreparedFile[]; readonly objects: readonly GalleryUploadObjectPlan[];
  /** Local display metadata only; never part of the server publication tuple. */
  readonly albumTitle?: string;
}
export interface GalleryUploadPlanInput {
  namespace: GalleryUploadNamespace; batchId: string; draftId: string; requestId: string; createdAt: string;
  rideId: string | null; caption: string; websiteOk: boolean; consent: boolean; requireRecentAlbum: boolean;
  files: readonly GalleryPreparedFile[];
  albumTitle?: string;
}
export interface GalleryUploadProgress {
  objects: { path: string; status: 'planned' | 'uncertain' | 'present' }[];
  publication: 'not-started' | 'may-have-started' | 'confirmed'; receipt: GalleryReceipt | null;
  discarded: boolean; localCleaned: boolean; remoteCleaned: boolean; acknowledged: boolean;
}
interface RecordBase {
  readonly version: 1; readonly namespace: GalleryUploadNamespace; readonly generation: number;
  readonly previousChecksum: string | null; readonly checksum: string;
}
export interface GalleryBatchRecord extends RecordBase {
  readonly kind: 'batch'; readonly plan: GalleryUploadPlan; readonly planHash: string; readonly progress: GalleryUploadProgress;
}
export interface GalleryDeletionRecord extends RecordBase {
  readonly kind: 'deletion'; readonly intentId: string; readonly outcome: 'prepared' | 'uncertain' | 'released' | 'confirmed';
}
export type GalleryUploadRecord = GalleryBatchRecord | GalleryDeletionRecord;
export type GalleryUploadQuarantine = { kind: 'quarantined'; reason: string };
export type GalleryUploadReadResult =
  | { kind: 'empty' }
  | { kind: 'pending'; resume: 'upload' | 'check'; record: GalleryBatchRecord }
  | { kind: 'confirmed' | 'discarded' | 'acknowledged'; record: GalleryBatchRecord }
  | { kind: 'deletion-pending' | 'erased'; deletion: GalleryDeletionRecord }
  | GalleryUploadQuarantine
  | { kind: 'unreadable'; message: string };
export type GalleryBatchEvent =
  | { kind: 'object-started' | 'object-present'; path: string }
  | { kind: 'dispatch' | 'discard' | 'local-cleaned' | 'remote-cleaned' | 'acknowledge' }
  | { kind: 'receipt'; receipt: GalleryReceipt };
export type GalleryDeletionOutcome = 'refused' | 'uncertain' | 'confirmed' | 'validated';
export type GalleryCleanupResult = { kind: 'complete' } | { kind: 'pending'; message: string };
export type GalleryStageResult = { kind: 'present' } | { kind: 'paused' | 'conflict'; message: string };

/** All methods are explicit actions. Hydration never sends or deletes anything. A shared local
 * coordinator serializes mutations/quota checks and invalidates files + journal work together. */
export interface GalleryUploadJournalPort {
  hydrate(namespace: GalleryUploadNamespace, guard: GalleryGuard): Promise<GalleryUploadReadResult>;
  seal(plan: GalleryUploadPlan, guard: GalleryGuard): Promise<GalleryBatchRecord>;
  /** Dispatch commits/readbacks a separate immutable anchor before resolving this barrier. */
  checkpoint(record: GalleryBatchRecord, event: GalleryBatchEvent, guard: GalleryGuard): Promise<GalleryBatchRecord>;
  /** Synchronously retire captured local work. This is not erasure or a network action. */
  retire(namespace: GalleryUploadNamespace): void;
  /** Must retire old work before its first await, then persist intent while retaining all bytes. */
  prepareDeletion(namespace: GalleryUploadNamespace, intentId: string, guard: GalleryGuard): Promise<GalleryDeletionRecord>;
  /** validated requires a new explicit fresh-owner identity/eligibility check, never an auth error. */
  settleDeletion(record: GalleryDeletionRecord, outcome: GalleryDeletionOutcome, guard: GalleryGuard): Promise<GalleryDeletionRecord>;
  /** Only a confirmed tombstone authorizes owner erasure; failures remain tracked cleanup work. */
  eraseConfirmed(record: GalleryDeletionRecord): Promise<GalleryCleanupResult>;
  /** Only confirmed/discarded batches permit local cleanup; acknowledgement is a checkpoint. */
  cleanupLocal(record: GalleryBatchRecord, guard: GalleryGuard): Promise<GalleryCleanupResult>;
}
export interface GalleryUploadFilesPort {
  /** URI is ephemeral. Measure actual source size before decoding/reading its entire body. */
  measure(source: PickedMedia, guard: GalleryGuard): Promise<{ bytes: number }>;
  prepare(namespace: GalleryUploadNamespace, batchId: string, file: GalleryFile & { media: PickedMedia }, guard: GalleryGuard): Promise<GalleryPreparedFile>;
  verify(namespace: GalleryUploadNamespace, batchId: string, body: GalleryPreparedBody, guard: GalleryGuard): Promise<void>;
  /** One verified body only, <= preparedFileBytes. No arbitrary URI/path is accepted. */
  read(namespace: GalleryUploadNamespace, batchId: string, body: GalleryPreparedBody, guard: GalleryGuard): Promise<ArrayBuffer>;
  /** SHA-256 of one bounded body; implementations may hash a native file without loading it all. */
  hash(namespace: GalleryUploadNamespace, batchId: string, body: GalleryPreparedBody, guard: GalleryGuard): Promise<string>;
  dispose(namespace: GalleryUploadNamespace, batchId: string, bodies: readonly GalleryPreparedBody[], guard: GalleryGuard): Promise<GalleryCleanupResult>;
}
export interface GalleryUploadStagePort {
  /** Validate membership of object in plan. Never allocate another path or accept 409 alone. */
  ensureObject(plan: GalleryUploadPlan, object: GalleryUploadObjectPlan, guard: GalleryGuard): Promise<GalleryStageResult>;
  /** Only a durably discarded, never-dispatched batch. Ambiguous absence is still pending. */
  cleanupDiscarded(record: GalleryBatchRecord, guard: GalleryGuard): Promise<GalleryCleanupResult>;
}

export class GalleryUploadJournalError extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
function check(value: unknown, message: string): asserts value { if (!value) throw new GalleryUploadJournalError(message); }
function object(value: unknown, fields: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  const proto = Object.getPrototypeOf(value); check(proto === Object.prototype || proto === null, 'Unexpected object type.');
  const keys = Object.keys(value); check(fields.every(key => Object.hasOwn(value, key))
    && keys.every(key => fields.includes(key) || optional.includes(key)), 'Unexpected record fields.');
  return value as Record<string, unknown>;
}
const uuid = (value: unknown) => typeof value === 'string' && UUID.test(value);
const sha = (value: unknown) => typeof value === 'string' && SHA.test(value);
const integer = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function byteLength(value: string) {
  let bytes = 0; for (const char of value) { const n = char.codePointAt(0)!; bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4; } return bytes;
}
function project(value: string): string {
  check(typeof value === 'string' && value.length <= 512 && value.trim() === value, 'Invalid configured project.');
  let parsed: URL; try { parsed = new URL(value); } catch { throw new GalleryUploadJournalError('Invalid configured project.'); }
  check((parsed.protocol === 'https:' || parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) &&
    !parsed.username && !parsed.password && !parsed.search && !parsed.hash, 'Invalid configured project.');
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}
export function createGalleryUploadNamespace(projectUrl: string, ownerId: string): GalleryUploadNamespace {
  check(uuid(ownerId), 'Invalid upload owner.'); return freeze({ project: project(projectUrl), mode: 'live' as const, ownerId });
}
function validateNamespace(value: unknown, expected?: GalleryUploadNamespace): GalleryUploadNamespace {
  const n = object(value, ['project', 'mode', 'ownerId']);
  check(n.mode === 'live' && uuid(n.ownerId) && typeof n.project === 'string' && project(n.project) === n.project, 'Invalid upload namespace.');
  if (expected) check(canonical(n) === canonical(expected), 'The saved upload belongs to another namespace.');
  return n as unknown as GalleryUploadNamespace;
}
async function hash(value: unknown, digest: GalleryUploadDigest) {
  const result = await digest(canonical(value)); check(sha(result), 'Digest adapter returned an invalid SHA-256.'); return result;
}
export async function galleryUploadNamespaceKey(namespace: GalleryUploadNamespace, digest: GalleryUploadDigest): Promise<string> {
  return hash(validateNamespace(namespace), digest);
}
function extension(mime: unknown) {
  if (mime === 'image/jpeg') return 'jpg'; if (mime === 'video/mp4') return 'mp4'; if (mime === 'video/quicktime') return 'mov';
  throw new GalleryUploadJournalError('Unsupported prepared media type.');
}
export function galleryUploadLocalName(fileId: string, role: GalleryObjectRole, mime: GalleryBodyMime): string {
  check(uuid(fileId) && (role === 'main' || role === 'poster'), 'Invalid prepared file identity.');
  check(role !== 'poster' || mime === 'image/jpeg', 'A poster must be a JPEG.'); return `${fileId}-${role}.${extension(mime)}`;
}
function validateFiles(value: unknown): GalleryPreparedFile[] {
  check(Array.isArray(value) && value.length > 0 && value.length <= GALLERY_UPLOAD_LIMITS.files, 'Choose one to ten prepared files.');
  const ids = new Set<string>(); let total = 0;
  for (const entry of value) {
    const row = object(entry, ['id', 'label', 'kind', 'main', 'poster']);
    check(uuid(row.id) && !ids.has(row.id as string), 'Invalid or repeated file identity.'); ids.add(row.id as string);
    check(typeof row.label === 'string' && row.label.length > 0 && row.label.length <= GALLERY_UPLOAD_LIMITS.labelLength && !/[\u0000-\u001f]/.test(row.label), 'Invalid file label.');
    check(row.kind === 'photo' || row.kind === 'video', 'Invalid media kind.');
    check(row.kind !== 'photo' || row.poster === null, 'Photos cannot have a poster.');
    for (const role of ['main', 'poster'] as const) {
      const raw = row[role]; if (role === 'poster' && raw === null) continue;
      const body = object(raw, ['basename', 'mimeType', 'bytes', 'sha256', 'width', 'height', 'durationMs']);
      check(body.basename === galleryUploadLocalName(row.id as string, role, body.mimeType as GalleryBodyMime), 'Prepared path is outside its owned identity.');
      check(integer(body.bytes, 1, GALLERY_UPLOAD_LIMITS.preparedFileBytes) && sha(body.sha256), 'Invalid prepared size or digest.');
      check(integer(body.width, 1, GALLERY_UPLOAD_LIMITS.dimension) && integer(body.height, 1, GALLERY_UPLOAD_LIMITS.dimension), 'Invalid prepared dimensions.');
      const video = row.kind === 'video' && role === 'main';
      check(video ? (body.mimeType === 'video/mp4' || body.mimeType === 'video/quicktime') && integer(body.durationMs, 1, GALLERY_UPLOAD_LIMITS.videoMs) : body.mimeType === 'image/jpeg' && body.durationMs === null, 'Invalid prepared media metadata.');
      total += body.bytes as number;
    }
  }
  check(total <= GALLERY_UPLOAD_LIMITS.preparedBatchBytes, 'Prepared batch is too large.');
  return value as GalleryPreparedFile[];
}
function objectsFor(namespace: GalleryUploadNamespace, batchId: string, files: readonly GalleryPreparedFile[]): GalleryUploadObjectPlan[] {
  return files.flatMap(file => (['main', 'poster'] as const).flatMap(role => {
    const body = file[role]; return body ? [{ fileId: file.id, role, remotePath: `gallery/${namespace.ownerId}/${batchId}-${body.basename}`, body }] : [];
  }));
}
export function createGalleryUploadPlan(input: GalleryUploadPlanInput): GalleryUploadPlan {
  object(input, ['namespace', 'batchId', 'draftId', 'requestId', 'createdAt', 'rideId', 'caption', 'websiteOk', 'consent', 'requireRecentAlbum', 'files'], ['albumTitle']);
  check(typeof input.caption === 'string', 'Invalid caption.');
  const namespace = validateNamespace(input.namespace), files = validateFiles(input.files);
  const objects = objectsFor(namespace, input.batchId, files);
  const attempt: GalleryAttempt = { requestId: input.requestId, ownerId: namespace.ownerId, rideId: input.rideId,
    caption: input.caption.trim(), websiteOk: input.websiteOk, consent: input.consent, items: files.map(file => ({
      kind: file.kind, path: objects.find(o => o.fileId === file.id && o.role === 'main')!.remotePath,
      poster_path: objects.find(o => o.fileId === file.id && o.role === 'poster')?.remotePath ?? null,
      width: file.main.width, height: file.main.height, duration_ms: file.main.durationMs })) };
  return validateGalleryUploadPlan({ version: 1, namespace, batchId: input.batchId, draftId: input.draftId, createdAt: input.createdAt,
    requireRecentAlbum: input.requireRecentAlbum, attempt, files, objects,
    ...(Object.hasOwn(input, 'albumTitle') ? { albumTitle: input.albumTitle } : {}) }, namespace);
}
export function validateGalleryUploadPlan(input: unknown, expected?: GalleryUploadNamespace): GalleryUploadPlan {
  const p = object(input, ['version', 'namespace', 'batchId', 'draftId', 'createdAt', 'requireRecentAlbum', 'attempt', 'files', 'objects'], ['albumTitle']);
  if (Object.hasOwn(p, 'albumTitle')) check(typeof p.albumTitle === 'string' && p.albumTitle.length > 0 && p.albumTitle.length <= 512
    && !/[\u0000-\u001f]/.test(p.albumTitle), 'Invalid saved album title.');
  const namespace = validateNamespace(p.namespace, expected);
  check(p.version === 1 && uuid(p.batchId) && uuid(p.draftId) && typeof p.requireRecentAlbum === 'boolean', 'Invalid upload plan identity.');
  check(typeof p.createdAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(p.createdAt) && Number.isFinite(Date.parse(p.createdAt)) && new Date(p.createdAt).toISOString() === p.createdAt, 'Invalid upload date.');
  const files = validateFiles(p.files), objects = objectsFor(namespace, p.batchId as string, files);
  check(canonical(p.objects) === canonical(objects), 'Prepared object identities have changed.');
  const a = object(p.attempt, ['requestId', 'ownerId', 'rideId', 'caption', 'websiteOk', 'consent', 'items']);
  check(uuid(a.requestId) && a.ownerId === namespace.ownerId && (a.rideId === null || uuid(a.rideId)), 'Invalid exact request identity.');
  check(typeof a.caption === 'string' && a.caption === a.caption.trim() && a.caption.length <= CAPTION_MAX && !a.caption.includes('\u0000'), 'Invalid normalized caption.');
  check(typeof a.websiteOk === 'boolean' && typeof a.consent === 'boolean' && (!a.websiteOk || a.consent), 'Website consent is required.');
  const items = files.map(file => ({ kind: file.kind, path: objects.find(o => o.fileId === file.id && o.role === 'main')!.remotePath,
    poster_path: objects.find(o => o.fileId === file.id && o.role === 'poster')?.remotePath ?? null,
    width: file.main.width, height: file.main.height, duration_ms: file.main.durationMs }));
  check(canonical(a.items) === canonical(items), 'Exact request items do not match the prepared plan.');
  return freeze(copy(p)) as unknown as GalleryUploadPlan;
}
function validateRecord(input: unknown, expected?: GalleryUploadNamespace): GalleryUploadRecord {
  check(input !== null && typeof input === 'object', 'Invalid journal record.');
  const kind = (input as { kind?: unknown }).kind;
  const r = object(input, ['version', 'namespace', 'generation', 'previousChecksum', 'checksum', 'kind',
    ...(kind === 'batch' ? ['plan', 'planHash', 'progress'] : ['intentId', 'outcome'])]);
  const namespace = validateNamespace(r.namespace, expected);
  check(r.version === 1 && integer(r.generation, 1, GALLERY_UPLOAD_LIMITS.generation) && sha(r.checksum) &&
    (r.generation === 1 ? r.previousChecksum === null : sha(r.previousChecksum)), 'Invalid journal envelope.');
  if (kind === 'deletion') {
    check(uuid(r.intentId) && ['prepared', 'uncertain', 'released', 'confirmed'].includes(String(r.outcome)), 'Invalid deletion record.');
  } else {
    check(kind === 'batch' && sha(r.planHash), 'Invalid journal kind.');
    const plan = validateGalleryUploadPlan(r.plan, namespace);
    const s = object(r.progress, ['objects', 'publication', 'receipt', 'discarded', 'localCleaned', 'remoteCleaned', 'acknowledged']);
    check(Array.isArray(s.objects) && s.objects.length === plan.objects.length, 'Invalid object progress.');
    s.objects.forEach((entry, i) => { const row = object(entry, ['path', 'status']);
      check(row.path === plan.objects[i].remotePath && ['planned', 'uncertain', 'present'].includes(String(row.status)), 'Invalid object progress.'); });
    check(['not-started', 'may-have-started', 'confirmed'].includes(String(s.publication)), 'Invalid publication state.');
    for (const field of ['discarded', 'localCleaned', 'remoteCleaned', 'acknowledged']) check(typeof s[field] === 'boolean', 'Invalid cleanup state.');
    if (s.publication === 'confirmed') { const receipt = object(s.receipt, ['count']); check(receipt.count === plan.files.length, 'Wrong receipt count.'); }
    else check(s.receipt === null, 'Receipt appeared before confirmation.');
    check(s.publication === 'not-started' || s.objects.every((entry: { status: string }) => entry.status === 'present'), 'Publication preceded stable objects.');
    check(!s.discarded || s.publication === 'not-started', 'Dispatched uploads cannot be discarded.');
    check(!s.localCleaned || s.discarded || s.publication === 'confirmed', 'Local cleanup preceded a terminal result.');
    check(!s.remoteCleaned || s.discarded, 'Remote cleanup is only for discarded uploads.');
    check(!s.acknowledged || s.publication === 'confirmed' && s.localCleaned, 'Acknowledgement preceded confirmed cleanup.');
  }
  return freeze(copy(r)) as unknown as GalleryUploadRecord;
}
type Unsigned<T extends GalleryUploadRecord> = Omit<T, 'checksum'>;
async function seal<T extends GalleryUploadRecord>(value: Unsigned<T>, digest: GalleryUploadDigest): Promise<T> {
  const checksum = await hash(value, digest); const record = validateRecord({ ...value, checksum });
  check(byteLength(canonical(record)) <= GALLERY_UPLOAD_LIMITS.recordBytes, 'Journal record is too large.'); return record as T;
}
async function verify(record: GalleryUploadRecord, digest: GalleryUploadDigest) {
  const { checksum, ...unsigned } = record; check(await hash(unsigned, digest) === checksum, 'Journal checksum mismatch.');
  if (record.kind === 'batch') check(await hash(record.plan, digest) === record.planHash, 'Immutable plan fingerprint mismatch.');
}
export async function createGalleryBatchRecord(plan: GalleryUploadPlan, digest: GalleryUploadDigest): Promise<GalleryBatchRecord> {
  const validated = validateGalleryUploadPlan(plan);
  return seal<GalleryBatchRecord>({ version: 1, namespace: validated.namespace, kind: 'batch', generation: 1, previousChecksum: null,
    plan: validated, planHash: await hash(validated, digest), progress: { objects: validated.objects.map(o => ({ path: o.remotePath, status: 'planned' })),
      publication: 'not-started', receipt: null, discarded: false, localCleaned: false, remoteCleaned: false, acknowledged: false } }, digest);
}
function nextProgress(record: GalleryBatchRecord, event: GalleryBatchEvent): GalleryUploadProgress {
  const progress = copy(record.progress);
  check(!progress.acknowledged, 'This result was already acknowledged.');
  switch (event.kind) {
    case 'object-started': case 'object-present': {
      check(!progress.discarded && progress.publication === 'not-started', 'This upload cannot stage more objects.');
      const row = progress.objects.find(o => o.path === event.path); check(row, 'Object is outside the immutable plan.');
      check(event.kind !== 'object-present' || row.status !== 'planned', 'Record the possible PUT before accepting its result.');
      row.status = event.kind === 'object-started' ? 'uncertain' : 'present'; break;
    }
    case 'dispatch':
      check(!progress.discarded && progress.publication !== 'confirmed' && progress.objects.every(o => o.status === 'present'), 'Upload cannot be dispatched.');
      progress.publication = 'may-have-started'; break;
    case 'receipt':
      object(event.receipt, ['count']);
      check(progress.publication === 'may-have-started' && event.receipt.count === record.plan.files.length, 'Receipt does not confirm this upload.');
      progress.publication = 'confirmed'; progress.receipt = { count: event.receipt.count }; break;
    case 'discard': check(progress.publication === 'not-started' && !progress.discarded, 'Dispatched uploads cannot be discarded.'); progress.discarded = true; break;
    case 'local-cleaned': check(progress.discarded || progress.publication === 'confirmed', 'Keep bodies until a terminal result.'); progress.localCleaned = true; break;
    case 'remote-cleaned': check(progress.discarded, 'Only discarded remote objects may be cleaned.'); progress.remoteCleaned = true; break;
    case 'acknowledge': check(progress.publication === 'confirmed' && progress.localCleaned, 'Finish confirmed local cleanup first.'); progress.acknowledged = true; break;
    default: throw new GalleryUploadJournalError('Unknown journal transition.');
  }
  return progress;
}
export async function advanceGalleryBatchRecord(record: GalleryBatchRecord, event: GalleryBatchEvent, digest: GalleryUploadDigest): Promise<GalleryBatchRecord> {
  validateRecord(record); await verify(record, digest);
  const progress = nextProgress(record, event);
  const { checksum, ...base } = record;
  return seal<GalleryBatchRecord>({ ...base, generation: record.generation + 1, previousChecksum: checksum, progress }, digest);
}
export async function createGalleryDeletionRecord(namespace: GalleryUploadNamespace, intentId: string, digest: GalleryUploadDigest, previous?: GalleryDeletionRecord): Promise<GalleryDeletionRecord> {
  validateNamespace(namespace); check(uuid(intentId), 'Invalid deletion intent.');
  if (previous) { validateRecord(previous, namespace); await verify(previous, digest);
    check(previous.outcome === 'released' && previous.intentId !== intentId, 'The previous deletion intent is unresolved.'); }
  return seal<GalleryDeletionRecord>({ version: 1, namespace, kind: 'deletion', intentId, outcome: 'prepared',
    generation: previous ? previous.generation + 1 : 1, previousChecksum: previous?.checksum ?? null }, digest);
}
export async function advanceGalleryDeletionRecord(record: GalleryDeletionRecord, outcome: GalleryDeletionOutcome, digest: GalleryUploadDigest): Promise<GalleryDeletionRecord> {
  validateRecord(record); await verify(record, digest);
  check(record.outcome === 'prepared' || record.outcome === 'uncertain', 'This deletion intent is terminal.');
  check(['refused', 'uncertain', 'confirmed', 'validated'].includes(outcome), 'Unknown deletion outcome.');
  check(outcome !== 'refused' || record.outcome === 'prepared', 'An uncertain deletion requires fresh owner validation.');
  const { checksum, ...base } = record;
  return seal<GalleryDeletionRecord>({ ...base, generation: record.generation + 1, previousChecksum: checksum,
    outcome: outcome === 'refused' || outcome === 'validated' ? 'released' : outcome }, digest);
}
export async function encodeGalleryUploadRecord(record: GalleryUploadRecord, digest: GalleryUploadDigest): Promise<string> {
  const validated = validateRecord(record); await verify(validated, digest); const encoded = canonical(validated);
  check(byteLength(encoded) <= GALLERY_UPLOAD_LIMITS.recordBytes, 'Journal record is too large.'); return encoded;
}
export async function decodeGalleryUploadRecord(raw: string, expected: GalleryUploadNamespace, digest: GalleryUploadDigest): Promise<{ kind: 'valid'; record: GalleryUploadRecord } | GalleryUploadQuarantine> {
  try {
    check(typeof raw === 'string' && raw.length <= GALLERY_UPLOAD_LIMITS.recordBytes && byteLength(raw) <= GALLERY_UPLOAD_LIMITS.recordBytes, 'Journal record is too large.');
    const record = validateRecord(JSON.parse(raw), expected); await verify(record, digest); return { kind: 'valid', record };
  } catch { return { kind: 'quarantined', reason: 'This saved upload is invalid or belongs to another account. It was not resumed.' }; }
}

function validateHistory(records: readonly GalleryUploadRecord[]) {
  for (let i = 1; i < records.length; i++) {
    const before = records[i - 1], after = records[i];
    check(after.kind === before.kind && after.generation === before.generation + 1 && after.previousChecksum === before.checksum, 'Broken journal predecessor.');
    if (before.kind === 'deletion' && after.kind === 'deletion') {
      check(before.outcome !== 'confirmed', 'Confirmed erasure cannot be released.');
      if (before.intentId !== after.intentId) check(before.outcome === 'released' && after.outcome === 'prepared', 'Deletion intent changed while unresolved.');
      else check((before.outcome === 'prepared' || before.outcome === 'uncertain') &&
        ['uncertain', 'released', 'confirmed'].includes(after.outcome), 'Invalid deletion history.');
    } else if (before.kind === 'batch' && after.kind === 'batch') {
      check(before.planHash === after.planHash && canonical(before.plan) === canonical(after.plan), 'Immutable upload plan changed.');
      const events: GalleryBatchEvent[] = [
        ...before.plan.objects.flatMap(o => [{ kind: 'object-started' as const, path: o.remotePath }, { kind: 'object-present' as const, path: o.remotePath }]),
        { kind: 'dispatch' }, { kind: 'discard' }, { kind: 'local-cleaned' }, { kind: 'remote-cleaned' }, { kind: 'acknowledge' },
        { kind: 'receipt', receipt: { count: before.plan.files.length } },
      ];
      check(events.some(event => { try { return canonical(nextProgress(before, event)) === canonical(after.progress); } catch { return false; } }), 'Journal transition contradicts its prior state.');
    }
  }
}

/** Input contains committed records only; filesystem adapters ignore unfinished temporary files.
 * Dispatch anchors are separately committed envelopes and must be included, even if damaged. */
export async function recoverGalleryUploadJournal(batchRecords: readonly string[], deletionRecords: readonly string[], namespace: GalleryUploadNamespace,
  digest: GalleryUploadDigest, dispatchAnchors: readonly string[] = []): Promise<GalleryUploadReadResult> {
  const read = async (raw: readonly string[], kind: GalleryUploadRecord['kind']) => {
    check(raw.length <= GALLERY_UPLOAD_LIMITS.records && raw.every(s => typeof s === 'string' && s.length <= GALLERY_UPLOAD_LIMITS.recordBytes) &&
      raw.reduce((n, s) => n + byteLength(s), 0) <= GALLERY_UPLOAD_LIMITS.journalBytes, 'Journal history is too large.');
    const records: GalleryUploadRecord[] = [];
    for (const value of raw) { const result = await decodeGalleryUploadRecord(value, namespace, digest);
      check(result.kind === 'valid' && result.record.kind === kind, 'Invalid committed history.'); records.push(result.record); }
    records.sort((a, b) => a.generation - b.generation);
    for (let i = 1; i < records.length; i++) check(records[i].generation !== records[i - 1].generation, 'Repeated journal generation.');
    return records;
  };
  try {
    validateNamespace(namespace);
    const deletions = await read(deletionRecords, 'deletion') as GalleryDeletionRecord[];
    validateHistory(deletions);
    const deletion = deletions.at(-1);
    if (deletion?.outcome === 'confirmed') return { kind: 'erased', deletion };
    if (deletion && deletion.outcome !== 'released') return { kind: 'deletion-pending', deletion };
    const records = await read(batchRecords, 'batch') as GalleryBatchRecord[];
    const anchors = await read(dispatchAnchors, 'batch') as GalleryBatchRecord[];
    for (const anchor of anchors) {
      check(anchor.progress.publication === 'may-have-started' && !anchor.progress.discarded, 'Invalid committed dispatch anchor.');
      const same = records.find(record => record.generation === anchor.generation);
      if (same) check(canonical(same) === canonical(anchor), 'Dispatch anchor contradicts the journal.');
      else records.push(anchor);
    }
    records.sort((a, b) => a.generation - b.generation); validateHistory(records);
    const record = records.at(-1); if (!record) return { kind: 'empty' };
    if (record.progress.acknowledged) return { kind: 'acknowledged', record };
    if (record.progress.discarded) return { kind: 'discarded', record };
    if (record.progress.publication === 'confirmed') return { kind: 'confirmed', record };
    return { kind: 'pending', resume: record.progress.publication === 'may-have-started' ? 'check' : 'upload', record };
  } catch { return { kind: 'quarantined', reason: 'The saved upload history is inconsistent. It was not resumed.' }; }
}
