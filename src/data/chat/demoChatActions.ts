// What each chat action does to the demo's chats. Plain functions, like ../demoActions: they take
// the chats as they are and hand back the chats as they should be, or throw with the same words
// the database uses. src/data/parity.test.ts checks them against the database's rules.

import type { GalleryItem } from '../../domain/gallery';
import type { SeenRead } from '../../domain/chatSeen';
import { setGroupAreaProblem } from '../../domain/chatArea';
import {
  addToGroupProblem,
  createGroupProblem,
  leaveGroupProblem,
  memberProblem,
  removeFromGroupProblem,
  renameGroupProblem,
  blockProblem,
  canSeeReport,
  closeTopicProblem,
  renameTopicProblem,
  reopenTopicProblem,
  startTopicProblem,
  withParent,
  directProblem,
  editProblem,
  pinProblem,
  postProblem,
  readProblem,
  reactProblem,
  removeProblem,
  reportProblem,
  trimWords,
  type Block,
  type Conversation,
  type Message,
  type MessageMedia,
} from '../../domain/chat';
import type { ClubData, Member, RideCategory } from '../../domain/types';
import { endPollProblem, pollBody, startPollProblem, voteProblem, type Poll } from '../../domain/chatPolls';
import { NotAllowedError } from '../clubContext';

export interface ChatRead {
  conversationId: string;
  memberId: string;
  readAt: string;
}

export interface ChatReport {
  id: string;
  messageId: string;
  reporterId: string;
  reason: string | null;
  /** What was said, kept for whoever deals with the report. */
  body: string | null;
  mediaCount: number;
  createdAt: string;
  resolvedAt: string | null;
  outcome: 'removed' | 'dismissed' | null;
}

export interface ChatData {
  conversations: Conversation[];
  messages: Message[];
  reads: ChatRead[];
  blocks: Block[];
  reports: ChatReport[];
  /** Photos and videos added straight to the gallery (src/domain/gallery.ts). */
  gallery?: GalleryItem[];
  /** Current reader projection only; canonical reports live above Chat and Social. */
  reportedGalleryIds?: string[];
}

export interface ChatCtx {
  chat: ChatData;
  club: ClubData;
  me: Member | null;
  /** The current instant (ISO). */
  now: string;
}

export type NewMedia = Omit<MessageMedia, 'id' | 'messageId' | 'position'>;

let idCounter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

/** A private chat's id in the demo: the pair, smaller first, like the database's direct_key. */
export const directId = (a: string, b: string) => `direct:${[a, b].sort().join(':')}`;

function refuse(problem: string | null): void {
  if (problem) throw new NotAllowedError(problem);
}

// A topic comes with its chat, so the rules can look through it.
const findChat = (chat: ChatData, id: string) => withParent(chat.conversations.find((c) => c.id === id), chat.conversations);
const findMessage = (chat: ChatData, id: string) => chat.messages.find((m) => m.id === id);

function patchMessage(chat: ChatData, id: string, patch: (m: Message) => Message): ChatData {
  return { ...chat, messages: chat.messages.map((m) => (m.id === id ? patch(m) : m)) };
}

function withRead(chat: ChatData, conversationId: string, memberId: string, readAt: string): ChatData {
  const others = chat.reads.filter((r) => !(r.conversationId === conversationId && r.memberId === memberId));
  return { ...chat, reads: [...others, { conversationId, memberId, readAt }] };
}

export function sendMessage(
  ctx: ChatCtx,
  chatId: string,
  body: string,
  media: NewMedia[],
  replyToId: string | null = null,
): { chat: ChatData; id: string } {
  const conv = findChat(ctx.chat, chatId);
  // A reply to a message that isn't there is refused like one from another chat.
  const replyTo = replyToId ? findMessage(ctx.chat, replyToId) ?? { conversationId: '' } : null;
  refuse(postProblem(ctx.me, conv, body, media, ctx.club, ctx.chat.blocks, replyTo));
  const me = ctx.me!;
  const id = newId('msg');
  const words = trimWords(body);
  const message: Message = {
    id,
    conversationId: chatId,
    authorId: me.id,
    body: words || null,
    createdAt: ctx.now,
    editedAt: null,
    removedAt: null,
    replyToId,
    media: media.map((m, position) => ({ ...m, id: `${id}-${position}`, messageId: id, position })),
    reactions: [],
  };
  return { chat: withRead({ ...ctx.chat, messages: [...ctx.chat.messages, message] }, chatId, me.id, ctx.now), id };
}

