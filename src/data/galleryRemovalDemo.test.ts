import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  eraseGalleryAccount, galleryRemovalHistory, galleryRemovalReviewMedia, requestGalleryRemoval,
  resolveGalleryRemoval, takeDownGalleryItem, type GalleryRemovalContext, type GalleryRemovalDemoState,
} from './galleryRemovalDemo';
import type { GalleryItem } from '../domain/gallery';
import type { ContentReport } from '../domain/reports';
import type { GalleryRemovalInput, GalleryRemovalReport } from '../domain/galleryRemoval';
import { club, member, who } from '../domain/stage4.testkit';

const now = '2026-12-03T00:00:00.000Z';
const later = '2026-12-03T01:00:00.000Z';
const key = '00000000-0000-4000-8000-000000000001';
const input = (over: Partial<GalleryRemovalInput> = {}): GalleryRemovalInput => ({ targetId: 'g1', clientRef: key, reason: ' Please look ', ...over });
const item = (over: Partial<GalleryItem> = {}): GalleryItem => ({
  id: 'g1', uploadedBy: 'snap', rideId: null, kind: 'photo', path: 'gallery/snap/a.jpg', posterPath: null,
  width: 1200, height: 900, durationMs: null, caption: 'Club day', websiteOk: true,
  websiteDeclinedAt: null, onWebsite: true, createdAt: now, removedAt: null, ...over,
});
const state = (): GalleryRemovalDemoState => ({ gallery: [item()], reports: [] });
const context = (id = 'reader', over: Partial<GalleryRemovalContext> = {}): GalleryRemovalContext => ({
  me: club().members.find(person => person.id === id) ?? member(id), authExists: true, blocks: [], positions: club().positions, crew: [], ...over,
});
const requested = () => requestGalleryRemoval(context(), state(), input(), 'gr1', now).state;
const galleryReport = (value: GalleryRemovalDemoState, id = 'gr1') => value.reports.find(report => report.id === id) as GalleryRemovalReport;

test('request derives the source and returns detached minimal status without mutating inputs', () => {
  const before = state();
  const saved = structuredClone(before);
  const result = requestGalleryRemoval(context(), before, input(), 'gr1', now);
  assert.deepEqual(before, saved);
  assert.equal(result.state.reports.length, 1);
  assert.equal(galleryReport(result.state).authorId, 'snap');
  assert.equal(galleryReport(result.state).reason, 'Please look');
  assert.deepEqual(Object.keys(result.status).sort(), ['createdAt', 'id', 'outcome', 'reason', 'resolvedAt', 'targetId']);
  result.status.reason = 'changed output';
  assert.equal(galleryReport(result.state).reason, 'Please look');
});

test('exact_retry_returns_original_report_after_resolution and lost reply never reopens it', () => {
  const once = requested();
  const twice = requestGalleryRemoval(context(), once, input({ reason: '\u00a0Please look\n' }), 'ignored', later);
  assert.equal(twice.state.reports.length, 1);
  assert.equal(twice.status.id, 'gr1');
  const resolved = resolveGalleryRemoval(context('sec'), twice.state, 'gr1', true, later);
  const retry = requestGalleryRemoval(context(), resolved.state, input(), 'also-ignored', later);
  assert.deepEqual(retry.status, resolved.status);
  assert.equal(retry.status.outcome, 'removed');
  const missing = { ...resolved.state, gallery: [] };
  assert.equal(requestGalleryRemoval(context(), missing, input(), 'ignored', later).status.id, 'gr1');
  assert.throws(() => requestGalleryRemoval(context('reader', { authExists: false }), missing, input(), 'ignored', later), /Sign in first/);
  assert.throws(() => requestGalleryRemoval(context('reader', { me: member('reader', { approval: 'suspended' }) }), missing, input(), 'ignored', later), /Only approved/);
});

test('keys are immutable and owner scoped; an open request cannot be replaced by another key', () => {
  const once = requested();
  assert.throws(() => requestGalleryRemoval(context(), once, input({ reason: 'changed' }), 'gr2', later), /different details/);
  assert.throws(() => requestGalleryRemoval(context(), once, input({ targetId: 'g2' }), 'gr2', later), /different details/);
  assert.throws(() => requestGalleryRemoval(context(), once, input({ clientRef: 'different-key' }), 'gr2', later), /already have an open request/);
  const other = requestGalleryRemoval(context('other'), once, input(), 'gr2', later);
  assert.equal(other.state.reports.length, 2);
  const closed = resolveGalleryRemoval(context('sec'), other.state, 'gr1', false, later).state;
  const renewed = requestGalleryRemoval(context(), closed, input({ clientRef: 'new-key' }), 'gr3', later);
  assert.equal(renewed.status.id, 'gr3');
  assert.equal(requestGalleryRemoval(context(), renewed.state, input(), 'ignored', later).status.outcome, 'dismissed');
});

