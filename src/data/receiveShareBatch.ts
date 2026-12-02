import type { GalleryGuard } from '../domain/gallerySubmission';
import { sharedDraft, type SharedItem } from '../domain/shareIn';
import type { createShareInbox, IncomingBatch } from '../domain/shareInbox';
import { newClientRef } from '../domain/shopCart';

export type ShareReception = { inbox: ReturnType<typeof createShareInbox>; owner: string; ownerId: string; guard: GalleryGuard;
  prepare: (items: SharedItem[], ownerId: string, guard: GalleryGuard) => Promise<IncomingBatch>; opened: (id: string) => void };
export async function receiveShareBatch(items: SharedItem[], io: ShareReception): Promise<void> {
  io.guard();
  const draft = sharedDraft(items);
  const reservation: IncomingBatch = { id: newClientRef(), ownerId: io.ownerId, text: draft.text, files: [], notes: draft.notes, preparing: true };
  const offered = io.inbox.offer(io.owner, reservation);
  if (offered !== 'opened' && offered !== 'waiting') return;
  if (offered === 'opened') io.opened(reservation.id);
  try {
    const batch = await io.prepare(items, io.ownerId, io.guard); io.guard();
    io.inbox.prepared(io.owner, reservation.id, batch);
  } catch (error) {
    // A failed or invalidated preparation cannot leave a permanent loading reservation.
    io.inbox.prepared(io.owner, reservation.id, { ...reservation, text: '', files: [], notes: ['These shared files couldn’t be opened. Share them again.'] });
    throw error;
  }
}