/** Blanks a message and takes away its reactions and pin; its open reports close as removed. */
function removeNow(chat: ChatData, messageId: string, at: string): ChatData {
  const blanked = patchMessage(chat, messageId, (m) => ({ ...m, body: null, media: [], reactions: [], poll: null, removedAt: at }));
  return {
    ...blanked,
    conversations: blanked.conversations.map((c) => (c.pinnedMessageId === messageId ? { ...c, pinnedMessageId: null } : c)),
    reports: blanked.reports.map((r) =>
      r.messageId === messageId && !r.resolvedAt ? { ...r, resolvedAt: at, outcome: 'removed' as const } : r,
    ),
  };
}

export function removeMessage(ctx: ChatCtx, messageId: string): ChatData {
  const message = findMessage(ctx.chat, messageId);
  refuse(removeProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, ctx.club));
  return removeNow(ctx.chat, messageId, ctx.now);
}

/** Changes the words of your own message, within 5 minutes of sending (2026-12-01-chat-edit-design.md). */
export function editMessage(ctx: ChatCtx, messageId: string, body: string): ChatData {
  const message = findMessage(ctx.chat, messageId);
  refuse(editProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, ctx.now, ctx.club, ctx.chat.blocks, body));
  const words = trimWords(body) || null;
  if (words === message!.body) return ctx.chat;
  return patchMessage(ctx.chat, messageId, (m) => ({ ...m, body: words, editedAt: ctx.now }));
}

export function toggleReaction(ctx: ChatCtx, messageId: string, emoji: string): ChatData {
  const message = findMessage(ctx.chat, messageId);
  refuse(reactProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, emoji, ctx.club));
  const me = ctx.me!.id;
  return patchMessage(ctx.chat, messageId, (m) => {
    const mine = m.reactions.some((r) => r.memberId === me && r.emoji === emoji);
    return {
      ...m,
      reactions: mine
        ? m.reactions.filter((r) => !(r.memberId === me && r.emoji === emoji))
        : [...m.reactions, { messageId, memberId: me, emoji }],
    };
  });
}

/** Pins a message to the top of its chat, or with null takes the pin down. */
export function pinMessage(ctx: ChatCtx, chatId: string, messageId: string | null): ChatData {
  const conv = findChat(ctx.chat, chatId);
  refuse(pinProblem(ctx.me, conv, undefined, ctx.club));
  const message = messageId ? findMessage(ctx.chat, messageId) : undefined;
  if (messageId && message?.conversationId !== chatId) throw new NotAllowedError('No such message.');
  refuse(pinProblem(ctx.me, conv, message, ctx.club));
  return { ...ctx.chat, conversations: ctx.chat.conversations.map((c) => (c.id === chatId ? { ...c, pinnedMessageId: messageId } : c)) };
}

/** Reports a message, or reports it again with a new reason (one open report per person). */
export function reportMessage(ctx: ChatCtx, messageId: string, reason: string): { chat: ChatData; id: string } {
  const message = findMessage(ctx.chat, messageId);
  refuse(reportProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, reason, ctx.club));
  const me = ctx.me!.id;
  const earlier = ctx.chat.reports.find((r) => r.messageId === messageId && r.reporterId === me);
  // Reporting again updates an open report. One that's been dealt with stays dealt with.
  if (earlier?.resolvedAt) return { chat: ctx.chat, id: earlier.id };
  if (earlier) {
    const updated = { ...earlier, reason: trimWords(reason) || null };
    return { chat: { ...ctx.chat, reports: ctx.chat.reports.map((r) => (r.id === earlier.id ? updated : r)) }, id: earlier.id };
  }
  const report: ChatReport = {
    id: newId('report'),
    messageId,
    reporterId: me,
    reason: trimWords(reason) || null,
    body: message!.body,
    mediaCount: message!.media.length,
    createdAt: ctx.now,
    resolvedAt: null,
    outcome: null,
  };
  return { chat: { ...ctx.chat, reports: [...ctx.chat.reports.filter((r) => r.id !== report.id), report] }, id: report.id };
}

/** Deals with a report: remove the message, or let it stand. Either way every open report on that
 *  message closes. */
