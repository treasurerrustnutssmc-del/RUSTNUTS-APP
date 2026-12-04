import { chatMemberIdentity } from './chatMemberIdentity';
import { EVERYONE, tagParts } from './chatTags';
import { displayName } from './profile';
import type { Member } from './types';

export type ChatMentionMember = Pick<Member, 'id' | 'fullName' | 'roadName'>;
export interface ChatMentionPart {
  text: string;
  tag?: string;
  memberIds: string[];
  everyone: boolean;
}

/** Resolve against all chat readers, including those without a registered phone. Longest name wins;
 *  a current identity beats equal-length historical aliases, which otherwise remain ambiguous.
 *  Mirrored by private.chat_mention_targets in 20271101040000_chat_identity_mentions.sql. */
export function chatMentionParts(body: string, members: ChatMentionMember[]): ChatMentionPart[] {
  const candidates = members.flatMap((member) => {
    const identity = chatMemberIdentity(member);
    if (identity.initials === '?') return [];
    return [
      { id: member.id, name: identity.name, current: true },
      { id: member.id, name: displayName(member), current: false },
    ].filter((candidate) => candidate.name.trim() !== '');
  });
  return tagParts(body, candidates.map((candidate) => candidate.name)).map((part) => {
    const everyone = part.tag?.toLowerCase() === EVERYONE;
    const matches = everyone || !part.tag ? [] : candidates.filter((candidate) => candidate.name.toLowerCase() === part.tag!.toLowerCase());
    const current = matches.some((candidate) => candidate.current);
    return {
      ...part,
      everyone,
      memberIds: [...new Set(matches.filter((candidate) => !current || candidate.current).map((candidate) => candidate.id))],
    };
  });
}

export function chatMentionTargets(body: string, members: ChatMentionMember[]): Set<string> {
  return new Set(chatMentionParts(body, members).flatMap((part) => part.memberIds));
}
