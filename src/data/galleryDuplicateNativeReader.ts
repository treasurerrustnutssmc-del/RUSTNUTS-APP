import { GALLERY_DUPLICATE_FILE_BYTES, type GalleryDuplicateReader } from './galleryDuplicateInspector';

export type GalleryDuplicateLocalInfo = { exists: boolean; size?: number; modificationTime?: number };
export type GalleryDuplicateLocalFile = { info: () => GalleryDuplicateLocalInfo; digest: (algorithm: 'SHA-256') => Promise<string> };
/** File.digest streams on the native side; no JS content buffers, copying or network fallback. */
export function createGalleryDuplicateNativeReader(open: (uri: string) => GalleryDuplicateLocalFile): GalleryDuplicateReader {
  const read: GalleryDuplicateReader = async (uri, byteBudget, guard) => {
    guard();
    let bytesRead = 0;
    if (!/^file:\/\/\/[^/?#]+/.test(uri) || !Number.isSafeInteger(byteBudget) || byteBudget <= 0) return { bytesRead, fingerprint: null };
    try {
      const file = open(uri); const before = file.info(); const size = before.size;
      if (!before.exists || size === undefined || !Number.isSafeInteger(size) || size <= 0 || size > Math.min(byteBudget, GALLERY_DUPLICATE_FILE_BYTES) || !Number.isFinite(before.modificationTime)) return { bytesRead, fingerprint: null };
      guard();
      // Reserve the attempted size even if hashing or the post-read stat fails.
      bytesRead = size;
      const sha256 = await file.digest('SHA-256');
      guard();
      const after = file.info();
      if (!after.exists || after.size !== size || after.modificationTime !== before.modificationTime || !/^[a-f0-9]{64}$/.test(sha256)) return { bytesRead, fingerprint: null };
      return { bytesRead, fingerprint: { sha256, size } };
    } catch {
      guard(); // Losing the captured account must reject, not become a usable fallback report.
      return { bytesRead, fingerprint: null };
    }
  };
  // Native digest cannot be cancelled. A later selection waits for that one native read to end,
  // then rechecks its own guard before opening anything; timed-out work never starts another read.
  let previous: Promise<unknown> = Promise.resolve();
  return (...args) => {
    const pending = previous.then(() => read(...args));
    previous = pending.catch(() => undefined);
    return pending;
  };
}
