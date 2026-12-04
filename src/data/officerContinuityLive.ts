import { isApprovedMember } from '../domain/access';
import { isRealIsoDate } from '../domain/dates';
import { isChapterless, ROLE_ORDER } from '../domain/labels';
import { CONTINUITY_ROW_LIMIT, continuityId, continuityTimestamp, type ContinuityDigest, type ContinuityMember } from '../domain/officerContinuity';
import type { ActionItem, Member, Position, PositionRole } from '../domain/types';
import type { GuardedAuthStorage } from './guardedAuthStorage';
import type { createLiveHomeSafeLifetime } from './homeSafeLifetime';
import { homeSafeTransport } from './homeSafeLive';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';
import {
  ContinuityRetired, createOfficerContinuityReader, type ContinuityChapter, type ContinuityFile,
  type ContinuityGuard, type ContinuityName, type ContinuitySources, type OfficerContinuityReader,
} from './officerContinuitySource';

type SessionResponse = {
  data: { session: { user: { id: string }; access_token: string } | null };
  error: unknown;
};
export interface OfficerContinuityLiveOptions {
  url: string;
  key: string;
  /** Pass the current account owner's ID and the mounted LiveHomeSafeLifetime. */
  ownerId(): string | null;
  lifetime: Pick<ReturnType<typeof createLiveHomeSafeLifetime>,
    'captureIdentity' | 'captureSessionIdentity' | 'subscribeIdentity' | 'onErase'>;
  /** Production supplies accountAuthStorage and () => supabase().auth. */
  storage(): GuardedAuthStorage;
  auth(): { getSession(): Promise<SessionResponse> };
  fetcher?: typeof fetch;
  digest?: ContinuityDigest;
  now?: () => string;
}

const PAGE_SIZE = 200;
// A name lookup's IN filter stays well within ordinary request URL limits.
const NAME_BATCH = 100;
const APPROVALS: readonly Member['approval'][] = ['approved', 'pending', 'declined', 'suspended'];
const STATUSES: readonly Member['status'][] = ['introduced', 'fng', 'full', 'nomad', 'supporter', 'family', 'legacy'];

class InvalidContinuityLiveResponse extends Error {}
function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new InvalidContinuityLiveResponse();
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  const normalized = continuityId(value, 'live');
  if (!normalized) throw new InvalidContinuityLiveResponse();
  return normalized;
}
function text(value: unknown, required = true): string {
  if (typeof value !== 'string' || (required && value.trim() === '')) throw new InvalidContinuityLiveResponse();
  return value;
}
const nullable = <T>(raw: unknown, decode: (value: unknown) => T): T | null => raw === null ? null : decode(raw);

function date(raw: unknown): string {
  if (typeof raw !== 'string' || !isRealIsoDate(raw)) throw new InvalidContinuityLiveResponse();
  return raw;
}

function timestamp(raw: unknown): string {
  const instant = continuityTimestamp(raw);
  if (!instant) throw new InvalidContinuityLiveResponse();
  return instant;
}

function oneOf<T>(raw: unknown, values: readonly T[]): T {
  if (!values.includes(raw as T)) throw new InvalidContinuityLiveResponse();
  return raw as T;
}

function memberRow(raw: unknown): ContinuityMember {
  const row = record(raw);
  return { id: id(row.id), chapterId: id(row.chapter_id), approval: oneOf(row.approval, APPROVALS), status: oneOf(row.status, STATUSES) };
}
function chapterRow(raw: unknown): ContinuityChapter {
  const row = record(raw);
  return { id: id(row.id), name: text(row.name) };
}
function positionRow(raw: unknown): Position {
  const row = record(raw);
  const result = {
    id: id(row.id), memberId: id(row.member_id), chapterId: nullable(row.chapter_id, id), role: oneOf(row.role, ROLE_ORDER),
    startedOn: date(row.started_on), endedOn: nullable(row.ended_on, date),
    actingUntil: nullable(row.acting_until, date), covers: nullable(row.covers, id),
  };
  const { role, chapterId, startedOn, endedOn, actingUntil, covers } = result;
  if (isChapterless(role) !== (chapterId === null) || (endedOn !== null && endedOn < startedOn)
    || (actingUntil !== null && (actingUntil < startedOn || chapterId === null))
    || (covers !== null && (actingUntil === null || covers === result.id))) throw new InvalidContinuityLiveResponse();
  return result;
}
function fileRow(raw: unknown): ContinuityFile {
  const row = record(raw);
  return {
    id: id(row.id), chapterId: nullable(row.chapter_id, id), role: nullable<PositionRole>(row.role, role => oneOf(role, ROLE_ORDER)),
    name: text(row.name), addedAt: timestamp(row.added_at),
  };
}
function nameRow(raw: unknown): ContinuityName & { id: string } {
  const row = record(raw);
  return { id: id(row.id), fullName: text(row.full_name, false), roadName: nullable(row.road_name, name => text(name, false)) };
}
function actionRows(raw: unknown): ActionItem[] {
  const { action_items: actions } = record(raw);
  if (!Array.isArray(actions) || actions.length > CONTINUITY_ROW_LIMIT) throw new InvalidContinuityLiveResponse();
  const seen = new Set<string>();
  return actions.map(rawRow => {
    const row = record(rawRow);
    const rowId = id(row.id);
    if (seen.has(rowId)) throw new InvalidContinuityLiveResponse();
    seen.add(rowId);
    return {
      id: rowId, chapterId: nullable(row.chapter_id, id), meetingId: nullable(row.meeting_id, id),
      title: text(row.title), ownerId: id(row.owner_id), dueOn: nullable(row.due_on, date), doneOn: nullable(row.done_on, date),
    };
  });
}

