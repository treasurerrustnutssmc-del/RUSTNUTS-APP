import type { createGalleryUploadLocalAdapters } from './galleryUploadJournal';

/** Non-native fallback: web/demo continue using the existing session-only submission path. */
export function createNativeGalleryUploadAdapters(): ReturnType<typeof createGalleryUploadLocalAdapters> | null { return null; }
