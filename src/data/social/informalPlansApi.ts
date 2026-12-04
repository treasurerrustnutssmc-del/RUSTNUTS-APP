import { cleanPlan, type PlanInput, type PlanPage, type PlanView } from '../../domain/social/informalPlans';
const unreadable = () => new Error('The catch-ups could not be read. Refresh and try again.');
const answer = (x: unknown) => x === 'in' || x === 'maybe' || x === 'out';
const stamp = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x));
export function planFromJson(raw: unknown): PlanView | null {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object') throw unreadable();
  const r = raw as Record<string, unknown>;
  for (const k of ['id','owner_id','title','details','place']) if (typeof r[k] !== 'string') throw unreadable();
  for (const k of ['starts_at','ends_at','created_at','updated_at']) if (!stamp(r[k])) throw unreadable();
  for (const k of ['cancelled_at','taken_down_at']) if (r[k] !== null && !stamp(r[k])) throw unreadable();
  if (r.audience_chapter_id !== null && typeof r.audience_chapter_id !== 'string' || !Number.isInteger(r.revision) || Number(r.revision)<1 || typeof r.schedule_locked !== 'boolean' || r.my_answer !== null && !answer(r.my_answer)) throw unreadable();
  const counts = r.counts as PlanView['counts'];
  if (!counts || !['in','maybe','out'].every(k => Number.isInteger(counts[k as keyof typeof counts]) && counts[k as keyof typeof counts]>=0)) throw unreadable();
  if (!Array.isArray(r.respondents) || r.respondents.some(x => !x || typeof x.member_id !== 'string' || !answer(x.answer))) throw unreadable();
  const iso = (v: unknown) => new Date(v as string).toISOString();
  return { id: r.id as string, ownerId: r.owner_id as string, title: r.title as string, details: r.details as string, place: r.place as string,
    startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), audienceChapterId: r.audience_chapter_id as string | null,
    revision: r.revision as number, scheduleLocked: r.schedule_locked, cancelledAt: r.cancelled_at === null ? null : iso(r.cancelled_at),
    takenDownAt: r.taken_down_at === null ? null : iso(r.taken_down_at), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
    myAnswer: r.my_answer as PlanView['myAnswer'], counts, respondents: r.respondents.map(x => ({ memberId: x.member_id, answer: x.answer })) };
}
export function planPageFromJson(raw: unknown): PlanPage {
  if (!raw || typeof raw !== 'object') throw unreadable(); const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.items) || r.next_cursor !== null && typeof r.next_cursor !== 'string') throw unreadable();
  const items = r.items.map(planFromJson); if (items.some(p => !p)) throw unreadable();
  return { items: items as PlanView[], nextCursor: r.next_cursor as string | null };
}
export const planInputJson = (raw: PlanInput) => { const p = cleanPlan(raw); return { title: p.title, details: p.details, place: p.place,
  starts_at: p.startsAt, ends_at: p.endsAt, audience_chapter_id: p.audienceChapterId }; };
export interface PlanSubmission { requestId: string; input: PlanInput }
/** Only server refusals reached after its locked receipt lookup prove this request did not commit. */
export class PlanCreateRefused extends Error {}
export const planCreateRefusal = (message:string):boolean => [
  'Choose your chapter or the whole club.','Give the catch-up a title of 1 to 80 characters.',
  'Keep the details to 1,000 characters at most.','Enter a meeting place of 1 to 160 characters.',
  'Choose a start time now or later.','Choose an end after the start and after now.',
  'Agree to the club rules for chats and posts first.',
].includes(message);
/** In-memory authored drafts only, above account-keyed providers and navigation. No disk persistence. */
export function createPlanSubmissions() {
  const pending = new Map<string, PlanSubmission>(); const running = new Map<string, Promise<string>>();
  return {
    pending: (memberId: string): PlanSubmission | null => pending.get(memberId) ?? null,
    submit(memberId: string, raw: PlanInput, newId: () => string, current: () => boolean, write: (key: string, input: PlanInput) => Promise<string>): Promise<string> {
      const input = cleanPlan(raw); const prior = pending.get(memberId);
      if (!current()) return Promise.reject(new Error('Your account changed. Open Catch-ups again.'));
      if (prior && JSON.stringify(prior.input) !== JSON.stringify(input)) return Promise.reject(new Error('Finish the pending catch-up before starting another.'));
      const active = running.get(memberId); if (active) return active;
      const submission = prior ?? { requestId: newId(), input }; pending.set(memberId, submission);
      const run = (async () => {
        try {
          const id = await write(submission.requestId, submission.input);
          if (!current()) throw new Error('Your account changed. Open Catch-ups again.');
          pending.delete(memberId); return id;
        } catch(error) {
          if(error instanceof PlanCreateRefused&&current())pending.delete(memberId);
          throw error;
        }
      })();
      running.set(memberId, run);
      void run.finally(() => { if (running.get(memberId) === run) running.delete(memberId); }).catch(() => {});
      return run;
    },
  };
}
export type PlanSubmissions = ReturnType<typeof createPlanSubmissions>;