/** The SDK user field and the subject carried by the pinned token must both name the reader. */
function bearerSubject(token: string): unknown {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload))?.sub;
  } catch { return null; }
}

type QueryEnvelope = { data: unknown; error: unknown; count: number | null };
type PageRead = (start: number, end: number) => PromiseLike<QueryEnvelope>;

/** The SDK normally keeps only the total. Check the returned interval while it is still available. */
function assertCountedRange(input: RequestInfo | URL, response: Response) {
  const query = new URL(input instanceof Request ? input.url : String(input)).searchParams;
  const offset = Number(query.get('offset') ?? NaN), limit = Number(query.get('limit') ?? NaN);
  const range = response.headers.get('Content-Range');
  const totalPart = range?.split('/')[1];
  const total = totalPart && /^\d+$/.test(totalPart) ? Number(totalPart) : NaN;
  if (!Number.isSafeInteger(total) || total < 0 || total > CONTINUITY_ROW_LIMIT
    || !Number.isSafeInteger(offset) || offset < 0 || limit !== PAGE_SIZE) throw new InvalidContinuityLiveResponse();
  if (total === 0 && offset === 0 && range === '*/0') return;
  const size = Math.min(limit, total - offset);
  if (size <= 0 || range !== offset + '-' + (offset + size - 1) + '/' + total) throw new InvalidContinuityLiveResponse();
}

