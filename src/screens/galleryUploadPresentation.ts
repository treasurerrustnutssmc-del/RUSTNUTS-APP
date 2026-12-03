import type { GallerySubmissionState } from '../domain/gallerySubmission';

export interface GalleryUploadPresentation {
  title: string; message: string; saved: boolean; discard: boolean;
  action: 'resume' | 'check' | 'cleanup' | 'verify-account' | 'retry-read' | null;
  label?: string;
}
/** Member-facing states cannot imply that preparation, publication and cleanup are the same result. */
export function galleryUploadPresentation(state: GallerySubmissionState): GalleryUploadPresentation | null {
  const { status, record } = state.durable;
  if (status === 'session-only') return null;
  const base = { saved: !!record, discard: false, action: null } as GalleryUploadPresentation;
  if (state.phase === 'preparing') return { ...base, saved: false, title: 'Preparing on your phone', message: 'Keep the app open while these files are saved. They are not ready to recover yet.' };
  if (status === 'unhydrated' || status === 'loading') return { ...base, title: 'Reading your saved upload', message: 'Your last batch is being checked on this phone. Nothing is sent automatically.' };
  if (status === 'unreadable' || status === 'quarantined') return { ...base, title: 'Saved upload needs attention',
    message: 'This phone could not safely open the saved batch. It has been kept. Retry reading it before starting another upload.', action: 'retry-read', label: 'Read saved upload again' };
  if (status === 'deletion-pending') return { ...base, title: 'Account deletion was not confirmed',
    message: 'Your saved files are kept and paused. If this is still your account, check it before recovering this upload.', action: 'verify-account', label: 'Check account to recover upload' };
  if (status === 'erased') return { ...base, title: 'Account deletion confirmed', message: 'This account’s saved upload cannot be resumed. Any remaining phone cleanup is separate.' };
  if (status === 'discarded') return { ...base, title: 'Upload discarded', message: 'Nothing will be added from this batch. Any remaining private file cleanup can be retried.',
    action: record && (!record.progress.localCleaned || !record.progress.remoteCleaned) ? 'cleanup' : null, label: 'Retry file cleanup' };
  if (status === 'confirmed') return { ...base, title: 'Added to the gallery', message: 'This upload is confirmed. Removing the saved phone copies will not post it again.',
    action: record && !record.progress.localCleaned ? 'cleanup' : null, label: 'Finish phone cleanup' };
  if (status === 'pending') {
    const busy = state.phase === 'staging' || state.phase === 'publishing';
    if (record?.progress.publication !== 'not-started') return { ...base, title: 'Check this saved upload',
      message: 'Saved on this phone. Checking uses the original request and may complete your Add if it did not finish. Do not add these files as a new batch.',
      action: busy ? null : 'check', label: 'Check or retry this upload' };
    return { ...base, title: 'Saved on this phone', message: 'Reopen the app to continue this exact batch. Uploads run while the app is open.',
      action: busy ? null : 'resume', label: 'Resume upload', discard: !busy };
  }
  return null;
}
