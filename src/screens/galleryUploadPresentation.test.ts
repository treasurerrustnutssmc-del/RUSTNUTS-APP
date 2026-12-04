import assert from 'node:assert/strict';
import test from 'node:test';
import type { GallerySubmissionState } from '../domain/gallerySubmission';
import { galleryUploadPresentation } from './galleryUploadPresentation';

function state(status: GallerySubmissionState['durable']['status'], phase: GallerySubmissionState['phase'] = 'paused', publication = 'not-started') {
  return { phase, receipt: null, durable: { status, resume: publication === 'not-started' ? 'upload' : 'check',
    record: ['pending', 'confirmed', 'discarded'].includes(status) ? { progress: { publication, localCleaned: false, remoteCleaned: false } } : null } } as GallerySubmissionState;
}
test('preparation never claims files are safely saved, while sealed foreground upload does', () => {
  assert.equal(galleryUploadPresentation(state('empty', 'preparing'))?.saved, false);
  const sealed = galleryUploadPresentation(state('pending', 'staging')); assert.equal(sealed?.saved, true); assert.equal(sealed?.action, null);
});
test('a restored unpublished batch permits explicit resume and discard', () => {
  const view = galleryUploadPresentation(state('pending')); assert.equal(view?.action, 'resume'); assert.equal(view?.discard, true);
});
test('a possibly dispatched batch permits check/retry but never cancellation or ordinary cleanup', () => {
  const view = galleryUploadPresentation(state('pending', 'uncertain', 'may-have-started'));
  assert.equal(view?.action, 'check'); assert.equal(view?.discard, false); assert.match(view!.message, /complete/i);
});
test('deletion intent, unreadable history and corrupt history never offer a new upload', () => {
  assert.equal(galleryUploadPresentation(state('deletion-pending'))?.action, 'verify-account');
  for (const status of ['quarantined', 'unreadable'] as const) {
    const view = galleryUploadPresentation(state(status)); assert.equal(view?.action, 'retry-read'); assert.equal(view?.discard, false);
  }
});
test('confirmed result offers local cleanup independently from successful publication', () => {
  const view = galleryUploadPresentation(state('confirmed', 'complete', 'confirmed'));
  assert.equal(view?.action, 'cleanup'); assert.equal(view?.discard, false);
});
test('web and resettable demo do not claim restart recovery', () => {
  assert.equal(galleryUploadPresentation(state('session-only', 'staging')), null);
});
