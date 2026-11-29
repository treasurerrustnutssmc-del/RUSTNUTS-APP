// Polls in the chats, with locked answers (2026-11-29-chat-polls-design.md). Whoever can post in a
// chat starts one; once it's made nobody can change the question or the answers, or add one. Readers
// vote, move or take back their vote until the starter or a moderator ends it. Same rules and words as
// public.start_poll, public.vote_poll and public.end_poll (supabase/migrations/20271040000000_chat_polls.sql).
// Casual polls only: the club's formal votes (src/domain/votes) are something else.

import {
  approvalProblem,
  canModerate,
  charCount,
  postProblem,
  readProblem,
  trimWords,
  type Block,
  type Conversation,
  type Message,
} from './chat';
import type { ClubData, Member } from './types';

export interface PollOption {
  id: string;
  position: number;
  label: string;
}

export interface PollVote {
  optionId: string;
  memberId: string;
}

export interface Poll {
  /** The poll's message: a poll is a message with these answers. */
  messageId: string;
  question: string;
  /** Members can pick more than one answer. */
  multi: boolean;
  closedAt: string | null;
  closedBy: string | null;
  options: PollOption[];
  votes: PollVote[];
}

export const MAX_QUESTION = 200;
export const MIN_ANSWERS = 2;
export const MAX_ANSWERS = 10;
export const MAX_ANSWER = 80;
export const POLL_MARK = '📊';
export const POLL_LOCKED_NOTE = 'Once it’s posted, nobody can change the question or the answers, or add answers. Not even you.';

/** The poll's message words: the chart mark and the question, so pushes, the chat list and phones
 *  from before polls read it. */
export const pollBody = (question: string) => `${POLL_MARK} ${trimWords(question)}`;

/** The form's answer rows as they're sent: words trimmed, blank rows left out. */
export const cleanAnswers = (rows: string[]) => rows.map(trimWords).filter((a) => a !== '');

/** What's wrong with a poll's question and answers, or null. In the database's order and words. */
export function pollDraftProblem(question: string, answers: string[]): string | null {
  const q = trimWords(question);
  if (!q) return 'Ask a question.';
  if (charCount(q) > MAX_QUESTION) return 'Keep the question under 200 characters.';
  if (answers.length < MIN_ANSWERS) return 'Give at least two answers.';
  if (answers.length > MAX_ANSWERS) return 'Up to 10 answers.';
  const seen = new Set<string>();
  for (const raw of answers) {
    const a = trimWords(raw);
    if (!a) return 'An answer can’t be blank.';
    if (charCount(a) > MAX_ANSWER) return 'Keep each answer under 80 characters.';
    if (seen.has(a.toLowerCase())) return 'Two answers are the same.';
    seen.add(a.toLowerCase());
  }
  return null;
}

/** Why `me` can't start this poll here, or null. Mirrors public.start_poll: the chat, then the
 *  question and answers, then what any message meets as it goes in (a closed topic, the club rules). */
export function startPollProblem(
  me: Member | null,
  conv: Conversation | undefined,
  question: string,
  answers: string[],
  data: ClubData,
  blocks: Block[] = [],
): string | null {
  const cant = readProblem(me, conv, data);
  if (cant || !me || !conv) return cant;
  if (conv.kind === 'direct') {
    const other = conv.memberIds.find((id) => id !== me.id);
    if (other && blocks.some((b) => (b.blockerId === me.id && b.blockedId === other) || (b.blockerId === other && b.blockedId === me.id))) {
      return 'You can’t message them.';
    }
  }
  return pollDraftProblem(question, answers) ?? postProblem(me, conv, pollBody(question), 0, data, blocks);
}

/** A poll's message, checked the way the database checks every vote and end (private.poll_for). */
function pollProblem(me: Member | null, conv: Conversation | undefined, message: Message | undefined, data: ClubData): string | null {
  if (!message) return approvalProblem(me) ?? 'No such message.';
  const cant = readProblem(me, conv, data);
  if (cant) return cant;
  if (message.removedAt) return 'That message was removed.';
  return message.poll ? null : 'That message isn’t a poll.';
}

