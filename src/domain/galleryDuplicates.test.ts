import assert from 'node:assert/strict';
import test from 'node:test';
import type { GalleryFile } from './gallerySubmission';
import { galleryDuplicateGroups, galleryDuplicateSelectionKey } from './galleryDuplicates';

const file = (id: string, uri = `file:///${id}.jpg`): GalleryFile => ({ id, label: `Photo ${id}`, media: { uri, kind: 'photo', width: 3000, height: 2000, durationMs: null, fileSize: 400, mimeType: 'image/jpeg' } });

test('same source is only a possible repeated selection, preserving both files', () => {
  const files = [file('a'), file('b', 'file:///a.jpg')];
  const before = structuredClone(files);
  assert.deepEqual(galleryDuplicateGroups(files), [{ ids: ['a', 'b'], evidence: 'same-source' }]);
  assert.deepEqual(files, before);
});

test('matching bytes across different sources group by content and do not repeat the source hint', () => {
  const files = [file('a'), file('b', 'file:///a.jpg'), file('c')];
  const fingerprints = new Map(files.map(f => [f.id, { sha256: 'a'.repeat(64), size: 400 }]));
  assert.deepEqual(galleryDuplicateGroups(files, fingerprints), [{ ids: ['a', 'b', 'c'], evidence: 'matching-content' }]);
});

test('equal burst-photo metadata and unknown metadata are insufficient to infer duplicates', () => {
  const a = file('a'); const b = file('b');
  assert.deepEqual(galleryDuplicateGroups([a, b]), []);
  a.media!.fileSize = null; b.media!.fileSize = null;
  a.media!.mimeType = null; b.media!.mimeType = null;
  assert.deepEqual(galleryDuplicateGroups([a, b]), []);
});

test('different content, sizes or media kinds stay separate even with matching dimensions', () => {
  const files = [file('a'), file('b'), file('c'), file('d')]; files[3].media!.kind = 'video';
  const fingerprints = new Map([
    ['a', { sha256: 'a'.repeat(64), size: 400 }], ['b', { sha256: 'b'.repeat(64), size: 400 }],
    ['c', { sha256: 'a'.repeat(64), size: 401 }], ['d', { sha256: 'a'.repeat(64), size: 400 }],
  ]);
  assert.deepEqual(galleryDuplicateGroups(files, fingerprints), []);
});

test('remote URLs, empty sources and failed media never become source-identity claims', () => {
  assert.deepEqual(galleryDuplicateGroups([file('a', 'https://example.test/photo'), file('b', 'https://example.test/photo')]), []);
  assert.deepEqual(galleryDuplicateGroups([file('a', ''), file('b', ''), { id: 'c', label: 'Photo c', media: null }]), []);
});

test('selection key invalidates an acknowledgement on replacement, removal, order or metadata change', () => {
  const files = [file('a'), file('b')]; const key = galleryDuplicateSelectionKey(files);
  assert.equal(galleryDuplicateSelectionKey(structuredClone(files)), key);
  for (const changed of [[file('a')], [file('b'), file('a')], [file('a'), file('c')]]) assert.notEqual(galleryDuplicateSelectionKey(changed), key);
  const changed = structuredClone(files); changed[0].media!.fileSize = 401;
  assert.notEqual(galleryDuplicateSelectionKey(changed), key);
});