export function resolveReport(ctx: ChatCtx, reportId: string, remove: boolean): ChatData {
  refuse(memberProblem(ctx.me));
  const report = ctx.chat.reports.find((r) => r.id === reportId);
  if (!report) throw new NotAllowedError('No such report.');
  const message = findMessage(ctx.chat, report.messageId);
  const conv = message && findChat(ctx.chat, message.conversationId);
  const reporter = ctx.club.members.find((m) => m.id === report.reporterId);
  if (!conv || !canSeeReport(ctx.me, conv, reporter, ctx.club)) throw new NotAllowedError('Only moderators can do that.');
  if (report.resolvedAt) throw new NotAllowedError('That report was already dealt with.');
  if (remove) return removeNow(ctx.chat, report.messageId, ctx.now);
  return {
    ...ctx.chat,
    reports: ctx.chat.reports.map((r) =>
      r.messageId === report.messageId && !r.resolvedAt ? { ...r, resolvedAt: ctx.now, outcome: 'dismissed' as const } : r,
    ),
  };
}

export function setBlock(ctx: ChatCtx, memberId: string, blocked: boolean): ChatData {
  // Family know people through the Family chat's names (chatPeople), not the directory.
  refuse(blockProblem(ctx.me, [...ctx.club.members, ...(ctx.club.chatPeople ?? [])].find((m) => m.id === memberId)));
  const me = ctx.me!.id;
  const others = ctx.chat.blocks.filter((b) => !(b.blockerId === me && b.blockedId === memberId));
  return { ...ctx.chat, blocks: blocked ? [...others, { blockerId: me, blockedId: memberId }] : others };
}

/** The private chat between me and another member, made the first time. */
export function openDirect(ctx: ChatCtx, memberId: string): { chat: ChatData; id: string } {
  refuse(directProblem(ctx.me, ctx.club.members.find((m) => m.id === memberId), ctx.chat.blocks));
  const id = directId(ctx.me!.id, memberId);
  if (findChat(ctx.chat, id)) return { chat: ctx.chat, id };
  const conv: Conversation = {
    id, kind: 'direct', chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [ctx.me!.id, memberId],
    name: null, createdBy: null,
  };
  return { chat: { ...ctx.chat, conversations: [...ctx.chat.conversations, conv] }, id };
}

/** A ride's chat, for any approved member. */
export function rideChat(ctx: ChatCtx, rideId: string): { chat: ChatData; id: string } {
  refuse(memberProblem(ctx.me));
  if (!ctx.club.rides.some((r) => r.id === rideId)) throw new NotAllowedError('No such ride.');
  const existing = ctx.chat.conversations.find((c) => c.kind === 'ride' && c.rideId === rideId);
  if (existing) return { chat: ctx.chat, id: existing.id };
  const conv: Conversation = {
    id: `ride:${rideId}`, kind: 'ride', chapterId: null, rideId, committee: null, pinnedMessageId: null, memberIds: [],
    name: null, createdBy: null,
  };
  return { chat: { ...ctx.chat, conversations: [...ctx.chat.conversations, conv] }, id: conv.id };
}

/** A new group, started by me with the people I picked (2026-11-20-chat-groups-design.md). */
export function createGroup(ctx: ChatCtx, name: string, memberIds: string[]): { chat: ChatData; id: string } {
  refuse(createGroupProblem(ctx.me, name, memberIds, ctx.club, ctx.chat.blocks));
  const me = ctx.me!;
  const conv: Conversation = {
    id: newId('group'), kind: 'group', chapterId: null, rideId: null, committee: null, pinnedMessageId: null,
    memberIds: [...new Set([me.id, ...memberIds])], name: trimWords(name), createdBy: me.id,
  };
  return { chat: { ...ctx.chat, conversations: [...ctx.chat.conversations, conv] }, id: conv.id };
}

function patchChat(chat: ChatData, id: string, patch: (c: Conversation) => Conversation): ChatData {
  return { ...chat, conversations: chat.conversations.map((c) => (c.id === id ? patch(c) : c)) };
}

export function addToGroup(ctx: ChatCtx, chatId: string, memberIds: string[]): ChatData {
  refuse(addToGroupProblem(ctx.me, findChat(ctx.chat, chatId), memberIds, ctx.club, ctx.chat.blocks));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, memberIds: [...new Set([...c.memberIds, ...memberIds])] }));
}

export function renameGroup(ctx: ChatCtx, chatId: string, name: string): ChatData {
  refuse(renameGroupProblem(ctx.me, findChat(ctx.chat, chatId), name, ctx.club));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, name: trimWords(name) }));
}

export function setGroupArea(ctx: ChatCtx, chatId: string, area: RideCategory | null): ChatData {
  refuse(setGroupAreaProblem(ctx.me, findChat(ctx.chat, chatId), area, ctx.club));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, area }));
}

