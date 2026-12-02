/** A whole chat message or one gallery item. The source breaks ties across their UUID tables. */
export interface PhotoCursor { createdAt: string; id: string; gallery: boolean }
export type PhotoBefore = PhotoCursor | string;

type CursorItem = {
  id: string; messageId: string; createdAt: string; gallery?: unknown; cursor?: PhotoCursor;
};

/** Keep the server's timestamp verbatim: Date.toISOString would discard PostgreSQL microseconds. */
export const photoCursorFor = (item: CursorItem): PhotoCursor => item.cursor ?? ({
  createdAt: item.createdAt, id: item.gallery ? item.id : item.messageId, gallery: !!item.gallery,
});
export const photoItemKey = (item: Pick<CursorItem, 'id' | 'gallery'>): string => `${item.gallery ? 'gallery' : 'chat'}:${item.id}`;

const fractionBeyondMilliseconds = (at: string): number =>
  Number((at.match(/\.(\d+)(?:Z|[+-]\d\d:?\d\d)$/i)?.[1] ?? '').padEnd(9, '0').slice(3, 9));
const compareTime = (a: string, b: string): number =>
  Date.parse(a) - Date.parse(b) || fractionBeyondMilliseconds(a) - fractionBeyondMilliseconds(b);

/** Ascending comparison, equivalent to PostgreSQL's (created_at, UUID, boolean) tuple. */
export function comparePhotoGroups(a: PhotoCursor, b: PhotoCursor): number {
  return compareTime(a.createdAt, b.createdAt) || (a.id > b.id ? 1 : a.id < b.id ? -1 : 0) || Number(a.gallery) - Number(b.gallery);
}
export const photoGroupBefore = (group: PhotoCursor, before?: PhotoBefore): boolean =>
  !before || (typeof before === 'string' ? compareTime(group.createdAt, before) < 0 : comparePhotoGroups(group, before) < 0);

export function appendPhotoPage<T extends Pick<CursorItem, 'id' | 'gallery'>>(current: T[], older: T[]): T[] {
  const seen = new Set(current.map(photoItemKey));
  return [...current, ...older.filter((item) => {
    const key = photoItemKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  })];
}

/** Legacy timestamp callers keep their original API; the gallery screen always uses complete cursors. */
export function photoPageRequest(before?: PhotoBefore): { name: string; args: Record<string, unknown> } {
  return typeof before === 'string'
    ? { name: 'club_photos', args: { p_before: before, p_limit: 60 } }
    : { name: 'club_photos_page', args: {
      p_before: before?.createdAt ?? null, p_before_id: before?.id ?? null,
      p_before_gallery: before?.gallery ?? null, p_limit: 60,
    } };
}
