import { isApprovedMember } from './access';
import { clubwidePositions, dutyPositions, dutyRows, heldPositions, heldRows, isActing } from './acting';
import { NATIONAL_FOLDER_ROLES, readsBoardFiles, type BoardFolderRef } from './boardFiles';
import { isRealIsoDate } from './dates';
import { BOARD_ROLES } from './labels';
import { reviewsScope } from './meetings';
import type { Member, Position, PositionRole } from './types';

export const CONTINUITY_ROW_LIMIT = 10_000;
export type ContinuityDataset = 'live' | 'demo';
export type ContinuityReferenceSource = 'board_files' | 'action_items';
/** A SHA-256 implementation that returns padded standard Base64 for the UTF-8 input. */
export type ContinuityDigest = (input: string) => Promise<string>;
export type ContinuityMember = Pick<Member, 'id' | 'chapterId' | 'status' | 'approval'>;
export type ContinuityDay = { today?: string };

export interface ContinuityFileRow {
  reference: string;
  name: string;
  addedAt: string;
}
export interface ContinuityActionRow {
  reference: string;
  title: string;
  ownerName: string | null;
  dueOn: string | null;
}
export interface ContinuityDutyRow {
  name: string | null;
  acting: boolean;
}
export type ContinuityUnavailableReason = 'read' | 'authority' | 'references';
export type ContinuitySection<Row> =
  | { kind: 'checked'; rows: readonly Row[]; privateKey: string; checkedAt: string }
  | { kind: 'inapplicable' | 'outsideAccess' | 'changed' }
  | { kind: 'unavailable'; reason: ContinuityUnavailableReason };
export type ContinuityAllowed = {
  kind: 'allowed';
  dataset: ContinuityDataset;
  folder: BoardFolderRef;
  folderTitle: string;
  chapterName: string | null;
  authorityKey: string;
  duties: ContinuitySection<ContinuityDutyRow>;
  files: ContinuitySection<ContinuityFileRow>;
  actions: ContinuitySection<ContinuityActionRow>;
};
export type ContinuityRead = ContinuityAllowed | { kind: 'denied' | 'unconfirmed' | 'retired' | 'invalidFolder' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function continuityId(value: unknown, dataset: ContinuityDataset): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) return null;
  if (dataset === 'demo') return value;
  return UUID.test(value) ? value.toLowerCase() : null;
}

/** Canonical UTC timestamp, retaining Postgres's microseconds for ordering and evidence. */
export function continuityTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts || !isRealIsoDate(parts[1]) || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(parts[2])) return null;
  const seconds = Date.parse(parts[1] + 'T' + parts[2] + parts[4]);
  if (!Number.isFinite(seconds)) return null;
  return new Date(seconds).toISOString().slice(0, -5) + '.' + (parts[3] ?? '').padEnd(6, '0') + 'Z';
}

export function parseContinuityFolder(value: unknown, dataset: ContinuityDataset): BoardFolderRef | null {
  if (typeof value !== 'object' || value === null || Object.keys(value).length !== 2
    || !Object.prototype.hasOwnProperty.call(value, 'chapterId') || !Object.prototype.hasOwnProperty.call(value, 'role')) return null;
  const { chapterId, role } = value as Record<string, unknown>;
  if (chapterId === null && (role === null || NATIONAL_FOLDER_ROLES.includes(role as PositionRole))) {
    return { chapterId: null, role: role as BoardFolderRef['role'] };
  }
  const chapter = continuityId(chapterId, dataset);
  return chapter && BOARD_ROLES.includes(role as PositionRole) ? { chapterId: chapter, role: role as PositionRole } : null;
}

function holdersOf(folder: BoardFolderRef, positions: Position[]): Position[] {
  if (folder.role === null) return [];
  return dutyRows(positions)
    .filter(p => p.role === folder.role && p.chapterId === folder.chapterId)
    .sort((a, b) => compareContinuityIds(a.id, b.id));
}

export function compareContinuityIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Canonical seat evidence includes the actual position, member and acting designation. */
export function continuityHolderEvidence(p: Position) {
  return [p.id, p.memberId, p.chapterId, p.role, p.startedOn, p.actingUntil ?? null, p.covers ?? null] as const;
}

