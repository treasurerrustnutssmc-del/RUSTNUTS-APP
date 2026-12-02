import { type EarlierIncidentPage, type IncidentInput, type IncidentRecord, INCIDENT_DENIED, INCIDENT_RETRY_CHANGED } from '../domain/rideIncidents';
import { supabase } from './supabase';

export type RideIncidentFunctions = {
  earlier_incident_rides: { Args: { p_until: string | null; p_ride: string | null }; Returns: EarlierIncidentPage };
  list_ride_incidents: { Args: { p_ride: string }; Returns: IncidentRecord[] };
  record_ride_incident: { Args: { p_ride: string; p_request: string; p_date: string; p_time: string;
    p_place: string; p_facts: string; p_actions: string; p_follow_up: string; p_escalation: string }; Returns: string };
};

// A failure can contain raw database diagnostics. Only pass fixed recovery copy to the screen.
function refused(err: { code?: string; message?: string }, reading: boolean): Error {
  if (err.code === '42501') return new Error(INCIDENT_DENIED);
  if (err.code === '22023' && err.message === INCIDENT_RETRY_CHANGED) return new Error(INCIDENT_RETRY_CHANGED);
  return new Error(reading ? 'Couldn’t load these reports. Check your connection and try again.'
    : 'Couldn’t confirm the save. Check your connection and try again with this form.');
}

export async function listLiveRideIncidents(rideId: string): Promise<IncidentRecord[]> {
  const result = await supabase().rpc('list_ride_incidents', { p_ride: rideId });
  if (result.error) throw refused(result.error, true);
  return result.data ?? [];
}
export async function saveLiveRideIncident(rideId: string, requestId: string, input: IncidentInput): Promise<string> {
  const result = await supabase().rpc('record_ride_incident', { p_ride: rideId, p_request: requestId,
    p_date: input.occurredOn, p_time: input.time, p_place: input.place, p_facts: input.facts, p_actions: input.actions,
    p_follow_up: input.followUp, p_escalation: input.escalation });
  if (result.error) throw refused(result.error, false);
  return result.data;
}

export async function earlierLiveIncidents(until: string | null, picked?: string): Promise<EarlierIncidentPage> {
  const result = await supabase().rpc('earlier_incident_rides', { p_until: until, p_ride: picked ?? null });
  if (result.error) throw refused(result.error, true);
  return result.data;
}
