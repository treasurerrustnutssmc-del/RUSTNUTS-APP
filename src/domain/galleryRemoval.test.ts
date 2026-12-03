import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canReadGalleryItem, canResolveGalleryRemoval, cleanGalleryRemoval, galleryRemovalProblem,
  galleryRemovalSnapshot, galleryRemovalStatus, sameGalleryRemoval, type GalleryRemovalReport,
} from './galleryRemoval';
import type { GalleryItem } from './gallery';
import { club, member, who } from './stage4.testkit';

const me = member('reader');
const input = { targetId: 'g1', clientRef: '00000000-0000-4000-8000-000000000001', reason: '' };
const item = (over: Partial<GalleryItem> = {}): GalleryItem => ({
  id: 'g1', uploadedBy: 'snap', rideId: null, kind: 'photo', path: 'gallery/snap/a.jpg', posterPath: null,
  width: 1200, height: 900, durationMs: null, caption: 'Club day', websiteOk: true,
  websiteDeclinedAt: null, onWebsite: true, createdAt: '2026-12-01T00:00:00.000Z', removedAt: null, ...over,
});

test('request eligibility uses current auth and approved non-Family membership, including Legacy', () => {
  for (const actor of [null, member('reader', { approval: 'pending' }), member('reader', { approval: 'suspended' }), member('reader', { status: 'family' })]) {
    assert.notEqual(galleryRemovalProblem(actor, item(), [], input, true), null);
    assert.equal(canReadGalleryItem(actor, item(), [], [], true), false);
  }
  assert.equal(galleryRemovalProblem(me, item(), [], input, false), 'Sign in first.');
  assert.equal(canReadGalleryItem(me, item(), [], [], false), false);
  assert.equal(galleryRemovalProblem(member('reader', { status: 'legacy' }), item(), [], input, true), null);
});

test('only the current standalone photo/video source can be requested, not a copied chat attachment', () => {
  for (const source of [undefined, item({ removedAt: '2026-12-02T00:00:00Z' }), item({ id: 'different' }),
    { id: 'g1', kind: 'photo', authorId: 'snap', conversationId: 'private-chat' } as unknown as GalleryItem]) {
    assert.equal(galleryRemovalProblem(me, source, [], input, true), 'That photo or video is unavailable.');
  }
  assert.equal(galleryRemovalProblem(me, item({ uploadedBy: me.id }), [], input, true), 'Use Take down for your own photo or video.');
  assert.equal(galleryRemovalProblem(me, item({ uploadedBy: null }), [], input, true), null);
  assert.equal(galleryRemovalProblem(me, item({ kind: 'video' }), [], input, true), null);
});

test('gallery keeps its current one-way block rule and own open request hiding', () => {
  const forward = [{ blockerId: me.id, blockedId: 'snap' }];
  const reverse = [{ blockerId: 'snap', blockedId: me.id }];
  assert.notEqual(galleryRemovalProblem(me, item(), forward, input, true), null);
  assert.equal(galleryRemovalProblem(me, item(), reverse, input, true), null);
  assert.equal(canReadGalleryItem(me, item(), [], [{ kind: 'gallery_media', targetId: 'g1' }], true), false);
  assert.equal(canReadGalleryItem(me, item(), [], [{ kind: 'listing', targetId: 'g1' }], true), true);
  assert.equal(canReadGalleryItem(me, item(), [], [{ kind: 'gallery_media', targetId: 'g2' }], true), true);
});

test('reason_counts_code_points and normalization matches private.trim_like_app', () => {
  assert.equal(galleryRemovalProblem(me, item(), [], { ...input, reason: `\u00a0\t${'😀'.repeat(500)}\u3000` }, true), null);
  assert.equal(galleryRemovalProblem(me, item(), [], { ...input, reason: '😀'.repeat(501) }, true), 'Keep the reason under 500 characters.');
  assert.equal(cleanGalleryRemoval({ ...input, reason: '\u00a0 \r\n\u3000' }).reason, '');
  assert.equal(cleanGalleryRemoval({ ...input, reason: '\uFEFF why\n now \u2000' }).reason, 'why\n now');
  assert.equal(sameGalleryRemoval({ ...input, reason: ' why ' }, { ...input, reason: '\u00a0why' }), true);
  assert.equal(sameGalleryRemoval(input, { ...input, targetId: 'g2' }), false);
  assert.equal(sameGalleryRemoval(input, { ...input, clientRef: 'other' }), false);
  assert.equal(sameGalleryRemoval(input, { ...input, reason: 'changed' }), false);
  assert.notEqual(galleryRemovalProblem(me, item(), [], { ...input, clientRef: '' }, true), null);
});

test('UUID spelling does not change an immutable request identity', () => {
  const ids = { targetId: 'abcdefab-0000-4000-8000-000000000001', clientRef: 'fedcbafe-0000-4000-8000-000000000002', reason: '' };
  const upper = { ...ids, targetId: ids.targetId.toUpperCase(), clientRef: ids.clientRef.toUpperCase() };
  assert.deepEqual(cleanGalleryRemoval(upper), ids);
  assert.equal(sameGalleryRemoval(ids, upper), true);
  assert.equal(galleryRemovalProblem(me, item({ id: ids.targetId }), [], upper, true), null);
});

test('snapshot is bounded source text and status is an explicit private metadata projection', () => {
  const snapshot = galleryRemovalSnapshot(item({ caption: '😀'.repeat(600), albumTitle: 'Album' }));
  assert.equal([...snapshot].length, 500);
  assert.match(snapshot, /^Photo · Album · /);
  assert.equal(snapshot.includes('gallery/snap'), false);
  const report: GalleryRemovalReport = {
    id: 'gr1', kind: 'gallery_media', targetId: 'g1', authorId: 'snap', reporterId: me.id, reason: 'My reason',
    snapshot: 'Private caption', createdAt: '2026-12-01T00:00:00Z', resolvedAt: null, resolvedBy: null,
    outcome: null, galleryRequestKey: input.clientRef, resolutionRemove: null,
  };
  assert.deepEqual(galleryRemovalStatus(report), {
    id: 'gr1', targetId: 'g1', reason: 'My reason', createdAt: report.createdAt, resolvedAt: null, outcome: null,
  });
});

test('a ride album whose title is not loaded is not mislabeled as Club life', () => {
  assert.equal(galleryRemovalSnapshot(item({ rideId: 'older-ride', albumTitle: undefined })), 'Photo · Ride album · Club day');
});

test('existing any-board authority is confined to resolution and excludes invalid current actors', () => {
  const data = club();
  assert.equal(canResolveGalleryRemoval(who(data, 'sec'), data.positions, true), true);
  assert.equal(canResolveGalleryRemoval(who(data, 'northsec'), data.positions, true), true);
  assert.equal(canResolveGalleryRemoval(who(data, 'chair'), data.positions, true), true);
  assert.equal(canResolveGalleryRemoval(me, data.positions, true), false);
  assert.equal(canResolveGalleryRemoval(who(data, 'sec'), data.positions, false), false);
  assert.equal(canResolveGalleryRemoval({ ...who(data, 'sec'), status: 'family' }, data.positions, true), false);
  assert.equal(canResolveGalleryRemoval({ ...who(data, 'sec'), approval: 'suspended' }, data.positions, true), false);
});
