import { isApprovedMember } from '../domain/access';
import { isActing } from '../domain/acting';
import { isBoardFolder, type BoardFolderRef } from '../domain/boardFiles';
import { isRealIsoDate } from '../domain/dates';
import { ROLE_LABEL } from '../domain/labels';
import { canSeeActionItem } from '../domain/meetings';
import {
  CONTINUITY_ROW_LIMIT, ContinuityReferenceError, compareContinuityIds, continuityAuthority, continuityHolderEvidence,
  continuityId, continuityTimestamp, officerRecordReferences, parseContinuityFolder,
  type ContinuityActionRow, type ContinuityAllowed, type ContinuityDataset, type ContinuityDay, type ContinuityDigest,
  type ContinuityDutyRow, type ContinuityFileRow, type ContinuityMember, type ContinuityRead, type ContinuitySection,
} from '../domain/officerContinuity';
import { displayName } from '../domain/profile';
import { melbourneDate } from '../domain/rides';
import type { ActionItem, BoardFile, Chapter, ClubData, Member, Position } from '../domain/types';
import type { createDemoGuestPassSource } from './demoGuestPassSource';
import type { createDemoHomeSafeLifetime } from './homeSafeLifetime';

export type ContinuityGuard = () => void;
export interface OfficerContinuityReader {
  read(folder: BoardFolderRef, guard: ContinuityGuard): Promise<ContinuityRead>;
  subscribe(listener: () => void): () => void;
}
export type ContinuityChapter = Pick<Chapter, 'id' | 'name'>;
export type ContinuityFile = Pick<BoardFile, 'id' | 'chapterId' | 'role' | 'name' | 'addedAt'>;
export type ContinuityName = { fullName: string; roadName: string | null };
export interface ContinuityAuthoritySource {
  member: ContinuityMember | null;
  chapter: ContinuityChapter | null;
  positions: Position[];
  day: ContinuityDay;
}
export interface ContinuitySources {
  authority(folder: BoardFolderRef): Promise<ContinuityAuthoritySource>;
  files(folder: BoardFolderRef): Promise<ContinuityFile[]>;
  actions(): Promise<ActionItem[]>;
  names(ids: readonly string[]): Promise<ReadonlyMap<string, ContinuityName>>;
  guard?: ContinuityGuard;
}
export class ContinuityRetired extends Error {}
class ContinuityReadFailure extends Error {}

const notifyTime = () => new Date().toISOString();

/** Expo Crypto implements the same SHA-256 for native and web. Tests can supply a synthetic digest. */
export const expoOfficerContinuityDigest: ContinuityDigest = async input => {
  const crypto = await import('expo-crypto');
  return crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, input, { encoding: crypto.CryptoEncoding.BASE64 });
};

const inapplicable = { kind: 'inapplicable' } as const;
const outsideAccess = { kind: 'outsideAccess' } as const;
const uncertain = { kind: 'unavailable', reason: 'authority' } as const;
const changed = { kind: 'changed' } as const;

function eligible<T extends { id: string }>(rows: T[], dataset: ContinuityDataset): T[] {
  if (!Array.isArray(rows) || rows.length > CONTINUITY_ROW_LIMIT) throw new ContinuityReadFailure();
  const ids = new Set<string>();
  for (const row of rows) {
    const id = continuityId(row?.id, dataset);
    if (!id || ids.has(id)) throw new ContinuityReadFailure();
    ids.add(id);
  }
  return rows;
}
const compareDue = (a: ActionItem, b: ActionItem) => {
  if (a.dueOn === null) return b.dueOn === null ? 0 : 1;
  return b.dueOn === null ? -1 : compareContinuityIds(a.dueOn, b.dueOn);
};
const nameOf = (person: ContinuityName | undefined) =>
  person ? displayName(person).trim() || null : null;
const nameEvidence = (person: ContinuityName | undefined) =>
  person ? [person.fullName, person.roadName] : null;

function checked<Row>(rows: Row[], evidence: readonly unknown[], checkedAt: string): ContinuitySection<Row> {
  return { kind: 'checked', rows, privateKey: JSON.stringify(evidence), checkedAt };
}

