import { canSeeMember } from '../domain/access';
import { yearbookEdition } from '../domain/archiveYearbook';
import {
  buildClubYearReport,
  clubYearReportAllowed,
  CLUB_YEAR_REPORT_ACCOUNT,
} from '../domain/clubYearReport';
import type { Member, Position } from '../domain/types';
import type { HistoryEntry, Honour } from '../domain/social/history';
import { validateAnnualRow, type ReportValidation, type YearbookReportSource } from './clubYearReportSource';

interface AnnualDemoData {
  me: Member | null;
  positions: Position[];
  members: Member[];
  history: HistoryEntry[];
  honours: Honour[];
  ready: boolean;
}
function validateDemo(source: AnnualDemoData, today: string, year: number) {
  const fail = () => new Error('The complete club year could not be read.');
  const group = <T extends { id: string }>(rows: T[], check: (row: T) => void) => {
    if (!Array.isArray(rows)) throw fail();
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || seen.has(row.id)) throw fail();
      check(row);
      seen.add(row.id);
    }
  };
  if (source.ready !== true || !Array.isArray(source.positions) || source.positions.length > 10000)
    throw fail();
  validateAnnualRow(source.me, 'actor', 'demo', today);
  group(source.positions, (p) =>
    validateAnnualRow(
      {
        id: p.id,
        member_id: p.memberId,
        chapter_id: p.chapterId,
        role: p.role,
        started_on: p.startedOn,
        ended_on: p.endedOn,
        acting_until: p.actingUntil ?? null,
        covers: p.covers ?? null,
      },
      'positions',
      'demo',
      today,
    ),
  );
  group(source.members, (m) =>
    validateAnnualRow({ id: m.id, full_name: m.fullName, road_name: m.roadName }, 'names', 'demo', today),
  );
  group(source.history, (e) =>
    validateAnnualRow(
      {
        id: e.id,
        happened_on: e.happenedOn,
        precision: e.precision,
        title: e.title,
        story: e.story,
        added_by: e.addedBy === '' ? null : e.addedBy,
        archived_at: e.archivedAt,
      },
      'club_history',
      'demo',
      today,
    ),
  );
  group(source.honours, (h) =>
    validateAnnualRow(
      {
        id: h.id,
        year: h.year,
        name: h.name,
        honour: h.honour,
        member_id: h.memberId,
        added_by: h.addedBy === '' ? null : h.addedBy,
        note: h.note,
        archived_at: h.archivedAt,
      },
      'club_honours',
      'demo',
      today,
    ),
  );
  if (
    source.history.filter((e) => !e.archivedAt && e.happenedOn.startsWith(year + '-')).length > 10000 ||
    source.honours.filter((h) => !h.archivedAt && h.year === year).length > 10000
  )
    throw fail();
}
export function demoAnnualReport(
  memberId: string,
  source: AnnualDemoData,
  year: number,
  preparedOn: string,
  currentDay: string,
  strict: boolean,
) {
  if (!source.ready) throw new Error('The club history is still loading. Try the preview again.');
  if (strict) validateDemo(source, currentDay, year);
  const day = strict ? currentDay : preparedOn;
  const positions = source.positions.filter((p) => !p.actingUntil || p.actingUntil >= day);
  if (source.me?.id !== memberId || !clubYearReportAllowed(source.me, positions))
    throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
  let names = source.members;
  if (strict) {
    const referenced = new Set<string>();
    for (const e of source.history)
      if (!e.archivedAt && e.happenedOn.startsWith(year + '-')) referenced.add(e.addedBy);
    for (const h of source.honours)
      if (!h.archivedAt && h.year === year) {
        referenced.add(h.addedBy);
        if (h.memberId) referenced.add(h.memberId);
      }
    names = source.members.filter((m) => referenced.has(m.id) && canSeeMember(source.me, m, positions));
  }
  return buildClubYearReport(year, preparedOn, source.history, source.honours, names);
}
export function createClubYearReportDemoSource(
  memberId: string,
  read: () => AnnualDemoData,
  options: ReportValidation = {},
): YearbookReportSource {
  return {
    read: async (year, preparedOn, guard, currentDay = preparedOn) => {
      guard();
      const report = demoAnnualReport(
        memberId,
        read(),
        year,
        preparedOn,
        currentDay,
        options.validation === 'yearbook',
      );
      guard();
      return report;
    },
    readEdition: async (year, preparedOn, guard, currentDay = preparedOn) => {
      guard();
      if (options.validation !== 'yearbook') throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
      const source = read();
      const report = demoAnnualReport(memberId, source, year, preparedOn, currentDay, true);
      guard();
      return yearbookEdition(report, source.history);
    },
  };
}
