import type { DeskHistory, DeskRide, ParticipationContext, ParticipationDeclaration, ParticipationDesk, ParticipationEvent, ParticipationEvidence, ParticipationReceipt } from '../domain/participationContract';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uuid as expoUuid } from 'expo-modules-core';
import { createParticipationDemo } from './rideParticipationApiDemo';
import { appMode, demoSession, liveDataOn } from './reviewMode';
import { friendlyError, supabase } from './supabase';

export type ParticipationFunctions = {
  participation_receipt: { Args: { p_ride: string; p_version: string; p_request: string }; Returns: ParticipationReceipt | null };
  participation_events: { Args: { p_ride: string | null }; Returns: ParticipationEvent[] };
  set_participation_form: { Args: { p_ride: string; p_expected: string | null; p_enabled: boolean; p_warnings: string; p_terms: string }; Returns: undefined };
  record_ride_participation: { Args: { p_ride: string; p_version: string; p_request: string; p_declaration: ParticipationDeclaration }; Returns: ParticipationReceipt };
  participation_evidence: { Args: { p_ride: string; p_reference: string }; Returns: ParticipationEvidence };
  past_participation_desks: { Args: { p_before: string | null; p_before_ride: string | null }; Returns: DeskHistory };
  participation_desk: { Args: { p_ride: string; p_before: number | null }; Returns: ParticipationDesk };
};

let synthetic: ReturnType<typeof createParticipationDemo> | undefined;
appMode.subscribe(() => { synthetic = undefined; });
const demo = () => synthetic ??= createParticipationDemo(demoSession.now());
// A request is also an opaque capability for its minimal receipt. Use OS/browser random bytes.
export const newParticipationRequestId = () => expoUuid.v4();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listParticipationEvents(rideId?: string, context?: ParticipationContext): Promise<ParticipationEvent[]> {
  if (!liveDataOn()) return demo().list(rideId, context, new Date());
  if (rideId && !uuid.test(rideId)) return [];
  const { data, error } = await supabase().rpc('participation_events', { p_ride: rideId ?? null });
  // During a staged rollout, an app can arrive before the inactive-by-default migration.
  if (error?.code === 'PGRST202' || error?.code === '42883') return [];
  if (error) throw friendlyError(error);
  return data ?? [];
}

export async function submitParticipation(rideId: string, version: string, requestId: string, declaration: ParticipationDeclaration,
  context?: ParticipationContext): Promise<ParticipationReceipt> {
  if (!liveDataOn()) {
    const receipt = demo().submit(rideId, version, requestId, declaration, context, new Date());
    // Only the non-identifying demo receipt survives an app restart. No names or declaration are cached.
    await AsyncStorage.setItem(demoReceiptKey(rideId,version,requestId), JSON.stringify(receipt)).catch(() => undefined);
    return receipt;
  }
  const { data, error } = await supabase().rpc('record_ride_participation', {
    p_ride: rideId, p_version: version, p_request: requestId, p_declaration: declaration,
  });
  if (error) throw friendlyError(error);
  if (!data?.reference || !data.acceptedAt) throw new Error('Couldn’t confirm the sign-in. Retry with this form.');
  return data;
}

export async function registrationDesk(rideId: string, context: ParticipationContext, before?: number): Promise<ParticipationDesk> {
  if (!liveDataOn()) return demo().desk(rideId, context, before, new Date());
  const { data, error } = await supabase().rpc('participation_desk', { p_ride: rideId, p_before: before ?? null });
  if (error) throw friendlyError(error);
  if (!data) throw new Error('Couldn’t load this registration desk. Try again.');
  return data;
}

export async function setParticipationForm(rideId: string, expected: string | null, enabled: boolean, warnings: string, context: ParticipationContext, reviewedTerms: string) {
  if (!liveDataOn()) return demo().setForm(rideId, expected, enabled, warnings, context, new Date(), reviewedTerms);
  const { error } = await supabase().rpc('set_participation_form', { p_ride: rideId, p_expected: expected, p_enabled: enabled, p_warnings: warnings, p_terms: reviewedTerms });
  if (error) throw friendlyError(error);
}

export async function signedParticipationWords(rideId: string, reference: string, ctx: ParticipationContext): Promise<ParticipationEvidence> {
  if (!liveDataOn()) return demo().evidence(rideId, reference, ctx);
  const { data, error } = await supabase().rpc('participation_evidence', { p_ride: rideId, p_reference: reference });
  if (error) throw friendlyError(error);
  if (!data) throw new Error('No declaration here with that reference.');
  return data;
}

const demoReceiptKey = (ride: string, version: string, request: string) => 'ride-demo-receipt:' + [ride,version,request].join(':');

export async function getParticipationReceipt(rideId: string, version: string, requestId: string): Promise<ParticipationReceipt | null> {
  if (!liveDataOn()) {
    const current = demo().receipt(rideId,version,requestId);
    if (current) return current;
    const stored = await AsyncStorage.getItem(demoReceiptKey(rideId,version,requestId));
    if (!stored) return null;
    const receipt = JSON.parse(stored) as ParticipationReceipt;
    return typeof receipt.reference === 'string' && typeof receipt.acceptedAt === 'string'
      ? { reference: receipt.reference, acceptedAt: receipt.acceptedAt } : null;
  }
  const { data, error } = await supabase().rpc('participation_receipt', { p_ride: rideId,p_version: version,p_request: requestId });
  if (error) throw friendlyError(error);
  return data ?? null;
}

export async function pastParticipationDesks(ctx: ParticipationContext, before?: DeskRide): Promise<DeskHistory> {
  if (!liveDataOn()) return demo().history(ctx,before,new Date());
  const { data, error } = await supabase().rpc('past_participation_desks', {
    p_before: before?.startsAt ?? null, p_before_ride: before?.rideId ?? null,
  });
  if (error?.code === 'PGRST202' || error?.code === '42883') return { rides:[], more:false };
  if (error) throw friendlyError(error);
  return data ?? { rides:[], more:false };
}
