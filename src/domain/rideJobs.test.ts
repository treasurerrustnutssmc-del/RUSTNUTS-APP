import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who, member } from './planning.testkit';
import { canReadRideJobs, canManageRideJobs, rideJobInputProblem, rideJobCompletionProblem, type RideJob } from './rideJobs';

const data = planningClub();
const ride = data.rides[0];
const job: RideJob = { id: 'job', rideId: ride.id, description: 'Bring paper cups', assigneeId: 'rider', dueOn: null, state: 'open', version: 1, createdBy: 'sec', createdAt: '2026-12-03T00:00:00Z', updatedBy: 'sec', updatedAt: '2026-12-03T00:00:00Z', completedBy: null, completedAt: null };

test('reads use the existing approved non-Family ride member boundary', () => {
  for (const id of ['sec', 'rider', 'northsec', 'fng', 'sup', 'legacy']) assert.equal(canReadRideJobs(who(data,id), ride), true, id);
  for (const me of [null, who(data,'applicant'), member('f',{status:'family'}), member('s',{approval:'suspended'})]) assert.equal(canReadRideJobs(me,ride),false);
  assert.equal(canReadRideJobs(who(data,'sec'), undefined),false);
});
test('management reuses the current category guard, not the assigned Road Captain', () => {
  for (const id of ['sec','tre','chair']) assert.equal(canManageRideJobs(who(data,id),ride,data),true,id);
  for (const id of ['rc','rider','northsec','applicant']) assert.equal(canManageRideJobs(who(data,id),ride,data),false,id);
  assert.equal(canManageRideJobs(who(data,'sec'),ride,{...data,positions:[]}),false);
});
test('description, optional eligible assignee, and real date are validated', () => {
  const input = {description:'  Bring cups  ',assigneeId:null,dueOn:null};
  assert.equal(rideJobInputProblem(input,data),null);
  assert.equal(rideJobInputProblem({...input,description:'🛠'.repeat(300)},data),null);
  for(const description of ['', ' ', 'x'.repeat(301), 'bad\u0000value']) assert.ok(rideJobInputProblem({...input,description},data));
  for(const assigneeId of ['missing','applicant']) assert.ok(rideJobInputProblem({...input,assigneeId},data));
  assert.equal(rideJobInputProblem({...input,assigneeId:'sup',dueOn:'2028-02-29'},data),null);
  for(const dueOn of ['2027-02-29','0000-01-01','2026-13-01','2026-1-1']) assert.ok(rideJobInputProblem({...input,dueOn},data));
});
test('only a current eligible assignee or manager can complete an open current job', () => {
  assert.equal(rideJobCompletionProblem(who(data,'rider'),ride,job,1,data),null);
  assert.equal(rideJobCompletionProblem(who(data,'sec'),ride,job,1,data),null);
  for(const id of ['rc','tg','northsec','applicant']) assert.ok(rideJobCompletionProblem(who(data,id),ride,job,1,data),id);
  assert.ok(rideJobCompletionProblem(member('rider',{approval:'suspended'}),ride,job,1,data));
  assert.ok(rideJobCompletionProblem(who(data,'rider'),ride,{...job,assigneeId:'tg'},1,data));
  assert.ok(rideJobCompletionProblem(who(data,'rider'),ride,job,0,data));
  assert.ok(rideJobCompletionProblem(who(data,'rider'),ride,{...job,state:'cancelled'},1,data));
  assert.ok(rideJobCompletionProblem(who(data,'rider'),data.rides[1],job,1,data));
});
