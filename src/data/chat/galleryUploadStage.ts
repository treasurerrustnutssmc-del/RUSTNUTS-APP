import type { SupabaseClient } from '@supabase/supabase-js';
import type { GalleryGuard } from '../../domain/gallerySubmission';
import { decodeGalleryUploadRecord, validateGalleryUploadPlan, type GalleryStageResult, type GalleryUploadFilesPort,
  type GalleryUploadNamespace, type GalleryUploadObjectPlan, type GalleryUploadPlan, type GalleryUploadStagePort } from '../../domain/galleryUploadJournal';

const BUCKET = 'chat-media';
const PAUSED = 'This file could not be checked. Keep the saved upload and try again.';
const CONFLICT = 'The saved upload does not match the file at its original location. It has not been replaced.';
type Inspection = { kind: 'absent' } | { kind: 'present' } | { kind: 'paused' | 'conflict'; message: string };
interface Options {
  namespace: GalleryUploadNamespace;
  files: GalleryUploadFilesPort;
  digest: (bytes: ArrayBuffer) => Promise<string>;
  /** Must bind the initiating token and check guard at its final fetch boundary. */
  client: (guard: GalleryGuard) => Promise<SupabaseClient>;
}
function missing(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const e = error as { status?: unknown; statusCode?: unknown };
  return e.status === 404 || e.statusCode === '404' || e.statusCode === 404;
}
function metadataMatches(metadata: unknown, plan: GalleryUploadPlan, object: GalleryUploadObjectPlan) {
  if (metadata === undefined || metadata === null) return true;
  if (typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  const row = metadata as Record<string, unknown>;
  const expected = { batchId: plan.batchId, fileId: object.fileId, role: object.role, sha256: object.body.sha256 };
  return Object.entries(expected).every(([key, value]) => row[key] === undefined || row[key] === value);
}

/** Foreground staging only. Publication/reconciliation stays in the existing session controller. */
export function createGalleryUploadStage(options: Options): GalleryUploadStagePort {
  const client = async (guard: GalleryGuard) => { guard(); const c = await options.client(guard); guard(); return c.storage.from(BUCKET); };
  const inspect = async (plan: GalleryUploadPlan, object: GalleryUploadObjectPlan, guard: GalleryGuard): Promise<Inspection> => {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const abort = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const storage = await client(guard); guard();
      const info = await storage.info(object.remotePath); guard();
      if (info.error) return missing(info.error) ? { kind: 'absent' } : { kind: 'paused', message: PAUSED };
      if (!info.data || info.data.name !== object.remotePath || info.data.bucketId !== BUCKET ||
          info.data.size !== object.body.bytes || info.data.contentType !== object.body.mimeType ||
          !metadataMatches(info.data.metadata, plan, object)) return { kind: 'conflict', message: CONFLICT };
      // The SDK's stream builder avoids constructing an unbounded Blob before checking its size.
      timer = setTimeout(() => abort.abort(), 45_000); guard();
      const download = await storage.download(object.remotePath, {}, { cache: 'no-store', signal: abort.signal }).asStream(); guard();
      if (download.error || !download.data) return { kind: 'paused', message: PAUSED };
      reader = download.data.getReader();
      // Allocate exactly one previously bounded prepared body, never an unbounded chunk list.
      const bytes = new Uint8Array(object.body.bytes); let offset = 0;
      while (true) {
        guard(); const chunk = await reader.read(); guard();
        if (chunk.done) break;
        if (!(chunk.value instanceof Uint8Array) || chunk.value.byteLength > bytes.length - offset) {
          return { kind: 'conflict', message: CONFLICT };
        }
        bytes.set(chunk.value, offset); offset += chunk.value.byteLength;
      }
      if (offset !== bytes.length) return { kind: 'conflict', message: CONFLICT };
      guard(); const digest = await options.digest(bytes.buffer); guard();
      return digest === object.body.sha256 ? { kind: 'present' } : { kind: 'conflict', message: CONFLICT };
    } catch {
      guard(); return { kind: 'paused', message: PAUSED };
    } finally {
      if (timer) clearTimeout(timer);
      // Cancelling a read is local cleanup and remains necessary after authority retirement.
      try { await reader?.cancel(); } catch { /* Stream already failed/closed. */ }
      reader?.releaseLock(); abort.abort();
    }
  };
  const ensureObject: GalleryUploadStagePort['ensureObject'] = async (plan, object, guard): Promise<GalleryStageResult> => {
    guard(); validateGalleryUploadPlan(plan, options.namespace);
    const expected = plan.objects.find(row => row.remotePath === object.remotePath);
    if (!expected || expected.fileId !== object.fileId || expected.role !== object.role ||
        Object.keys(expected.body).some(key => expected.body[key as keyof typeof expected.body] !== object.body[key as keyof typeof object.body]) ||
        Object.keys(object.body).length !== Object.keys(expected.body).length) throw new Error('This file is not part of the saved upload.');
    const before = await inspect(plan, expected, guard); guard();
    if (before.kind !== 'absent') return before;
    try {
      const bytes = await options.files.read(plan.namespace, plan.batchId, expected.body, guard); guard();
      if (bytes.byteLength !== expected.body.bytes) return { kind: 'conflict', message: 'The saved file changed. Discard this upload and select it again.' };
      const digest = await options.digest(bytes); guard();
      if (digest !== expected.body.sha256) return { kind: 'conflict', message: 'The saved file changed. Discard this upload and select it again.' };
      const storage = await client(guard); guard();
      const result = await storage.upload(expected.remotePath, bytes, { contentType: expected.body.mimeType, upsert: false,
        metadata: { batchId: plan.batchId, fileId: expected.fileId, role: expected.role, sha256: expected.body.sha256 } }); guard();
      if (!result.error && result.data?.path === expected.remotePath && result.data.fullPath === `${BUCKET}/${expected.remotePath}`) return { kind: 'present' };
    } catch {
      guard();
      // Includes a lost reply: inspect the same name below, without allocating/retrying another PUT.
    }
    const after = await inspect(plan, expected, guard); guard();
    return after.kind === 'absent' ? { kind: 'paused', message: 'This file is not confirmed yet. Resume the saved upload to try its original file again.' } : after;
  };
  return {
    ensureObject,
    async cleanupDiscarded(record, guard) {
      guard();
      const decoded = await decodeGalleryUploadRecord(JSON.stringify(record), options.namespace,
        text => options.digest(new TextEncoder().encode(text).buffer)); guard();
      if (decoded.kind !== 'valid' || decoded.record.kind !== 'batch' || !decoded.record.progress.discarded ||
          decoded.record.progress.publication !== 'not-started') throw new Error('Only an unpublished discarded upload can be tidied.');
      let pending = false;
      for (const object of record.plan.objects) {
        guard(); const progress = record.progress.objects.find(row => row.path === object.remotePath)!;
        if (progress.status === 'planned') continue; // Its durable dispatch barrier was never crossed.
        const state = await inspect(record.plan, object, guard); guard();
        if (state.kind === 'absent') { pending ||= progress.status === 'uncertain'; continue; }
        if (state.kind !== 'present') { pending = true; continue; }
        try {
          const storage = await client(guard); guard();
          const result = await storage.remove([object.remotePath]); guard();
          if (result.error || !Array.isArray(result.data) || !result.data.some(row => row.name === object.remotePath)) pending = true;
        } catch { guard(); pending = true; }
      }
      return pending ? { kind: 'pending', message: 'The upload is discarded. Some private file cleanup is still unconfirmed; retry cleanup later.' } : { kind: 'complete' };
    },
  };
}
