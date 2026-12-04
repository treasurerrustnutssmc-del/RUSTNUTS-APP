import { yearbookEdition, type YearbookEdition } from '../domain/archiveYearbook';
import { isAlbumId, isAlbumInstant, type AlbumMode } from '../domain/albumExport';
import { ROLE_LABEL, STATUS_LABEL } from '../domain/labels';
import { isRealIsoDate } from '../domain/dates';
import {
  FIRST_YEAR,
  MAX_HISTORY_TITLE,
  MAX_HISTORY_STORY,
  MAX_HONOUR,
  MAX_HONOUR_NAME,
  MAX_HONOUR_NOTE,
} from '../domain/social/history';
import { parseHistoryRow, readStrictCountedRows } from './strictHistoryRows';
import type { Member, Position } from '../domain/types';
import {
  buildClubYearReport,
  clubYearReportAllowed,
  CLUB_YEAR_REPORT_ACCOUNT,
  type ClubYearReport,
  type ClubYearReportName,
} from '../domain/clubYearReport';
import { toHistory, toHonours, type HistoryRow, type HonourRow } from './social/liveSocial';
export interface ClubYearReportQuery {
  table: 'members' | 'positions' | 'club_history' | 'club_honours';
  columns: string;
  equals?: Record<string, string | number>;
  nulls?: string[];
  gte?: Record<string, string>;
  lt?: Record<string, string>;
  ids?: string[];
  offset: number;
  limit: number;
}
export type ClubYearReportReader = (
  query: ClubYearReportQuery,
) => Promise<{ rows: unknown; count: number | null }>;
export interface ClubYearReportSource {
  read(year: number, preparedOn: string, guard: () => void, currentDay?: string): Promise<ClubYearReport>;
}
export interface YearbookReportSource extends ClubYearReportSource {
  readEdition(
    year: number,
    preparedOn: string,
    guard: () => void,
    currentDay?: string,
  ): Promise<YearbookEdition>;
}
const incomplete = () =>
  new Error('The complete club year could not be read. Refresh the preview and try again.');
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export interface ReportValidation {
  validation?: 'yearbook';
}
type AnnualTable = 'actor' | 'positions' | 'club_history' | 'club_honours' | 'names';
function requireField(condition: unknown): asserts condition {
  if (!condition) throw incomplete();
}
const words = (v: unknown, limit = Infinity) =>
  typeof v === 'string' && v.trim().length > 0 && [...v].length <= limit;
const optionalWords = (v: unknown, limit = Infinity) =>
  v === null || (typeof v === 'string' && [...v].length <= limit);
const date = (v: unknown): v is string => typeof v === 'string' && isRealIsoDate(v);

