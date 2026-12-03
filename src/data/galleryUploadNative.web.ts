import type { createGalleryUploadLocalAdapters } from './galleryUploadJournal';

/** Web never claims that selected media survives closing this session. */
export function createNativeGalleryUploadAdapters(): ReturnType<typeof createGalleryUploadLocalAdapters> | null { return null; }
