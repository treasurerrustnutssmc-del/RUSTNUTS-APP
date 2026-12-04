import type { PastRide, PastRideCursor, RepeatRideAttempt, RepeatRideSource } from '../domain/repeatRide';
import type { RideCategory } from '../domain/types';
import { cleanRideInput } from '../domain/newRide';
import { friendlyError } from './friendlyError';

export type RepeatRideFunctions = {
  repeatable_rides: { Args: { p_before: string | null; p_before_id: string | null }; Returns: PastRide[] };
  repeat_ride_source: { Args: { p_source: string }; Returns: RepeatRideSource };
  repeat_ride: { Args: {
    p_request: string; p_source: string; p_title: string; p_starts_at: string; p_ends_at: string | null; p_all_day: boolean;
    p_category: RideCategory; p_location: string | null; p_notes: string | null; p_website: boolean;
    p_labels: RideCategory[] | null; p_guests_welcome: boolean; p_route: string | null; p_plan_seen: string | null; p_copy_stops: boolean;
  }; Returns: string };
};
type RpcResult<T> = { data: T | null; error: { code?: string; message?: string } | null };
export interface RepeatRideClient {
  rpc<N extends keyof RepeatRideFunctions>(name: N, args: RepeatRideFunctions[N]['Args']): PromiseLike<RpcResult<RepeatRideFunctions[N]['Returns']>>;
}
export class RepeatRideError extends Error {
  constructor(message: string, readonly outcome: 'refused' | 'uncertain') { super(message); }
}
export function repeatRideArgs(attempt: RepeatRideAttempt): RepeatRideFunctions['repeat_ride']['Args'] {
  const input = cleanRideInput(attempt.input);
  return {
    p_request: attempt.requestId, p_source: attempt.sourceId, p_title: input.title, p_starts_at: input.startsAt,
    p_ends_at: input.endsAt, p_all_day: input.allDay, p_category: input.category, p_location: input.location,
    p_notes: input.notes || null, p_website: input.website, p_labels: input.labels ?? null, p_guests_welcome: input.guestsWelcome ?? false,
    p_route: attempt.choices.routeId, p_copy_stops: attempt.choices.copyStops,
    p_plan_seen: attempt.choices.copyStops ? attempt.choices.planUpdatedAt : null,
  };
}
function readResult<T>({ data, error }: RpcResult<T>): T {
  if (error?.code === 'PGRST202') throw new Error('Do this again isn’t available yet.');
  if (error) throw friendlyError(error);
  if (data === null) throw new Error('Couldn’t load the ride. Try again.');
  return data;
}
export async function loadPastRides(client: RepeatRideClient, cursor: PastRideCursor | null): Promise<PastRide[]> {
  return readResult(await client.rpc('repeatable_rides', { p_before: cursor?.startsAt ?? null, p_before_id: cursor?.id ?? null }));
}
export async function loadRepeatRideSource(client: RepeatRideClient, id: string): Promise<RepeatRideSource> {
  return readResult(await client.rpc('repeat_ride_source', { p_source: id }));
}
export async function saveRepeatRide(client: RepeatRideClient, attempt: RepeatRideAttempt): Promise<string> {
  try {
    const { data, error } = await client.rpc('repeat_ride', repeatRideArgs(attempt));
    if (error) {
      const code = error.code ?? '';
      const refused = code === 'P0001' || code === '42501' || /^(22|23|40)/.test(code) || /^PGRST[123]/.test(code);
      const message = code === 'PGRST202' ? 'Do this again isn’t available yet.' : friendlyError(error).message;
      throw new RepeatRideError(message, refused ? 'refused' : 'uncertain');
    }
    if (!data) throw new RepeatRideError('Couldn’t confirm creation. Retry to check the same request.', 'uncertain');
    return data;
  } catch (error) {
    if (error instanceof RepeatRideError) throw error;
    throw new RepeatRideError('Couldn’t confirm creation. Check your connection, then retry the same request.', 'uncertain');
  }
}
