// Each person's colour in the chats (Jeff, 2 Dec 2026): everyone gets a steady colour of their own,
// a chapter President wears their chapter's ride colour, and the National Chairman is gold. The
// colours kept for those (gold, West red, North blue) never go to anyone else.

import { chatAreaColors } from '../brand';
import { activePositions } from './access';
import type { ClubData, Member } from './types';

/** bg + fg: the initials circle. text: the person's name on the chat background. */
export interface PersonColour {
  bg: string;
  fg: string;
  text: string;
}

const INK = '#111010';

/** The everyday colours, handed out by member id. None is gold, West red or North blue. */
export const PERSON_PALETTE: readonly PersonColour[] = [
  { bg: '#3FB8AF', fg: INK, text: '#3FB8AF' }, // teal
  { bg: '#E8833A', fg: INK, text: '#E8833A' }, // orange
  { bg: '#A98BE0', fg: INK, text: '#A98BE0' }, // lilac
  { bg: '#E879B9', fg: INK, text: '#E879B9' }, // pink
  { bg: '#A3C94A', fg: INK, text: '#A3C94A' }, // lime
  { bg: '#D9B98C', fg: INK, text: '#D9B98C' }, // sand
  { bg: '#6CCB8F', fg: INK, text: '#6CCB8F' }, // mint
  { bg: '#C98B6B', fg: INK, text: '#D9A184' }, // rust
];

const GOLD: PersonColour = { ...chatAreaColors.nec, text: chatAreaColors.nec.bg };
// West red and North blue are too dark to read as a name on the chat background, so the name uses a lighter tint.
const CHAPTER: Record<string, PersonColour> = {
  west: { ...chatAreaColors.west, text: '#F2666F' },
  north: { ...chatAreaColors.north, text: '#7FA9DE' },
};

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function personColour(member: Pick<Member, 'id'>, data: Pick<ClubData, 'chapters' | 'positions'>): PersonColour {
  const seats = activePositions(member.id, data.positions);
  if (seats.some((p) => p.role === 'nec_chair')) return GOLD;
  for (const p of seats) {
    if (p.role !== 'president') continue;
    const slug = data.chapters.find((c) => c.id === p.chapterId)?.slug;
    if (slug && CHAPTER[slug]) return CHAPTER[slug];
  }
  return PERSON_PALETTE[hash(member.id) % PERSON_PALETTE.length];
}
