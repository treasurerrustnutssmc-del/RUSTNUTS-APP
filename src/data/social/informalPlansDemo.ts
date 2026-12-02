import { canReadPlan, cleanPlan, PLAN_CHANGED, PLAN_GONE, PLAN_OWNER, PLAN_RECEIPT, planOpenProblem, planSaveProblem,
  type InformalAnswer, type InformalPlan, type PlanAccess, type PlanAnswer, type PlanInput } from '../../domain/social/informalPlans';
import { memberProblem } from '../../domain/chat';
export interface PlanStore { plans: InformalPlan[]; answers: InformalAnswer[]; receipts: { ownerId: string; key: string; input: PlanInput; planId: string }[] }
export const emptyPlanStore = (): PlanStore => ({ plans: [], answers: [], receipts: [] });
const refuse = (problem: string | null) => { if (problem) throw new Error(problem); };
export function createPlan(store: PlanStore, ctx: PlanAccess, key: string, raw: PlanInput, now: string): { store: PlanStore; id: string } {
  refuse(memberProblem(ctx.me)); if (!key) throw new Error('Start a new catch-up and try again.');
  const input = cleanPlan(raw); const receipt = store.receipts.find(r => r.ownerId === ctx.me!.id && r.key === key);
  if (receipt) { if (JSON.stringify(receipt.input) !== JSON.stringify(input)) throw new Error(PLAN_RECEIPT); return { store, id: receipt.planId }; }
  refuse(planSaveProblem(ctx.me, input, undefined, null, now));
  const id = `plan-${ctx.me!.id}-${key}`;
  const p: InformalPlan = { ...input, id, ownerId: ctx.me!.id, revision: 1, scheduleLocked: false, cancelledAt: null, takenDownAt: null, createdAt: now, updatedAt: now };
  return { id, store: { ...store, plans: [...store.plans, p], receipts: [...store.receipts, { ownerId: ctx.me!.id, key, input, planId: id }] } };
}
function owned(store: PlanStore, ctx: PlanAccess, id: string): InformalPlan {
  refuse(memberProblem(ctx.me)); const p = store.plans.find(p => p.id === id);
  if (!p) throw new Error(PLAN_GONE); if (p.ownerId !== ctx.me!.id) throw new Error(PLAN_OWNER); return p;
}
export function editPlan(store: PlanStore, ctx: PlanAccess, id: string, revision: number, input: PlanInput, now: string): PlanStore {
  const p = owned(store,ctx,id); refuse(planSaveProblem(ctx.me,input,p,revision,now));
  return { ...store, plans: store.plans.map(x => x.id === id ? { ...x, ...cleanPlan(input), revision: x.revision + 1, updatedAt: now } : x) };
}
export function cancelPlan(store: PlanStore, ctx: PlanAccess, id: string, revision: number, now: string): PlanStore {
  const p = owned(store,ctx,id); if (p.cancelledAt) return store;
  refuse(planOpenProblem(p,now)); if (p.revision !== revision) throw new Error(PLAN_CHANGED);
  return { ...store, plans: store.plans.map(x => x.id === id ? { ...x, cancelledAt: now, revision: x.revision + 1, updatedAt: now } : x) };
}
export function answerPlan(store: PlanStore, ctx: PlanAccess, id: string, revision: number, answer: PlanAnswer | null, now: string): PlanStore {
  refuse(memberProblem(ctx.me)); const p = store.plans.find(p => p.id === id);
  if (!p || !canReadPlan(p,ctx) || p.audienceChapterId !== null && p.audienceChapterId !== ctx.me!.chapterId) throw new Error(PLAN_GONE);
  if (answer !== null && !['in','maybe','out'].includes(answer)) throw new Error('Choose an answer.');
  refuse(planOpenProblem(p,now));
  const previous = store.answers.find(a => a.planId === id && a.memberId === ctx.me!.id);
  if ((previous?.answer ?? null) === answer) return store;
  if (p.revision !== revision) throw new Error(PLAN_CHANGED);
  return { ...store, plans: store.plans.map(x => x.id === id && answer !== null && x.ownerId !== ctx.me!.id ? { ...x, scheduleLocked: true } : x),
    answers: [...store.answers.filter(a => a.planId !== id || a.memberId !== ctx.me!.id), ...(answer === null ? [] : [{ planId: id, memberId: ctx.me!.id, answer, updatedAt: now }])] };
}
