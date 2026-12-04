import { isAlbumId } from '../domain/albumExport';
import { isRealIsoDate } from '../domain/dates';
import { MAX_HISTORY_STORY, MAX_HISTORY_TITLE } from '../domain/social/history';
import type { HistoryRow } from './social/liveSocial';
export type CountedPage = {
  data: unknown;
  count: unknown;
  error: unknown;
};
export type HistoryPhase = 'loading' | 'ready' | 'error' | 'unavailable';
export class HistoryUnavailable extends Error {}
function complete(value: unknown): asserts value {
  if (!value) throw new Error('The complete history could not be read.');
}
/** The offset advances by accepted rows, including when the service caps a requested range. */
export async function readStrictCountedRows<T extends {
  id: string;
}>(page: (offset: number, size: number) => PromiseLike<CountedPage>, parse: (raw: unknown) => T, guard: () => void, {
  size,
  maxRows
}: {
  size: number;
  maxRows?: number;
}): Promise<T[]> {
  complete(Number.isSafeInteger(size) && size > 0 && (maxRows === undefined || Number.isSafeInteger(maxRows) && maxRows >= 0));
  const rows: T[] = [];
  let total: number | undefined;
  do {
    guard();
    const response = await page(rows.length, size);
    guard();
    if (response.error) {
      const code = (response.error as {
        code?: string;
      }).code;
      if (code === '42P01' || code === 'PGRST205') throw new HistoryUnavailable();
      throw new Error('History could not be loaded.');
    }
    const {
      count,
      data
    } = response;
    complete(response.error === null && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && (total === undefined || count === total) && (maxRows === undefined || count <= maxRows));
    total = count;
    complete(Array.isArray(data) && data.length <= size && data.length <= total - rows.length && (data.length || total === rows.length));
    for (const raw of data) {
      const row = parse(raw),
        previous = rows.at(-1);
      complete(typeof row.id === 'string' && row.id.length && (!previous || row.id > previous.id));
      rows.push(row);
    }
  } while (rows.length < total);
  guard();
  return rows;
}
export function parseHistoryRow(value: unknown, today: string): HistoryRow {
  complete(value && typeof value === 'object' && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  complete(
    isAlbumId(r.id, 'live') &&
      typeof r.happened_on === 'string' &&
      isRealIsoDate(r.happened_on) &&
      r.happened_on <= today &&
      (r.precision === 'year' || r.precision === 'month' || r.precision === 'day') &&
      typeof r.title === 'string' &&
      r.title.trim() &&
      [...r.title].length <= MAX_HISTORY_TITLE &&
      (r.story === null ||
        (typeof r.story === 'string' && r.story.length > 0 && [...r.story].length <= MAX_HISTORY_STORY)) &&
      (r.added_by === null || isAlbumId(r.added_by, 'live')) &&
      r.archived_at === null,
  );
  return {
    id: r.id,
    happened_on: r.happened_on,
    precision: r.precision,
    title: r.title,
    story: r.story,
    added_by: r.added_by,
    archived_at: null,
  };
}
