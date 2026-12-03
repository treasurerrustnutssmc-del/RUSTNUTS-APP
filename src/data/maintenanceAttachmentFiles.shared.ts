import { canonicaliseMaintenanceAttachment } from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import { MAINTENANCE_ATTACHMENT_INVALID, cleanMaintenanceAttachmentName, maintenanceAttachmentIdValid,
  maintenanceAttachmentNameValid, maintenanceAttachmentSizeValid, type MaintenanceAttachment, type MaintenanceAttachmentContentType } from '../domain/maintenanceAttachments';
import { isRealIsoDate } from '../domain/dates';
import type { PreparedMaintenanceAttachment } from './maintenanceAttachmentFilePort';

export const RECEIPT_SOURCE_MAX_BYTES = 100 * 1024 * 1024;
export const RECEIPT_SOURCE_MAX_PIXELS = 64_000_000;
export const RECEIPT_JPEG_HEADER_BYTES = 1024 * 1024;
export const receiptInvalid = (): never => { throw new Error(MAINTENANCE_ATTACHMENT_INVALID); };

/** Source preflight only: require one bounded 8-bit JPEG frame before its first scan.
 * It reads at most 1 MiB and never decodes pixels or trusts picker width/height claims. */
export function receiptPhotoDimensions(header: Uint8Array): { width: number; height: number } {
  if (header.length > RECEIPT_JPEG_HEADER_BYTES || header[0] !== 255 || header[1] !== 216) return receiptInvalid();
  let at = 2, width = 0, height = 0;
  while (at + 4 <= header.length) {
    if (header[at++] !== 255) return receiptInvalid();
    while (header[at] === 255) at++;
    const marker = header[at++], length = (header[at] << 8) | header[at + 1], end = at + length;
    if (length < 2 || end > header.length) return receiptInvalid();
    if (marker === 192 || marker === 194) {
      if (width || length < 8 || header[at + 2] !== 8) return receiptInvalid();
      height = (header[at + 3] << 8) | header[at + 4]; width = (header[at + 5] << 8) | header[at + 6];
      if (!width || !height || width * height > RECEIPT_SOURCE_MAX_PIXELS) return receiptInvalid();
    } else if (marker === 218) {
      if (!width || !height) return receiptInvalid();
      return { width, height };
    } else if (![196, 219, 221, 254].includes(marker) && !(marker >= 224 && marker <= 239)) return receiptInvalid();
    at = end;
  }
  return receiptInvalid();
}
export function prepareReceipt(name: string, contentType: MaintenanceAttachmentContentType, bytes: Uint8Array): PreparedMaintenanceAttachment {
  const canonical = canonicaliseMaintenanceAttachment(bytes, contentType);
  return { name: cleanMaintenanceAttachmentName(name, contentType), contentType, bytes: canonical.bytes };
}
export function openedReceipt(attachment: MaintenanceAttachment, bytes: Uint8Array): { attachment: Readonly<MaintenanceAttachment>; bytes: Uint8Array } {
  if (!attachment || ![attachment.id, attachment.bookId, attachment.entryId].every(maintenanceAttachmentIdValid)
    || !maintenanceAttachmentNameValid(attachment.name) || !maintenanceAttachmentSizeValid(attachment.byteSize)
    || bytes.byteLength !== attachment.byteSize || typeof attachment.createdAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(attachment.createdAt)
    || !isRealIsoDate(attachment.createdAt.slice(0, 10))) return receiptInvalid();
  const canonical = canonicaliseMaintenanceAttachment(bytes, attachment.contentType);
  if (canonical.bytes.length !== bytes.length || canonical.bytes.some((byte, index) => byte !== bytes[index])) return receiptInvalid();
  return { attachment: Object.freeze({ ...attachment }), bytes: canonical.bytes };
}