test('all sibling reports close once, preserve consent/history fields, and opposite decisions cannot win later', () => {
  const two = requestGalleryRemoval(context('other'), requested(), input(), 'gr2', now).state;
  const result = resolveGalleryRemoval(context('sec'), two, 'gr2', true, later);
  assert.equal(result.state.gallery[0].removedAt, later);
  assert.equal(result.state.gallery[0].websiteOk, true);
  assert.equal(result.state.gallery[0].onWebsite, true); // Historical site-list flag, not current publication.
  assert.ok(result.state.reports.every(report => report.outcome === 'removed' && report.resolvedBy === 'sec'));
  assert.equal(galleryReport(result.state, 'gr1').resolutionRemove, true);
  assert.deepEqual(resolveGalleryRemoval(context('northsec'), result.state, 'gr1', true, now).state, result.state);
  assert.throws(() => resolveGalleryRemoval(context('sec'), result.state, 'gr1', false, later), /already dealt with/);
  assert.equal(two.gallery[0].removedAt, null);
});

test('Leave it up on a missing source records removed outcome and preserves the original false intent', () => {
  const gone = { ...requested(), gallery: [] };
  const result = resolveGalleryRemoval(context('sec'), gone, 'gr1', false, later);
  assert.equal(result.status.outcome, 'removed');
  assert.equal(galleryReport(result.state).resolutionRemove, false);
  assert.deepEqual(resolveGalleryRemoval(context('sec'), result.state, 'gr1', false, now).status, result.status);
  assert.throws(() => resolveGalleryRemoval(context('sec'), result.state, 'gr1', true, later), /already dealt with/);
});

test('dismissal changes no source/publication field and permits only ordinary access afterward', () => {
  const before = requested();
  const result = resolveGalleryRemoval(context('sec'), before, 'gr1', false, later);
  assert.deepEqual(result.state.gallery, before.gallery);
  assert.equal(result.status.outcome, 'dismissed');
  const removed = takeDownGalleryItem(context('snap'), result.state, 'g1', later);
  assert.equal(galleryReport(removed).outcome, 'dismissed');
  assert.equal(galleryReport(removed).resolutionRemove, false);
});

test('owner/editor take-down remains distinct from board reporting authority', () => {
  const before = requested();
  assert.throws(() => takeDownGalleryItem(context('sec'), before, 'g1', later), /Only the member who added/);
  assert.throws(() => takeDownGalleryItem(context('snap', { authExists: false }), before, 'g1', later), /Sign in first/);
  for (const actor of [context('snap'), context('editor', { crew: [{ memberId: 'editor', addedBy: 'sec', addedAt: now }] })]) {
    const removed = takeDownGalleryItem(actor, before, 'g1', later);
    assert.equal(galleryReport(removed).outcome, 'removed');
    assert.equal(galleryReport(removed).resolutionRemove, null);
    assert.deepEqual(resolveGalleryRemoval(context('sec'), removed, 'gr1', false, now).state, removed);
    assert.deepEqual(resolveGalleryRemoval(context('sec'), removed, 'gr1', true, now).state, removed);
  }
});

test('only current board can resolve or see the exact open report source; own hide/block is narrowly bypassed', () => {
  const before = requested();
  assert.throws(() => resolveGalleryRemoval(context(), before, 'gr1', true, later), /Only the board/);
  assert.throws(() => resolveGalleryRemoval(context('sec', { authExists: false }), before, 'gr1', true, later), /Sign in first/);
  assert.throws(() => resolveGalleryRemoval(context('sec', { me: { ...who(club(), 'sec'), status: 'family' } }), before, 'gr1', true, later), /Only approved/);
  assert.equal(galleryRemovalReviewMedia(context(), before, 'gr1'), null);
  assert.equal(galleryRemovalReviewMedia(context('sec'), before, 'unknown'), null);
  assert.equal(galleryRemovalReviewMedia(context('sec', { blocks: [{ blockerId: 'sec', blockedId: 'snap' }] }), before, 'gr1')?.id, 'g1');
  const closed = resolveGalleryRemoval(context('sec'), before, 'gr1', false, later).state;
  assert.equal(galleryRemovalReviewMedia(context('sec'), closed, 'gr1'), null);
});

