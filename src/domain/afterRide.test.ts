import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who, member } from './planning.testkit';
import { afterRideFor, canOpenAfterRide, ownAfterRideJobs } from './afterRide';
import type { RideJob } from './rideJobs';

const data = planningClub();
const ride = data.rides[0];
const me = who(data, 'rider');
const today = '2026-11-09';
const job: RideJob = { id:'j', rideId:ride.id, description:'Pack cups', assigneeId:me.id, dueOn:null, state:'open', version:1, createdBy:null, createdAt:'2026-11-01T00:00:00Z', updatedBy:null, updatedAt:'2026-11-01T00:00:00Z', completedBy:null, completedAt:null };

test('past ride entry uses current approved non-Family access and whole Melbourne ride day', () => {
  assert.equal(canOpenAfterRide(me, ride, data, today), true);
  assert.equal(canOpenAfterRide(me, ride, data, '2026-11-08'), false);
  assert.equal(canOpenAfterRide(me, {...ride,endsAt:'2026-11-10T02:00:00Z'}, data, today), false);
  assert.equal(canOpenAfterRide(me, {...ride,allDay:true,endsAt:'2026-11-08T13:00:00Z'}, data, today), true);
  for (const viewer of [null, member(me.id,{status:'family'}),member(me.id,{approval:'suspended'})]) assert.equal(canOpenAfterRide(viewer, ride, data, today),false);
  assert.equal(canOpenAfterRide(me,ride,{...data,members:[]},today),false);
  assert.equal(canOpenAfterRide(me,undefined,data,today),false);
});
test('cancelled, off and postponed rides cannot imply an after-ride completion',()=>{
  assert.equal(canOpenAfterRide(me,{...ride,cancelledAt:'2026-11-07T00:00:00Z'},data,today),false);
  for(const state of ['off','postponed'] as const) assert.equal(canOpenAfterRide(me,ride,{...data,rideCalls:[{rideId:ride.id,state,reason:'',newDay:null,calledBy:null,calledAt:'2026-11-07T00:00:00Z'}]},today),false);
});
test('projection distinguishes no route, missing linked route and archived route',()=>{
  assert.equal(afterRideFor(me,ride.id,data,today)?.route.state,'linked');
  assert.equal(afterRideFor(me,ride.id,{...data,rideRoutes:[]},today)?.route.state,'none');
  assert.equal(afterRideFor(me,ride.id,{...data,routes:[]},today)?.route.state,'missing');
  const archived=afterRideFor(me,ride.id,{...data,routes:data.routes!.map(r=>({...r,archivedAt:'2026-11-01T00:00:00Z'}))},today)!;
  assert.equal(archived.route.state,'archived'); assert.equal(archived.route.canReview,false);
  assert.equal(afterRideFor(me,'absent',data,today),null);
});
test('only own open jobs for this ride appear; completed work and other people stay out',()=>{
  assert.deepEqual(ownAfterRideJobs(me,ride.id,data,today,[job,{...job,id:'done',state:'done'},{...job,id:'other',assigneeId:'sec'},{...job,id:'wrong',rideId:'r-north'}]).map(j=>j.id),['j']);
  assert.deepEqual(ownAfterRideJobs(null,ride.id,data,today,[job]),[]);
});