/** Validate the consumed fields before projections turn null recorders into empty strings or filter by year. */
export function validateAnnualRow(raw: unknown, table: AnnualTable, mode: AlbumMode, today: string) {
  requireField(raw !== null && typeof raw === 'object' && !Array.isArray(raw));
  const row = raw as Record<string, unknown>;
  const id = (v: unknown) => isAlbumId(v, mode);
  const nullableId = (v: unknown) => v === null || id(v);
  requireField(isAlbumId(row.id, mode));
  if (table === 'actor')
    requireField(
      typeof row.status === 'string' &&
        Object.hasOwn(STATUS_LABEL, row.status) &&
        ['pending', 'approved', 'declined', 'suspended'].includes(String(row.approval)) &&
        typeof row.approval === 'string',
    );
  if (table === 'names') requireField(words(row.full_name) && optionalWords(row.road_name));
  if (table === 'positions')
    requireField(
      id(row.member_id) &&
        nullableId(row.chapter_id) &&
        typeof row.role === 'string' &&
        Object.hasOwn(ROLE_LABEL, row.role) &&
        date(row.started_on) &&
        (row.ended_on === null || date(row.ended_on)) &&
        (row.acting_until === null || date(row.acting_until)) &&
        nullableId(row.covers),
    );
  if (table === 'club_history' || table === 'club_honours') {
    requireField(
      nullableId(row.added_by) &&
        (row.archived_at === null ||
          (mode === 'demo' && (date(row.archived_at) || isAlbumInstant(row.archived_at)))),
    );
    if (table === 'club_history') {
      if (mode === 'live') parseHistoryRow(raw, today);
      else
        requireField(
          date(row.happened_on) &&
            row.happened_on <= today &&
            ['day', 'month', 'year'].includes(String(row.precision)) &&
            typeof row.precision === 'string' &&
            words(row.title, MAX_HISTORY_TITLE) &&
            optionalWords(row.story, MAX_HISTORY_STORY),
        );
    } else
      requireField(
        typeof row.year === 'number' &&
          Number.isInteger(row.year) &&
          row.year >= FIRST_YEAR &&
          row.year <= Number(today.slice(0, 4)) &&
          nullableId(row.member_id) &&
          optionalWords(row.name, MAX_HONOUR_NAME) &&
          words(row.honour, MAX_HONOUR) &&
          optionalWords(row.note, MAX_HONOUR_NOTE),
      );
  }
  return { ...row, id: row.id };
}
export function createClubYearReportSource(
  options: ReportValidation & { member: Member; open(guard: () => void): Promise<ClubYearReportReader> },
): YearbookReportSource {
  const inputs = async (year: number, preparedOn: string, guard: () => void, currentDay = preparedOn) => {
    guard();
    const reader = await options.open(guard);
    guard();
    async function all<T extends { id: string }>(
      query: Omit<ClubYearReportQuery, 'offset' | 'limit'>,
    ): Promise<T[]> {
      if (options.validation === 'yearbook') {
        const table = query.table === 'members' ? (query.ids ? 'names' : 'actor') : query.table;
        return readStrictCountedRows(
          async (offset, limit) => {
            const page = await reader({ ...query, offset, limit });
            return { data: page.rows, count: page.count, error: null };
          },
          (raw) => {
            const row: Record<string, unknown> & { id: string } = validateAnnualRow(
              raw,
              table,
              'live',
              currentDay,
            );
            if (table === 'actor') requireField(row.id === options.member.id);
            if (table === 'names') requireField(query.ids?.includes(row.id));
            if (table === 'club_history')
              requireField(typeof row.happened_on === 'string' && row.happened_on.startsWith(year + '-'));
            if (table === 'club_honours') requireField(row.year === year);
            return row as T;
          },
          guard,
          { size: 200, maxRows: 10000 },
        );
      }
      const rows: T[] = [];
      const ids = new Set<string>();
      let total: number | undefined;
      do {
        guard();
        const page = await reader({ ...query, offset: rows.length, limit: 200 });
        guard();
        if (
          page.count === null ||
          !Number.isInteger(page.count) ||
          page.count < 0 ||
          (total !== undefined && total !== page.count) ||
          page.count > 10000
        )
          throw incomplete();
        total = page.count;
        if (!Array.isArray(page.rows) || (!page.rows.length && rows.length < total)) throw incomplete();
        for (const raw of page.rows) {
          const row = raw as T;
          if (!row || typeof row.id !== 'string' || ids.has(row.id)) throw incomplete();
          ids.add(row.id);
          rows.push(clone(row));
        }
        if (rows.length > total) throw incomplete();
      } while (rows.length < total);
      return rows;
    }
    async function authorize() {
      const members = await all<{ id: string; approval: Member['approval']; status: Member['status'] }>({
        table: 'members',
        columns: 'id,approval,status',
        equals: { id: options.member.id },
      });
      const rows = await all<{
        id: string;
        member_id: string;
        chapter_id: string | null;
        role: Position['role'];
        started_on: string;
        ended_on: string | null;
        acting_until: string | null;
        covers: string | null;
      }>({
        table: 'positions',
        columns: 'id,member_id,chapter_id,role,started_on,ended_on,acting_until,covers',
      });
      const positions: Position[] = rows.map((p) => ({
        id: p.id,
        memberId: p.member_id,
        chapterId: p.chapter_id,
        role: p.role,
        startedOn: p.started_on,
        endedOn: p.ended_on,
        actingUntil: p.acting_until,
        covers: p.covers,
      }));
      // Acting powers expire after their inclusive last club day, as settleActing does.
      const currentPositions = positions.filter(
        (p) =>
          !p.actingUntil || p.actingUntil >= (options.validation === 'yearbook' ? currentDay : preparedOn),
      );
      const own = members.find((m) => m.id === options.member.id);
      if (
        !own ||
        !clubYearReportAllowed(
          { ...options.member, approval: own.approval, status: own.status },
          currentPositions,
        )
      )
        throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
      guard();
    }
    await authorize();
    guard();
    const entries = toHistory(
      await all<HistoryRow>({
        table: 'club_history',
        columns: 'id,happened_on,precision,title,story,added_by,archived_at',
        gte: { happened_on: `${year}-01-01` },
        lt: { happened_on: `${year + 1}-01-01` },
        nulls: ['archived_at'],
      }),
    );
    const honours = toHonours(
      await all<HonourRow>({
        table: 'club_honours',
        columns: 'id,member_id,name,honour,year,note,added_by,archived_at',
        equals: { year },
        nulls: ['archived_at'],
      }),
    );
    const referenced = [
      ...new Set(
        [...entries.map((e) => e.addedBy), ...honours.flatMap((h) => [h.addedBy, h.memberId])].filter(
          (id): id is string => !!id,
        ),
      ),
    ].sort();
    const names: ClubYearReportName[] = [];
    for (let offset = 0; offset < referenced.length; offset += 100) {
      const rows = await all<{ id: string; full_name: string; road_name: string | null }>({
        table: 'members',
        columns: 'id,full_name,road_name',
        ids: referenced.slice(offset, offset + 100),
      });
      names.push(...rows.map((n) => ({ id: n.id, fullName: n.full_name, roadName: n.road_name })));
    }
    await authorize();
    guard();
    return { report: buildClubYearReport(year, preparedOn, entries, honours, names), entries };
  };
  return {
    read: async (...args) => (await inputs(...args)).report,
    readEdition: async (...args) => {
      requireField(options.validation === 'yearbook');
      const { report, entries } = await inputs(...args);
      args[2]();
      return yearbookEdition(report, entries);
    },
  };
}
