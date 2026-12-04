import {
  decideGuestRideBuddy, projectGuestRideBuddy, reconcileGuestRideBuddy, reviewGuestRideBuddy,
  type GuestRideBuddyContext, type GuestRideBuddyIntent, type GuestRideBuddyRow,
} from '../domain/guestRideBuddy';
import { guestRideBuddyId } from '../../supabase/functions/_shared/guestRideBuddy';

export const BUDDY_UNAVAILABLE = 'This introduction is unavailable.';
export type BuddyGuard = () => void;
export type BuddyRequest = { publication: string; selection: string; request: string; consent: true };

/** In-memory persistence only. The owning pass service serializes writes and supplies current parents. */
export function createDemoGuestRideBuddy() {
  const rows = new Map<string, GuestRideBuddyRow>();
  function reconcile(contexts: readonly GuestRideBuddyContext[]) {
    const byPass = new Map(contexts.map(context => [context.pass.requestId, context]));
    for (const [id, row] of rows) {
      const context = byPass.get(row.passRequestId);
      if (context && Date.parse(context.pass.expiresAt) <= Date.parse(context.now)) { rows.delete(id); continue; }
      rows.set(id, context ? reconcileGuestRideBuddy(row, context) : { ...row, status: 'ended' });
    }
  }
  return {
    reconcile,
    passForRequest(request: string) { const id = guestRideBuddyId(request); return id ? rows.get(id)?.passRequestId : undefined; },
    decide(context: GuestRideBuddyContext, contexts: readonly GuestRideBuddyContext[], intent: GuestRideBuddyIntent) {
      reconcile(contexts);
      const result = decideGuestRideBuddy(context, [...rows.values()], intent);
      if (!result.ok) throw new Error(BUDDY_UNAVAILABLE);
      rows.set(result.row.request, result.row);
    },
    project(context: GuestRideBuddyContext) { return projectGuestRideBuddy(context, [...rows.values()]); },
    review(contexts: readonly GuestRideBuddyContext[], rideId: string, actorId: string | null) {
      reconcile(contexts);
      const byPass = new Map(contexts.map(context => [context.pass.requestId, context]));
      return [...rows.values()].flatMap(row => {
        const context = byPass.get(row.passRequestId);
        const review = context && reviewGuestRideBuddy(context, row, rideId, actorId);
        return review ? [review] : [];
      });
    },
  };
}
