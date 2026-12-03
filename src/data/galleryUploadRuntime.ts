import { newClientRef } from '../domain/shopCart';
import { GALLERY_ACCOUNT_CHANGED, type GalleryGuard } from '../domain/gallerySubmission';
import type { GalleryDeletionRecord, GalleryUploadNamespace } from '../domain/galleryUploadJournal';
import type { AccountDeletionLocalState, PreparedAccountDeletion } from './accountDeletion';
import { createNativeGalleryUploadAdapters } from './galleryUploadNative';

type Adapters = ReturnType<typeof createNativeGalleryUploadAdapters>;
const key = (scope: GalleryUploadNamespace) => JSON.stringify([scope.project, scope.mode, scope.ownerId]);

/** One installation coordinator, shared by gallery screens and the existing account deletion flow.
 * It performs no work until an explicit method is called. Authority epochs are never persisted. */
export function createGalleryUploadRuntime(adapters: Adapters) {
  const epochs = new Map<string, number>();
  const listeners = new Set<() => void>(); let revision = 0;
  const retire = (namespace: GalleryUploadNamespace) => {
    const id = key(namespace); epochs.set(id, (epochs.get(id) ?? 0) + 1);
    adapters?.journal.retire(namespace); revision++;
    for (const notify of listeners) { try { notify(); } catch { /* Observers cannot undo retirement. */ } }
  };
  return {
    adapters, retire,
    revision: () => revision,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    capture(namespace: GalleryUploadNamespace, identity: GalleryGuard): GalleryGuard {
      const id = key(namespace), epoch = epochs.get(id) ?? 0;
      const guard = () => { identity(); if ((epochs.get(id) ?? 0) !== epoch) throw Error(GALLERY_ACCOUNT_CHANGED); };
      guard(); return guard;
    },
    deletion(namespace: GalleryUploadNamespace): AccountDeletionLocalState | undefined {
      if (!adapters) return undefined;
      const journal = adapters.journal;
      return { async prepare(guard): Promise<PreparedAccountDeletion> {
        guard(); retire(namespace);
        const state = await journal.hydrate(namespace, guard); guard();
        if (state.kind === 'unreadable' || state.kind === 'quarantined') throw Error('Read the saved upload on this phone before deleting the account.');
        if (state.kind === 'erased') throw Error('This account deletion is already confirmed. Finish the remaining phone cleanup.');
        const recovered = state.kind === 'deletion-pending';
        let record: GalleryDeletionRecord = state.kind === 'deletion-pending' ? state.deletion : await journal.prepareDeletion(namespace, newClientRef(), guard);
        guard();
        return {
          async failed(outcome) {
            // A second refused request cannot disprove an earlier ambiguous account deletion.
            record = await journal.settleDeletion(record,
              outcome === 'refused' && !recovered && record.outcome === 'prepared' ? 'refused' : 'uncertain', guard);
            retire(namespace);
          },
          async confirmed() {
            // This method is only given to deleteBoundAccount, which invokes it after server success.
            // Rebind only local cleanup to the captured owner; never use a replacement session.
            retire(namespace);
            try {
              const current = await journal.hydrate(namespace, () => {});
              if (current.kind === 'erased') record = current.deletion;
              else if (current.kind === 'deletion-pending') {
                record = await journal.settleDeletion(current.deletion, 'confirmed', () => {});
              } else if (current.kind !== 'unreadable' && current.kind !== 'quarantined') {
                // A late successful server reply supersedes a locally released intent for the
                // same deleted owner. Start a new local barrier; do not repeat the account RPC.
                record = await journal.prepareDeletion(namespace, newClientRef(), () => {});
                record = await journal.settleDeletion(record, 'confirmed', () => {});
              } else return false;
              return (await journal.eraseConfirmed(record)).kind === 'complete';
            } catch { return false; }
          },
        };
      } };
    },
  };
}

let shared: ReturnType<typeof createGalleryUploadRuntime> | undefined;
export function galleryUploadRuntime() {
  return shared ??= createGalleryUploadRuntime(createNativeGalleryUploadAdapters());
}
