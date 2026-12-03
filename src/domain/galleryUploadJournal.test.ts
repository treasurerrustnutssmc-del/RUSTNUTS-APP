import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  GALLERY_UPLOAD_LIMITS, advanceGalleryBatchRecord, advanceGalleryDeletionRecord,
  createGalleryBatchRecord, createGalleryDeletionRecord, createGalleryUploadNamespace,
  createGalleryUploadPlan, decodeGalleryUploadRecord, encodeGalleryUploadRecord,
  galleryUploadLocalName, galleryUploadNamespaceKey, recoverGalleryUploadJournal,
  validateGalleryUploadPlan,
  type GalleryBatchRecord, type GalleryPreparedFile, type GalleryUploadPlan,
} from './galleryUploadJournal';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const digest = async (text: string) => createHash('sha256').update(text).digest('hex');
const namespace = createGalleryUploadNamespace('https://example.supabase.co/', id(1));
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function file(n = 3, video = false): GalleryPreparedFile {
  const mimeType = video ? 'video/mp4' : 'image/jpeg';
  return { id: id(n), label: video ? 'Video' : 'Photo', kind: video ? 'video' : 'photo',
    main: { basename: galleryUploadLocalName(id(n), 'main', mimeType), mimeType, bytes: 12,
      sha256: 'a'.repeat(64), width: 20, height: 10, durationMs: video ? 1000 : null },
    poster: video ? { basename: galleryUploadLocalName(id(n), 'poster', 'image/jpeg'), mimeType: 'image/jpeg', bytes: 4,
      sha256: 'b'.repeat(64), width: 10, height: 10, durationMs: null } : null };
}
function plan(files = [file()], albumTitle?: string): GalleryUploadPlan {
  return createGalleryUploadPlan({ namespace, batchId: id(2), draftId: id(4), requestId: id(5),
    createdAt: '2026-12-03T01:02:03.000Z', rideId: null, caption: '  Morning ride  ', websiteOk: true,
    consent: true, requireRecentAlbum: false, files, ...(albumTitle === undefined ? {} : { albumTitle }) });
}
const wire = (record: GalleryBatchRecord) => encodeGalleryUploadRecord(record, digest);
test('a bounded original album title survives disk decoding without changing the server attempt', async () => {
  const original = plan(), named = plan([file()], 'Original Otways Ride');
  assert.equal(named.albumTitle, 'Original Otways Ride'); assert.deepEqual(named.attempt, original.attempt);
  const record = await createGalleryBatchRecord(named, digest), decoded = await decodeGalleryUploadRecord(await wire(record), namespace, digest);
  assert.equal(decoded.kind, 'valid');
  if (decoded.kind === 'valid' && decoded.record.kind === 'batch') assert.equal(decoded.record.plan.albumTitle, 'Original Otways Ride');
  assert.equal(Object.hasOwn(validateGalleryUploadPlan(original), 'albumTitle'), false, 'Older title-free records retain their original checksum shape');
  for (const title of ['', 'x'.repeat(513), 'bad\u0000title']) assert.throws(() => plan([file()], title));
});
async function staged() {
  let record = await createGalleryBatchRecord(plan([file(), file(6, true)]), digest);
  for (const object of record.plan.objects) {
    record = await advanceGalleryBatchRecord(record, { kind: 'object-started', path: object.remotePath }, digest);
    record = await advanceGalleryBatchRecord(record, { kind: 'object-present', path: object.remotePath }, digest);
  }
  return record;
}

test('the sealed plan already holds the complete normalized exact request and all stable main/poster identities', () => {
  const value = plan([file(), file(6, true)]);
  assert.equal(value.attempt.requestId, id(5)); assert.equal(value.attempt.caption, 'Morning ride');
  assert.equal(value.attempt.ownerId, namespace.ownerId); assert.equal(value.objects.length, 3);
  assert.deepEqual(value.attempt.items.map(item => item.path), value.files.map(row => value.objects.find(o => o.fileId === row.id && o.role === 'main')!.remotePath));
  assert.equal(value.attempt.items[1].poster_path, value.objects[2].remotePath);
  assert.equal(value.attempt.websiteOk, true); assert.equal(value.attempt.consent, true);
  assert.ok(Object.isFrozen(value)); assert.ok(Object.isFrozen(value.attempt.items));
  assert.equal(Reflect.set(value.attempt, 'caption', 'changed'), false);
  assert.equal(value.attempt.caption, 'Morning ride');
});

