import { mediaProblem, type PickedMedia } from '../domain/chat';
import type { GalleryFile, GalleryGuard } from '../domain/gallerySubmission';
import { newClientRef } from '../domain/shopCart';
import { sharedDraft, type SharedItem, type SharedMedia } from '../domain/shareIn';
import type { IncomingBatch } from '../domain/shareInbox';

type SharePreparation = { copy: (media: SharedMedia, id: string) => Promise<SharedMedia>; measure: (media: SharedMedia) => Promise<PickedMedia> };
const UNREADABLE = 'This file couldn’t be opened. Remove it and share it again.';

/** Own every available file before slow video measurement; never perform a storage upload here. */
export async function prepareShareBatch(items: SharedItem[], ownerId: string, guard: GalleryGuard, io: SharePreparation): Promise<IncomingBatch> {
  const draft = sharedDraft(items);
  const copied: { row: GalleryFile; media: SharedMedia | null }[] = [];
  for (const [index, media] of draft.media.entries()) {
    guard();
    const row: GalleryFile = { id: newClientRef(), label: `${media.kind === 'photo' ? 'Photo' : 'Video'} ${index + 1}`, media: null };
    try {
      const early = media.fileSize !== null ? mediaProblem({ ...media, width: 0, height: 0, durationMs: null }) : null;
      if (early) { copied.push({ row: { ...row, error: early }, media: null }); continue; }
      const owned = await io.copy(media, row.id); guard(); copied.push({ row, media: owned });
    } catch { guard(); copied.push({ row: { ...row, error: UNREADABLE }, media: null }); }
  }
  for (const item of copied) {
    if (!item.media) continue;
    guard();
    try {
      const measured = await io.measure(item.media); guard();
      const problem = measured.kind === 'video' && measured.durationMs === null ? 'This video’s length couldn’t be read. Remove it and share it again.' : mediaProblem(measured);
      item.row = problem ? { ...item.row, error: problem } : { ...item.row, media: measured };
    } catch { guard(); item.row = { ...item.row, error: UNREADABLE }; }
  }
  guard();
  return { id: newClientRef(), ownerId, text: draft.text, files: copied.map(item => item.row), notes: draft.notes };
}
