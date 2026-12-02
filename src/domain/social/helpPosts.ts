import { isApprovedMember } from '../access';
import { memberProblem, trimWords, type Block } from '../chat';
import { addDays, isRealIsoDate } from '../dates';
import { postingRulesProblem } from '../postingRules';
import { melbourneDate } from '../rides';
import type { Member } from '../types';
import { HELP_SKILLS, type HelpSkill } from './help';

export const HELP_CATEGORIES = ['skill', 'tools', 'trailer', 'lift'] as const;
export type HelpCategory = typeof HELP_CATEGORIES[number];
export const HELP_CATEGORY_LABEL: Record<HelpCategory, string> = { skill: 'Skill', tools: 'Tools', trailer: 'Trailer or ute', lift: 'Lift' };
export type HelpPostKind = 'request' | 'offer';
export type HelpPostAction = 'answered' | 'closed' | 'reopen';
export interface HelpPostInput {
  id: string | null;
  kind: HelpPostKind;
  category: HelpCategory;
  skill: HelpSkill | null;
  title: string;
  details: string;
  area: string | null;
  audienceChapterId: string | null;
  expiresOn: string;
}
export interface HelpPost extends Omit<HelpPostInput, 'id'> {
  id: string;
  ownerId: string;
  status: 'open' | 'answered' | 'closed';
  createdAt: string;
  openedAt: string;
  updatedAt: string;
  answeredAt: string | null;
  closedAt: string | null;
  takenDownAt: string | null;
}
export interface HelpPostQuery { scope: 'open' | 'mine'; category?: HelpCategory | null; cursor?: string | null; limit?: number }
export interface HelpPostPage { items: HelpPost[]; total: number; nextCursor: string | null }
export const HELP_POST_GONE = 'That post is no longer available.';
export const HELP_POST_OWNER = 'Only the member who posted it can do that.';
export const HELP_POST_REMOVED = 'That post has been taken down.';
export const HELP_EXPIRY_PROBLEM = 'Choose an open-until date from today to 90 days ahead.';
export const HELP_AUDIENCE_PROBLEM = 'Choose your chapter or the whole club.';
export const HELP_PAGE_PROBLEM = 'That page is no longer valid. Refresh the list.';

