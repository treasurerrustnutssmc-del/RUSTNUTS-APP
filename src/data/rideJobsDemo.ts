import { canReadRideJobs, canManageRideJobs, rideJobInputProblem, rideJobCompletionProblem, RIDE_JOBS_DENIED, RIDE_JOBS_MANAGER, RIDE_JOBS_STALE, RIDE_JOBS_REOPEN, type RideJob, type RideJobInput, type RideJobsContext } from '../domain/rideJobs';
import { isApprovedMember } from '../domain/access';

/** One isolated store per mounted demo session. No private jobs enter ClubData/public ride projections. */
export function createRideJobsDemo(now: () => string = () => new Date().toISOString()) {
  const jobs = new Map<string,RideJob>();
  const access=(ctx:RideJobsContext,rideId:string)=>{
    const ride=ctx.data.rides.find(r=>r.id===rideId);
    const me=ctx.data.members.find(m=>m.id===ctx.me?.id) ?? null;
    if(!canReadRideJobs(me,ride)) throw new Error(RIDE_JOBS_DENIED);
    return {ride:ride!,me:me!};
  };
  return {
    assigned(ctx:RideJobsContext):RideJob[]{
      const me=ctx.data.members.find(m=>m.id===ctx.me?.id)??null;
      if(!isApprovedMember(me))throw new Error(RIDE_JOBS_DENIED);
      return [...jobs.values()].filter(j=>j.assigneeId===me!.id && j.state==='open' && canReadRideJobs(me,ctx.data.rides.find(r=>r.id===j.rideId)))
        .sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)).map(j=>({...j}));
    },
    list(ctx:RideJobsContext,rideId:string):RideJob[]{
      access(ctx,rideId);
      return [...jobs.values()].filter(j=>j.rideId===rideId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)).map(j=>({...j}));
    },
    save(ctx:RideJobsContext,rideId:string,id:string,version:number,input:RideJobInput):void {
      const {me,ride}=access(ctx,rideId);
      if(!canManageRideJobs(me,ride,ctx.data)) throw new Error(RIDE_JOBS_MANAGER);
      if(!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))throw new Error('This job request is invalid.');
      const old=jobs.get(id);
      if((old && (old.rideId!==rideId || old.version!==version)) || (!old && version!==0))throw new Error(RIDE_JOBS_STALE);
      const problem=rideJobInputProblem(input,ctx.data,old);if(problem)throw new Error(problem);
      if(!['open','done','cancelled'].includes(input.state))throw new Error('Choose Open, Done or Cancelled.');
      if(old?.state==='done' && input.state==='done' && (old.description!==input.description.trim() || old.assigneeId!==input.assigneeId || old.dueOn!==input.dueOn))throw new Error(RIDE_JOBS_REOPEN);
      const at=now();
      jobs.set(id,{...input,description:input.description.trim(),id,rideId,version:version+1,
        createdBy:old?.createdBy ?? me.id,createdAt:old?.createdAt ?? at,updatedBy:me.id,updatedAt:at,
        completedBy:input.state==='done'?(old?.state==='done'?old.completedBy:me.id):null,
        completedAt:input.state==='done'?(old?.state==='done'?old.completedAt:at):null});
    },
    complete(ctx:RideJobsContext,rideId:string,id:string,version:number):void {
      const {me,ride}=access(ctx,rideId); const job=jobs.get(id);
      const problem=rideJobCompletionProblem(me,ride,job,version,ctx.data);if(problem)throw new Error(problem);
      const at=now();jobs.set(id,{...job!,state:'done',version:version+1,updatedAt:at,updatedBy:me.id,completedAt:at,completedBy:me.id});
    },
  };
}