async function section<Row>(
  guard: ContinuityGuard, read: () => Promise<ContinuitySection<Row>>, observed: (result: ContinuitySection<Row>) => void,
): Promise<ContinuitySection<Row>> {
  let result: ContinuitySection<Row>;
  try {
    guard();
    result = await read();
  } catch (error) {
    if (error instanceof ContinuityRetired) throw error;
    result = { kind: 'unavailable', reason: error instanceof ContinuityReferenceError ? 'references' : 'read' };
  } finally { guard(); }
  observed(result);
  return result;
}

function combine<Row>(before: ContinuitySection<Row>, after: ContinuitySection<Row>): ContinuitySection<Row> {
  if (before.kind === 'unavailable') return before;
  if (after.kind === 'unavailable') return after;
  if (before.kind !== after.kind) return changed;
  if (before.kind === 'checked' && after.kind === 'checked' && before.privateKey !== after.privateKey) return changed;
  return after;
}

type CaptureEvidence = { authorityKey: string; duties: string; files: string; actions: string };
type SourceName = 'duties' | 'files' | 'actions';
type EvidenceStages = Record<'rows' | 'names', Partial<Record<SourceName, string>>>;

function sectionEvidence(source: ContinuitySection<unknown>): string | null {
  if (source.kind === 'checked') return source.privateKey;
  if (source.kind === 'inapplicable' || source.kind === 'outsideAccess') return source.kind;
  return null;
}

function captureEvidence(read: ContinuityRead): CaptureEvidence | null {
  if (read.kind !== 'allowed') return null;
  const duties = sectionEvidence(read.duties), files = sectionEvidence(read.files), actions = sectionEvidence(read.actions);
  if (duties === null || files === null || actions === null) return null;
  return { authorityKey: read.authorityKey, duties, files, actions };
}

function shareReference(files: ReadonlySet<string>, actions: ReadonlySet<string>): boolean {
  for (const reference of files) if (actions.has(reference)) return true;
  return false;
}

const captures = new WeakMap<ContinuityAllowed, { owner: object; key: string; current: () => boolean }>();

/** Always pass a newly checked read at handoff. An observed partial, changed or retired read also
 * invalidates earlier complete captures from this reader, even when identical data later returns. */
export function sameContinuityEvidence(previous: ContinuityRead, latest: ContinuityRead): boolean {
  if (previous.kind !== 'allowed' || latest.kind !== 'allowed') return false;
  const old = captures.get(previous), fresh = captures.get(latest);
  return !!old && !!fresh && old.owner === fresh.owner && old.key === fresh.key && old.current() && fresh.current();
}

type ReaderOptions = {
  dataset: ContinuityDataset;
  open(guard: ContinuityGuard): Promise<ContinuitySources>;
  subscribe?: OfficerContinuityReader['subscribe'];
  digest?: ContinuityDigest;
  now?: () => string;
};
type Authorized = {
  kind: 'allowed';
  key: string;
  roleKey: string | null;
  chapter: ContinuityChapter | null;
  member: ContinuityMember;
  positions: Position[];
  holders: Position[] | null;
  review: boolean | null;
};
type Authority = Authorized | { kind: 'denied' | 'unconfirmed' | 'invalidFolder' };

async function authorize(sources: ContinuitySources, folder: BoardFolderRef, dataset: ContinuityDataset): Promise<Authority> {
  const state = await sources.authority(folder);
  const { member, chapter, positions } = state;
  const day = dataset === 'demo' ? state.day : {};
  if (!member) return { kind: 'unconfirmed' };
  if (!isApprovedMember(member as Member)) return { kind: 'denied' };
  if (folder.chapterId !== null && chapter?.id !== folder.chapterId) {
    return { kind: dataset === 'demo' && chapter === null ? 'invalidFolder' : 'unconfirmed' };
  }
  // isBoardFolder reads only the chapter IDs. This read deliberately excludes other ClubData.
  if (!isBoardFolder(folder, { chapters: chapter ? [chapter] : [] } as Pick<ClubData, 'chapters'> as ClubData)) {
    return { kind: 'invalidFolder' };
  }
  if (day.today !== undefined && !isRealIsoDate(day.today)) return { kind: 'unconfirmed' };
  const proof = continuityAuthority(member, folder, eligible(positions, dataset), day);
  if (proof.folder !== true) return { kind: proof.folder === false ? 'denied' : 'unconfirmed' };
  return {
    kind: 'allowed', chapter, member, positions: proof.current, holders: proof.holders, review: proof.review,
    roleKey: proof.viewerRoleKey,
    key: JSON.stringify([dataset, member.id, member.approval, member.status, member.chapterId,
      folder.chapterId, folder.role, chapter?.name ?? null, day.today ?? null]),
  };
}

