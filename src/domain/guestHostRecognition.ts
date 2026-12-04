export type { GuestRecognition, RecognitionPhoto, RecognitionReview, RecognitionLink } from '../../supabase/functions/_shared/guestRecognition';
export function recognitionInputProblem(portrait: string | null, bike: string | null, description: string, consent: boolean): string | null {
  if (!portrait || !bike || portrait === bike) return 'Choose a portrait and a separate bike photo.';
  if (![...description.trim()].length || [...description.trim()].length > 120) return 'Describe your bike in 1 to 120 characters.';
  return consent === true ? null : 'Choose whether to share these photos with booked guests.';
}
export function recognitionVisible(parentOpen: boolean, consented: boolean, approved: boolean, withdrawn: boolean): boolean {
  return parentOpen && consented && approved && !withdrawn;
}
export function recognitionApprovalProblem(canApprove: boolean, parentCurrent: boolean, photosCurrent: boolean): string | null {
  if (!canApprove) return 'Only the charity organisers can approve guest photos.';
  return parentCurrent && photosCurrent ? null : 'These guest photos are unavailable. Refresh and try again.';
}
