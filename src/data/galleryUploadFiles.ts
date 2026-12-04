import type { PickedMedia } from '../domain/chat';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { GALLERY_UPLOAD_LIMITS as limits, galleryUploadLocalName,
  type GalleryBodyMime, type GalleryCleanupResult, type GalleryPreparedBody, type GalleryPreparedFile,
  type GalleryUploadFilesPort, type GalleryUploadNamespace } from '../domain/galleryUploadJournal';

/** Paths are relative to one app-private installation root. Implementations must reject traversal
 * and non-file entries, bound reads/copies, and implement exclusive creation/promotion. */
export interface GalleryUploadDisk {
  readonly key: string;
  uuid(): string;
  digestText(text: string): Promise<string>;
  digestBytes(bytes: ArrayBuffer): Promise<string>;
  mkdir(path: string): Promise<void>;
  list(path: string): Promise<{ name: string; directory: boolean }[]>;
  size(path: string): Promise<number | null>;
  readText(path: string, maxBytes: number): Promise<string>;
  writeNew(path: string, text: string): Promise<void>;
  moveNew(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  hash(path: string): Promise<string>;
  read(path: string, maxBytes: number): Promise<ArrayBuffer>;
  sourceSize(uri: string): Promise<number>;
  copySource(uri: string, destination: string, maxBytes: number, guard: GalleryGuard): Promise<void>;
  uri(path: string): string;
  capacity(): Promise<{ usedBytes: number; freeBytes: number }>;
}
export interface GalleryPreparedImage {
  uri: string; width: number; height: number; dispose(): Promise<void>;
}
/** The image implementation must downsample during decode, retain only one result at a time,
 * and check the supplied guard at each awaited SDK boundary. Returned URI is never persisted. */
export interface GalleryUploadPreparation {
  photo(uri: string, reserve: () => Promise<void>, guard: GalleryGuard): Promise<GalleryPreparedImage>;
  video(uri: string, reserve: () => Promise<void>, guard: GalleryGuard): Promise<{
    width: number; height: number; durationMs: number; poster: GalleryPreparedImage | null;
  }>;
}
export interface GalleryLocalScope {
  key: string;
  check: GalleryGuard;
  io<T>(operation: () => Promise<T>): Promise<T>;
}
export interface GalleryUploadCoordinator {
  run<T>(namespace: GalleryUploadNamespace, guard: GalleryGuard, action: (scope: GalleryLocalScope) => Promise<T>, restricted?: boolean): Promise<T>;
  assertOpen(scope: GalleryLocalScope, namespace: GalleryUploadNamespace): Promise<void>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function galleryLocalId(value: string): string {
  if (!UUID.test(value)) throw Error('Invalid local upload identity.'); return value;
}
export function galleryBodyPath(key: string, batchId: string, body: GalleryPreparedBody): string {
  const match = /^([0-9a-f-]{36})-(main|poster)\.(jpg|mp4|mov)$/.exec(body.basename);
  if (!match || galleryUploadLocalName(match[1], match[2] as 'main' | 'poster', body.mimeType) !== body.basename ||
    !Number.isSafeInteger(body.bytes) || body.bytes < 1 || body.bytes > limits.preparedFileBytes || !/^[0-9a-f]{64}$/.test(body.sha256) ||
    ![body.width, body.height].every(n => Number.isSafeInteger(n) && n > 0 && n <= limits.dimension) ||
    (body.mimeType === 'image/jpeg' ? body.durationMs !== null : !Number.isSafeInteger(body.durationMs) || body.durationMs! < 1 || body.durationMs! > limits.videoMs)) {
    throw Error('Invalid owned upload body.');
  }
  return `${key}/bodies/${galleryLocalId(batchId)}/${body.basename}`;
}
export async function galleryDiskAdmission(disk: GalleryUploadDisk, scope: GalleryLocalScope, nextBytes: number): Promise<void> {
  const { usedBytes, freeBytes } = await scope.io(() => disk.capacity());
  if (![usedBytes, freeBytes, nextBytes].every(n => Number.isSafeInteger(n) && n >= 0) ||
    usedBytes + nextBytes > limits.deviceBytes || freeBytes < nextBytes + limits.diskReserveBytes) {
    throw Error('There is not enough phone storage for this upload. Free some space and try again.');
  }
}
export async function verifyGalleryBody(disk: GalleryUploadDisk, scope: GalleryLocalScope, batchId: string, body: GalleryPreparedBody): Promise<string> {
  const path = galleryBodyPath(scope.key, batchId, body);
  const size = await scope.io(() => disk.size(path));
  if (size !== body.bytes) throw Error('A saved upload file is missing or changed. Discard this batch and select it again.');
  const hash = await scope.io(() => disk.hash(path));
  if (hash !== body.sha256 || await scope.io(() => disk.size(path)) !== body.bytes) throw Error('A saved upload file no longer matches. Discard this batch and select it again.');
  return hash;
}
export async function disposeGalleryBodies(disk: GalleryUploadDisk, scope: GalleryLocalScope, batchId: string, bodies: readonly GalleryPreparedBody[]): Promise<GalleryCleanupResult> {
  // Validate every path before the first removal, including when a caller supplies a bad later body.
  const paths = bodies.map(body => galleryBodyPath(scope.key, batchId, body));
  try { for (const path of paths) await scope.io(() => disk.remove(path)); return { kind: 'complete' }; }
  catch { scope.check(); return { kind: 'pending', message: 'The result is saved, but phone file cleanup needs another try.' }; }
}
export function createGalleryUploadFiles(disk: GalleryUploadDisk, preparation: GalleryUploadPreparation, coordinator: GalleryUploadCoordinator): GalleryUploadFilesPort {
  const measure = async (source: PickedMedia, guard: GalleryGuard) => {
    guard(); if (!/^(file|content):\/\//.test(source.uri)) throw Error('Choose a readable local photo or video.');
    const bytes = await disk.sourceSize(source.uri); guard();
    const limit = source.kind === 'photo' ? limits.rawPhotoBytes : limits.preparedFileBytes;
    if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > limit) throw Error(source.kind === 'photo' ? 'Photos must be at most 100 MiB before preparation.' : 'Videos must be at most 50 MiB.');
    if (source.kind !== 'photo' && (source.kind !== 'video' || !Number.isFinite(source.durationMs) || source.durationMs! <= 0 || source.durationMs! > limits.videoMs)) throw Error('Videos must be at most 60 seconds.');
    return { bytes };
  };
  const bodyAction = <T,>(namespace: GalleryUploadNamespace, batchId: string, body: GalleryPreparedBody, guard: GalleryGuard, action: (s: GalleryLocalScope) => Promise<T>) =>
    coordinator.run(namespace, guard, async scope => { galleryBodyPath(scope.key, batchId, body); await coordinator.assertOpen(scope, namespace); return action(scope); });
  return {
    measure,
    prepare(namespace, batchId, file, guard) {
      return coordinator.run(namespace, guard, async scope => {
        galleryLocalId(batchId); galleryLocalId(file.id);
        if (!file.label || file.label.length > limits.labelLength || /[\u0000-\u001f]/.test(file.label)) throw Error('Invalid upload label.');
        await coordinator.assertOpen(scope, namespace);
        const { bytes: sourceBytes } = await measure(file.media, scope.check);
        const folder = `${scope.key}/bodies/${batchId}`;
        await scope.io(() => disk.mkdir(folder));
        const entries = await scope.io(() => disk.list(folder));
        if (entries.some(entry => entry.name.startsWith(`${file.id}-`))) throw Error('This prepared file already exists. Select a new file identity.');
        const finals = entries.filter(entry => /-(main|poster)\.(jpg|mp4|mov)$/.test(entry.name));
        if (finals.filter(entry => entry.name.includes('-main.')).length >= limits.files) throw Error('Choose at most ten files.');
        let batchBytes = 0;
        for (const entry of finals) {
          if (entry.directory || !/^[0-9a-f-]{36}-(main|poster)\.(jpg|mp4|mov)$/.test(entry.name)) throw Error('Unexpected saved file.');
          const bytes = await scope.io(() => disk.size(`${folder}/${entry.name}`));
          if (bytes === null || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > limits.preparedFileBytes) throw Error('A saved upload file is invalid.');
          batchBytes += bytes;
        }
        const created: string[] = [];
        const temp = async () => {
          const name = `${folder}/tmp-${galleryLocalId(disk.uuid())}.part`;
          if (await scope.io(() => disk.size(name)) !== null) throw Error('Temporary file already exists.');
          created.push(name); return name;
        };
        const retain = async (uri: string, role: 'main' | 'poster', mimeType: GalleryBodyMime, width: number, height: number, durationMs: number | null) => {
          const bytes = await scope.io(() => disk.sourceSize(uri));
          if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > limits.preparedFileBytes) throw Error('Prepared media must be at most 50 MiB.');
          if (batchBytes + bytes > limits.preparedBatchBytes) throw Error('This prepared batch exceeds 512 MiB. Choose fewer files.');
          await galleryDiskAdmission(disk, scope, bytes);
          const temporary = await temp(); await scope.io(() => disk.copySource(uri, temporary, bytes, scope.check));
          if (await scope.io(() => disk.size(temporary)) !== bytes) throw Error('Prepared file changed during copying.');
          const body = { basename: galleryUploadLocalName(file.id, role, mimeType), bytes, mimeType,
            sha256: await scope.io(() => disk.hash(temporary)), width, height, durationMs };
          const final = galleryBodyPath(scope.key, batchId, body);
          await scope.io(() => disk.moveNew(temporary, final)); created.push(final);
          await verifyGalleryBody(disk, scope, batchId, body); batchBytes += bytes; return body;
        };
        let generated: GalleryPreparedImage | null = null;
        try {
          await galleryDiskAdmission(disk, scope, sourceBytes);
          const raw = await temp(); await scope.io(() => disk.copySource(file.media.uri, raw, sourceBytes, scope.check));
          if (await scope.io(() => disk.size(raw)) !== sourceBytes) throw Error('Selected file changed during copying.');
          const reserve = () => galleryDiskAdmission(disk, scope, limits.preparedFileBytes);
          await reserve();
          let main: GalleryPreparedBody, poster: GalleryPreparedBody | null = null;
          if (file.media.kind === 'photo') {
            scope.check(); generated = await preparation.photo(disk.uri(raw), reserve, scope.check); scope.check();
            main = await retain(generated.uri, 'main', 'image/jpeg', generated.width, generated.height, null);
          } else {
            scope.check(); const video = await preparation.video(disk.uri(raw), reserve, scope.check); generated = video.poster; scope.check();
            main = await retain(disk.uri(raw), 'main', file.media.mimeType === 'video/quicktime' ? 'video/quicktime' : 'video/mp4', video.width, video.height, video.durationMs);
            if (generated) poster = await retain(generated.uri, 'poster', 'image/jpeg', generated.width, generated.height, null);
          }
          for (const name of created.filter(name => name.endsWith('.part'))) await scope.io(() => disk.remove(name));
          return { id: file.id, label: file.label, kind: file.media.kind, main, poster } as GalleryPreparedFile;
        } catch (error) {
          // Only this operation's unpublished files, never anything deserialized or pre-existing.
          for (const name of created) { try { await scope.io(() => disk.remove(name)); } catch { /* A stale operation leaves bounded orphan copies for owner cleanup. */ } }
          throw error;
        } finally { if (generated) await generated.dispose().catch(() => {}); }
      });
    },
    verify: (namespace, batchId, body, guard) => bodyAction(namespace, batchId, body, guard, async scope => { await verifyGalleryBody(disk, scope, batchId, body); }),
    hash: (namespace, batchId, body, guard) => bodyAction(namespace, batchId, body, guard, scope => verifyGalleryBody(disk, scope, batchId, body)),
    read: (namespace, batchId, body, guard) => bodyAction(namespace, batchId, body, guard, async scope => {
      await verifyGalleryBody(disk, scope, batchId, body);
      const bytes = await scope.io(() => disk.read(galleryBodyPath(scope.key, batchId, body), limits.preparedFileBytes));
      if (bytes.byteLength !== body.bytes || await scope.io(() => disk.digestBytes(bytes)) !== body.sha256) throw Error('Saved upload bytes changed while reading.');
      return bytes;
    }),
    dispose: (namespace, batchId, bodies, guard) => coordinator.run(namespace, guard, async scope => {
      await coordinator.assertOpen(scope, namespace); return disposeGalleryBodies(disk, scope, batchId, bodies);
    }),
  };
}