function dutySignature(holders: Position[] | null): string | null {
  return holders === null ? null : JSON.stringify(holders.map(continuityHolderEvidence));
}

function provedAuthorityKey(authority: Authority): string | null {
  if (authority.kind !== 'allowed' || authority.roleKey === null || authority.review === null || authority.holders === null) return null;
  return JSON.stringify([authority.key, authority.roleKey, authority.review, dutySignature(authority.holders)]);
}

function legacyCollection<Row>(rows: Row[] | undefined): Row[] {
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new ContinuityReadFailure();
  return rows;
}

const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const demoIdOrNull = (value: unknown) => value === null || continuityId(value, 'demo') !== null;
const dateOrNull = (value: unknown) => value === null || (typeof value === 'string' && isRealIsoDate(value));

function validDemoAction(row: ActionItem): boolean {
  return demoIdOrNull(row.meetingId) && demoIdOrNull(row.chapterId) && continuityId(row.ownerId, 'demo') !== null
    && hasText(row.title) && dateOrNull(row.dueOn) && dateOrNull(row.doneOn);
}

export function createOfficerContinuityReader({
  dataset, open, subscribe = () => () => {}, digest = expoOfficerContinuityDigest, now = notifyTime,
}: ReaderOptions): OfficerContinuityReader {
  let latestRead = 0, evidenceRevision = 0;
  let lastEvidence: { complete: CaptureEvidence; stages: EvidenceStages; key: string } | null = null;
  const owner = {};
  const revokeCapture = () => {
    if (lastEvidence === null) return;
    lastEvidence = null;
    evidenceRevision++;
  };
  return {
    subscribe,
    async read(input, callerGuard) {
      const readAt = ++latestRead;
      const parsed = parseContinuityFolder(input, dataset);
      if (!parsed) { revokeCapture(); return { kind: 'invalidFolder' }; }
      const folder = parsed;
      let sourceGuard: ContinuityGuard | undefined;
      const stages: EvidenceStages = { rows: {}, names: {} };
      const lifetime = () => {
        try { callerGuard(); sourceGuard?.(); } catch { throw new ContinuityRetired(); }
      };
      const guard = () => {
        if (readAt !== latestRead) throw new ContinuityRetired();
        lifetime();
      };
      const guardedDigest: ContinuityDigest = async text => {
        guard();
        try { return await digest(text); } finally { guard(); }
      };
      // Record incompatible evidence at the observation point. A later read can supersede a
      // paused operation, but cannot restore a capture made before a disqualifying observation.
      const observe = (part: keyof CaptureEvidence, key: string | null) => {
        if (readAt === latestRead && lastEvidence !== null && lastEvidence.complete[part] !== key) revokeCapture();
      };
      const observeSection = (source: SourceName) => (result: ContinuitySection<unknown>) =>
        observe(source, sectionEvidence(result));
      const observeStage = (source: SourceName, stage: keyof EvidenceStages, evidence: unknown): string => {
        guard();
        const key = JSON.stringify(evidence);
        if (lastEvidence !== null && lastEvidence.stages[stage][source] !== key) revokeCapture();
        stages[stage][source] = key;
        return key;
      };
      const publish = (result: ContinuityRead, authorityStable = true): ContinuityRead => {
        if (readAt !== latestRead) return { kind: 'retired' };
        const evidence = authorityStable ? captureEvidence(result) : null;
        const key = evidence && JSON.stringify(evidence);
        if (key !== (lastEvidence?.key ?? null)) {
          lastEvidence = evidence && key !== null ? { complete: evidence, stages, key } : null;
          evidenceRevision++;
        }
        if (result.kind === 'allowed' && key !== null) {
          const at = evidenceRevision;
          captures.set(result, { owner, key, current: () => {
            if (at !== evidenceRevision) return false;
            try { lifetime(); return true; } catch { return false; }
          } });
        }
        return result;
      };

      try {
        guard();
        const sources = await open(guard);
        sourceGuard = sources.guard;
        guard();

        const getAuthority = async () => {
          guard();
          try {
            const authority = await authorize(sources, folder, dataset);
            guard();
            observe('authorityKey', provedAuthorityKey(authority));
            return authority;
          } catch (error) {
            observe('authorityKey', null);
            throw error;
          } finally { guard(); }
        };

        function readActions(authority: Authorized, allocations: Set<string>) {
          return section<ContinuityActionRow>(guard, async () => {
            if (folder.role === null) return inapplicable;
            if (authority.review === null) return uncertain;
            if (!authority.review) return outsideAccess;
            const sourceRows = eligible(await sources.actions(), dataset);
            if (dataset === 'demo' && !sourceRows.every(validDemoAction)) throw new ContinuityReadFailure();
            const rows = sourceRows
              .filter(row => row.chapterId === folder.chapterId && row.doneOn === null &&
                canSeeActionItem(authority.member as Member, row, authority.positions))
              .sort((a, b) => compareDue(a, b) || compareContinuityIds(a.id, b.id));
            const rawKey = observeStage('actions', 'rows', [authority.key, authority.review, rows.map(row => [
              row.id, row.chapterId, row.meetingId, row.ownerId, row.title, row.dueOn, row.doneOn,
            ])]);
            const owners = [...new Set(rows.map(row => row.ownerId))];
            const names = owners.length > 0 ? await sources.names(owners) : new Map<string, ContinuityName>();
            const namesKey = observeStage('actions', 'names', rows.map(row => nameEvidence(names.get(row.ownerId))));
            const references = await officerRecordReferences(dataset, 'action_items', folder, rows.map(row => row.id), guardedDigest, {
              allocated: reference => allocations.add(reference),
              failed: () => observe('actions', null),
            });
            return checked(rows.map(row => ({
              reference: references.get(row.id)!, title: row.title, dueOn: row.dueOn, ownerName: nameOf(names.get(row.ownerId)),
            })), [rawKey, namesKey], now());
          }, observeSection('actions'));
        }

        function readDuties(authority: Authorized) {
          return section<ContinuityDutyRow>(guard, async () => {
            const { holders } = authority;
            if (folder.role === null) return inapplicable;
            if (holders === null) return uncertain;
            const rawKey = observeStage('duties', 'rows', [authority.key, holders.map(continuityHolderEvidence)]);
            const ids = [...new Set(holders.map(row => row.memberId))];
            const names = ids.length > 0 ? await sources.names(ids) : new Map<string, ContinuityName>();
            const namesKey = observeStage('duties', 'names', holders.map(row => nameEvidence(names.get(row.memberId))));
            return checked(holders.map(row => ({ name: nameOf(names.get(row.memberId)), acting: isActing(row) })),
              [rawKey, namesKey], now());
          }, observeSection('duties'));
        }

        function readFiles(authority: Authorized, allocations: Set<string>) {
          return section<ContinuityFileRow>(guard, async () => {
            const rows = eligible(await sources.files(folder), dataset);
            if (rows.some(row => row.chapterId !== folder.chapterId || row.role !== folder.role)) throw new ContinuityReadFailure();
            rows.sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt)
              || compareContinuityIds(b.addedAt, a.addedAt) || compareContinuityIds(a.id, b.id));
            const rawKey = observeStage('files', 'rows', [authority.key,
              rows.map(row => [row.id, row.chapterId, row.role, row.name, row.addedAt])]);
            const references = await officerRecordReferences(dataset, 'board_files', folder, rows.map(row => row.id), guardedDigest, {
              allocated: reference => allocations.add(reference),
              failed: () => observe('files', null),
            });
            return checked(rows.map(row => ({ reference: references.get(row.id)!, name: row.name, addedAt: row.addedAt })),
              [rawKey], now());
          }, observeSection('files'));
        }

        async function pass(before: Authorized) {
          // The business call follows the fresh exact-scope decision before any other source await.
          const actionReferences = new Set<string>(), fileReferences = new Set<string>();
          let actions = await readActions(before, actionReferences);
          let files = await readFiles(before, fileReferences);
          if (shareReference(fileReferences, actionReferences)) {
            actions = files = { kind: 'unavailable', reason: 'references' };
            observe('files', null);
            observe('actions', null);
          }
          const duties = await readDuties(before);
          const after = await getAuthority();
          if (after.kind !== 'allowed') return { kind: 'blocked', read: after } as const;
          if (before.key !== after.key) return { kind: 'blocked', read: { kind: 'retired' } } as const;
          return { kind: 'finished', after, files,
            actions: after.review === null ? uncertain : before.review === after.review ? actions : changed,
            duties: after.holders === null ? uncertain : dutySignature(before.holders) === dutySignature(after.holders) ? duties : changed,
          } as const;
        }

        const firstAuthority = await getAuthority();
        if (firstAuthority.kind !== 'allowed') return publish(firstAuthority);
        const first = await pass(firstAuthority);
        if (first.kind === 'blocked') return publish(first.read);
        const secondAuthority = await getAuthority();
        if (secondAuthority.kind !== 'allowed') return publish(secondAuthority);
        if (secondAuthority.key !== firstAuthority.key) return publish({ kind: 'retired' });
        const second = await pass(secondAuthority);
        if (second.kind === 'blocked') return publish(second.read);
        guard();
        const chapterName = second.after.chapter?.name ?? null;
        const folderTitle = folder.role === null ? 'Club info' : [chapterName, ROLE_LABEL[folder.role]].filter(Boolean).join(' ');
        // A printable capture needs a proved and unchanged authority state throughout both passes.
        const provedKey = provedAuthorityKey(second.after);
        const authorityStable = provedKey !== null &&
          [firstAuthority, first.after, secondAuthority].every(authority => provedAuthorityKey(authority) === provedKey);
        return publish({
          kind: 'allowed', dataset, folder, chapterName, folderTitle,
          authorityKey: provedKey ?? JSON.stringify([second.after.key, second.after.roleKey]),
          duties: combine(first.duties, second.duties),
          files: combine(first.files, second.files),
          actions: combine(first.actions, second.actions),
        }, authorityStable);
      } catch (error) {
        try { guard(); } catch { return publish({ kind: 'retired' }); }
        return publish({ kind: error instanceof ContinuityRetired ? 'retired' : 'unconfirmed' });
      }
    },
  };
}

