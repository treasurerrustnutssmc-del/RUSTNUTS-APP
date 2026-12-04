import { canonicaliseBoundedJpeg } from './boundedJpeg.ts';

/** Existing recognition profile: bounded markers and metadata removal, not an entropy decoder. */
export const RECOGNITION_JPEG_LIMIT = 2 * 1024 * 1024;
export const RECOGNITION_JPEG_ERROR = 'Choose a JPEG photo up to 2 MB and 2048 pixels across, then try again.';

export function sanitiseRecognitionJpeg(input: Uint8Array): { bytes: Uint8Array; width: number; height: number } {
  return canonicaliseBoundedJpeg(input, {
    maxBytes: RECOGNITION_JPEG_LIMIT,
    maxSide: 2048,
    error: RECOGNITION_JPEG_ERROR,
  });
}