async function readCounted<Row extends { id: string }>(guard: ContinuityGuard, read: PageRead, decode: (raw: unknown) => Row): Promise<Row[]> {
  const rows: Row[] = [];
  let total: number | null = null, last: string | null = null;
  do {
    const start = rows.length;
    guard();
    const response = await read(start, start + PAGE_SIZE - 1);
    guard();
    const count = response?.count;
    if (response?.error !== null || !Array.isArray(response.data) || typeof count !== 'number' || !Number.isInteger(count)
      || count < 0 || count > CONTINUITY_ROW_LIMIT || (total !== null && total !== count)
      || response.data.length !== Math.min(PAGE_SIZE, count - start)) {
      throw new InvalidContinuityLiveResponse();
    }
    total = count;
    for (const payload of response.data) {
      const row = decode(payload);
      // Stable ascending UUID order also rejects duplicate IDs within/across pages.
      if (last !== null && row.id <= last) throw new InvalidContinuityLiveResponse();
      last = row.id;
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}

type LiveClient = ReturnType<typeof homeSafeTransport>;
function liveSources(client: LiveClient, owner: string, guard: ContinuityGuard, pinned: ContinuityGuard): ContinuitySources {
  return {
    guard: pinned,
    async authority(folder) {
      const members = await readCounted(guard, (from, to) => client.from('members')
        .select('id,chapter_id,approval,status', { count: 'exact' }).eq('id', owner).order('id').range(from, to), memberRow);
      const member = members[0] ?? null;
      if (members.length > 1 || (member && member.id !== owner)) throw new InvalidContinuityLiveResponse();
      if (!isApprovedMember(member as Member | null)) return { member, chapter: null, positions: [], day: {} };
      let chapter = null;
      if (folder.chapterId !== null) {
        const chapterId = folder.chapterId;
        const matches = await readCounted(guard, (from, to) => client.from('chapters')
          .select('id,name', { count: 'exact' }).eq('id', chapterId).order('id').range(from, to), chapterRow);
        if (matches.length !== 1 || matches[0].id !== chapterId) throw new InvalidContinuityLiveResponse();
        chapter = matches[0];
      }
      const positions = await readCounted(guard, (from, to) => client.from('positions')
        .select('id,member_id,chapter_id,role,started_on,ended_on,acting_until,covers', { count: 'exact' }).order('id').range(from, to), positionRow);
      return { member, chapter, positions, day: {} };
    },
    files(folder) {
      return readCounted(guard, (from, to) => {
        const query = client.from('board_files').select('id,chapter_id,role,name,added_at', { count: 'exact' });
        if (folder.chapterId === null) query.is('chapter_id', null);
        else query.eq('chapter_id', folder.chapterId);
        if (folder.role === null) query.is('role', null);
        else query.eq('role', folder.role);
        return query.order('id').range(from, to);
      }, fileRow);
    },
    async actions() {
      guard();
      const result = await client.rpc('club_business');
      guard();
      if (result?.error !== null) throw new InvalidContinuityLiveResponse();
      return actionRows(result.data);
    },
    async names(ids) {
      const names = new Map<string, ContinuityName>();
      for (let from = 0; from < ids.length; from += NAME_BATCH) {
        const wanted = ids.slice(from, from + NAME_BATCH);
        const matches = await readCounted(guard, (start, to) => client.from('members')
          .select('id,full_name,road_name', { count: 'exact' }).in('id', wanted).order('id').range(start, to), nameRow);
        for (const { id, fullName, roadName } of matches) {
          if (!wanted.includes(id) || names.has(id)) throw new InvalidContinuityLiveResponse();
          names.set(id, { fullName, roadName });
        }
      }
      return names;
    },
  };
}

export function createLiveOfficerContinuityReader({
  url, key, ownerId, lifetime, storage: getStorage, auth, fetcher, digest, now,
}: OfficerContinuityLiveOptions): OfficerContinuityReader {
  return createOfficerContinuityReader({
    dataset: 'live', digest, now,
    subscribe(listener) {
      const stopIdentity = lifetime.subscribeIdentity(listener), stopErase = lifetime.onErase(listener);
      return () => { stopIdentity(); stopErase(); };
    },
    async open(callerGuard) {
      const owner = ownerId();
      if (owner === null || continuityId(owner, 'live') !== owner) throw new InvalidContinuityLiveResponse();
      const storage = getStorage(), storageCurrent = storage.capture();
      const mounted = lifetime.captureIdentity(), mountedSession = lifetime.captureSessionIdentity();
      const sessionRevision = storage.sessionIdentity.revision();
      if (!mounted() || !mountedSession()) throw new InvalidContinuityLiveResponse();

      const assertSession = () => {
        if (ownerId() !== owner || !mounted() || !mountedSession()
          || storage.sessionIdentity.revision() !== sessionRevision) throw new ContinuityRetired();
        try { storageCurrent(); } catch { throw new ContinuityRetired(); }
      };
      const guardSession = () => { callerGuard(); assertSession(); };
      const checked = await (async () => {
        guardSession();
        try { return await auth().getSession(); } finally { guardSession(); }
      })();
      const session = checked?.data?.session;
      const token = session?.access_token;
      const sessionId = liveSessionIdFromAccessToken(token);
      if (checked?.error !== null || session?.user.id !== owner || typeof token !== 'string'
        || sessionId === null || bearerSubject(token) !== owner || !storage.sessionIdentity.matches(owner, sessionId)) throw new InvalidContinuityLiveResponse();

      const bearer = 'Bearer ' + token;
      const headers = new Headers({ Authorization: bearer });
      const assertBearer = (actual: Headers) => {
        assertSession();
        if (actual.get('Authorization') !== bearer || !storage.sessionIdentity.matches(owner, sessionId)) throw new ContinuityRetired();
        try { storage.assertBearer(actual); } catch { throw new ContinuityRetired(); }
      };
      const pinned = () => assertBearer(headers);
      const guard = () => { callerGuard(); pinned(); };
      guard();
      const client = homeSafeTransport(url, key, token, actual => {
        callerGuard();
        assertBearer(actual);
      }, async (input, init) => {
        const actual = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        try {
          const response = await (fetcher ?? fetch)(input, init);
          if (response.ok && actual.get('Prefer')?.includes('count=exact')) assertCountedRange(input, response);
          return response;
        } finally {
          callerGuard();
          assertBearer(actual);
        }
      });
      return liveSources(client, owner, guard, pinned);
    },
  });
}
