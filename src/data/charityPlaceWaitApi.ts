import {
  CHARITY_WAIT_UNAVAILABLE, readAdmissionContextResult, readDecision, readOwnResult, readWaitQueue,
  type CharityWaitCursor, type CharityWaitIntent, type CharityWaitMode, type CharityWaitRpcs, type CharityWaitVersion, type RosterCursor
} from '../domain/charityPlaceWait';
import { GUEST_PASS_ERRORS } from '../../supabase/functions/_shared/guestPassEndpoint';
import { GuestPassRefusal } from './guestEventPassApi';

type RpcName = keyof CharityWaitRpcs;
export type CharityPlaceWaitRpc = <N extends RpcName>(owner: string, name: N, args: CharityWaitRpcs[N]['Args'], guard?: () => void) =>
  PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failed = () => new Error('Couldn’t check the waiting list. Try again.');
function valid<T>(value: T | undefined): T {
  if (value === undefined) throw failed();
  return value;
}

export function createCharityPlaceWaitApi(rpc: CharityPlaceWaitRpc) {
  async function call<N extends RpcName>(actor: string, name: N, args: CharityWaitRpcs[N]['Args'], guard?: () => void) {
    if (!uuid.test(actor) || !uuid.test(args.p_ride)) throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE);
    guard?.();
    const { data, error } = await rpc(actor, name, args, guard);
    if (error) {
      if (error.code === '42501' || error.code === 'PGRST301') throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE);
      if (error.code === 'P0001' && error.message && GUEST_PASS_ERRORS.includes(error.message)) throw new GuestPassRefusal(error.message);
      throw failed();
    }
    return data;
  }
  return {
    context: async (id: string, ride: string, mode: CharityWaitMode, guard?: () => void) =>
      valid(readAdmissionContextResult(await call(id, 'charity_place_wait_context', { p_ride: ride, p_mode: mode }, guard), mode)),
    mine: async (id: string, ride: string, guard?: () => void) => valid(readOwnResult(await call(id, 'my_charity_place_wait', { p_ride: ride }, guard))),
    queue: async (id: string, ride: string, cursor: CharityWaitCursor | null = null, confirmedCursor: RosterCursor | null = null, check: string | null = null, guard?: () => void) =>
      valid(readWaitQueue(await call(id, 'charity_place_wait_queue', { p_ride: ride, p_cursor: cursor, p_confirmed_cursor: confirmedCursor, p_check: check }, guard), { cursor, confirmedCursor, check })),
    join: async (id: string, ride: string, request: string, intent: CharityWaitIntent<'member'>, guard?: () => void) => {
      const ack = await call(id, 'join_charity_place_wait', { p_ride: ride, p_request: request, p_intent: intent }, guard);
      if (!ack || typeof ack !== 'object' || Object.keys(ack).length !== 1 || !('requestId' in ack) || ack.requestId !== request.toLowerCase()) throw failed();
      return { requestId: request };
    },
    decide: async (id: string, ride: string, kind: 'withdraw' | 'promote', request: string, version: CharityWaitVersion, operation: string, guard?: () => void) =>
      valid(readDecision(await call(id, kind === 'withdraw' ? 'withdraw_charity_place_wait' : 'promote_charity_place_wait',
        { p_ride: ride, p_request: request, p_version: version, p_operation: operation }, guard), { requestId: request, operationId: operation, kind })),
  };
}
export type CharityPlaceWaitApi = ReturnType<typeof createCharityPlaceWaitApi>;