test('namespace normalization separates project paths, ports and owners without including rotating credentials', async () => {
  assert.deepEqual(namespace, { project: 'https://example.supabase.co', mode: 'live', ownerId: id(1) });
  const keys = await Promise.all([namespace, createGalleryUploadNamespace('http://127.0.0.1:54321', id(1)),
    createGalleryUploadNamespace('https://example.supabase.co/other', id(1)), createGalleryUploadNamespace(namespace.project, id(9))].map(n => galleryUploadNamespaceKey(n, digest)));
  assert.equal(new Set(keys).size, 4);
  for (const project of ['https://user:secret@example.com', 'https://example.com?token=secret', 'https://example.com/#token', 'file:///tmp'])
    assert.throws(() => createGalleryUploadNamespace(project, id(1)));
  assert.throws(() => createGalleryUploadNamespace('https://example.com', '../owner'));
});

for (const [label, mutate] of [
  ['unknown field', (p: any) => { p.token = 'secret'; }],
  ['demo journal namespace', (p: any) => { p.namespace.mode = 'demo'; }],
  ['web journal namespace', (p: any) => { p.namespace.mode = 'web'; }],
  ['foreign owner', (p: any) => { p.attempt.ownerId = id(9); }],
  ['changed request item', (p: any) => { p.attempt.items[0].path += '-other'; }],
  ['traversal basename', (p: any) => { p.files[0].main.basename = '../outside.jpg'; }],
  ['absolute URI', (p: any) => { p.files[0].main.basename = 'file:///private.jpg'; }],
  ['forged remote path', (p: any) => { p.objects[0].remotePath = `gallery/${id(9)}/other.jpg`; }],
  ['changed body identity', (p: any) => { p.objects[0].body.sha256 = 'c'.repeat(64); }],
  ['duplicate file IDs', (p: any) => { p.files.push(clone(p.files[0])); }],
  ['extra photo poster', (p: any) => { p.files[0].poster = clone(p.files[0].main); }],
  ['missing website consent', (p: any) => { p.attempt.consent = false; }],
  ['non-normalized caption', (p: any) => { p.attempt.caption = ' trailing '; }],
  ['too many files', (p: any) => { p.files = Array.from({ length: 11 }, (_, i) => file(i + 20)); }],
  ['nonfinite dimension', (p: any) => { p.files[0].main.width = Infinity; }],
  ['zero bytes', (p: any) => { p.files[0].main.bytes = 0; }],
  ['prepared oversize', (p: any) => { p.files[0].main.bytes = GALLERY_UPLOAD_LIMITS.preparedFileBytes + 1; }],
  ['malformed digest', (p: any) => { p.files[0].main.sha256 = 'not-a-digest'; }],
  ['inconsistent MIME', (p: any) => { p.files[0].main.mimeType = 'video/mp4'; }],
] as const) test(`plan rejects ${label}`, () => {
  const value = clone(plan()); mutate(value); assert.throws(() => validateGalleryUploadPlan(value, namespace));
});

test('video duration, count and total retained prepared-byte bounds apply before publication', () => {
  const invalid = file(6, true); invalid.main.durationMs = 60_001;
  assert.throws(() => plan([invalid]));
  const enormous = Array.from({ length: 10 }, (_, i) => {
    const row = file(i + 20, true); row.main.bytes = GALLERY_UPLOAD_LIMITS.preparedFileBytes;
    row.poster!.bytes = GALLERY_UPLOAD_LIMITS.preparedFileBytes; return row;
  });
  assert.throws(() => plan(enormous));
});

test('checksummed record survives serialized destruction/reconstruction and retains the exact tuple', async () => {
  const record = await createGalleryBatchRecord(plan(), digest);
  const raw = await wire(record);
  const read = await recoverGalleryUploadJournal([raw], [], namespace, digest);
  assert.equal(read.kind, 'pending');
  if (read.kind !== 'pending') return;
  assert.equal(read.resume, 'upload'); assert.deepEqual(read.record.plan.attempt, record.plan.attempt);
  assert.equal(read.record.checksum, record.checksum);
  const changedOwner = createGalleryUploadNamespace(namespace.project, id(9));
  assert.equal((await decodeGalleryUploadRecord(raw, changedOwner, digest)).kind, 'quarantined');
});

