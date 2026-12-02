import { publicGuestEvents, type PublicGuestEvent } from '../domain/guestCharity';
import type { ParticipationContext } from '../domain/participationContract';
import { listParticipationEvents } from './rideParticipationApi';
import { friendlyError, supabase } from './supabase';

export type GuestCharityFunctions = {
  guest_charity_events: { Args: { p_ride: string | null }; Returns: PublicGuestEvent[] };
};

/** Both providers return only the public projection, regardless of the current member session. */
export async function listGuestCharityEvents(rideId?: string, demoContext?: ParticipationContext): Promise<PublicGuestEvent[]> {
  if (demoContext) {
    const declarations = await listParticipationEvents(rideId, { data: demoContext.data, me: null });
    return publicGuestEvents(demoContext.data, new Date().toISOString(), new Set(declarations.filter(e => e.guestsAllowed).map(e => e.rideId)), rideId);
  }
  if (rideId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rideId)) return [];
  const { data, error } = await supabase().rpc('guest_charity_events', { p_ride: rideId ?? null });
  // A not-yet-deployed public projection is unavailable, not an empty programme or a reason to
  // fall back to the broader member/legacy website endpoints.
  if (error) throw friendlyError(error);
  return data ?? [];
}
