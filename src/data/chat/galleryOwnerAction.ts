import type { GalleryGuard } from '../../domain/gallerySubmission';

/** Check identity, then start the operation in the same continuation as its captured generation. */
export async function galleryOwnerAction<T, Owner>(guard: GalleryGuard, checkOwner: (guard: GalleryGuard) => Promise<Owner>, action: (owner: Owner) => Promise<T>): Promise<T> {
  const owner = await checkOwner(guard);
  guard();
  return action(owner);
}
