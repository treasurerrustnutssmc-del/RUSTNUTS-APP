import {
  MAINTENANCE_ARCHIVED, MAINTENANCE_CHANGED, MAINTENANCE_CONFLICT, MAINTENANCE_WRITE,
  MaintenanceError, type MaintenanceBook, type MaintenanceEntry,
} from './bikeMaintenance';
import type { Bike, Member } from './types';

export const MAINTENANCE_ATTACHMENT_MAX_COUNT = 3;
export const MAINTENANCE_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const MAINTENANCE_ATTACHMENT_MAX_NAME = 120;
export const MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE = 4096;
export const MAINTENANCE_ATTACHMENT_PHOTO_QUALITY = 0.85;
export const MAINTENANCE_ATTACHMENT_MAX_REVISION = 2_147_483_647;
export const MAINTENANCE_ATTACHMENT_INVALID = 'Choose a JPEG photo or PDF receipt up to 10 MiB.';
export const MAINTENANCE_ATTACHMENT_UNAVAILABLE = 'This receipt is unavailable. Refresh the service entry.';
export type MaintenanceAttachmentContentType = 'image/jpeg' | 'application/pdf';
export type MaintenanceAttachment = {
  id: string; bookId: string; entryId: string; name: string;
  contentType: MaintenanceAttachmentContentType; byteSize: number; createdAt: string;
};
export type MaintenanceAttachmentRevisions = { bookRevision: number; entryRevision: number };
export type MaintenanceAttachmentIntent = {
  requestId: string; bookId: string; entryId: string; bookRevision: number; entryRevision: number;
  name: string; contentType: MaintenanceAttachmentContentType; byteSize: number; sha256: string;
};
export type MaintenanceAttachmentList = {
  bookId: string; entryId: string; bookRevision: number; entryRevision: number;
  pendingCount: number; items: MaintenanceAttachment[];
};
export type MaintenanceAttachmentRequestState =
  | { state: 'absent'; requestId: string }
  | { state: 'removed'; requestId: string }
  | { state: 'pending'; requestId: string; intent: MaintenanceAttachmentIntent }
  | { state: 'saved'; requestId: string; attachment: MaintenanceAttachment; bookRevision: number; entryRevision: number };
export type MaintenanceAttachmentUploadResult = Exclude<MaintenanceAttachmentRequestState, { state: 'absent' }>;
/** Internal reservation data. Removed records retain only a request key and opaque intent hash. */
export type MaintenanceAttachmentRequestRecord =
  | { state: 'absent'; requestId: string }
  | { state: 'removed'; requestId: string; intentFingerprint: string }
  | { state: 'pending' | 'saved'; intent: MaintenanceAttachmentIntent };
export type MaintenanceAttachmentRemoval = {
  state: 'removed'; attachmentId: string; changed: boolean;
  bookRevision: number | null; entryRevision: number | null;
};
export interface MaintenanceAttachmentAttempt {
  readonly intent: Readonly<MaintenanceAttachmentIntent>;
  readonly disposed: boolean;
  readBytes(): Uint8Array;
  dispose(): void;
}
/** Adapter-owned local file/object URL. dispose must be idempotent and clear its private artifact. */
export interface DisposableMaintenanceAttachment {
  readonly attachment: Readonly<MaintenanceAttachment>;
  readonly uri: string;
  dispose(): Promise<void>;
}
export interface MaintenanceAttachmentsApi {
  list(bookId: string, entryId: string): Promise<MaintenanceAttachmentList>;
  upload(attempt: MaintenanceAttachmentAttempt): Promise<MaintenanceAttachmentUploadResult>;
  check(bookId: string, entryId: string, requestId: string): Promise<MaintenanceAttachmentRequestState>;
  read(bookId: string, entryId: string, attachmentId: string): Promise<DisposableMaintenanceAttachment>;
  remove(bookId: string, entryId: string, attachmentId: string, expected: MaintenanceAttachmentRevisions): Promise<MaintenanceAttachmentRemoval>;
}
export type MaintenanceAttachmentAuthority = {
  member: Pick<Member, 'id' | 'approval'> | null;
  book: Pick<MaintenanceBook, 'id' | 'ownerId' | 'bikeId' | 'archivedAt' | 'revision'> | null;
  entry: Pick<MaintenanceEntry, 'id' | 'bookId' | 'revision'> | null;
  bike: Pick<Bike, 'id' | 'memberId'> | null;
  /** Confirmed account erasure, independent of whether a stale member object remains. */
  erased: boolean;
};