export function createDemoOfficerContinuityReader({
  source, lifetime, now = notifyTime, digest,
}: {
  source: ReturnType<typeof createDemoGuestPassSource>;
  lifetime: ReturnType<typeof createDemoHomeSafeLifetime>;
  now?: () => string;
  digest?: ContinuityDigest;
}): OfficerContinuityReader {
  return createOfficerContinuityReader({
    dataset: 'demo', now, digest,
    subscribe(listener) {
      const stopSource = source.subscribe(listener);
      const stopIdentity = lifetime.subscribeIdentity(listener);
      const stopErase = lifetime.onErase(listener);
      return () => { stopSource(); stopIdentity(); stopErase(); };
    },
    async open(outerGuard) {
      const persona = lifetime.selectedPersonaId();
      if (!persona) throw new ContinuityReadFailure();
      const active = lifetime.capturePersona(persona), identity = lifetime.captureIdentity();
      const guard = () => {
        outerGuard();
        if (!active() || !identity()) throw new ContinuityRetired();
      };
      guard();
      return {
        guard() { if (!active() || !identity()) throw new ContinuityRetired(); },
        async authority(folder) {
          guard();
          const data = source.read();
          return {
            member: data.members.find(member => member.id === persona) ?? null,
            chapter: data.chapters.find(chapter => chapter.id === folder.chapterId) ?? null,
            positions: data.positions, day: { today: melbourneDate(now()) },
          };
        },
        async files(folder) {
          guard();
          return legacyCollection(source.read().boardFiles).flatMap(row => {
            const scope = parseContinuityFolder({ chapterId: row.chapterId, role: row.role }, 'demo');
            if (!scope) throw new ContinuityReadFailure();
            if (scope.chapterId !== folder.chapterId || scope.role !== folder.role) return [];
            const addedAt = continuityTimestamp(row.addedAt);
            if (!addedAt || !hasText(row.name)) throw new ContinuityReadFailure();
            return [{ ...scope, id: row.id, name: row.name, addedAt }];
          });
        },
        async actions() {
          guard();
          return legacyCollection(source.read().actionItems);
        },
        async names(ids) {
          guard();
          const requested = new Set(ids);
          return new Map(source.read().members.filter(member => requested.has(member.id)).map(member => [
            member.id, { fullName: member.fullName, roadName: member.roadName },
          ]));
        },
      };
    },
  });
}
