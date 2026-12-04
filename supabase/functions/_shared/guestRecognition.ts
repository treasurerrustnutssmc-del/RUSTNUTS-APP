export const RECOGNITION_BUCKET = 'guest-meetup-media';
export const RECOGNITION_URL_SECONDS = 60;
export const RECOGNITION_UNAVAILABLE = 'These guest photos are unavailable. Refresh and try again.';
export interface RecognitionPhoto { id: string; width: number; height: number }
export interface GuestRecognition { id: string; description: string; portrait: RecognitionPhoto; bike: RecognitionPhoto }
export interface RecognitionReview extends GuestRecognition { publicationId: string; status: 'pending' | 'approved' | 'unavailable' }
export interface RecognitionLink { url: string; expiresAt: string }
export const recognitionPhotoFields = (p: RecognitionPhoto): RecognitionPhoto => ({ id: p.id, width: p.width, height: p.height });
export const recognitionFields = (r: GuestRecognition): GuestRecognition => ({ id: r.id, description: r.description,
  portrait: recognitionPhotoFields(r.portrait), bike: recognitionPhotoFields(r.bike) });