export const maintenanceAttachmentIdValid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export const maintenanceAttachmentRevisionValid = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) > 0 && Number(value) <= MAINTENANCE_ATTACHMENT_MAX_REVISION;
export const maintenanceAttachmentSizeValid = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) > 0 && Number(value) <= MAINTENANCE_ATTACHMENT_MAX_BYTES;
export const maintenanceAttachmentContentTypeValid = (value: unknown): value is MaintenanceAttachmentContentType =>
  value === 'image/jpeg' || value === 'application/pdf';
/** occupiedCount includes ready files and pending reservations. */
export const maintenanceAttachmentCapacityAvailable = (occupiedCount: number): boolean =>
  Number.isInteger(occupiedCount) && occupiedCount >= 0 && occupiedCount < MAINTENANCE_ATTACHMENT_MAX_COUNT;
export const maintenanceAttachmentPhotoDimensionsValid = (width: number, height: number): boolean =>
  [width, height].every(n => Number.isInteger(n) && n > 0 && n <= MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE);
export function cleanMaintenanceAttachmentName(name: string, type: MaintenanceAttachmentContentType): string {
  const label = [...(name.split(/[\\/]/).at(-1) ?? '').replace(/\p{Cc}|[\uD800-\uDFFF]/gu, '').trim()]
    .slice(0, MAINTENANCE_ATTACHMENT_MAX_NAME).join('').trim();
  return label && label !== '.' && label !== '..' ? label : type === 'application/pdf' ? 'Receipt.pdf' : 'Receipt.jpg';
}
export const maintenanceAttachmentNameValid = (name: unknown): name is string =>
  typeof name === 'string' && name.length > 0 && name === cleanMaintenanceAttachmentName(name, 'application/pdf');
