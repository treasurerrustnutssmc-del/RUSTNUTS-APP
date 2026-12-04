import { canonicaliseBoundedJpeg } from '../../../supabase/functions/_shared/boundedJpeg';
import { sameAlbumOriginal, ALBUM_EXPORT_LIMITS, type AlbumExportFiles, type AlbumAcquisitionTicket, type AlbumByteReader } from '../albumExportPorts';
import { archiveInputGuard, mimeClaim } from '../albumExportFiles.shared';
import { requireAlbum } from './albumExportSource';
export const ARCHIVE_JPEG_BYTES = 2 * 1024 * 1024;
export const ARCHIVE_JPEG_SIDE = 2048;
export class UnsupportedArchivePhoto extends Error {
  constructor() {
    super('This photograph cannot be illustrated.');
  }
}
export function archiveJpegClaim(mime: string | null) {
  try {
    const claim = mimeClaim(mime);
    return claim === null || claim === 'image/jpeg';
  } catch {
    return false;
  }
}

/** The original length includes every metadata byte; the canonical output is a new, smaller buffer. */
export async function readVerifiedArchiveJpeg(ticket: AlbumAcquisitionTicket, open: AlbumExportFiles['openBytes'], guard: () => void, recheck: () => Promise<void>, signal: AbortSignal) {
  const current = () => {
    guard();
    signal.throwIfAborted();
  };
  const original = ticket.original;
  current();
  await recheck();
  current();
  requireAlbum(Number.isSafeInteger(original.bytes) && original.bytes > 0);
  if (original.bytes > ARCHIVE_JPEG_BYTES || !archiveJpegClaim(original.contentType)) throw new UnsupportedArchivePhoto();
  let reader: AlbumByteReader | undefined, abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => {
      reader?.abort();
      reject(new Error('The photograph read was cancelled.'));
    };
  });
  signal.addEventListener('abort', abort, {
    once: true
  });
  let accepted = false, unsupported = false, admissionError: unknown;
  try {
    const bound = archiveInputGuard(ticket, current, signal, async () => {
      try { await recheck(); }
      catch (error) {
        admissionError = error;
        throw error;
      }
    });
    const opening = open(ticket, bound, signal).then(async result => {
      try {
        current();
      } catch (error) {
        result.abort();
        await result.close();
        throw error;
      }
      reader = result;
      return result;
    });
    const stream = await Promise.race([opening, cancelled]);
    current();
    requireAlbum(sameAlbumOriginal(stream.original, original) && stream.expectedBytes === original.bytes && archiveJpegClaim(stream.contentType));
    const input = new Uint8Array(original.bytes);
    let offset = 0;
    for (;;) {
      current();
      const piece = await Promise.race([stream.read(), cancelled]);
      current();
      if (piece === null) break;
      requireAlbum(piece instanceof Uint8Array && piece.length > 0 && piece.length <= ALBUM_EXPORT_LIMITS.pieceBytes && piece.length <= input.length - offset);
      input.set(piece, offset);
      offset += piece.length;
    }
    requireAlbum(offset === original.bytes);
    try {
      const result = canonicaliseBoundedJpeg(input, {
        maxBytes: ARCHIVE_JPEG_BYTES,
        maxSide: ARCHIVE_JPEG_SIDE,
        error: 'Unsupported picture'
      });
      accepted = true;
      return result;
    } catch {
      unsupported = true;
      throw new UnsupportedArchivePhoto();
    }
  } finally {
    signal.removeEventListener('abort', abort);
    if (reader) {
      if (!accepted) reader.abort();
      await reader.close();
    }
    current();
    if (admissionError) throw admissionError;
    if (accepted || unsupported) {
      await recheck();
      current();
    }
  }
}