/** Why `me` can't make these answers their whole choice (none: take the vote back), or null. Mirrors public.vote_poll. */
export function voteProblem(
  me: Member | null,
  conv: Conversation | undefined,
  message: Message | undefined,
  optionIds: string[],
  data: ClubData,
): string | null {
  const cant = pollProblem(me, conv, message, data);
  if (cant || !message?.poll) return cant;
  const poll = message.poll;
  if (poll.closedAt) return 'This poll has ended.';
  const picks = [...new Set(optionIds)];
  if (picks.some((id) => !poll.options.some((o) => o.id === id))) return 'That answer isn’t in this poll.';
  if (!poll.multi && picks.length > 1) return 'Pick one answer.';
  return null;
}

/** Why `me` can't end this poll, or null. Mirrors public.end_poll. */
export function endPollProblem(me: Member | null, conv: Conversation | undefined, message: Message | undefined, data: ClubData): string | null {
  const cant = pollProblem(me, conv, message, data);
  if (cant || !me || !conv || !message?.poll) return cant;
  if (message.authorId !== me.id && !canModerate(me, conv, data)) return 'Only whoever started the poll, or a moderator, can end it.';
  if (message.poll.closedAt) return 'This poll has already ended.';
  return null;
}

export const canEndPoll = (me: Member | null, conv: Conversation | undefined, message: Message | undefined, data: ClubData) =>
  endPollProblem(me, conv, message, data) === null;

/** My whole choice after tapping an answer: a one-answer poll moves the vote there, or takes it back
 *  if it was already there; a pick-any poll ticks or unticks that answer. */
export function nextChoice(poll: Poll, meId: string, optionId: string): string[] {
  const mine = poll.votes.filter((v) => v.memberId === meId).map((v) => v.optionId);
  if (mine.includes(optionId)) return mine.filter((id) => id !== optionId);
  return poll.multi ? [...mine, optionId] : [optionId];
}

export interface TallyOption extends PollOption {
  count: number;
  /** How long its bar is: its count over the most any answer has (0 with no votes). */
  share: number;
  mine: boolean;
  /** Who picked it, without anyone in `hidden` (blocked either way). They still count. */
  voterIds: string[];
}

/** Each answer in order with its count and voters, and how many people voted. */
export function tally(poll: Poll, meId: string, hidden: string[] = []): { options: TallyOption[]; voters: number } {
  const most = Math.max(0, ...poll.options.map((o) => poll.votes.filter((v) => v.optionId === o.id).length));
  const options = [...poll.options]
    .sort((a, b) => a.position - b.position)
    .map((o) => {
      const votes = poll.votes.filter((v) => v.optionId === o.id);
      return {
        ...o,
        count: votes.length,
        share: most ? votes.length / most : 0,
        mine: votes.some((v) => v.memberId === meId),
        voterIds: votes.map((v) => v.memberId).filter((id) => !hidden.includes(id)),
      };
    });
  return { options, voters: new Set(poll.votes.map((v) => v.memberId)).size };
}

/** The line under a poll. */
export function pollLine(poll: Poll, voters: number): string {
  const count = voters ? `${voters} voted` : 'No votes yet';
  if (poll.closedAt) return `Poll ended · ${voters ? count : 'no votes'}`;
  return `${count} · ${poll.multi ? 'Pick any' : 'Pick one'}`;
}

/** What a screen reader says for one answer. */
export function pollSpoken(_poll: Poll, option: TallyOption): string {
  const votes = option.count === 0 ? 'no votes' : option.count === 1 ? '1 vote' : `${option.count} votes`;
  return `${option.label}, ${votes}${option.mine ? ', your pick' : ''}`;
}
