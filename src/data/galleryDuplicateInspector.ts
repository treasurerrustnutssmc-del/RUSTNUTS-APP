import type { GalleryFile, GalleryGuard } from '../domain/gallerySubmission';
import { galleryDuplicateGroups, galleryDuplicateSelectionKey, type GalleryDuplicateFingerprint, type GalleryDuplicateReport } from '../domain/galleryDuplicates';
import { GALLERY_MAX } from '../domain/gallery';

export type GalleryDuplicateRead = { bytesRead: number; fingerprint: GalleryDuplicateFingerprint | null };
export type GalleryDuplicateReader = (uri: string, byteBudget: number, guard: GalleryGuard) => Promise<GalleryDuplicateRead>;
export const GALLERY_DUPLICATE_FILE_BYTES = 20 * 1024 * 1024;
export const GALLERY_DUPLICATE_BATCH_BYTES = 80 * 1024 * 1024;

/** No session changes or network I/O. Every completion belongs to the captured foreground selection. */
export async function inspectGalleryDuplicates(files: readonly GalleryFile[], guard: GalleryGuard, reader: GalleryDuplicateReader, progress?: (report: GalleryDuplicateReport) => void): Promise<GalleryDuplicateReport> {
  guard();
  const selectionKey = galleryDuplicateSelectionKey(files);
  const fingerprints = new Map<string, GalleryDuplicateFingerprint>();
  let remaining = GALLERY_DUPLICATE_BATCH_BYTES;
  if (files.length <= GALLERY_MAX) for (const file of files) {
    if (!file.media || remaining <= 0) continue;
    guard();
    const result = await reader(file.media.uri, remaining, guard);
    guard();
    if (!Number.isSafeInteger(result.bytesRead) || result.bytesRead < 0 || result.bytesRead > remaining) throw new Error('Duplicate check exceeded its local read budget.');
    remaining -= result.bytesRead;
    const fingerprint = result.fingerprint;
    if (fingerprint && fingerprint.size <= result.bytesRead && fingerprint.size <= GALLERY_DUPLICATE_FILE_BYTES && fingerprint.size > 0 && /^[a-f0-9]{64}$/.test(fingerprint.sha256)) fingerprints.set(file.id, fingerprint);
    guard();
    progress?.({ selectionKey, groups: galleryDuplicateGroups(files, fingerprints), checkedContentFiles: fingerprints.size, selectedFiles: files.length });
  }
  guard();
  return { selectionKey, groups: galleryDuplicateGroups(files, fingerprints), checkedContentFiles: fingerprints.size, selectedFiles: files.length };
}
