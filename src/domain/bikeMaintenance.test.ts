import assert from 'node:assert/strict';
import test from 'node:test';
import * as access from './access';
import { planningClub } from './planning.testkit';
import { maintenanceWorkProblem, maintenanceTaskProblem, maintenanceReadingProblem, maintenanceDueState, maintenanceBikeLabel, type MaintenanceBook, type MaintenanceTask, type MaintenanceWorkInput } from './bikeMaintenance';
const today='2026-12-03';
const work:MaintenanceWorkInput={performedOn:today,kind:'service',summary:'Oil change',odometerKm:38000,parts:'Filter 123',notes:''};
const book:MaintenanceBook={id:'b',ownerId:'a',bikeId:'bike',make:'Honda',model:'CB',year:2010,nickname:null,archivedAt:null,odometerKm:44000,odometerOn:today,revision:1,createdAt:'2026-12-03T00:00:00Z',updatedAt:'2026-12-03T00:00:00Z',taskSummary:{open:0,due:0,readingNeeded:0}};
const task:MaintenanceTask={id:'t',bookId:'b',title:'Oil',dueOn:'2027-06-01',dueKm:44000,completedAt:null,revision:1,createdAt:book.createdAt,updatedAt:book.updatedAt};
test('only approved owners including Family write; a present pending owner retains self service',()=>{
 const me=planningClub().members[0];const rules=access as unknown as {canUsePrivateBikeHistory:(m:unknown)=>boolean;canWritePrivateBikeHistory:(m:unknown)=>boolean};
 assert.equal(rules.canWritePrivateBikeHistory?.({...me,approval:'approved',status:'family'}),true);
 for(const approval of ['pending','suspended','declined']){assert.equal(rules.canUsePrivateBikeHistory({...me,approval}),true);assert.equal(rules.canWritePrivateBikeHistory({...me,approval}),false);}
 assert.equal(rules.canUsePrivateBikeHistory(null),false);
});
test('work validates actual dates, Unicode counts, kinds and exact km boundaries',()=>{
 assert.equal(maintenanceWorkProblem(work,today),null);
 for(const performedOn of ['2026-02-30','2026-12-04','x'])assert.ok(maintenanceWorkProblem({...work,performedOn},today));
 for(const odometerKm of [-1,0.5,2000001,Infinity,NaN])assert.ok(maintenanceWorkProblem({...work,odometerKm},today));
 for(const odometerKm of [0,2000000,null])assert.equal(maintenanceWorkProblem({...work,odometerKm},today),null);
 assert.equal(maintenanceWorkProblem({...work,summary:'😀'.repeat(120)},today),null);
 assert.ok(maintenanceWorkProblem({...work,summary:'😀'.repeat(121)},today));
 assert.ok(maintenanceWorkProblem({...work,parts:'a'.repeat(1001)},today));assert.ok(maintenanceWorkProblem({...work,notes:'a'.repeat(2001)},today));
 assert.ok(maintenanceWorkProblem({...work,kind:'unknown' as never},today));
});
test('tasks need at least one valid threshold, with past dates allowed',()=>{
 assert.ok(maintenanceTaskProblem({title:'Oil',dueOn:null,dueKm:null}));
 assert.equal(maintenanceTaskProblem({title:'Oil',dueOn:'2020-01-01',dueKm:0}),null);
 assert.ok(maintenanceTaskProblem({title:' ',dueOn:today,dueKm:null}));
 assert.ok(maintenanceTaskProblem({title:'Oil',dueOn:'2026-02-30',dueKm:null}));
});
test('either exact threshold is due and missing distance never implies all clear',()=>{
 assert.equal(maintenanceDueState(task,book,today).state,'due');
 assert.equal(maintenanceDueState({...task,dueKm:null,dueOn:today},book,today).daysRemaining,0);
 assert.equal(maintenanceDueState(task,{...book,odometerKm:null},today).state,'reading_needed');
 const due=maintenanceDueState({...task,dueOn:today},{...book,odometerKm:null},today);assert.equal(due.state,'due');assert.equal(due.readingMissing,true);
 assert.equal(maintenanceDueState(task,{...book,archivedAt:book.createdAt},today).state,'paused');
 assert.equal(maintenanceDueState({...task,completedAt:book.createdAt},{...book,archivedAt:book.createdAt},today).state,'completed');
 assert.equal(maintenanceDueState({...task,dueOn:'2026-12-04',dueKm:null},book,'2026-12-03').state,'upcoming');
 assert.equal(maintenanceDueState({...task,dueOn:'2026-12-04',dueKm:null},book,'2026-12-04').state,'due');
});
test('decreased/backdated current readings require explicit correction; labels omit rego',()=>{
 assert.ok(maintenanceReadingProblem({odometerKm:43000,observedOn:today,correction:false},book,today));
 assert.ok(maintenanceReadingProblem({odometerKm:45000,observedOn:'2026-12-02',correction:false},book,today));
 assert.equal(maintenanceReadingProblem({odometerKm:43000,observedOn:today,correction:true},book,today),null);
 assert.equal(maintenanceBikeLabel(book),'2010 Honda CB');assert.equal(maintenanceBikeLabel({...book,nickname:'Old red'}),'Old red');
});