test('malformed, unknown, oversized and tampered records quarantine instead of becoming empty', async () => {
  const record = await createGalleryBatchRecord(plan(), digest);
  const raw = await wire(record); const tampered = JSON.parse(raw); tampered.plan.attempt.caption = 'changed';
  for (const text of ['{', 'null', JSON.stringify({ ...JSON.parse(raw), version: 2 }), JSON.stringify(tampered),
    JSON.stringify({ ...JSON.parse(raw), password: 'not allowed' }), ' '.repeat(GALLERY_UPLOAD_LIMITS.recordBytes + 1)]) {
    const result = await recoverGalleryUploadJournal([text], [], namespace, digest);
    assert.equal(result.kind, 'quarantined'); assert.equal('record' in result, false);
  }
});

test('digest failures are not a valid saved record or an empty queue', async () => {
  await assert.rejects(createGalleryBatchRecord(plan(), async () => 'not-sha256'));
  const record = await createGalleryBatchRecord(plan(), digest), raw = await wire(record);
  assert.equal((await decodeGalleryUploadRecord(raw, namespace, async () => { throw new Error('digest unavailable'); })).kind, 'quarantined');
});

test('dispatch cannot precede every confirmed matching object, and recovery sends nothing and requires Check', async () => {
  const first = await createGalleryBatchRecord(plan(), digest);
  await assert.rejects(advanceGalleryBatchRecord(first, { kind: 'dispatch' }, digest));
  const record = await staged(); const sent = await advanceGalleryBatchRecord(record, { kind: 'dispatch' }, digest);
  const read = await recoverGalleryUploadJournal([await wire(sent)], [], namespace, digest);
  assert.equal(read.kind, 'pending'); if (read.kind === 'pending') assert.equal(read.resume, 'check');
  await assert.rejects(advanceGalleryBatchRecord(sent, { kind: 'discard' }, digest));
  await assert.rejects(advanceGalleryBatchRecord(sent, { kind: 'object-started', path: sent.plan.objects[0].remotePath }, digest));
  const checked = await advanceGalleryBatchRecord(sent, { kind: 'dispatch' }, digest);
  assert.deepEqual(checked.plan.attempt, sent.plan.attempt);
});

test('receipt count is exact, is committed before local cleanup, and confirmation never restages', async () => {
  const record = await staged();
  await assert.rejects(advanceGalleryBatchRecord(record, { kind: 'local-cleaned' }, digest));
  await assert.rejects(advanceGalleryBatchRecord(record, { kind: 'receipt', receipt: { count: 2 } }, digest));
  const sent = await advanceGalleryBatchRecord(record, { kind: 'dispatch' }, digest);
  await assert.rejects(advanceGalleryBatchRecord(sent, { kind: 'receipt', receipt: { count: 1 } }, digest));
  const confirmed = await advanceGalleryBatchRecord(sent, { kind: 'receipt', receipt: { count: 2 } }, digest);
  assert.equal((await recoverGalleryUploadJournal([await wire(confirmed)], [], namespace, digest)).kind, 'confirmed');
  await assert.rejects(advanceGalleryBatchRecord(confirmed, { kind: 'dispatch' }, digest));
  const cleaned = await advanceGalleryBatchRecord(confirmed, { kind: 'local-cleaned' }, digest);
  const acknowledged = await advanceGalleryBatchRecord(cleaned, { kind: 'acknowledge' }, digest);
  assert.equal((await recoverGalleryUploadJournal([await wire(acknowledged)], [], namespace, digest)).kind, 'acknowledged');
});

test('prepublication discard is terminal and does not pretend an ambiguous remote object was removed', async () => {
  let record = await createGalleryBatchRecord(plan(), digest);
  record = await advanceGalleryBatchRecord(record, { kind: 'object-started', path: record.plan.objects[0].remotePath }, digest);
  const gone = await advanceGalleryBatchRecord(record, { kind: 'discard' }, digest);
  assert.equal(gone.progress.remoteCleaned, false);
  await assert.rejects(advanceGalleryBatchRecord(gone, { kind: 'object-present', path: gone.plan.objects[0].remotePath }, digest));
  await assert.rejects(advanceGalleryBatchRecord(gone, { kind: 'dispatch' }, digest));
  assert.equal((await recoverGalleryUploadJournal([await wire(gone)], [], namespace, digest)).kind, 'discarded');
});

