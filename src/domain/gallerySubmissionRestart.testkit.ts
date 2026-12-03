import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGalleryUploadLocalAdapters } from '../data/galleryUploadJournal';
import { diskFixture, id } from '../data/galleryUploadLocal.testkit';
import { createGalleryAuthority, createGalleryRegistryHub, GallerySubmissionError, type GalleryAttempt, type GalleryDraft, type GallerySubmissionIO } from './gallerySubmission';
import { createGalleryUploadNamespace, type GalleryUploadStagePort } from './galleryUploadJournal';

export { id };
export const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
export async function restartFixture(video = false) {
  const disk = await diskFixture();
  const namespace = createGalleryUploadNamespace('https://gallery.example.test', id(1));
  const source = await disk.source();
  const initial: GalleryDraft = { rideId: id(2), albumChosen: true, caption: '  Morning ride  ', websiteOk: true, consent: true,
    requireRecentAlbum: true, files: [{ id: id(3), label: video ? 'Video 1' : 'Photo 1', media: video ? { ...source, kind: 'video', mimeType: 'video/mp4', durationMs: 1000 } : source }] };
  // The synthetic backend outlives every JS controller/adapter. Local recovery always reads actual disk.
  const objects = new Map<string, string>(), receipts = new Map<string, { payload: string; count: number }>();
  const puts: string[] = [], publications: GalleryAttempt[] = [], events: string[] = [];
  let afterPut: (() => Promise<void>) | undefined, afterPublish: (() => Promise<void>) | undefined;
  let validate: (() => Promise<void>) | undefined, refuse = false, paused = false, cleanupPending = false;
  const boot = () => {
    const local = createGalleryUploadLocalAdapters(disk.disk, disk.preparation);
    const authority = createGalleryAuthority(); authority.update(namespace.ownerId, true, namespace.project);
    const stage: GalleryUploadStagePort = {
      async ensureObject(plan, object, guard) {
        guard(); const saved = await local.journal.hydrate(namespace, guard); guard();
        assert.equal(saved.kind, 'pending');
        if (saved.kind !== 'pending') throw Error('Missing save barrier');
        assert.deepEqual(saved.record.plan, plan);
        assert.equal(saved.record.progress.objects.find(o => o.path === object.remotePath)?.status, 'uncertain');
        if (paused) return { kind: 'paused', message: 'Offline. Resume when ready.' };
        const bytes = await local.files.read(namespace, plan.batchId, object.body, guard); guard();
        const hash = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
        assert.equal(hash, object.body.sha256);
        if (objects.has(object.remotePath) && objects.get(object.remotePath) !== hash) return { kind: 'conflict', message: 'Existing bytes differ.' };
        puts.push(object.remotePath); objects.set(object.remotePath, hash); events.push('put');
        await afterPut?.(); guard(); return { kind: 'present' };
      },
      async cleanupDiscarded(record, guard) {
        guard(); assert.equal(record.progress.discarded, true); assert.equal(record.progress.publication, 'not-started');
        events.push('remote-cleanup');
        if (cleanupPending) return { kind: 'pending', message: 'Remote cleanup remains uncertain.' };
        for (const object of record.plan.objects) objects.delete(object.remotePath);
        return { kind: 'complete' };
      },
    };
    const io: GallerySubmissionIO = {
      begin: owner => authority.capture(owner),
      validate: async (_draft, guard) => { guard(); events.push('validate'); await validate?.(); guard(); },
      stage: async () => { throw Error('The native batch used the session-only uploader.'); },
      publish: async (attempt, guard) => {
        guard(); const saved = await local.journal.hydrate(namespace, guard); guard();
        assert.equal(saved.kind, 'pending');
        if (saved.kind !== 'pending') throw Error('Missing dispatch barrier');
        assert.equal(saved.resume, 'check'); assert.deepEqual(saved.record.plan.attempt, attempt);
        publications.push(structuredClone(attempt)); events.push('publish');
        if (refuse) throw new GallerySubmissionError('Album refused.', 'refused');
        const previous = receipts.get(attempt.requestId), payload = JSON.stringify(attempt);
        if (previous) assert.deepEqual(JSON.parse(payload), JSON.parse(previous.payload));
        else receipts.set(attempt.requestId, { payload, count: attempt.items.length });
        await afterPublish?.(); guard(); return { count: attempt.items.length };
      },
      durable: { namespace, ...local, stage },
    };
    const hub = createGalleryRegistryHub();
    const registry = hub.bind('live', namespace.ownerId, () => io, namespace.project);
    const session = registry.get(namespace.ownerId, id(4), initial);
    return { local, authority, io, hub, registry, session };
  };
  return { disk, namespace, initial, objects, receipts, puts, publications, events, boot,
    pause(value = true) { paused = value; }, refuse(value = true) { refuse = value; },
    onPut(callback?: typeof afterPut) { afterPut = callback; }, onPublish(callback?: typeof afterPublish) { afterPublish = callback; },
    onValidate(callback?: typeof validate) { validate = callback; }, cleanupPending(value = true) { cleanupPending = value; }, close: disk.close };
}
