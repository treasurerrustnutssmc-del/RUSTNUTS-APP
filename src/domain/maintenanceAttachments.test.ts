import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  MAINTENANCE_ATTACHMENT_MAX_BYTES, MAINTENANCE_ATTACHMENT_MAX_COUNT,
  MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE, MAINTENANCE_ATTACHMENT_PHOTO_QUALITY,
  assertMaintenanceAttachmentIntent, assertMaintenanceAttachmentMutation,
  canonicalMaintenanceAttachmentIntent, captureMaintenanceAttachmentAttempt, cleanMaintenanceAttachmentName,
  maintenanceAttachmentAccess, maintenanceAttachmentCapacityAvailable,
  maintenanceAttachmentPhotoDimensionsValid, maintenanceAttachmentRetryDecision,
  type MaintenanceAttachmentAuthority, type MaintenanceAttachmentIntent,
} from './maintenanceAttachments';
import { MaintenanceError } from './bikeMaintenance';

const id = (n: number) => `d2900000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), book = id(2), entry = id(3), bike = id(4), request = id(5);
const authority = (): MaintenanceAttachmentAuthority => ({
  member: { id: owner, approval: 'approved' }, erased: false,
  book: { id: book, ownerId: owner, bikeId: bike, archivedAt: null, revision: 4 },
  entry: { id: entry, bookId: book, revision: 2 }, bike: { id: bike, memberId: owner },
});
const intent = (): MaintenanceAttachmentIntent => ({
  requestId: request, bookId: book, entryId: entry, bookRevision: 4, entryRevision: 2,
  name: 'Workshop receipt.pdf', contentType: 'application/pdf', byteSize: 4, sha256: 'a'.repeat(64),
});
const code = (want: string) => (error: unknown) => error instanceof MaintenanceError && error.code === want;
const fingerprint = (value: MaintenanceAttachmentIntent) => createHash('sha256').update(canonicalMaintenanceAttachmentIntent(value), 'utf8').digest('hex');
const revisions = () => ({ bookRevision: 4, entryRevision: 2 });

test('the existing synthetic demo member IDs retain exact owner access without weakening live DTO IDs', () => {
  const a = authority(); a.member!.id = 'm-ben'; a.book!.ownerId = 'm-ben'; a.bike!.memberId = 'm-ben';
  assert.deepEqual(maintenanceAttachmentAccess(a), { read: true, add: true, remove: true });
  a.member!.id = 'm-jeff'; assert.deepEqual(maintenanceAttachmentAccess(a), { read: false, add: false, remove: false });
});

test('approved private attachment limits are three nonempty 10 MiB JPEG/PDF files', () => {
  assert.equal(MAINTENANCE_ATTACHMENT_MAX_COUNT, 3);
  assert.equal(MAINTENANCE_ATTACHMENT_MAX_BYTES, 10_485_760);
  for (const contentType of ['image/jpeg', 'application/pdf'] as const) {
    assert.doesNotThrow(() => assertMaintenanceAttachmentIntent({ ...intent(), contentType, byteSize: 1 }));
    assert.doesNotThrow(() => assertMaintenanceAttachmentIntent({ ...intent(), contentType, byteSize: 10_485_760 }));
  }
  for (const byteSize of [0, -1, 1.5, NaN, Infinity, 10_485_761]) {
    assert.throws(() => assertMaintenanceAttachmentIntent({ ...intent(), byteSize }), code('invalid'));
  }
  for (const contentType of ['image/png', 'image/svg+xml', 'text/html', 'application/zip', 'application/pdf; charset=utf8']) {
    assert.throws(() => assertMaintenanceAttachmentIntent({ ...intent(), contentType } as MaintenanceAttachmentIntent), code('invalid'));
  }
});

test('normalized photo bounds preserve the approved preparation policy', () => {
  assert.equal(MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE, 4096);
  assert.equal(MAINTENANCE_ATTACHMENT_PHOTO_QUALITY, 0.85);
  assert.equal(maintenanceAttachmentPhotoDimensionsValid(4096, 2200), true);
  assert.equal(maintenanceAttachmentPhotoDimensionsValid(1, 4096), true);
  for (const pair of [[0, 1], [4097, 1], [1, 4097], [1.2, 4], [Infinity, 5], [NaN, 2]]) {
    assert.equal(maintenanceAttachmentPhotoDimensionsValid(...pair as [number, number]), false);
  }
});

test('capacity counts pending reservations as occupied and rejects malformed counts', () => {
  for (const count of [0, 1, 2]) assert.equal(maintenanceAttachmentCapacityAvailable(count), true);
  for (const count of [3, 4, -1, 0.5, NaN, Infinity]) assert.equal(maintenanceAttachmentCapacityAvailable(count), false);
});

test('filename is a 120-code-point label without paths or control characters', () => {
  assert.equal(cleanMaintenanceAttachmentName(' C:\\private\\receipt\u0000.pdf ', 'application/pdf'), 'receipt.pdf');
  assert.equal(cleanMaintenanceAttachmentName('/tmp/Receipt\n photo.jpg', 'image/jpeg'), 'Receipt photo.jpg');
  assert.equal(cleanMaintenanceAttachmentName('..', 'application/pdf'), 'Receipt.pdf');
  assert.equal(cleanMaintenanceAttachmentName('', 'image/jpeg'), 'Receipt.jpg');
  assert.equal([...cleanMaintenanceAttachmentName('🔧'.repeat(121), 'image/jpeg')].length, 120);
  for (const name of ['', 'x/y.pdf', 'x\\y.pdf', 'a\u0085b.pdf', ' a.pdf', '..', 'x'.repeat(121)]) {
    assert.throws(() => assertMaintenanceAttachmentIntent({ ...intent(), name }), code('invalid'));
  }
});

test('immutable request fields require IDs, positive mutable revision and canonical SHA256', () => {
  for (const patch of [
    { requestId: 'bad' }, { bookId: '' }, { entryId: 'bad' }, { entryRevision: 0 },
    { entryRevision: 1.1 }, { entryRevision: 2_147_483_647 }, { sha256: 'A'.repeat(64) },
    { sha256: 'g'.repeat(64) }, { sha256: 'a'.repeat(63) }, { bookRevision: 0 },
    { bookRevision: -1 }, { bookRevision: 1.1 }, { bookRevision: NaN }, { bookRevision: Infinity },
    { bookRevision: 2_147_483_647 },
  ]) assert.throws(() => assertMaintenanceAttachmentIntent({ ...intent(), ...patch }), code('invalid'));
});

test('own approved history can add/read/remove without a membership-role exception', () => {
  assert.deepEqual(maintenanceAttachmentAccess(authority()), { read: true, add: true, remove: true });
  // Family and officer status deliberately are not inputs: journal ownership is sufficient.
  assert.doesNotThrow(() => assertMaintenanceAttachmentMutation(authority(), 'add', revisions()));
  assert.doesNotThrow(() => assertMaintenanceAttachmentMutation(authority(), 'remove', revisions()));
});

test('unapproved and archived owners retain read/remove but cannot add', () => {
  for (const approval of ['pending', 'suspended', 'declined'] as const) {
    const a = authority(); a.member!.approval = approval;
    assert.deepEqual(maintenanceAttachmentAccess(a), { read: true, add: false, remove: true });
    assert.throws(() => assertMaintenanceAttachmentMutation(a, 'add', revisions()), code('changed'));
    assert.doesNotThrow(() => assertMaintenanceAttachmentMutation(a, 'remove', revisions()));
  }
  const a = authority(); a.book!.archivedAt = '2026-12-03T00:00:00Z'; a.book!.bikeId = null; a.bike = null;
  assert.deepEqual(maintenanceAttachmentAccess(a), { read: true, add: false, remove: true });
  assert.throws(() => assertMaintenanceAttachmentMutation(a, 'add', revisions()), code('changed'));
  assert.doesNotThrow(() => assertMaintenanceAttachmentMutation(a, 'remove', revisions()));
});

test('missing current bike or replacement bike cannot grant add authority', () => {
  for (const currentBike of [null, { id: id(40), memberId: owner }, { id: bike, memberId: id(41) }]) {
    assert.deepEqual(maintenanceAttachmentAccess({ ...authority(), bike: currentBike }), { read: true, add: false, remove: true });
  }
});

test('foreign owners, erased accounts, missing or unrelated parents have no attachment access', () => {
  const cases = [
    { ...authority(), erased: true }, { ...authority(), member: null }, { ...authority(), book: null },
    { ...authority(), entry: null }, { ...authority(), member: { id: id(20), approval: 'approved' as const } },
    { ...authority(), entry: { id: entry, bookId: id(21), revision: 2 } },
  ];
  for (const a of cases) {
    assert.deepEqual(maintenanceAttachmentAccess(a), { read: false, add: false, remove: false });
    assert.throws(() => assertMaintenanceAttachmentMutation(a, 'remove', revisions()), code('unavailable'));
  }
});

test('add and removal must use the current entry revision and leave room for both revision bumps', () => {
  for (const action of ['add', 'remove'] as const) {
    for (const entryRevision of [0, 1, 3, NaN, 2.5, 2_147_483_647]) {
      assert.throws(() => assertMaintenanceAttachmentMutation(authority(), action, { ...revisions(), entryRevision }), code('changed'));
    }
    for (const bookRevision of [0, 3, 5, NaN, 4.5, 2_147_483_647]) {
      assert.throws(() => assertMaintenanceAttachmentMutation(authority(), action, { ...revisions(), bookRevision }), code('changed'));
    }
    const exhausted = authority(); exhausted.book!.revision = 2_147_483_647;
    assert.throws(() => assertMaintenanceAttachmentMutation(exhausted, action, revisions()), code('changed'));
  }
});

test('an absent request reserves that same key; pending retries and saved requests keep their exact tuple', () => {
  const next = intent();
  assert.equal(maintenanceAttachmentRetryDecision({ state: 'absent', requestId: request }, next, fingerprint(next)), 'reserve');
  assert.equal(maintenanceAttachmentRetryDecision({ state: 'pending', intent: next }, { ...next }, fingerprint(next)), 'retry');
  assert.equal(maintenanceAttachmentRetryDecision({ state: 'saved', intent: next }, { ...next }, fingerprint(next)), 'saved');
});

test('changing any immutable request field refuses retry of a pending or saved request', () => {
  const original = intent();
  const changes = [
    { requestId: id(9) }, { bookId: id(10) }, { entryId: id(11) }, { entryRevision: 3 }, { bookRevision: 5 },
    { name: 'Different.pdf' }, { contentType: 'image/jpeg' as const }, { byteSize: 5 }, { sha256: 'b'.repeat(64) },
  ];
  for (const state of ['pending', 'saved'] as const) {
    for (const patch of changes) {
      const next = { ...original, ...patch };
      assert.throws(() => maintenanceAttachmentRetryDecision({ state, intent: original }, next, fingerprint(next)), code('retry_conflict'));
    }
  }
});

test('removed request keeps only an opaque tuple fingerprint and refuses changed bytes or metadata', () => {
  const original = intent();
  const tombstone = { state: 'removed' as const, requestId: request, intentFingerprint: fingerprint(original) };
  assert.equal(maintenanceAttachmentRetryDecision(tombstone, original, fingerprint(original)), 'removed');
  for (const patch of [{ sha256: 'b'.repeat(64) }, { name: 'Other.pdf' }, { bookId: id(10) },
    { entryId: id(11) }, { entryRevision: 3 }, { bookRevision: 5 }, { contentType: 'image/jpeg' as const }, { byteSize: 5 }]) {
    const next = { ...original, ...patch };
    assert.throws(() => maintenanceAttachmentRetryDecision(tombstone, next, fingerprint(next)), code('retry_conflict'));
  }
  assert.throws(() => maintenanceAttachmentRetryDecision({ ...tombstone, requestId: id(50) }, original, fingerprint(original)), code('retry_conflict'));
});

test('captured pending bytes and metadata cannot be changed through caller-owned references', () => {
  const original = intent(), bytes = new Uint8Array([1, 2, 3, 4]);
  const attempt = captureMaintenanceAttachmentAttempt(original, bytes);
  original.name = 'Changed.pdf'; original.bookRevision = 5; bytes[0] = 9;
  assert.equal(attempt.intent.name, 'Workshop receipt.pdf');
  assert.equal(attempt.intent.bookRevision, 4);
  assert.equal(Object.isFrozen(attempt.intent), true);
  const first = attempt.readBytes(); first[1] = 9;
  assert.deepEqual([...attempt.readBytes()], [1, 2, 3, 4]);
  attempt.dispose(); attempt.dispose();
  assert.equal(attempt.disposed, true);
  assert.throws(() => attempt.readBytes(), code('unavailable'));
  assert.throws(() => captureMaintenanceAttachmentAttempt(intent(), new Uint8Array(3)), code('invalid'));
});

test('a Buffer-backed upload owns a separate copy instead of retaining a mutable slice', () => {
  const input = Buffer.from([1, 2, 3, 4]);
  const attempt = captureMaintenanceAttachmentAttempt(intent(), input);
  input[0] = 9;
  assert.deepEqual([...attempt.readBytes()], [1, 2, 3, 4]);
  attempt.dispose();
  assert.deepEqual([...input], [9, 2, 3, 4]);
});

test('book-only revision change after reservation rejects the original upload at finalization', () => {
  const current = authority();
  const expected = { bookRevision: current.book!.revision, entryRevision: current.entry!.revision };
  assert.doesNotThrow(() => assertMaintenanceAttachmentMutation(current, 'add', expected));
  current.book!.revision = 5;
  assert.equal(current.entry!.revision, 2);
  assert.throws(() => assertMaintenanceAttachmentMutation(current, 'add', expected), code('changed'));
  assert.throws(() => assertMaintenanceAttachmentMutation(current, 'remove', expected), code('changed'));
});
