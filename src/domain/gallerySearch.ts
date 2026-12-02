import type { Member } from './types';

export const GALLERY_QUERY_MAX = 100;
export interface GallerySearch { query: string; year: number | null; rideId: string | null; authorId: string | null }
export type AlbumSearch = Pick<GallerySearch, 'query' | 'year'>;
export interface AlbumCursor { startsAt: string; id: string }

export const cleanGallerySearch = (search: Partial<GallerySearch>): GallerySearch => ({
  query: (search.query ?? '').trim().replace(/\s+/g, ' ').slice(0, GALLERY_QUERY_MAX),
  year: Number.isInteger(search.year) && search.year! >= 1 && search.year! <= 9999 ? search.year! : null,
  rideId: search.rideId || null,
  authorId: search.authorId || null,
});

/** Literal keywords, all required, case insensitive. No wildcard or regular-expression syntax. */
export function galleryWordsMatch(text: string, query: string): boolean {
  const haystack = text.toLowerCase();
  return cleanGallerySearch({ query }).query.toLowerCase().split(' ').every((word) => haystack.includes(word));
}

/** Never fetch or invent an identity to label an author missing from the caller's member list. */
export function contributorChoices(ids: string[], members: Pick<Member, 'id' | 'roadName' | 'fullName'>[]): { id: string; name: string }[] {
  const eligible = new Set(ids);
  return members.filter((member) => eligible.has(member.id)).flatMap((member) => {
    const name = member.roadName?.trim() || member.fullName?.trim() || '';
    return name ? [{ id: member.id, name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
