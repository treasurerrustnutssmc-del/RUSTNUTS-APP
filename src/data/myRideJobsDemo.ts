import { myRideJobsPage,type MyRideJobsQuery } from '../domain/myRideJobs';
import type { RideJob,RideJobsContext } from '../domain/rideJobs';
import { myRideJobsDemoContext } from './myRideJobsDemoContext';
/** Validate current authority before consulting the same store that the existing checklist edits. */
export function readMyRideJobsDemo(source:{assigned(ctx:RideJobsContext):RideJob[]},ctx:RideJobsContext,query:MyRideJobsQuery,now?:Date){
 const selected=now?myRideJobsDemoContext(ctx,now):ctx;
 myRideJobsPage(selected,[],query);
 return myRideJobsPage(selected,source.assigned(selected),query);
}
