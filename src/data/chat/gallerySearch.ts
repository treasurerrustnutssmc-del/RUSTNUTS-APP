import { memberProblem, readProblem, withParent } from '../../domain/chat';
import type { Album } from '../../domain/gallery';
import { canReadGalleryItem } from '../../domain/galleryRemoval';
import { cleanGallerySearch, galleryWordsMatch, type AlbumCursor, type AlbumSearch, type GallerySearch } from '../../domain/gallerySearch';
import { melbourneDate } from '../../domain/rides';
import type { ClubData, Member } from '../../domain/types';
import type { FeedItem, RideWall } from './chatContext';
import { galleryFeedItem } from './chatList';
import type { ChatData } from './demoChatActions';
import { comparePhotoGroups, photoGroupBefore, type PhotoCursor } from './photoCursor';

export interface GalleryPage<T, C> { items: T[]; total: number; nextCursor: C | null }
export type GalleryPhotoPage = GalleryPage<FeedItem, PhotoCursor>;
export type RideAlbumPage = GalleryPage<RideWall, AlbumCursor>;
export interface GallerySearchOptions { postedYears: number[]; rideYears: number[]; rides: Album[]; authorIds: string[] }
interface Group extends PhotoCursor { authorId: string; rideId: string | null; text: string; items: FeedItem[] }
const yearOf = (at: string) => Number(melbourneDate(at).slice(0, 4));
const pageLimit = (limit: number, fallback: number) => Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 200) : fallback;
const descending = (a: Group, b: Group) => comparePhotoGroups(b, a);

/** Eligibility precedes every filter, option and total. Mirrors private.gallery_search_groups. */
function groupsFor(chat: ChatData, club: ClubData, me: Member | null): Group[] {
  if (!me || memberProblem(me)) return [];
  const blocked = new Set(chat.blocks.filter((block) => block.blockerId === me.id).map((block) => block.blockedId));
  const conversations = chat.conversations.map((conv) => withParent(conv, chat.conversations)!);
  const groups: Group[] = [];
  for (const message of chat.messages) {
    const conv = conversations.find((candidate) => candidate.id === message.conversationId);
    if (!conv || conv.kind === 'direct' || conv.parent?.kind === 'direct' || readProblem(me, conv, club) || message.removedAt || blocked.has(message.authorId)) continue;
    const cursor: PhotoCursor = { id: message.id, createdAt: message.createdAt, gallery: false };
    const items = message.media.filter((item) => item.kind === 'photo' || item.kind === 'video')
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
      .map((item): FeedItem => ({ ...item, conversationId: conv.id, authorId: message.authorId, createdAt: message.createdAt, cursor }));
    if (!items.length) continue;
    const ride = club.rides.find((candidate) => candidate.id === conv.rideId);
    groups.push({ ...cursor, authorId: message.authorId, rideId: conv.rideId,
      text: [message.body, ride?.title, ride?.location].filter(Boolean).join(' '), items });
  }
  for (const item of chat.gallery ?? []) {
    if (!canReadGalleryItem(me, item, chat.blocks,
      (chat.reportedGalleryIds ?? []).map(targetId => ({ kind: 'gallery_media', targetId })), true)) continue;
    const cursor: PhotoCursor = { id: item.id, createdAt: item.createdAt, gallery: true };
    const ride = club.rides.find((candidate) => candidate.id === item.rideId);
    groups.push({ ...cursor, authorId: item.uploadedBy ?? '', rideId: item.rideId,
      text: [item.caption, ride?.title, ride?.location].filter(Boolean).join(' '), items: [{ ...galleryFeedItem(item), cursor }] });
  }
  return groups.sort(descending);
}

export function gallerySearchFrom(chat: ChatData, club: ClubData, me: Member | null, input: Partial<GallerySearch>, before?: PhotoCursor, limit = 60): GalleryPhotoPage {
  const search = cleanGallerySearch(input);
  const matches = groupsFor(chat, club, me).filter((group) =>
    (!search.year || yearOf(group.createdAt) === search.year) && (!search.rideId || group.rideId === search.rideId)
    && (!search.authorId || group.authorId === search.authorId) && galleryWordsMatch(group.text, search.query));
  const remaining = matches.filter((group) => photoGroupBefore(group, before));
  const items: FeedItem[] = [];
  let used = 0;
  for (const group of remaining) {
    if (items.length >= pageLimit(limit, 60)) break;
    items.push(...group.items);
    used++;
  }
  const last = remaining[used - 1];
  return { items, total: matches.reduce((n, group) => n + group.items.length, 0),
    nextCursor: last && used < remaining.length ? { createdAt: last.createdAt, id: last.id, gallery: last.gallery } : null };
}

function albumsFor(chat: ChatData, club: ClubData, me: Member | null, today: string): RideWall[] {
  if (!me || memberProblem(me)) return [];
  const groups = groupsFor(chat, club, me);
  return club.rides.filter((ride) => melbourneDate(ride.startsAt) <= today).flatMap((ride): RideWall[] => {
    const media = groups.filter((group) => group.rideId === ride.id).flatMap((group) => group.items);
    if (ride.cancelledAt && !media.length) return [];
    return [{ ride, chatId: chat.conversations.find((conv) => conv.kind === 'ride' && conv.rideId === ride.id)?.id ?? null,
      count: media.length, cover: media[0] ?? null }];
  }).sort((a, b) => comparePhotoGroups(
    { createdAt: b.ride.startsAt, id: b.ride.id, gallery: false }, { createdAt: a.ride.startsAt, id: a.ride.id, gallery: false }));
}

export function rideAlbumsFrom(chat: ChatData, club: ClubData, me: Member | null, input: Partial<AlbumSearch>, today: string, before?: AlbumCursor, limit = 30): RideAlbumPage {
  const search = cleanGallerySearch(input);
  const matches = albumsFor(chat, club, me, today).filter(({ ride }) => (!search.year || yearOf(ride.startsAt) === search.year)
    && galleryWordsMatch([ride.title, ride.location].filter(Boolean).join(' '), search.query));
  const remaining = matches.filter(({ ride }) => !before || photoGroupBefore({ createdAt: ride.startsAt, id: ride.id, gallery: false },
    { createdAt: before.startsAt, id: before.id, gallery: false }));
  const items = remaining.slice(0, pageLimit(limit, 30));
  const last = items[items.length - 1];
  return { items, total: matches.length, nextCursor: last && remaining.length > items.length ? { startsAt: last.ride.startsAt, id: last.ride.id } : null };
}

export function galleryOptionsFrom(chat: ChatData, club: ClubData, me: Member | null, today: string): GallerySearchOptions {
  const groups = groupsFor(chat, club, me);
  const albums = albumsFor(chat, club, me, today);
  const rideIds = new Set(groups.map((group) => group.rideId));
  return {
    postedYears: [...new Set(groups.map((group) => yearOf(group.createdAt)))].sort((a, b) => b - a),
    rideYears: [...new Set(albums.map(({ ride }) => yearOf(ride.startsAt)))].sort((a, b) => b - a),
    rides: club.rides.filter((ride) => rideIds.has(ride.id)).sort((a, b) => b.startsAt.localeCompare(a.startsAt) || b.id.localeCompare(a.id)),
    authorIds: [...new Set(groups.map((group) => group.authorId).filter(Boolean))].sort(),
  };
}
