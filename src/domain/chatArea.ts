// Chat colours (docs/superpowers/specs/2026-12-01-chat-colours-design.md). Each chat takes the ride
// colour of the area it's about, so West chats look like West rides and North like North. Whole-club
// chats (and Rustnuts ride chats) are grey, and anything to do with the NEC is gold (Jeff, 1 Dec 2026).

import { chatAreaColors, colors } from '../brand';
import { canRunGroups, myGroupProblem, type Conversation } from './chat';
import { RIDE_CATEGORIES, RIDE_CATEGORY_LABEL } from './labels';
import type { ClubData, Member, Ride, RideCategory } from './types';

export type ChatArea = RideCategory | 'nec';

/** The colours the board can give a group: the ride colours, Rustnuts first. */
export const GROUP_AREAS: RideCategory[] = ['club', ...RIDE_CATEGORIES.filter((c) => c !== 'club')];

/** Chats call the club colour "Whole club" (it's grey there, not the white of Rustnuts rides). */
export const CHAT_AREA_LABEL: Record<ChatArea, string> = { ...RIDE_CATEGORY_LABEL, club: 'Whole club', nec: 'NEC' };

export function chatAreaColor(area: ChatArea): { bg: string; fg: string } {
  return chatAreaColors[area];
}

/** The chat's send and voice button: its area's colour (Jeff, 2 Dec 2026), or the club red in a private chat. */
export function sendButtonColor(area: ChatArea | null): { bg: string; fg: string } {
  return area ? chatAreaColor(area) : { bg: colors.redBright, fg: colors.bone };
}

/** The area a chapter's chats belong to: its ride colour, or the whole club for a chapter without one. */
function chapterArea(chapterId: string | null | undefined, data: Pick<ClubData, 'chapters'>): RideCategory {
  const slug = data.chapters.find((c) => c.id === chapterId)?.slug;
  return slug && (RIDE_CATEGORIES as string[]).includes(slug) ? (slug as RideCategory) : 'club';
}

/** A group with no colour picked: one chapter's people take that chapter's colour, a mix is the whole club. */
export function groupArea(conv: Conversation, data: Pick<ClubData, 'chapters' | 'members'>): RideCategory {
  const areas = new Set(
    conv.memberIds
      .map((id) => data.members.find((m) => m.id === id))
      .filter((m): m is Member => !!m)
      .map((m) => chapterArea(m.chapterId, data)),
  );
  return areas.size === 1 ? [...areas][0] : 'club';
}

/** The chat's colour area, or null for a private chat (one person to another). A topic takes its chat's. */
export function chatArea(conv: Conversation, data: Pick<ClubData, 'chapters' | 'members' | 'rides'>, ride?: Ride | null): ChatArea | null {
  switch (conv.kind) {
    case 'topic':
      return conv.parent ? chatArea(conv.parent, data) : null;
    case 'direct':
      return null;
    case 'nec':
      return 'nec';
    case 'chapter':
    case 'board':
      return chapterArea(conv.chapterId, data);
    case 'ride':
      return (ride ?? data.rides.find((r) => r.id === conv.rideId))?.category ?? 'club';
    case 'group':
      return conv.area ?? groupArea(conv, data);
    case 'club':
    case 'family':
    case 'boards':
    case 'committee':
      return 'club';
  }
}

/** Why `me` can't give this group this colour (null = go by who's in it), or null. Mirrors public.set_group_area. */
export function setGroupAreaProblem(me: Member | null, conv: Conversation | undefined, area: RideCategory | null, data: ClubData): string | null {
  const cant = myGroupProblem(me, conv, data);
  if (cant || !me) return cant;
  if (!canRunGroups(me, data)) return 'Only board members and the NEC can change a group’s colour.';
  if (area !== null && !GROUP_AREAS.includes(area)) return 'Pick one of the ride colours.';
  return null;
}