export function assertMaintenanceAttachmentIntent(intent: MaintenanceAttachmentIntent): void {
  if (!intent || !maintenanceAttachmentIdValid(intent.requestId) || !maintenanceAttachmentIdValid(intent.bookId)
    || !maintenanceAttachmentIdValid(intent.entryId) || !maintenanceAttachmentRevisionValid(intent.entryRevision)
    || intent.entryRevision === MAINTENANCE_ATTACHMENT_MAX_REVISION || !maintenanceAttachmentRevisionValid(intent.bookRevision)
    || intent.bookRevision === MAINTENANCE_ATTACHMENT_MAX_REVISION || !maintenanceAttachmentNameValid(intent.name)
    || !maintenanceAttachmentContentTypeValid(intent.contentType) || !maintenanceAttachmentSizeValid(intent.byteSize)
    || typeof intent.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(intent.sha256)) {
    throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
  }
}
export function maintenanceAttachmentAccess({ member, book, entry, bike, erased }: MaintenanceAttachmentAuthority) {
  const read = !!member && !!book && !!entry && !erased
    // Demo personas have stable non-UUID IDs; live DTOs separately require Auth UUIDs.
    && typeof member.id === 'string' && member.id.length > 0 && maintenanceAttachmentIdValid(book.id)
    && maintenanceAttachmentIdValid(entry.id) && book.ownerId === member.id && entry.bookId === book.id;
  const add = read && member!.approval === 'approved' && book!.archivedAt === null && book!.bikeId !== null
    && !!bike && bike.id === book!.bikeId && bike.memberId === member!.id;
  return { read, add, remove: read };
}
/** Use at reservation and again at finalization; a held reservation does not freeze current authority. */
export function assertMaintenanceAttachmentMutation(authority: MaintenanceAttachmentAuthority, operation: 'add' | 'remove', expected: Readonly<MaintenanceAttachmentRevisions>): void {
  const access = maintenanceAttachmentAccess(authority);
  if (!access.read) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable');
  if (operation === 'add' && !access.add) {
    throw new MaintenanceError(authority.member!.approval !== 'approved' ? MAINTENANCE_WRITE : MAINTENANCE_ARCHIVED, 'changed');
  }
  if (!expected || !maintenanceAttachmentRevisionValid(expected.entryRevision) || expected.entryRevision >= MAINTENANCE_ATTACHMENT_MAX_REVISION
    || !maintenanceAttachmentRevisionValid(expected.bookRevision) || expected.bookRevision >= MAINTENANCE_ATTACHMENT_MAX_REVISION
    || authority.entry!.revision !== expected.entryRevision || authority.book!.revision !== expected.bookRevision) {
    throw new MaintenanceError(MAINTENANCE_CHANGED, 'changed');
  }
}
export function canonicalMaintenanceAttachmentIntent(intent: MaintenanceAttachmentIntent): string {
  assertMaintenanceAttachmentIntent(intent);
  return JSON.stringify([intent.requestId, intent.bookId, intent.entryId, intent.bookRevision, intent.entryRevision,
    intent.name, intent.contentType, intent.byteSize, intent.sha256]);
}
/**
 * nextFingerprint is SHA256(UTF8(canonicalMaintenanceAttachmentIntent(next))), computed by the
 * trusted adapter, not a caller's claimed digest. 'reserve' reuses this key under the server lock.
 */
export function maintenanceAttachmentRetryDecision(record: MaintenanceAttachmentRequestRecord, next: MaintenanceAttachmentIntent, nextFingerprint: string): 'reserve' | 'retry' | 'saved' | 'removed' {
  assertMaintenanceAttachmentIntent(next);
  if (!/^[0-9a-f]{64}$/.test(nextFingerprint)) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
  const requestId = 'intent' in record ? record.intent.requestId : record.requestId;
  if (requestId !== next.requestId) throw new MaintenanceError(MAINTENANCE_CONFLICT, 'retry_conflict');
  if (record.state === 'removed') {
    if (record.intentFingerprint !== nextFingerprint) throw new MaintenanceError(MAINTENANCE_CONFLICT, 'retry_conflict');
    return 'removed';
  }
  if (record.state === 'absent') return 'reserve';
  if ('intent' in record && canonicalMaintenanceAttachmentIntent(record.intent) === canonicalMaintenanceAttachmentIntent(next)) {
    return record.state === 'saved' ? 'saved' : 'retry';
  }
  throw new MaintenanceError(MAINTENANCE_CONFLICT, 'retry_conflict');
}
/** Hash computation/byte format validation are adapter duties; the server recomputes the digest. */
export function captureMaintenanceAttachmentAttempt(intent: MaintenanceAttachmentIntent, bytes: Uint8Array): MaintenanceAttachmentAttempt {
  assertMaintenanceAttachmentIntent(intent);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== intent.byteSize) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_INVALID, 'invalid');
  const saved = Object.freeze({ requestId: intent.requestId, bookId: intent.bookId, entryId: intent.entryId,
    bookRevision: intent.bookRevision, entryRevision: intent.entryRevision,
    name: intent.name, contentType: intent.contentType, byteSize: intent.byteSize, sha256: intent.sha256 });
  let privateBytes: Uint8Array | null = new Uint8Array(bytes);
  return Object.freeze({ intent: saved,
    get disposed() { return privateBytes === null; },
    readBytes() {
      if (!privateBytes) throw new MaintenanceError(MAINTENANCE_ATTACHMENT_UNAVAILABLE, 'unavailable');
      return privateBytes.slice();
    },
    dispose() { privateBytes?.fill(0); privateBytes = null; },
  });
}
