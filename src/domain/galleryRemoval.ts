/** Standalone gallery requests. Integration into shared report kinds belongs to the next lane step. */
import { charCount, MAX_REASON, memberProblem, type Block } from './chat';
import type { GalleryItem } from './gallery';
import { REASON_TOO_LONG, type ContentReport, type OpenReportRef } from './reports';
import { isAnyBoard } from './social/help';
import type { Member, Position } from './types';

export interface GalleryRemovalInput { targetId: string; clientRef: string; reason: string }
export interface GalleryRemovalStatus {
  id: string; targetId: string; reason: string | null; createdAt: string;
  resolvedAt: string | null; outcome: 'removed' | 'dismissed' | null;
}
export interface GalleryRemovalCursor { createdAt: string; id: string }
export interface GalleryRemovalPage { items: GalleryRemovalStatus[]; nextCursor: GalleryRemovalCursor | null }

/** Local extension until shared ReportKind is integrated; no changes to legacy report records. */
export interface GalleryRemovalReport extends Omit<ContentReport, 'kind' | 'authorId'> {
  kind: 'gallery_media';
  authorId: string | null;
  galleryRequestKey: string;
  /** Board intent, distinct from outcome when the source has already gone. Null for source withdrawal. */
  resolutionRemove: boolean | null;
}
export type GalleryRemovalRecord = ContentReport | GalleryRemovalReport;
export type GalleryRemovalOpenRef = OpenReportRef | { kind: 'gallery_media'; targetId: string };

export const GALLERY_REQUEST_UNAVAILABLE = 'That photo or video is unavailable.';
export const GALLERY_REQUEST_OWN = 'Use Take down for your own photo or video.';
export const GALLERY_REQUEST_KEY = 'Start a new removal request.';
export const GALLERY_REQUEST_CONFLICT = 'That request was already used for different details.';
export const GALLERY_REQUEST_OPEN = 'You already have an open request for this item.';

/** authExists is current trusted context, never a client-supplied database authorization flag. */
export function galleryRemovalActorProblem(me: Member | null, authExists: boolean): string | null {
  if (!me || !authExists) return 'Sign in first.';
  return memberProblem(me);
}

/** GalleryItem comes from the current gallery source, never a message or route-supplied file. */
function standalone(item: GalleryItem | undefined): item is GalleryItem {
  return !!item && (item.kind === 'photo' || item.kind === 'video') &&
    (item.uploadedBy === null || typeof item.uploadedBy === 'string');
}

export function canReadGalleryItem(me: Member | null, item: GalleryItem | undefined, blocks: Block[],
  ownOpenReports: GalleryRemovalOpenRef[], authExists: boolean): boolean {
  return galleryRemovalActorProblem(me, authExists) === null && standalone(item) && !item.removedAt &&
    !blocks.some(block => block.blockerId === me!.id && block.blockedId === item.uploadedBy) &&
    !ownOpenReports.some(report => report.kind === 'gallery_media' && report.targetId === item.id);
}

const canonicalId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : id;

/** String.trim mirrors private.trim_like_app; UUID casing follows PostgreSQL's identity semantics. */
export const cleanGalleryRemoval = (input: GalleryRemovalInput): GalleryRemovalInput => ({
  targetId: canonicalId(input.targetId), clientRef: canonicalId(input.clientRef), reason: input.reason.trim(),
});

export function galleryRemovalProblem(me: Member | null, item: GalleryItem | undefined, blocks: Block[],
  input: GalleryRemovalInput, authExists: boolean): string | null {
  const actor = galleryRemovalActorProblem(me, authExists);
  if (actor) return actor;
  const clean = cleanGalleryRemoval(input);
  if (!clean.clientRef.trim()) return GALLERY_REQUEST_KEY;
  if (!canReadGalleryItem(me, item, blocks, [], authExists) || item!.id !== clean.targetId) return GALLERY_REQUEST_UNAVAILABLE;
  if (item!.uploadedBy === me!.id) return GALLERY_REQUEST_OWN;
  if (charCount(clean.reason) > MAX_REASON) return REASON_TOO_LONG;
  return null;
}

/** The caller scope is checked separately; source/key/reason are immutable after dispatch. */
export function sameGalleryRemoval(a: GalleryRemovalInput, b: GalleryRemovalInput): boolean {
  const first = cleanGalleryRemoval(a), second = cleanGalleryRemoval(b);
  return first.targetId === second.targetId && first.clientRef === second.clientRef && first.reason === second.reason;
}

export const canResolveGalleryRemoval = (me: Member | null, positions: Position[], authExists: boolean): boolean =>
  galleryRemovalActorProblem(me, authExists) === null && isAnyBoard(me, positions);

export function galleryRemovalSnapshot(item: GalleryItem): string {
  return [...[item.kind === 'video' ? 'Video' : 'Photo', item.albumTitle?.trim() || (item.rideId ? 'Ride album' : 'Club life'), item.caption?.trim()]
    .filter(Boolean).join(' · ')].slice(0, 500).join('');
}

/** Whitelist own-history fields; never spread a report into this privacy projection. */
export const galleryRemovalStatus = (report: GalleryRemovalReport): GalleryRemovalStatus => ({
  id: report.id, targetId: report.targetId, reason: report.reason, createdAt: report.createdAt,
  resolvedAt: report.resolvedAt, outcome: report.outcome,
});
