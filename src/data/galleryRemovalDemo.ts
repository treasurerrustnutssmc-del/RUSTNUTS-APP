/** Pure synthetic transitions. The later provider bridge owns serialization and canonical state. */
import type { Block } from '../domain/chat';
import { removeProblem, type GalleryItem } from '../domain/gallery';
import {
  canResolveGalleryRemoval, cleanGalleryRemoval, galleryRemovalActorProblem, galleryRemovalProblem,
  galleryRemovalSnapshot, galleryRemovalStatus, GALLERY_REQUEST_CONFLICT, GALLERY_REQUEST_OPEN,
  sameGalleryRemoval, type GalleryRemovalCursor, type GalleryRemovalInput, type GalleryRemovalPage,
  type GalleryRemovalRecord, type GalleryRemovalReport, type GalleryRemovalStatus,
} from '../domain/galleryRemoval';
import { NOT_REPORT_BOARD, REPORT_DEALT_WITH, REPORT_GONE } from '../domain/reports';
import type { SitePhotoCrew } from '../domain/sitePhotos';
import type { Member, Position } from '../domain/types';

export interface GalleryRemovalContext {
  me: Member | null; authExists: boolean; blocks: Block[]; positions: Position[]; crew: SitePhotoCrew[];
}
export interface GalleryRemovalDemoState { gallery: GalleryItem[]; reports: GalleryRemovalRecord[] }
export interface GalleryRemovalResult { state: GalleryRemovalDemoState; status: GalleryRemovalStatus }

const isGallery = (report: GalleryRemovalRecord): report is GalleryRemovalReport => report.kind === 'gallery_media';
const refuse = (problem: string | null) => { if (problem) throw new Error(problem); };

export function requestGalleryRemoval(ctx: GalleryRemovalContext, state: GalleryRemovalDemoState,
  input: GalleryRemovalInput, id: string, now: string): GalleryRemovalResult {
  refuse(galleryRemovalActorProblem(ctx.me, ctx.authExists));
  const clean = cleanGalleryRemoval(input);
  const prior = state.reports.find((report): report is GalleryRemovalReport => isGallery(report) &&
    report.reporterId === ctx.me!.id && report.galleryRequestKey === clean.clientRef);
  if (prior) {
    if (!sameGalleryRemoval(clean, { targetId: prior.targetId, clientRef: prior.galleryRequestKey, reason: prior.reason ?? '' })) {
      throw new Error(GALLERY_REQUEST_CONFLICT);
    }
    return { state, status: galleryRemovalStatus(prior) };
  }
  if (state.reports.some(report => isGallery(report) && report.reporterId === ctx.me!.id &&
    report.targetId === clean.targetId && report.resolvedAt === null)) throw new Error(GALLERY_REQUEST_OPEN);
  const source = state.gallery.find(item => item.id === clean.targetId);
  refuse(galleryRemovalProblem(ctx.me, source, ctx.blocks, clean, ctx.authExists));
  if (!id || state.reports.some(report => report.id === id)) throw new Error('Choose a new report ID.');
  const report: GalleryRemovalReport = {
    id, kind: 'gallery_media', targetId: source!.id, authorId: source!.uploadedBy, reporterId: ctx.me!.id,
    reason: clean.reason || null, snapshot: galleryRemovalSnapshot(source!), createdAt: now, resolvedAt: null,
    resolvedBy: null, outcome: null, galleryRequestKey: clean.clientRef, resolutionRemove: null,
  };
  return { state: { ...state, reports: [...state.reports, report] }, status: galleryRemovalStatus(report) };
}

function closeOpen(state: GalleryRemovalDemoState, targets: Set<string>, outcome: 'removed' | 'dismissed',
  actor: string | null, now: string, resolutionRemove: boolean | null): GalleryRemovalDemoState {
  return { ...state, reports: state.reports.map(report => isGallery(report) && targets.has(report.targetId) && report.resolvedAt === null
    ? { ...report, resolvedAt: now, resolvedBy: actor, outcome, resolutionRemove } : report) };
}

