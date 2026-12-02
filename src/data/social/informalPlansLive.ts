import type { Member } from '../../domain/types';
import { createClient } from '@supabase/supabase-js';
import { reportContentProblem } from '../../domain/reports';
import { planFromJson } from './informalPlansApi';

type Result = { data: unknown; error: { message: string; code?: string } | null };
interface Query extends PromiseLike<Result> { setHeader(name: string, value: string): Query }
export interface PlanClient {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string }; access_token: string } | null }; error: unknown }> };
  transport(token: string, current: () => boolean): { rpc(name: string, args: Record<string, unknown>): Query };
}
const changed = () => new Error('Your account changed. Open Catch-ups again.');
export const planFetch = (current: () => boolean, fetcher: typeof fetch = fetch): typeof fetch => (input, init) => {
  if (!current()) throw changed();
  return fetcher(input, init);
};
/** No shared auth state. The final guard runs after the SDK awaits its captured token. */
export function planTransport(url: string, key: string, token: string, current: () => boolean, fetcher: typeof fetch = fetch) {
  return createClient(url, key, { accessToken: async () => token, global: { fetch: planFetch(current, fetcher) } });
}
/** Auth events invalidate immediately, including A→B→A before React receives new member data. */
export function createPlanAuthority(initialUser: string | null) {
  let user = initialUser; let epoch = 0;
  return {
    session(next: string | null) { if (next !== user) { user = next; epoch++; } },
    invalidate() { epoch++; },
    capture(memberCurrent: () => boolean) { const started = epoch; return () => started === epoch && memberCurrent(); },
  };
}
/** Pin the checked JWT: Supabase's internal token await must never substitute a later account. */
export async function planRpc(db: PlanClient, memberId: string, current: () => boolean, name: string, args: Record<string, unknown>): Promise<Result> {
  if (!current()) throw changed();
  const { data, error } = await db.auth.getSession();
  if (!current() || error || data.session?.user.id !== memberId || !data.session.access_token) throw changed();
  const result = await db.transport(data.session.access_token, current).rpc(name, args).setHeader('Authorization', `Bearer ${data.session.access_token}`);
  if (!current()) throw changed();
  return result;
}
export async function reportPlanContent(db: PlanClient, me: Member, current: () => boolean, targetId: string, reason: string): Promise<void> {
  const loaded = await planRpc(db, me.id, current, 'informal_plan', { p_id: targetId });
  if (loaded.error) throw new Error(loaded.error.message);
  const plan = planFromJson(loaded.data);
  const target = plan && plan.id === targetId ? { kind: 'informal_plan' as const, id: plan.id, authorId: plan.ownerId, gone: !!plan.takenDownAt, snapshot: plan.title } : undefined;
  const problem = reportContentProblem(me, 'informal_plan', target, reason);
  if (problem) throw new Error(problem);
  const result = await planRpc(db, me.id, current, 'report_content', { p_kind: 'informal_plan', p_target: targetId, p_reason: reason });
  if (result.error) throw new Error(result.error.message);
}
