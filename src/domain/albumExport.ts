import { comparePhotoGroups, photoCursorFor, type PhotoCursor } from '../data/chat/photoCursor';
import { isRealIsoDate } from './dates';
import { bookmarkKey, mediaBookmarkRef, type BookmarkMediaRef } from './memberBookmarks';
import { displayName } from './profile';
import type { Member, MemberStatus } from './types';

export const ALBUM_PAGE_TARGET = 60;
export const ALBUM_MAX_FILES = 120;
const MAX_ATTACHMENTS = 10;
export const ALBUM_MAX_PAGE_ROWS = ALBUM_PAGE_TARGET + MAX_ATTACHMENTS - 1;
export type AlbumMode = 'demo' | 'live';
export type AlbumScope = 'full-captured' | 'selected';
export type AlbumExportContext = Readonly<{
  mode: AlbumMode; ownerId: string; approval: 'approved'; memberStatus: Exclude<MemberStatus, 'family'>;
  rideId: string; rideTitle: string; rideStartsAt: string; rideChatId: string | null;
}>;
export interface AlbumMediaEvidence {
  readonly ref: Readonly<BookmarkMediaRef>;
  readonly group: Readonly<PhotoCursor>;
  readonly rideId: string;
  readonly conversationId: string | null;
  readonly messageId: string | null;
  readonly position: number;
  readonly kind: 'photo' | 'video';
  readonly path: string;
  readonly authorId: string | null;
  readonly caption: string | null;
}
export interface AlbumExportItem {
  readonly evidence: AlbumMediaEvidence;
  readonly presentation: Readonly<{
    source: 'album-upload' | 'ride-chat'; kind: 'photo' | 'video'; postedAt: string; caption: string | null; credit: string | null;
  }>;
}
export interface AlbumCandidatePage {
  readonly before: PhotoCursor | null;
  readonly nextCursor: PhotoCursor | null;
  readonly candidates: readonly AlbumMediaEvidence[];
}
export interface CheckedAlbumPage {
  readonly page: AlbumCandidatePage;
  /** One exact result in candidate order. An exact read error rejects the operation. */
  readonly exact: readonly (AlbumMediaEvidence | null)[];
  /** Successful ordinary-member directory read for the eligible author IDs. Missing names have null credit. */
  readonly credits: ReadonlyMap<string, string | null>;
}
export interface AlbumCapture {
  readonly context: AlbumExportContext;
  readonly page: readonly AlbumExportItem[];
  readonly nextCursor: PhotoCursor | null;
  readonly terminal: boolean;
  /** Null once the capture proves a 121st distinct eligible file. */
  readonly full: readonly AlbumExportItem[] | null;
  readonly selected: readonly AlbumExportItem[];
}
export interface AlbumPlan {
  readonly context: AlbumExportContext;
  readonly scope: AlbumScope;
  readonly items: readonly AlbumExportItem[];
}

