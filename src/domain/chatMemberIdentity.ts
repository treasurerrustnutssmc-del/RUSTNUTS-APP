import { displayName, FORMER_MEMBER } from './profile';
import type { Member } from './types';

type ChatMember = Pick<Member, 'roadName' | 'fullName'>;
const tidy = (value: string | null | undefined) => value?.trim().replace(/\s+/g, ' ') ?? '';

/** Chat names and avatar letters always come from the same nonblank identity. */
export function chatMemberIdentity(member?: ChatMember): { name: string; initials: string } {
  const name = tidy(member?.roadName) || tidy(member?.fullName);
  if (!name) return { name: FORMER_MEMBER, initials: '?' };
  const words = name.toUpperCase().split(' ');
  const letters = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]]
    : Array.from(words[0]).slice(0, 2);
  return { name, initials: letters.join('') };
}

export function chatMemberName(member?: ChatMember): string {
  return chatMemberIdentity(member).name;
}

/** Keep existing @FirstName messages recognisable after chat labels use full-name fallbacks. */
export function chatMemberTagNames(member?: ChatMember): string[] {
  if (!member || chatMemberIdentity(member).initials === '?') return [];
  return [...new Set([chatMemberName(member), displayName(member)].filter((name) => name.trim() !== ''))];
}
