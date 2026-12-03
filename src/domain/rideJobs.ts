import { isApprovedMember } from './access';
import { managesRide } from './crew';
import { isRealIsoDate } from './dates';
import type { ClubData, Member, Ride } from './types';

export type RideJobState = 'open' | 'done' | 'cancelled';
export type RideJobInput = { description: string; assigneeId: string | null; dueOn: string | null; state: RideJobState };
export type RideJob = RideJobInput & { id: string; rideId: string; version: number; createdBy: string | null; createdAt: string; updatedBy: string | null; updatedAt: string; completedBy: string | null; completedAt: string | null };
export type RideJobsContext = { me: Member | null; data: ClubData };
export const RIDE_JOBS_DENIED = 'These ride jobs are unavailable.';
export const RIDE_JOBS_MANAGER = 'Only this ride’s managers can change jobs.';
export const RIDE_JOBS_STALE = 'This job changed. Refresh the list before trying again.';
export const RIDE_JOBS_INPUT = 'Enter a description of 1–300 characters without control characters.';
export const RIDE_JOBS_ASSIGNEE = 'Choose a current approved member or leave the job unassigned.';
export const RIDE_JOBS_DATE = 'Enter a real due date or leave it blank.';
export const RIDE_JOBS_COMPLETE = 'Only the current assignee or a ride manager can complete an open job.';
export const RIDE_JOBS_REOPEN = 'Reopen this job before changing its completed details.';

/** Mirrors rides_for_members, without any guest/public path. */
export function canReadRideJobs(me: Member | null, ride: Ride | undefined): boolean {
  return isApprovedMember(me) && !!ride;
}
export function canManageRideJobs(me: Member | null, ride: Ride | undefined, data: ClubData): boolean {
  return canReadRideJobs(me, ride) && managesRide(me, ride!, data);
}
export function eligibleRideJobAssignees(data: ClubData): Member[] {
  return data.members.filter(isApprovedMember).sort((a,b)=>(a.roadName ?? a.fullName).localeCompare(b.roadName ?? b.fullName));
}
export function rideJobInputProblem(input: Pick<RideJobInput,'description'|'assigneeId'|'dueOn'> & Partial<Pick<RideJobInput,'state'>>, data: ClubData, existing?: Pick<RideJob,'assigneeId'>): string | null {
  const length = [...input.description.trim()].length;
  if (!length || length > 300 || /\p{Cc}/u.test(input.description)) return RIDE_JOBS_INPUT;
  // Cancellation may retain the existing assignment as history; this never grants a new assignment.
  const historicalCancellation = input.state==='cancelled' && !!existing && existing.assigneeId===input.assigneeId;
  if (input.assigneeId !== null && !historicalCancellation && !data.members.some(m=>m.id===input.assigneeId && isApprovedMember(m))) return RIDE_JOBS_ASSIGNEE;
  if (input.dueOn !== null && !isRealIsoDate(input.dueOn)) return RIDE_JOBS_DATE;
  return null;
}
export function rideJobCompletionProblem(me: Member | null, ride: Ride | undefined, job: RideJob | undefined, version: number, data: ClubData): string | null {
  if (!canReadRideJobs(me,ride) || !job || job.rideId!==ride!.id) return RIDE_JOBS_DENIED;
  if (job.version!==version) return RIDE_JOBS_STALE;
  if (job.state!=='open' || (!canManageRideJobs(me,ride,data) && job.assigneeId!==me!.id)) return RIDE_JOBS_COMPLETE;
  return null;
}

/** Identity and authority changes remount all private reads and drafts. Roster changes also drop stale picks. */
export function rideJobsScopeKey(ctx: RideJobsContext, rideId: string, isDemo: boolean, session: string): string | null {
  const ride=ctx.data.rides.find(r=>r.id===rideId);
  if (!canReadRideJobs(ctx.me,ride)) return null;
  return JSON.stringify([ctx.me!.id, ctx.me!.approval, ctx.me!.status, rideId, ride!.category, canManageRideJobs(ctx.me,ride,ctx.data), isDemo,session,
    ctx.data.positions,ctx.data.members.map(m=>[m.id,m.approval,m.status,m.fullName,m.roadName])]);
}