export const defaultHelpExpiry = (now: string) => addDays(melbourneDate(now), 7);
export const cleanHelpPost = (input: HelpPostInput): HelpPostInput => ({
  ...input, title: trimWords(input.title), details: trimWords(input.details), area: trimWords(input.area ?? '') || null,
});
export function helpPostStatus(post: HelpPost, now: string): HelpPost['status'] | 'expired' | 'removed' {
  if (post.takenDownAt) return 'removed';
  return post.status === 'open' && post.expiresOn < melbourneDate(now) ? 'expired' : post.status;
}
export function helpExpiryProblem(expiresOn: string | undefined, now: string): string | null {
  const today = melbourneDate(now);
  return expiresOn && isRealIsoDate(expiresOn) && expiresOn >= today && expiresOn <= addDays(today, 90) ? null : HELP_EXPIRY_PROBLEM;
}
const audienceProblem = (me: Member, chapterId: string | null) => chapterId !== null && chapterId !== me.chapterId ? HELP_AUDIENCE_PROBLEM : null;
function ownerProblem(me: Member | null, post: HelpPost | undefined): string | null {
  return memberProblem(me) || (!post ? HELP_POST_GONE : post.ownerId !== me?.id ? HELP_POST_OWNER : post.takenDownAt ? HELP_POST_REMOVED : null);
}
export function helpPostProblem(me: Member | null, input: HelpPostInput, existing: HelpPost | undefined, now: string): string | null {
  const access = input.id ? ownerProblem(me, existing) : memberProblem(me);
  if (access || !me) return access;
  if (!['request', 'offer'].includes(input.kind)) return 'Choose a request or an offer.';
  if (!(HELP_CATEGORIES as readonly string[]).includes(input.category)) return 'Choose what the help is for.';
  if (input.skill !== null && (input.category !== 'skill' || !(HELP_SKILLS as readonly string[]).includes(input.skill))) return 'Choose a skill from the list for a Skill post.';
  const clean = cleanHelpPost(input);
  if (!clean.title) return 'Give the post a title.';
  if ([...clean.title].length > 80) return 'Keep the title to 80 characters at most.';
  if ([...clean.details].length > 1000) return 'Keep the details to 1,000 characters at most.';
  if ([...(clean.area ?? '')].length > 60) return 'Keep the area to 60 characters at most.';
  const scope = audienceProblem(me, input.audienceChapterId);
  if (scope) return scope;
  // Editing words must not turn an expired open post back on implicitly.
  if (existing && helpPostStatus(existing, now) === 'expired' && input.expiresOn !== existing.expiresOn) return 'Use Reopen to give an expired post a new date.';
  if (!existing || input.expiresOn !== existing.expiresOn) {
    const date = helpExpiryProblem(input.expiresOn, now);
    if (date) return date;
  }
  return postingRulesProblem(me);
}
export function helpPostTransitionProblem(me: Member | null, post: HelpPost | undefined, action: HelpPostAction, expiresOn: string | undefined, chapterId: string | null | undefined, now: string): string | null {
  const access = ownerProblem(me, post);
  if (access || !me || !post) return access;
  if (!['answered', 'closed', 'reopen'].includes(action)) return 'Choose an action for this post.';
  if (action !== 'reopen') return null;
  return audienceProblem(me, chapterId === undefined ? post.audienceChapterId : chapterId) || helpExpiryProblem(expiresOn, now) || postingRulesProblem(me);
}
/** Called only after transition validation. Outcome timestamps are retained when reopening. */
export function transitionHelpPost(post: HelpPost, action: HelpPostAction, expiresOn: string | undefined, chapterId: string | null | undefined, now: string): HelpPost {
  return {
    ...post, status: action === 'reopen' ? 'open' : action, updatedAt: now,
    ...(action === 'answered' ? { answeredAt: now } : action === 'closed' ? { closedAt: now } : {
      openedAt: now, expiresOn: expiresOn!, audienceChapterId: chapterId === undefined ? post.audienceChapterId : chapterId,
    }),
  };
}
export function canReadHelpPost(viewer: Member | null, post: HelpPost, owner: Member | undefined, blocks: readonly Block[]): boolean {
  if (!isApprovedMember(viewer)) return false;
  if (post.ownerId === viewer!.id) return true;
  if (!owner || !isApprovedMember(owner) || post.takenDownAt) return false;
  if (post.audienceChapterId !== null && post.audienceChapterId !== viewer!.chapterId) return false;
  return !blocks.some(b => b.blockerId === viewer!.id && b.blockedId === post.ownerId || b.blockerId === post.ownerId && b.blockedId === viewer!.id);
}
export function helpPostCursor(post: HelpPost): string { return JSON.stringify({ openedAt: post.openedAt, id: post.id }); }
export function parseHelpCursor(cursor: string | null | undefined): { openedAt: string; id: string } | null {
  if (cursor == null) return null;
  try {
    const value = JSON.parse(cursor);
    if (typeof value.openedAt === 'string' && Number.isFinite(Date.parse(value.openedAt)) && typeof value.id === 'string' && value.id.length) return value;
  } catch { /* report the same safe error for every malformed cursor */ }
  throw new Error(HELP_PAGE_PROBLEM);
}
export function helpPostsPage(viewer: Member | null, posts: HelpPost[], members: Member[], blocks: readonly Block[], reports: readonly { kind: string; targetId: string }[], query: HelpPostQuery, now: string): HelpPostPage {
  const cursor = parseHelpCursor(query.cursor);
  const limit = Math.max(1, Math.min(100, Math.trunc(query.limit || 30)));
  const owners = new Map(members.map(m => [m.id, m]));
  const hidden = new Set(reports.filter(r => r.kind === 'help_post').map(r => r.targetId));
  const visible = posts.filter(p => canReadHelpPost(viewer, p, owners.get(p.ownerId), blocks) && !hidden.has(p.id)
    && (!query.category || p.category === query.category)
    && (query.scope === 'mine' ? p.ownerId === viewer?.id : helpPostStatus(p, now) === 'open'))
    .sort((a, b) => a.openedAt > b.openedAt ? -1 : a.openedAt < b.openedAt ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0);
  const after = cursor ? visible.filter(p => p.openedAt < cursor.openedAt || p.openedAt === cursor.openedAt && p.id < cursor.id) : visible;
  const items = after.slice(0, limit);
  return { items, total: visible.length, nextCursor: after.length > limit ? helpPostCursor(items[items.length - 1]) : null };
}