test('own status projection is private, stable and paged; revoked auth exposes no history', () => {
  let before = requested();
  for (let i = 2; i <= 34; i++) {
    before = { ...before, gallery: [...before.gallery, item({ id: `g${i}` })] };
    before = requestGalleryRemoval(context(), before, input({ targetId: `g${i}`, clientRef: `key-${i}` }), `gr${String(i).padStart(2, '0')}`, now).state;
  }
  before = requestGalleryRemoval(context('other'), before, input(), 'other', now).state;
  const first = galleryRemovalHistory(context(), before);
  const next = galleryRemovalHistory(context(), before, first.nextCursor!);
  assert.equal(first.items.length, 30);
  assert.equal(next.items.length, 4);
  assert.equal(next.nextCursor, null);
  assert.equal(new Set([...first.items, ...next.items].map(report => report.id)).size, 34);
  assert.ok(first.items.every(report => Object.keys(report).length === 6));
  assert.equal(galleryRemovalHistory(context('other'), before).items.length, 1);
  assert.deepEqual(galleryRemovalHistory(context('reader', { authExists: false }), before), { items: [], nextCursor: null });
  assert.throws(() => galleryRemovalHistory(context(), before, { createdAt: now } as never), /valid request page/);
});

test('history cursor compares timestamp instants and uses ID ordering for equivalent offsets', () => {
  let before = { gallery: [item(), item({ id: 'g2' })], reports: [] } as GalleryRemovalDemoState;
  before = requestGalleryRemoval(context(), before, input({ reason: '\u00a0 ' }), 'zzz', now).state;
  before = requestGalleryRemoval(context(), before, input({ targetId: 'g2', clientRef: 'next' }), 'aaa', '2026-12-03T01:00:00+01:00').state;
  const first = galleryRemovalHistory(context(), before, undefined, 1);
  assert.equal(first.items[0].id, 'zzz');
  assert.equal(first.items[0].reason, null);
  assert.deepEqual(galleryRemovalHistory(context(), before, first.nextCursor!, 1).items.map(report => report.id), ['aaa']);
});

test('requester auth erasure removes every own gallery receipt while retaining non-gallery policy and other requesters', () => {
  const legacy: ContentReport = { id: 'legacy', kind: 'listing', targetId: 'listing', authorId: 'someone', reporterId: 'reader',
    reason: 'existing policy', snapshot: 'legacy content', createdAt: now, resolvedAt: null, resolvedBy: null, outcome: null };
  let before = requested();
  before = resolveGalleryRemoval(context('sec'), before, 'gr1', false, later).state;
  before = requestGalleryRemoval(context(), before, input({ clientRef: 'second' }), 'gr2', later).state;
  before = requestGalleryRemoval(context('other'), before, input(), 'gr3', later).state;
  before = { ...before, reports: [...before.reports, legacy] };
  const erased = eraseGalleryAccount(before, 'reader', later);
  assert.deepEqual(erased.reports.map(report => report.id), ['gr3', 'legacy']);
  assert.equal(erased.gallery.length, 1);
  assert.deepEqual(erased.reports.find(report => report.id === 'legacy'), legacy);
  assert.equal(before.reports.length, 4);
  assert.throws(() => requestGalleryRemoval(context('reader', { authExists: false }), erased, input(), 'orphan', later), /Sign in first/);
});

test('one account may be both requester and uploader; only surviving requesters keep closed source history', () => {
  let before = requested();
  before = { ...before, gallery: [...before.gallery, item({ id: 'owned', uploadedBy: 'reader', path: 'gallery/reader/private.jpg' })] };
  before = requestGalleryRemoval(context('other'), before, input({ targetId: 'owned' }), 'gr2', now).state;
  const erased = eraseGalleryAccount(before, 'reader', later);
  assert.deepEqual(erased.gallery.map(source => source.id), ['g1']);
  assert.deepEqual(erased.reports.map(report => report.id), ['gr2']);
  assert.equal(galleryReport(erased, 'gr2').outcome, 'removed');
  assert.equal(galleryReport(erased, 'gr2').resolutionRemove, null);
  assert.equal(galleryRemovalReviewMedia(context('sec'), erased, 'gr2'), null);
  assert.equal(galleryRemovalHistory(context('other'), erased).items[0].outcome, 'removed');
});
