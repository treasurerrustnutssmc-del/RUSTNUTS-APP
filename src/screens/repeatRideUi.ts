import { cleanRideInput, managerProblem, managesCategory, type RideInput } from '../domain/newRide';
import { repeatSourceProblem, type RepeatRideAttempt, type RepeatRideChoices, type RepeatRideSource } from '../domain/repeatRide';
import { newClientRef } from '../domain/shopCart';
import { RIDE_CATEGORIES } from '../domain/labels';
import { RepeatRideError } from '../data/repeatRideApi';
import { NotAllowedError } from '../data/clubContext';
import type { ClubData, Member } from '../domain/types';

export function reviewedRepeat(source: RepeatRideSource, input: RideInput, choices: RepeatRideChoices): RepeatRideAttempt {
  return { requestId: newClientRef(), sourceId: source.ride.id,
    input: { ...cleanRideInput(input), labels: input.labels ? [...input.labels] : null }, choices: { ...choices } };
}
export function createRepeatSubmission() {
  const state = { busy: false, uncertain: false, savedId: null as string | null, attempt: null as RepeatRideAttempt | null };
  return { state, submit: async (attempt: RepeatRideAttempt, save: (a: RepeatRideAttempt) => Promise<string>): Promise<string | null> => {
    if (state.busy) return null;
    if (state.savedId) return state.savedId;
    state.attempt ??= attempt;
    state.busy = true;
    try {
      state.savedId = await save(state.attempt);
      state.uncertain = false;
      return state.savedId;
    } catch (error) {
      // A later permission/validation refusal cannot prove an earlier uncertain attempt rolled back.
      const refused = !state.uncertain && (error instanceof NotAllowedError || (error instanceof RepeatRideError && error.outcome === 'refused'));
      state.uncertain = !refused;
      if (refused) state.attempt = null;
      throw error;
    } finally { state.busy = false; }
  } };
}

/** Owned by the screen, above any permission/loading view. Revocation hides content, never forgets an attempt. */
export function createRepeatSession(ownerId: string | null, sourceId: string) {
  const submission = createRepeatSubmission();
  return { submission, accessProblem: (me: Member | null, source: RepeatRideSource, data: ClubData): string | null => {
    if (!me) return 'Sign in first.';
    if (me.id !== ownerId) return 'Open this ride again from your own account.';
    if (source.ride.id !== sourceId) return 'Open Do this again from the original ride.';
    const sourceProblem = repeatSourceProblem(me, source.ride, data);
    if (sourceProblem) return sourceProblem;
    return submission.state.attempt ? managerProblem(me, [submission.state.attempt.input.category], data) : null;
  } };
}
export type RepeatRideSession = ReturnType<typeof createRepeatSession>;

/** Effective category authority, not merely "manages some ride": changing it replaces the whole list generation. */
export function pastRideAuthorityKey(me: Member | null, data: ClubData): string {
  return JSON.stringify([me?.id ?? null, me?.approval ?? null, RIDE_CATEGORIES.filter(category => managesCategory(me, category, data))]);
}