export function removeFromGroup(ctx: ChatCtx, chatId: string, memberId: string): ChatData {
  refuse(removeFromGroupProblem(ctx.me, findChat(ctx.chat, chatId), memberId, ctx.club));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, memberIds: c.memberIds.filter((id) => id !== memberId) }));
}

export function leaveGroup(ctx: ChatCtx, chatId: string): ChatData {
  refuse(leaveGroupProblem(ctx.me, findChat(ctx.chat, chatId), ctx.club));
  const me = ctx.me!.id;
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, memberIds: c.memberIds.filter((id) => id !== me) }));
}

// Topics (2026-11-24-chat-topics-design.md).

const openTopics = (chat: ChatData, parentId: string | null | undefined) =>
  chat.conversations.filter((c) => c.kind === 'topic' && c.parentId === parentId && !c.closedAt).length;

/** A new topic inside a board, committee or group chat, started by me. */
export function startTopic(ctx: ChatCtx, chatId: string, name: string): { chat: ChatData; id: string } {
  refuse(startTopicProblem(ctx.me, findChat(ctx.chat, chatId), name, ctx.club, openTopics(ctx.chat, chatId)));
  const conv: Conversation = {
    id: newId('topic'), kind: 'topic', chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [],
    name: trimWords(name), createdBy: ctx.me!.id, parentId: chatId, closedAt: null, closedBy: null,
  };
  return { chat: { ...ctx.chat, conversations: [...ctx.chat.conversations, conv] }, id: conv.id };
}

export function renameTopic(ctx: ChatCtx, chatId: string, name: string): ChatData {
  refuse(renameTopicProblem(ctx.me, findChat(ctx.chat, chatId), name, ctx.club));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, name: trimWords(name) }));
}

export function closeTopic(ctx: ChatCtx, chatId: string): ChatData {
  refuse(closeTopicProblem(ctx.me, findChat(ctx.chat, chatId), ctx.club));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, closedAt: ctx.now, closedBy: ctx.me!.id }));
}

export function reopenTopic(ctx: ChatCtx, chatId: string): ChatData {
  const conv = findChat(ctx.chat, chatId);
  refuse(reopenTopicProblem(ctx.me, conv, ctx.club, openTopics(ctx.chat, conv?.parentId)));
  return patchChat(ctx.chat, chatId, (c) => ({ ...c, closedAt: null, closedBy: null }));
}

export function markRead(ctx: ChatCtx, chatId: string): ChatData {
  refuse(readProblem(ctx.me, findChat(ctx.chat, chatId), ctx.club));
  return withRead(ctx.chat, chatId, ctx.me!.id, ctx.now);
}

/**
 * Seen by: everyone else who reads the chat now and when they last saw it (their last look, or their
 * own post if later; null when never). Not anyone blocked either way. Mirrors public.chat_seen.
 */
export function seenReads(ctx: ChatCtx, chatId: string): SeenRead[] {
  const conv = findChat(ctx.chat, chatId);
  refuse(readProblem(ctx.me, conv, ctx.club));
  const me = ctx.me!;
  const people = new Map<string, Member>();
  for (const m of [...ctx.club.members, ...(ctx.club.chatPeople ?? [])]) people.set(m.id, m);
  const out: SeenRead[] = [];
  for (const m of people.values()) {
    if (m.id === me.id || m.approval !== 'approved' || readProblem(m, conv, ctx.club)) continue;
    if (ctx.chat.blocks.some((b) => (b.blockerId === me.id && b.blockedId === m.id) || (b.blockerId === m.id && b.blockedId === me.id))) continue;
    const read = ctx.chat.reads.find((r) => r.conversationId === chatId && r.memberId === m.id)?.readAt ?? null;
    const posted = ctx.chat.messages
      .filter((x) => x.conversationId === chatId && x.authorId === m.id)
      .reduce<string | null>((best, x) => (!best || x.createdAt > best ? x.createdAt : best), null);
    out.push({ memberId: m.id, seenAt: !read ? posted : !posted ? read : read > posted ? read : posted });
  }
  return out;
}

// Polls (2026-11-29-chat-polls-design.md).

/** Starts a poll: its own message ("📊 " and the question) with the answers locked from here on. */
export function startPoll(ctx: ChatCtx, chatId: string, question: string, answers: string[], multi: boolean): { chat: ChatData; id: string } {
  const cleaned = answers.map(trimWords);
  refuse(startPollProblem(ctx.me, findChat(ctx.chat, chatId), question, cleaned, ctx.club, ctx.chat.blocks));
  const sent = sendMessage(ctx, chatId, pollBody(question), []);
  const poll: Poll = {
    messageId: sent.id, question: trimWords(question), multi, closedAt: null, closedBy: null,
    options: cleaned.map((label, position) => ({ id: `${sent.id}-a${position}`, position, label })),
    votes: [],
  };
  return { chat: patchMessage(sent.chat, sent.id, (m) => ({ ...m, poll })), id: sent.id };
}

