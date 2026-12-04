import test from 'node:test';
import assert from 'node:assert/strict';
import corpus from '../../supabase/tests/archiveYearbookCases.json';
import { archiveDateLabel, cleanArchive, compareArchiveRide, type ArchiveDate } from './archiveMaterial';
test('capture dates retain their precision including old photographs', () => {
  for (const [date, label] of corpus.dateCases) {
    const input = cleanArchive({ ...corpus.input, date }, corpus.today, corpus.ids.ride);
    assert.equal(archiveDateLabel(input.date), label);
  }
});
test('writes check real dates, flags, Unicode limits and the ride context', () => {
  for (const patch of [...corpus.invalid, { account: '🛵'.repeat(1001) }, { account: 'before\u0001after' }]) {
    assert.throws(() => cleanArchive({ ...corpus.input, ...patch }, corpus.today, corpus.ids.ride));
  }
  assert.throws(() => cleanArchive({ ...corpus.input, rideVisible: true }, corpus.today, null));
  assert.equal(cleanArchive({ ...corpus.input, account: '  🛵  ' }, corpus.today, null).account, '🛵');
});
test('the contributor sequence breaks equal ties with gallery identity', () => {
  const seq = { date: null as ArchiveDate, order: null, time: null };
  assert.ok(compareArchiveRide({ ...seq, galleryId: 'a' }, { ...seq, galleryId: 'b' }) < 0);
});
test('typed length framing preserves null, empty, Unicode and predecessor identity', async () => {
  const { archiveTupleBytes, archiveTupleDigest } = await import('./archiveMaterial');
  for (const v of corpus.vectors) {
    assert.equal(Buffer.from(archiveTupleBytes(v.tuple)).toString('hex'), v.hex);
    assert.equal(archiveTupleDigest(v.tuple), v.sha256);
  }
});
test('object keys retain the exact measured revision and never serialize a locator', async () => {
  const { archiveObjectKey } = await import('./archiveMaterial');
  const original = { kind: 'live' as const, bucket: 'chat-media' as const, path: 'gallery/private/file.jpg', objectId: 'object-1', bytes: 12, contentType: ' IMAGE/JPEG ',
    version: { kind: 'version' as const, versionId: 'a.1', strongETag: '"etag"' } };
  assert.deepEqual(JSON.parse(archiveObjectKey(original)), ['live', 'object-1', 12, 'image/jpeg', 'version', 'a.1', '"etag"']);
  assert.throws(() => archiveObjectKey({ ...original, version: { kind: 'strong-etag', strongETag: 'W/"weak"' } }));
  assert.throws(() => archiveObjectKey({ ...original, objectId: 'file:///private.jpg' }));
});