export class AlbumContentChanged extends Error {
  constructor() { super('The album or your access changed. Refresh the album.'); }
}
function requireEvidence(condition: unknown): asserts condition {
  if (!condition) throw new AlbumContentChanged();
}
function record(value: unknown): Record<string, unknown> {
  requireEvidence(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const instant = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
export function isAlbumId(value: unknown, mode: AlbumMode): value is string {
  return typeof value === 'string' && (mode === 'live' ? uuid.test(value) : value.trim().length > 0);
}
export function isAlbumInstant(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = instant.exec(value);
  return !!match && isRealIsoDate(match[1]) && Number.isFinite(Date.parse(value));
}
function checkedCursor(createdAt: unknown, id: unknown, gallery: unknown, mode: AlbumMode): PhotoCursor {
  requireEvidence(isAlbumInstant(createdAt) && isAlbumId(id, mode) && typeof gallery === 'boolean');
  return Object.freeze({ createdAt, id, gallery });
}
function readCursor(value: unknown, mode: AlbumMode): PhotoCursor {
  const raw = record(value);
  return checkedCursor(raw.created_at, raw.id, raw.gallery, mode);
}
function sameGroup(a: PhotoCursor | null, b: PhotoCursor | null): boolean {
  if (a === null || b === null) return a === b;
  return a.createdAt === b.createdAt && a.id === b.id && a.gallery === b.gallery;
}

function readRow(raw: Record<string, unknown>, ctx: AlbumExportContext): AlbumMediaEvidence {
  const { id, kind, path, created_at: at, author_id: author, position, message_id: message, conversation_id: conversation } = raw;
  requireEvidence(isAlbumId(id, ctx.mode) && (kind === 'photo' || kind === 'video') && isAlbumInstant(at));
  requireEvidence(typeof path === 'string' && path.trim() && typeof position === 'number' && Number.isSafeInteger(position) && position >= 0);
  requireEvidence(!('gallery' in raw) || typeof raw.gallery === 'boolean');
  const gallery = raw.gallery === true;
  let caption: string | null = null;
  if (gallery) {
    requireEvidence(raw.ride_id === ctx.rideId && isAlbumId(raw.ride_id, ctx.mode) && message === null && conversation === null && position === 0);
    requireEvidence((author === null || isAlbumId(author, ctx.mode)) && (raw.caption === null || typeof raw.caption === 'string'));
    caption = raw.caption;
  } else {
    requireEvidence(isAlbumId(message, ctx.mode) && isAlbumId(conversation, ctx.mode) && conversation === ctx.rideChatId);
    requireEvidence(isAlbumId(author, ctx.mode) && (raw.ride_id === undefined || raw.ride_id === ctx.rideId));
  }
  const ref = Object.freeze(mediaBookmarkRef({ id, gallery }));
  const group = Object.freeze(photoCursorFor({ id, messageId: message ?? '', createdAt: at, gallery }));
  return Object.freeze({ ref, group, rideId: ctx.rideId, kind, path, position, messageId: message, conversationId: conversation, authorId: author, caption });
}

export function sameAlbumEvidence(a: AlbumMediaEvidence, b: AlbumMediaEvidence): boolean {
  return a.ref.kind === b.ref.kind && a.ref.targetId === b.ref.targetId && sameGroup(a.group, b.group)
    && a.rideId === b.rideId && a.messageId === b.messageId && a.conversationId === b.conversationId
    && a.position === b.position && a.kind === b.kind && a.path === b.path && a.authorId === b.authorId && a.caption === b.caption;
}
const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function compareMedia(a: AlbumMediaEvidence, b: AlbumMediaEvidence): number {
  return comparePhotoGroups(b.group, a.group) || a.position - b.position || compareId(a.ref.targetId, b.ref.targetId);
}

/** Validate the complete raw RPC page before dispatching any exact reads. Demo supplies the same lossless fields. */
export function parseAlbumPage(value: unknown, ctx: AlbumExportContext, before: PhotoCursor | null): AlbumCandidatePage {
  const raw = record(value);
  const boundary = before === null ? null : checkedCursor(before.createdAt, before.id, before.gallery, ctx.mode);
  requireEvidence(Array.isArray(raw.items) && raw.items.length <= ALBUM_MAX_PAGE_ROWS);
  requireEvidence(raw.total === null || (typeof raw.total === 'number' && Number.isSafeInteger(raw.total) && raw.total >= 0));
  const nextCursor = raw.next_cursor === null ? null : readCursor(raw.next_cursor, ctx.mode);
  const candidates = new Map<string, AlbumMediaEvidence>();
  const chatMessageIds = new Set<string>();
  let previous: AlbumMediaEvidence | null = null;
  let groupSize = 0;
  for (const entry of raw.items) {
    const row = record(entry);
    const item = readRow(row, ctx);
    requireEvidence(sameGroup(item.group, readCursor(row.cursor, ctx.mode)));
    requireEvidence(boundary === null || comparePhotoGroups(item.group, boundary) < 0);
    const same = previous && sameGroup(previous.group, item.group);
    if (!same && !item.group.gallery) {
      requireEvidence(!chatMessageIds.has(item.group.id));
      chatMessageIds.add(item.group.id);
    }
    if (previous) {
      requireEvidence(same ? compareMedia(previous, item) <= 0 : comparePhotoGroups(previous.group, item.group) > 0);
      if (same) requireEvidence(previous.authorId === item.authorId && previous.conversationId === item.conversationId);
    }
    const key = bookmarkKey(item.ref);
    const seen = candidates.get(key);
    if (seen) requireEvidence(sameAlbumEvidence(seen, item));
    else {
      if (!same) requireEvidence(candidates.size < ALBUM_PAGE_TARGET);
      groupSize = same ? groupSize + 1 : 1;
      requireEvidence(groupSize <= MAX_ATTACHMENTS);
      candidates.set(key, item);
    }
    previous = item;
  }
  if (nextCursor) requireEvidence(previous && sameGroup(nextCursor, previous.group));
  return { before: boundary, nextCursor, candidates: [...candidates.values()] };
}

/** Only the RPC's literal null represents an ordinary unavailable reference. */
export function parseAlbumExact(value: unknown, ctx: AlbumExportContext, ref: BookmarkMediaRef): AlbumMediaEvidence | null {
  if (value === null) return null;
  const raw = record(value);
  const item = readRow(raw, ctx);
  requireEvidence(item.ref.kind === ref.kind && item.ref.targetId === ref.targetId);
  if ('cursor' in raw) requireEvidence(sameGroup(readCursor(raw.cursor, ctx.mode), item.group));
  return item;
}

/** Call only for a successful, approved ordinary-member directory lookup. */
export function albumDisplayCredit(member: Pick<Member, 'roadName' | 'fullName'> | null): string | null {
  if (member === null) return null;
  const name = displayName(member);
  return name.trim() ? name : null;
}
export function albumExportItem(evidence: AlbumMediaEvidence, credits: ReadonlyMap<string, string | null>): AlbumExportItem {
  const presentation = Object.freeze({
    source: evidence.ref.kind === 'gallery_media' ? 'album-upload' as const : 'ride-chat' as const,
    kind: evidence.kind, postedAt: evidence.group.createdAt, caption: evidence.caption,
    credit: evidence.authorId === null ? null : credits.get(evidence.authorId) ?? null,
  });
  return Object.freeze({ evidence, presentation });
}
function ordered(items: readonly AlbumExportItem[]): readonly AlbumExportItem[] {
  return Object.freeze([...items].sort((a, b) => compareMedia(a.evidence, b.evidence)));
}
function belongsToAlbum(item: AlbumMediaEvidence, ctx: AlbumExportContext): boolean {
  return item.rideId === ctx.rideId && (item.ref.kind === 'gallery_media' || (ctx.rideChatId !== null && item.conversationId === ctx.rideChatId));
}

/** Refresh omits revalidatedSelection. Only size recovery supplies freshly exact-checked, same-owner choices. */
export function createAlbumCapture(context: AlbumExportContext, revalidatedSelection: readonly AlbumExportItem[] = []): AlbumCapture {
  requireEvidence(revalidatedSelection.length <= ALBUM_MAX_FILES);
  const seen = new Set<string>();
  for (const { evidence } of revalidatedSelection) {
    const key = bookmarkKey(evidence.ref);
    requireEvidence(!seen.has(key) && belongsToAlbum(evidence, context));
    seen.add(key);
  }
  return { context: Object.freeze({ ...context }), page: [], nextCursor: null, terminal: false, full: [], selected: ordered(revalidatedSelection) };
}

export function advanceAlbumPage(state: AlbumCapture, { page, exact, credits }: CheckedAlbumPage): AlbumCapture {
  requireEvidence(!state.terminal && sameGroup(state.nextCursor, page.before) && page.candidates.length === exact.length);
  // These three retained sets are bounded even after arbitrarily many older-page requests.
  const retained = new Map<string, AlbumExportItem>();
  for (const entries of [state.full ?? [], state.page, state.selected]) {
    for (const item of entries) retained.set(bookmarkKey(item.evidence.ref), item);
  }
  const fullKeys = new Set(state.full?.map(item => bookmarkKey(item.evidence.ref)));
  let full = state.full && [...state.full];
  const visible: AlbumExportItem[] = [];
  for (const [index, candidate] of page.candidates.entries()) {
    const result = exact[index];
    const key = bookmarkKey(candidate.ref);
    const existing = retained.get(key);
    requireEvidence(belongsToAlbum(candidate, state.context));
    if (existing) requireEvidence(result !== null && sameAlbumEvidence(candidate, existing.evidence));
    if (result === null) continue;
    requireEvidence(result && sameAlbumEvidence(candidate, result));
    const item = albumExportItem(result, credits);
    if (existing) requireEvidence(existing.presentation.credit === item.presentation.credit);
    visible.push(item);
    if (full && !fullKeys.has(key)) {
      if (full.length === ALBUM_MAX_FILES) full = null;
      else { full.push(item); fullKeys.add(key); }
    }
  }
  return { ...state, page: visible, nextCursor: page.nextCursor, terminal: page.nextCursor === null, full };
}

/** Any selected item can be removed. A new selection must be present on the current eligible page. */
export function toggleAlbumSelection(state: AlbumCapture, item: AlbumExportItem): AlbumCapture {
  const key = bookmarkKey(item.evidence.ref);
  const matches = (entry: AlbumExportItem) => bookmarkKey(entry.evidence.ref) === key;
  if (state.selected.some(matches)) return { ...state, selected: state.selected.filter(entry => !matches(entry)) };
  const eligible = state.page.find(matches);
  requireEvidence(eligible && sameAlbumEvidence(eligible.evidence, item.evidence));
  if (state.selected.length >= ALBUM_MAX_FILES) throw new Error('Choose up to 120 files.');
  return { ...state, selected: ordered([...state.selected, eligible]) };
}
export function captureAlbumPlan(state: AlbumCapture, scope: AlbumScope): AlbumPlan {
  const items = scope === 'full-captured' && state.terminal ? state.full : scope === 'selected' ? state.selected : null;
  if (!items?.length) throw new Error('Choose an available album or selection.');
  return Object.freeze({ context: state.context, scope, items: ordered(items) });
}
