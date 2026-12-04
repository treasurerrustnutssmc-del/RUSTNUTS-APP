import type { GalleryGuard } from '../domain/gallerySubmission';

/** The final consumer shares the captured generation, including the await after session.submit. */
export async function galleryUiAction<T>(guard: GalleryGuard, operation: () => Promise<T>, accept: (result: T) => void, reject?: (error: unknown) => void): Promise<void> {
  try {
    guard();
    const result = await operation();
    guard();
    accept(result);
  } catch (error) {
    guard();
    if (reject) reject(error); else throw error;
  }
}
