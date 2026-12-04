import { isApprovedMember } from '../access';
import { memberProblem, trimWords, type Block } from '../chat';
import { postingRulesProblem } from '../postingRules';
import type { Member } from '../types';

export type PlanAnswer = 'in' | 'maybe' | 'out';
export interface PlanInput { title: string; details: string; place: string; startsAt: string; endsAt: string; audienceChapterId: string | null }
export interface InformalPlan extends PlanInput { id: string; ownerId: string; revision: number; scheduleLocked: boolean;
  cancelledAt: string | null; takenDownAt: string | null; createdAt: string; updatedAt: string }
export interface InformalAnswer { planId: string; memberId: string; answer: PlanAnswer; updatedAt: string }
export interface PlanAccess { me: Member | null; members: Member[]; blocks: readonly Block[]; reports: readonly { kind: string; targetId: string }[] }
export interface PlanView extends InformalPlan { myAnswer: PlanAnswer | null; counts: Record<PlanAnswer, number>; respondents: { memberId: string; answer: PlanAnswer }[] }
export interface PlanQuery { scope: 'upcoming' | 'mine'; cursor?: string | null; limit?: number }
export interface PlanPage { items: PlanView[]; nextCursor: string | null }
export const PLAN_GONE = 'That catch-up is unavailable.';
export const PLAN_CHANGED = 'This catch-up changed. Refresh before trying again.';
export const PLAN_OWNER = 'Only the member who posted it can do that.';
export const PLAN_LOCKED = 'Someone has answered. Cancel this catch-up and make a new one to change the time or place.';
export const PLAN_RECEIPT = 'That request was used for a different catch-up. Start a new catch-up.';
const instant = (s: string) => Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : s;
export const cleanPlan = (p: PlanInput): PlanInput => ({ title: trimWords(p.title), details: trimWords(p.details), place: trimWords(p.place),
  startsAt: instant(p.startsAt), endsAt: instant(p.endsAt), audienceChapterId: p.audienceChapterId });
export const planState = (p: InformalPlan, now: string): 'open' | 'ended' | 'cancelled' | 'removed' =>
  p.takenDownAt ? 'removed' : p.cancelledAt ? 'cancelled' : Date.parse(now) >= Date.parse(p.endsAt) ? 'ended' : 'open';
const blocked = (a: string, b: string, blocks: readonly Block[]) => blocks.some(x => x.blockerId === a && x.blockedId === b || x.blockerId === b && x.blockedId === a);
export function canReadPlan(p: InformalPlan, ctx: PlanAccess): boolean {
  const me = ctx.me;
  if (!isApprovedMember(me) || ctx.reports.some(r => r.kind === 'informal_plan' && r.targetId === p.id)) return false;
  if (p.ownerId === me.id) return true;
  return !p.takenDownAt && isApprovedMember(ctx.members.find(m => m.id === p.ownerId) ?? null) &&
    (p.audienceChapterId === null || p.audienceChapterId === me.chapterId) && !blocked(me.id, p.ownerId, ctx.blocks);
}
export function planView(p: InformalPlan, answers: InformalAnswer[], ctx: PlanAccess): PlanView | null {
  if (!canReadPlan(p, ctx) || !ctx.me) return null;
  const eligible = answers.filter(a => a.planId === p.id).filter(a => {
    const m = ctx.members.find(m => m.id === a.memberId);
    return isApprovedMember(m ?? null) && (p.audienceChapterId === null || m!.chapterId === p.audienceChapterId) &&
      !blocked(a.memberId, p.ownerId, ctx.blocks) && !blocked(a.memberId, ctx.me!.id, ctx.blocks);
  });
  return { ...p, myAnswer: eligible.find(a => a.memberId === ctx.me!.id)?.answer ?? null,
    counts: { in: eligible.filter(a => a.answer === 'in').length, maybe: eligible.filter(a => a.answer === 'maybe').length, out: eligible.filter(a => a.answer === 'out').length },
    respondents: p.ownerId === ctx.me.id ? eligible.map(a => ({ memberId: a.memberId, answer: a.answer })) : [] };
}
export function planOpenProblem(p: InformalPlan, now: string): string | null {
  const state = planState(p, now);
  return state === 'open' ? null : state === 'ended' ? 'This catch-up has ended.' : state === 'cancelled' ? 'This catch-up was cancelled.' : PLAN_GONE;
}
export function planSaveProblem(me: Member | null, raw: PlanInput, existing: InformalPlan | undefined, expected: number | null, now: string): string | null {
  const access = memberProblem(me); if (access || !me) return access;
  if (existing) {
    if (existing.ownerId !== me.id) return PLAN_OWNER;
    const closed = planOpenProblem(existing, now); if (closed) return closed;
    if (expected !== existing.revision) return PLAN_CHANGED;
    if (raw.audienceChapterId !== existing.audienceChapterId) return 'A catch-up’s audience cannot change.';
  } else if (raw.audienceChapterId !== null && raw.audienceChapterId !== me.chapterId) return 'Choose your chapter or the whole club.';
  const p = cleanPlan(raw);
  if (!p.title || [...p.title].length > 80) return 'Give the catch-up a title of 1 to 80 characters.';
  if ([...p.details].length > 1000) return 'Keep the details to 1,000 characters at most.';
  if (!p.place || [...p.place].length > 160) return 'Enter a meeting place of 1 to 160 characters.';
  if (!Number.isFinite(Date.parse(p.startsAt)) || (!existing || p.startsAt !== existing.startsAt) && Date.parse(p.startsAt) < Date.parse(now)) return 'Choose a start time now or later.';
  if (!Number.isFinite(Date.parse(p.endsAt)) || Date.parse(p.endsAt) <= Date.parse(p.startsAt) || Date.parse(p.endsAt) <= Date.parse(now)) return 'Choose an end after the start and after now.';
  if (existing?.scheduleLocked && (p.place !== existing.place || p.startsAt !== existing.startsAt || p.endsAt !== existing.endsAt)) return PLAN_LOCKED;
  return postingRulesProblem(me);
}
export function planPage(plans: InformalPlan[], answers: InformalAnswer[], ctx: PlanAccess, query: PlanQuery, now: string): PlanPage {
  if (query.scope !== 'upcoming' && query.scope !== 'mine') throw new Error('Choose Upcoming or Mine.');
  let after: { startsAt: string; id: string } | null = null;
  if (query.cursor) {
    try { after = JSON.parse(query.cursor); if (!after || !Number.isFinite(Date.parse(after.startsAt)) || typeof after.id !== 'string') throw new Error(); }
    catch { throw new Error('That page is no longer valid. Refresh the list.'); }
  }
  const rows = plans.filter(p => query.scope === 'mine' ? p.ownerId === ctx.me?.id || answers.some(a => a.planId === p.id && a.memberId === ctx.me?.id) : planState(p, now) === 'open')
    .map(p => planView(p, answers, ctx)).filter((p): p is PlanView => p !== null).sort((a,b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  const next = rows.filter(p => !after || p.startsAt > after.startsAt || p.startsAt === after.startsAt && p.id > after.id);
  const limit = Math.max(1, Math.min(100, Math.trunc(query.limit || 30))); const items = next.slice(0, limit);
  return { items, nextCursor: next.length > limit ? JSON.stringify({ startsAt: items.at(-1)!.startsAt, id: items.at(-1)!.id }) : null };
}
