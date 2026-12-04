import type { GalleryDuplicateReader } from './galleryDuplicateInspector';

/** Web keeps source-reference hints. Never fetch a remote URI or buffer selected files to hash. */
export const readGalleryDuplicateFingerprint: GalleryDuplicateReader = async (_uri, _budget, guard) => {
  guard(); return { bytesRead: 0, fingerprint: null };
};