function viewerRoleEvidence(memberId: string, rows: Position[]): string {
  const held = heldPositions(memberId, rows).sort((a, b) => compareContinuityIds(a.id, b.id));
  const heldIds = new Set(held.map(row => row.id));
  const covers = rows.filter(row => row.covers != null && heldIds.has(row.covers))
    .sort((a, b) => compareContinuityIds(a.id, b.id));
  return JSON.stringify([
    held.map(continuityHolderEvidence), covers.map(continuityHolderEvidence),
    dutyPositions(memberId, rows).map(row => row.id).sort(),
    clubwidePositions(memberId, rows).map(row => row.id).sort(),
  ]);
}

/** With a fixed raw live snapshot, held rows can change only after an inclusive acting expiry.
 * Recompute duty and club-wide predicates on every possible held set, independent of the clock. */
export function continuityAuthority(member: ContinuityMember, folder: BoardFolderRef, positions: Position[], day: ContinuityDay) {
  // The existing authority predicates use only these four member fields.
  const me = member as Member;
  if (!isApprovedMember(me)) return { folder: false, review: false, holders: [], current: [], viewerRoleKey: null };
  const held = heldRows(positions);
  const review = (rows: Position[]) => folder.role !== null && reviewsScope(me, folder.chapterId, rows);
  const current = day.today === undefined ? held : held.filter(p => !isActing(p) || p.actingUntil! >= day.today!);
  const firstHolders = holdersOf(folder, current);
  const firstHolderKey = JSON.stringify(firstHolders.map(continuityHolderEvidence));
  const initial = {
    folder: readsBoardFiles(me, current), review: review(current), holders: firstHolders, current,
    viewerRoleKey: viewerRoleEvidence(me.id, current),
  };
  if (day.today !== undefined) return initial;

  let folderAccess: boolean | null = initial.folder;
  let actionReview: boolean | null = initial.review;
  let holders: Position[] | null = firstHolders;
  let viewerRoleKey: string | null = initial.viewerRoleKey;
  const expiries = [...new Set(held.flatMap(p => p.actingUntil == null ? [] : [p.actingUntil]))].sort();
  for (const expiry of expiries) {
    const rows = held.filter(p => p.actingUntil == null || p.actingUntil > expiry);
    if (folderAccess !== null && readsBoardFiles(me, rows) !== initial.folder) folderAccess = null;
    if (actionReview !== null && review(rows) !== initial.review) actionReview = null;
    if (holders !== null && JSON.stringify(holdersOf(folder, rows).map(continuityHolderEvidence)) !== firstHolderKey) holders = null;
    if (viewerRoleKey !== null && viewerRoleEvidence(me.id, rows) !== initial.viewerRoleKey) viewerRoleKey = null;
    if (folderAccess === null && actionReview === null && holders === null && viewerRoleKey === null) break;
  }
  return { folder: folderAccess, review: actionReview, holders, current, viewerRoleKey };
}

export class ContinuityReferenceError extends Error {
  constructor() { super('Couldn’t verify the record references'); }
}

type ReferenceObservers = {
  allocated?: (reference: string) => void;
  failed?: () => void;
};

export async function officerRecordReferences(
  dataset: ContinuityDataset, source: ContinuityReferenceSource, folder: BoardFolderRef, ids: readonly string[],
  digest: ContinuityDigest, observers?: ReferenceObservers,
): Promise<ReadonlyMap<string, string>> {
  const scope = parseContinuityFolder(folder, dataset);
  if (!scope || ids.length > CONTINUITY_ROW_LIMIT) throw new ContinuityReferenceError();
  const references = new Map<string, string>(), used = new Set<string>();
  let collision = false;
  for (let from = 0; from < ids.length; from += 32) {
    const batch = await Promise.allSettled(ids.slice(from, from + 32).map(async raw => {
      try {
        const id = continuityId(raw, dataset);
        if (!id) throw new ContinuityReferenceError();
        const base64 = await digest(JSON.stringify(['rustnuts-officer-index', 1, dataset, source, scope.chapterId, scope.role, id]));
        if (!/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(base64)) throw new ContinuityReferenceError();
        const reference = base64.slice(0, -1).replace(/\+/g, '-').replace(/\//g, '_');
        observers?.allocated?.(reference);
        return [id, reference] as const;
      } catch (error) {
        // Retire an affected capture without waiting for the remaining allocations in this batch.
        observers?.failed?.();
        throw error;
      }
    }));
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason;
      const [id, reference] = result.value;
      if (references.has(id) || used.has(reference)) collision = true;
      used.add(reference);
      references.set(id, reference);
    }
  }
  // Still observe later allocations so the enclosing folder can suppress an affected sibling.
  if (collision) throw new ContinuityReferenceError();
  return references;
}
