import { type WebsiteSignupInput, websiteFormProblem } from '../domain/websiteSignups';
import { SUPABASE_URL } from './config';

// The same public edge and database transaction already used for club website reservations.
export async function bookGuestPlace(rideId: string, input: WebsiteSignupInput): Promise<void> {
  const problem = websiteFormProblem(input, []);
  if (problem) throw new Error(problem);
  const response = await fetch(SUPABASE_URL + '/functions/v1/site-api/charity-signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, ride: rideId }),
  });
  const result = await response.json();
  if (!response.ok || result?.ok !== true) throw new Error(result?.error || 'Couldn’t confirm your place. Try again.');
}
