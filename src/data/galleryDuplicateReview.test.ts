import assert from 'node:assert/strict';
import test from 'node:test';
import type { GalleryFile } from '../domain/gallerySubmission';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { createGalleryDuplicateReview } from './galleryDuplicateReview';

const file = (id: string, uri = `file:///${id}.jpg`): GalleryFile => ({ id, label: `Photo ${id}`, media: { uri, kind: 'photo', width: 10, height: 10, durationMs: null, fileSize: null, mimeType: null } });
const guard = () => {};
const unavailable = async () => ({ bytesRead: 0, fingerprint: null });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };
test('known matching contents still require a choice after a later read fails or times out',async()=>{
 for(const mode of ['error','timeout']){
  const waiting=deferred();let calls=0;
  const review=createGalleryDuplicateReview(async()=>{if(++calls===3){if(mode==='error')throw new Error('unreadable');await waiting.promise;}return{bytesRead:400,fingerprint:{sha256:'a'.repeat(64),size:400}};},5);
  const files=[file('a'),file('b'),file('c')];await review.check(files,guard);
  assert.equal(review.snapshot().status,'unavailable');assert.deepEqual(review.snapshot().report?.groups,[{ids:['a','b'],evidence:'matching-content'}]);
  assert.equal(review.canPublish(files),false);review.keepAll(files);assert.equal(review.canPublish(files),true);
  waiting.resolve();await Promise.resolve();await Promise.resolve();assert.equal(review.snapshot().report?.checkedContentFiles,2);
 }
});

test('identified duplicates require an exact-selection keep-all choice without changing files', async () => {
  const review = createGalleryDuplicateReview(unavailable); const files = [file('a'), file('b', 'file:///a.jpg')]; const before = structuredClone(files);
  await review.check(files, guard);
  assert.equal(review.canPublish(files), false); assert.equal(review.keepAll(files), true);
  assert.equal(review.canPublish(files), true); assert.deepEqual(files, before);
  assert.equal(review.canPublish([file('a'), file('c')]), false);
  assert.equal(review.keepAll([file('a'), file('c')]), false);
});

test('unsupported or failed reads allow Add once finished unless an actual source group needs a choice', async () => {
  const files = [file('a'), file('b')];
  const review = createGalleryDuplicateReview(async () => { throw new Error('private path'); });
  await review.check(files, guard);
  assert.equal(review.snapshot().status, 'unavailable'); assert.equal(review.canPublish(files), true);
  assert.equal(JSON.stringify(review.snapshot()).includes('private path'), false);
  await review.check([file('a'), file('b', 'file:///a.jpg')], guard);
  assert.equal(review.canPublish([file('a'), file('b', 'file:///a.jpg')]), false);
});

test('checking has no publish permission and a cancelled late result cannot restore it', async () => {
  const waiting = deferred(); const review = createGalleryDuplicateReview(async () => { await waiting.promise; return { bytesRead: 400, fingerprint: { sha256: 'a'.repeat(64), size: 400 } }; });
  const files = [file('a'), file('b')]; const check = review.check(files, guard);
  assert.equal(review.snapshot().status, 'checking'); assert.equal(review.canPublish(files), false);
  review.cancel(); waiting.resolve(); await check;
  assert.equal(review.snapshot().status, 'idle'); assert.equal(review.canPublish(files), false);
});

test('a replacement check wins over an earlier selection finishing later', async () => {
  const waiting = deferred(); const review = createGalleryDuplicateReview(async uri => { if (uri.includes('/a.')) await waiting.promise; return { bytesRead: 0, fingerprint: null }; });
  const first = review.check([file('a'), file('b')], guard);
  const secondFiles = [file('c')]; await review.check(secondFiles, guard); waiting.resolve(); await first;
  assert.equal(review.canPublish(secondFiles), true); assert.equal(review.canPublish([file('a'), file('b')]), false);
});

test('loss and restoration of the owner invalidates the late check instead of returning an available fallback', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true); const waiting = deferred();
  const review = createGalleryDuplicateReview(async () => { await waiting.promise; return { bytesRead: 0, fingerprint: null }; });
  const files = [file('a'), file('b')]; const check = review.check(files, authority.capture('a'));
  authority.update(null, false); authority.update('a', true); waiting.resolve(); await check;
  assert.equal(review.canPublish(files), false); assert.equal(review.snapshot().status, 'idle');
});

test('a stalled native read becomes unavailable within the limit and late completion cannot replace the fallback', async () => {
  const waiting = deferred(); const review = createGalleryDuplicateReview(async () => { await waiting.promise; return { bytesRead: 400, fingerprint: { sha256: 'a'.repeat(64), size: 400 } }; }, 5);
  const files = [file('a'), file('b')]; await review.check(files, guard);
  assert.equal(review.snapshot().status, 'unavailable'); assert.equal(review.canPublish(files), true);
  waiting.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(review.snapshot().status, 'unavailable'); assert.equal(review.snapshot().report?.groups.length, 0);
});
