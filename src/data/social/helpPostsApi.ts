import { HELP_CATEGORIES, type HelpCategory, type HelpPost, type HelpPostAction, type HelpPostInput, type HelpPostPage, type HelpPostQuery } from '../../domain/social/helpPosts';
import { HELP_SKILLS, type HelpSkill } from '../../domain/social/help';
import { isRealIsoDate } from '../../domain/dates';

const unreadable = () => new Error('The help posts could not be read. Refresh and try again.');
const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
export function helpPostFromRow(value: unknown): HelpPost | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object') throw unreadable();
  const r = value as Record<string, unknown>;
  for (const key of ['id','owner_id','title','details','expires_on','created_at','opened_at','updated_at']) {
    if (typeof r[key] !== 'string') throw unreadable();
  }
  if (!['request','offer'].includes(r.kind as string) || !(HELP_CATEGORIES as readonly unknown[]).includes(r.category)
    || !['open','answered','closed'].includes(r.status as string) || !isRealIsoDate(r.expires_on as string)
    || r.skill !== null && !(HELP_SKILLS as readonly unknown[]).includes(r.skill)) throw unreadable();
  for (const key of ['area','audience_chapter_id','answered_at','closed_at','taken_down_at']) if (!nullableString(r[key])) throw unreadable();
  return {
    id: r.id as string, ownerId: r.owner_id as string, kind: r.kind as HelpPost['kind'], category: r.category as HelpCategory,
    skill: r.skill as HelpSkill | null, title: r.title as string, details: r.details as string, area: r.area as string | null,
    audienceChapterId: r.audience_chapter_id as string | null, expiresOn: r.expires_on as string, status: r.status as HelpPost['status'],
    createdAt: r.created_at as string, openedAt: r.opened_at as string, updatedAt: r.updated_at as string,
    answeredAt: r.answered_at as string | null, closedAt: r.closed_at as string | null, takenDownAt: r.taken_down_at as string | null,
  };
}
export function helpPostPageFromJson(value: unknown): HelpPostPage {
  if (!value || typeof value !== 'object') throw unreadable();
  const p = value as Record<string, unknown>;
  if (!Array.isArray(p.items) || typeof p.total !== 'number' || !Number.isInteger(p.total) || p.total < 0 || !nullableString(p.next_cursor)) throw unreadable();
  const items = p.items.map(helpPostFromRow);
  if (items.some(i => i === null)) throw unreadable();
  return { items: items as HelpPost[], total: p.total, nextCursor: p.next_cursor };
}
export const helpPostQueryArgs = (q: HelpPostQuery) => ({ p_scope: q.scope, p_category: q.category ?? null, p_cursor: q.cursor ?? null, p_limit: q.limit ?? 30 });
export const helpPostSaveArgs = (i: HelpPostInput): { p_input: Record<string, unknown> } => ({ p_input: {
  id: i.id, kind: i.kind, category: i.category, skill: i.skill, title: i.title, details: i.details, area: i.area,
  audience_chapter_id: i.audienceChapterId, expires_on: i.expiresOn,
} });
export const helpPostStatusArgs = (id: string, action: HelpPostAction, expiresOn?: string, audienceChapterId?: string | null) => ({
  p_id: id, p_change: { action, ...(expiresOn === undefined ? {} : { expires_on: expiresOn }),
    ...(audienceChapterId === undefined ? {} : { audience_chapter_id: audienceChapterId }) },
});