export function resolveGalleryRemoval(ctx: GalleryRemovalContext, state: GalleryRemovalDemoState,
  reportId: string, remove: boolean, now: string): GalleryRemovalResult {
  refuse(galleryRemovalActorProblem(ctx.me, ctx.authExists));
  const report = state.reports.find((candidate): candidate is GalleryRemovalReport => isGallery(candidate) && candidate.id === reportId);
  if (!report) throw new Error(REPORT_GONE);
  if (!canResolveGalleryRemoval(ctx.me, ctx.positions, ctx.authExists)) throw new Error(NOT_REPORT_BOARD);
  if (report.resolvedAt !== null) {
    if (report.resolutionRemove !== null && report.resolutionRemove !== remove) throw new Error(REPORT_DEALT_WITH);
    return { state, status: galleryRemovalStatus(report) };
  }
  const source = state.gallery.find(item => item.id === report.targetId);
  const outcome = remove || !source || source.removedAt ? 'removed' : 'dismissed';
  const gallery = remove ? state.gallery.map(item => item.id === report.targetId && !item.removedAt ? { ...item, removedAt: now } : item) : state.gallery;
  const next = closeOpen({ ...state, gallery }, new Set([report.targetId]), outcome, ctx.me!.id, now, remove);
  return { state: next, status: galleryRemovalStatus(next.reports.find(candidate => candidate.id === reportId) as GalleryRemovalReport) };
}

/** Preserves gallery.ts owner/editor authority; a board seat alone grants no direct take-down. */
export function takeDownGalleryItem(ctx: GalleryRemovalContext, state: GalleryRemovalDemoState, targetId: string, now: string): GalleryRemovalDemoState {
  refuse(galleryRemovalActorProblem(ctx.me, ctx.authExists));
  refuse(removeProblem(ctx.me, ctx.positions, ctx.crew, state.gallery.find(item => item.id === targetId)));
  const gallery = state.gallery.map(item => item.id === targetId ? { ...item, removedAt: now } : item);
  return closeOpen({ ...state, gallery }, new Set([targetId]), 'removed', ctx.me!.id, now, null);
}

/** Trusted account-erasure effect, not a user action. No mutation of other report kinds' retention. */
export function eraseGalleryAccount(state: GalleryRemovalDemoState, accountId: string, now: string): GalleryRemovalDemoState {
  const owned = new Set(state.gallery.filter(item => item.uploadedBy === accountId).map(item => item.id));
  return closeOpen({ gallery: state.gallery.filter(item => !owned.has(item.id)),
    reports: state.reports.filter(report => !isGallery(report) || report.reporterId !== accountId),
  }, owned, 'removed', null, now, null);
}

export function galleryRemovalHistory(ctx: GalleryRemovalContext, state: GalleryRemovalDemoState,
  cursor?: GalleryRemovalCursor, limit = 30): GalleryRemovalPage {
  if (galleryRemovalActorProblem(ctx.me, ctx.authExists)) return { items: [], nextCursor: null };
  if (cursor && (!cursor.id || !Number.isFinite(Date.parse(cursor.createdAt)))) throw new Error('Choose a valid request page.');
  const pageSize = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.trunc(limit))) : 30;
  const before = cursor ? Date.parse(cursor.createdAt) : null;
  const rows = state.reports.filter((report): report is GalleryRemovalReport => isGallery(report) && report.reporterId === ctx.me!.id)
    .filter(report => !cursor || Date.parse(report.createdAt) < before! || (Date.parse(report.createdAt) === before && report.id < cursor.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1));
  const items = rows.slice(0, pageSize).map(galleryRemovalStatus);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > items.length && last ? { createdAt: last.createdAt, id: last.id } : null };
}

/** Exact open-report entitlement bypasses only the reviewer's normal hide/block for that source. */
export function galleryRemovalReviewMedia(ctx: GalleryRemovalContext, state: GalleryRemovalDemoState, reportId: string): GalleryItem | null {
  if (!canResolveGalleryRemoval(ctx.me, ctx.positions, ctx.authExists)) return null;
  const report = state.reports.find(candidate => isGallery(candidate) && candidate.id === reportId && candidate.resolvedAt === null);
  const source = report && state.gallery.find(item => item.id === report.targetId && !item.removedAt);
  return source ? { ...source } : null;
}
