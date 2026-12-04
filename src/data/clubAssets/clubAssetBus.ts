import { latestReading } from '../../domain/busLog';
import type { BusKm, ClubData } from '../../domain/types';
import { validDay, validKm, type Meter } from './clubAssetContract';

// PostgreSQL's BC years count backwards, without a year zero. The month and day still count forwards.
function dateParts(text: string): readonly [number, number, number] | null {
  if (text === 'infinity' || text === '-infinity') return [text === 'infinity' ? Infinity : -Infinity, 0, 0];
  const match = /^(\d{4,7})-(\d\d)-(\d\d)( BC)?$/u.exec(text);
  return match ? [match[4] ? 1 - Number(match[1]) : Number(match[1]), Number(match[2]), Number(match[3])] : null;
}
function compare<T extends number | string | bigint>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
// Compare PostgreSQL timestamptz instants at microsecond precision, including numeric offsets.
function loggedInstant(raw: string): bigint | null {
  const m = /^(\d{4,7})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(?:Z|([+-])(\d\d)(?::?(\d\d))?(?::?(\d\d))?)( BC)?$/u.exec(raw);
  if (!m) return null;
  const month = Number(m[2]), calendarYear = m[12] ? 1 - Number(m[1]) : Number(m[1]);
  // March-based Gregorian year makes leap days the final day of each four-year cycle.
  const y = calendarYear - (month <= 2 ? 1 : 0);
  const days = 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) +
    Math.floor((153 * (month <= 2 ? month + 9 : month - 3) + 2) / 5) + Number(m[3]) - 1;
  const offset = (m[8] === '-' ? -1 : 1) * (Number(m[9] ?? 0) * 3600 + Number(m[10] ?? 0) * 60 + Number(m[11] ?? 0));
  const seconds = days * 86400 + Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6]) - offset;
  return BigInt(seconds) * 1000000n + BigInt((m[7] ?? '').padEnd(6, '0'));
}
function compareLogged(a: string, b: string): number {
  if (a === b) return 0;
  if (a === 'infinity' || b === '-infinity') return 1;
  if (b === 'infinity' || a === '-infinity') return -1;
  const first = loggedInstant(a), second = loggedInstant(b);
  return first !== null && second !== null ? compare(first, second) : 0;
}
function compareReadings(a: BusKm, b: BusKm, ad: readonly number[], bd: readonly number[]) {
  return compare(ad[0], bd[0]) || compare(ad[1], bd[1]) || compare(ad[2], bd[2]) || compare(a.km, b.km) ||
    compareLogged(a.loggedAt, b.loggedAt) || compare(a.id, b.id);
}
export function busMeter(data: ClubData): Meter | null {
  const rows = (data.busKm ?? []).filter(row => row.struckAt === null);
  let winner: BusKm | undefined;
  if (rows.every(row => validDay(row.readOn))) {
    // At equal date and km every further tiebreak yields the same public meter.
    winner = latestReading(data);
  } else {
    let best: readonly number[] = [];
    for (const row of rows) {
      const parts = dateParts(row.readOn);
      if (!parts) return null;
      if (!winner || compareReadings(row, winner, parts, best) > 0) {
        winner = row;
        best = parts;
      }
    }
  }
  return winner && validDay(winner.readOn) && validKm(winner.km) ? { km: winner.km, on: winner.readOn } : null;
}