test('valid checksums cannot hide plan changes, dispatch rollback, broken predecessor or duplicate generations', async () => {
  const first = await createGalleryBatchRecord(plan(), digest);
  const second = await advanceGalleryBatchRecord(first, { kind: 'object-started', path: first.plan.objects[0].remotePath }, digest);
  const serialize = async (record: any) => { const { checksum: _old, ...unsigned } = record; record.checksum = await digest(canonical(unsigned)); return JSON.stringify(record); };
  const mutated = clone(second); mutated.plan.attempt.caption = 'another'; mutated.planHash = await digest(canonical(mutated.plan));
  for (const next of [await serialize(mutated), await serialize({ ...clone(second), previousChecksum: '0'.repeat(64) }), await wire(first)])
    assert.equal((await recoverGalleryUploadJournal([await wire(first), next], [], namespace, digest)).kind, 'quarantined');
  const full = await staged(), dispatch = await advanceGalleryBatchRecord(full, { kind: 'dispatch' }, digest);
  const rollback = clone(dispatch); rollback.generation++; rollback.previousChecksum = dispatch.checksum; rollback.progress.publication = 'not-started';
  assert.equal((await recoverGalleryUploadJournal([await wire(dispatch), await serialize(rollback)], [], namespace, digest)).kind, 'quarantined');
});

test('prepared deletion intent survives a pre-dispatch crash without erasing or automatically resuming the batch', async () => {
  const batch = await createGalleryBatchRecord(plan(), digest), raw = await wire(batch);
  const intent = await createGalleryDeletionRecord(namespace, id(50), digest);
  const encoded = await encodeGalleryUploadRecord(intent, digest);
  const read = await recoverGalleryUploadJournal([raw], [encoded], namespace, digest);
  assert.equal(read.kind, 'deletion-pending'); assert.equal('record' in read, false);
  const refused = await advanceGalleryDeletionRecord(intent, 'refused', digest);
  const restored = await recoverGalleryUploadJournal([raw], [encoded, await encodeGalleryUploadRecord(refused, digest)], namespace, digest);
  assert.equal(restored.kind, 'pending'); if (restored.kind === 'pending') assert.deepEqual(restored.record.plan.attempt, batch.plan.attempt);
});

test('separate dispatch anchor recovers a lost progress write, while damaged or contradictory anchors quarantine', async () => {
  const before = await staged(), anchor = await advanceGalleryBatchRecord(before, { kind: 'dispatch' }, digest);
  const read = await recoverGalleryUploadJournal([await wire(before)], [], namespace, digest, [await wire(anchor)]);
  assert.equal(read.kind, 'pending'); if (read.kind === 'pending') assert.equal(read.resume, 'check');
  assert.equal((await recoverGalleryUploadJournal([await wire(anchor)], [], namespace, digest, [await wire(anchor)])).kind, 'pending');
  for (const invalid of ['{', await wire(before)])
    assert.equal((await recoverGalleryUploadJournal([await wire(before)], [], namespace, digest, [invalid])).kind, 'quarantined');
});

test('a checksummed released deletion cannot overrule a confirmed tombstone', async () => {
  const intent = await createGalleryDeletionRecord(namespace, id(50), digest);
  const erased = await advanceGalleryDeletionRecord(intent, 'confirmed', digest);
  const { checksum: _old, ...unsigned } = { ...clone(erased), generation: erased.generation + 1,
    previousChecksum: erased.checksum, outcome: 'released' };
  const forged = JSON.stringify({ ...unsigned, checksum: await digest(canonical(unsigned)) });
  assert.equal((await recoverGalleryUploadJournal([], [await encodeGalleryUploadRecord(erased, digest), forged], namespace, digest)).kind, 'quarantined');
});

test('uncertain deletion retains hidden bytes until explicit fresh-owner validation; only server success authorizes erase', async () => {
  const intent = await createGalleryDeletionRecord(namespace, id(50), digest);
  const uncertain = await advanceGalleryDeletionRecord(intent, 'uncertain', digest);
  await assert.rejects(advanceGalleryDeletionRecord(uncertain, 'refused', digest));
  assert.equal((await recoverGalleryUploadJournal([], [await encodeGalleryUploadRecord(uncertain, digest)], namespace, digest)).kind, 'deletion-pending');
  const validated = await advanceGalleryDeletionRecord(uncertain, 'validated', digest);
  assert.equal((await recoverGalleryUploadJournal([], [await encodeGalleryUploadRecord(validated, digest)], namespace, digest)).kind, 'empty');
  const erased = await advanceGalleryDeletionRecord(uncertain, 'confirmed', digest);
  assert.equal((await recoverGalleryUploadJournal(['damaged old batch'], [await encodeGalleryUploadRecord(erased, digest)], namespace, digest)).kind, 'erased');
  await assert.rejects(advanceGalleryDeletionRecord(erased, 'validated', digest));
  await assert.rejects(createGalleryDeletionRecord(namespace, id(51), digest, erased));
});

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