/** Makes these answers my whole choice on a poll; none takes my vote back. */
export function votePoll(ctx: ChatCtx, messageId: string, optionIds: string[]): ChatData {
  const message = findMessage(ctx.chat, messageId);
  refuse(voteProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, optionIds, ctx.club));
  const me = ctx.me!.id;
  const picks = [...new Set(optionIds)];
  return patchMessage(ctx.chat, messageId, (m) => ({
    ...m,
    poll: m.poll && { ...m.poll, votes: [...m.poll.votes.filter((v) => v.memberId !== me), ...picks.map((optionId) => ({ optionId, memberId: me }))] },
  }));
}

export function endPoll(ctx: ChatCtx, messageId: string): ChatData {
  const message = findMessage(ctx.chat, messageId);
  refuse(endPollProblem(ctx.me, message && findChat(ctx.chat, message.conversationId), message, ctx.club));
  return patchMessage(ctx.chat, messageId, (m) => ({ ...m, poll: m.poll && { ...m.poll, closedAt: ctx.now, closedBy: ctx.me!.id } }));
}

/** The chat actions in the shared case list (supabase/tests/parity.json). */
export type ChatAction =
  | {
      action: 'chatSend'; chat: string; body: string; repeat?: number; gifs?: number; replyTo?: string;
      /** A voice note first, this long (null: no length). */
      voice?: number | null;
    }
  | { action: 'chatRemove'; message: string }
  | { action: 'chatEdit'; message: string; body: string; repeat?: number }
  | { action: 'chatReact'; message: string; emoji: string }
  | { action: 'chatDirect'; member: string }
  | { action: 'chatPin'; chat: string; message: string | null }
  | { action: 'chatReport'; message: string; reason: string; repeat?: number }
  | { action: 'chatBlock'; member: string; blocked: boolean }
  | { action: 'chatStartTopic'; chat: string; topic: string; repeat?: number }
  | { action: 'chatStartPoll'; chat: string; question: string; repeat?: number; answers: string[]; multi?: boolean }
  | { action: 'chatSeen'; chat: string };

/** A case's words: `repeat` writes them out that many times, for the length limits. */
export const caseText = (text: string, repeat?: number) => (repeat ? text.repeat(repeat) : text);

/** A case's GIFs: n made-up Tenor addresses. */
export const caseGifs = (n = 0): NewMedia[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: 'gif' as const, path: `https://media1.giphy.com/media/parity${i}/giphy.gif`, posterPath: null, width: 220, height: 160, durationMs: null,
  }));

/** A case's voice note, in the chat's own folder like the phone's upload. */
export const caseVoice = (chatId: string, durationMs: number | null | undefined): NewMedia[] =>
  durationMs === undefined ? [] : [{ kind: 'voice', path: `${chatId}/parity-voice.m4a`, posterPath: null, width: 0, height: 0, durationMs }];

export function runChatAction(ctx: ChatCtx, a: ChatAction): ChatData {
  switch (a.action) {
    case 'chatSend':
      return sendMessage(ctx, a.chat, caseText(a.body, a.repeat), [...caseVoice(a.chat, a.voice), ...caseGifs(a.gifs)], a.replyTo ?? null).chat;
    case 'chatRemove':
      return removeMessage(ctx, a.message);
    case 'chatEdit':
      return editMessage(ctx, a.message, caseText(a.body, a.repeat));
    case 'chatReact':
      return toggleReaction(ctx, a.message, a.emoji);
    case 'chatDirect':
      return openDirect(ctx, a.member).chat;
    case 'chatPin':
      return pinMessage(ctx, a.chat, a.message);
    case 'chatReport':
      return reportMessage(ctx, a.message, caseText(a.reason, a.repeat)).chat;
    case 'chatBlock':
      return setBlock(ctx, a.member, a.blocked);
    case 'chatStartTopic':
      return startTopic(ctx, a.chat, caseText(a.topic, a.repeat)).chat;
    case 'chatStartPoll':
      return startPoll(ctx, a.chat, caseText(a.question, a.repeat), a.answers, a.multi ?? false).chat;
    case 'chatSeen':
      seenReads(ctx, a.chat);
      return ctx.chat;
  }
}
