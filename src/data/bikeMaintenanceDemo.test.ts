import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { planningClub } from '../domain/planning.testkit';
import type { Bike } from '../domain/types';
import type { MaintenanceApi, MaintenanceWorkInput } from '../domain/bikeMaintenance';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceSubmissions } from './bikeMaintenanceState';
const today='2026-12-03';
const work:MaintenanceWorkInput={performedOn:today,kind:'service',summary:'Oil',odometerKm:38000,parts:'Private filter',notes:'Private notes'};
function setup(){
 let me={...planningClub().members[0],id:'a',approval:'approved' as const,status:'family' as const};
 let bikes:Bike[]=[{id:'bike-a',memberId:'a',make:'Honda',model:'CB',year:2010,nickname:null,isProject:false}];
 const store=createMaintenanceDemoStore({sha256:async(s:string)=>createHash('sha256').update(s).digest('hex'),newId:randomUUID,now:()=>`${today}T01:00:00Z`,today:()=>today});
 const api:MaintenanceApi=store.api(()=>({me,bikes}));
 return {store,api,get bikes(){return bikes;},setBike:(b:Bike[])=>{bikes=b;},person:(id:string,approval='approved')=>{me={...me,id,approval:approval as 'approved'};}};
}
test('work exact retry survives navigation; changed payload and erased result never recreate work',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');const key=randomUUID();
 const first=await s.api.recordWork(b.id,key,work);assert.deepEqual(await s.api.recordWork(b.id,key,work),first);
 assert.equal((await s.api.entries(b.id)).items.length,1);
 await assert.rejects(s.api.recordWork(b.id,key,{...work,summary:'Different'}),/already used/);
 await s.api.editWork(first.entryId!,1,{...work,notes:'Corrected'});
 await s.api.removeEntry(first.entryId!,2);
 assert.equal((await s.api.recordWork(b.id,key,work)).outcome,'removed');assert.equal((await s.api.entries(b.id)).items.length,0);
 assert.ok(!JSON.stringify(s.store.inspect()).includes('Private notes'));
});
test('completion is atomic and old entries never update current odometer',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');await s.api.setReading(b.id,b.revision,{odometerKm:44000,observedOn:today,correction:false});
 const task=await s.api.createTask(b.id,randomUUID(),{title:'Oil',dueKm:44000,dueOn:null});
 await s.api.recordWork(b.id,randomUUID(),work,{taskId:task.taskId!,revision:1});
 await assert.rejects(s.api.recordWork(b.id,randomUUID(),work,{taskId:task.taskId!,revision:1}),/completed/);
 assert.equal((await s.api.entries(b.id)).items.length,1);assert.equal((await s.api.book(b.id))?.odometerKm,44000);
 assert.ok((await s.api.tasks(b.id)).items[0].completedAt);
 await assert.rejects(s.api.eraseBook(b.id,b.revision),/changed/);
});
test('missing task, book and erased owner are definite create refusals, leaving no pending private draft',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');
 const actions=[()=>s.api.recordWork(b.id,randomUUID(),work,{taskId:'missing',revision:1}),()=>s.api.recordWork('missing',randomUUID(),work),()=>{s.store.eraseOwner('a');return s.api.recordWork(b.id,randomUUID(),work);}];
 for(const action of actions){const state=createMaintenanceSubmissions();await assert.rejects(state.submit({kind:'work',bookId:b.id,input:work},randomUUID,()=>true,action));assert.equal(state.pending(b.id,'work'),null);}
 assert.equal(s.store.inspect().receipts.length,0);
});
test('archive freezes final label, pauses tasks; another account and deleted owner have no data',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');await s.api.recordWork(b.id,randomUUID(),work);
 await s.api.createTask(b.id,randomUUID(),{title:'Oil',dueOn:today,dueKm:null});
 s.store.archiveBike({...s.bikes[0],nickname:'Final name'});s.setBike([]);
 const archive=await s.api.book(b.id);assert.equal(archive?.nickname,'Final name');assert.ok(archive?.archivedAt);assert.equal(archive?.taskSummary.due,0);
 await assert.rejects(s.api.recordWork(b.id,randomUUID(),work),/bike was removed/);
 s.person('other');assert.deepEqual(await s.api.listBooks(),[]);assert.equal(await s.api.book(b.id),null);
 s.person('a','suspended');assert.equal((await s.api.listBooks()).length,1);await assert.rejects(s.api.createTask(b.id,randomUUID(),{title:'Oil',dueKm:1,dueOn:null}),/approved/);
 s.store.eraseOwner('a');assert.deepEqual(s.store.inspect(),{books:[],entries:[],tasks:[],receipts:[]});await assert.rejects(s.api.listBooks(),/unavailable/);
});
test('pending owner erases own data and equal-date pages never omit rows',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');
 for(let i=0;i<33;i++)await s.api.recordWork(b.id,randomUUID(),{...work,summary:`Work ${i}`});
 const p=await s.api.entries(b.id);assert.equal(p.items.length,30);assert.ok(p.nextCursor);
 const q=await s.api.entries(b.id,p.nextCursor!);assert.equal(q.items.length,3);assert.equal(new Set([...p.items,...q.items].map(x=>x.id)).size,33);
 await assert.rejects(s.api.entries(b.id,'bad'),/page/);
 s.person('a','declined');await s.api.eraseBook(b.id,(await s.api.book(b.id))!.revision);assert.deepEqual(await s.api.listBooks(),[]);
 assert.ok(s.store.inspect().receipts.every((r:{hash:unknown;bookId:unknown})=>r.hash===null&&r.bookId===null));
});
test('concurrent exact requests serialize; account deletion during digest never reconstructs data',async()=>{
 const s=setup();const b=await s.api.openBike('bike-a');const key=randomUUID();
 const pair=await Promise.all([s.api.recordWork(b.id,key,work),s.api.recordWork(b.id,key,work)]);assert.deepEqual(pair[0],pair[1]);assert.equal((await s.api.entries(b.id)).items.length,1);
 let release!:(v:string)=>void;const hash=new Promise<string>(r=>{release=r;});const store=createMaintenanceDemoStore({sha256:()=>hash,newId:randomUUID,now:()=>`${today}T01:00:00Z`,today:()=>today});
 const me={...planningClub().members[0],id:'a',approval:'approved' as const};const api:MaintenanceApi=store.api(()=>({me,bikes:s.bikes}));const book=await api.openBike('bike-a');
 const pending=api.recordWork(book.id,randomUUID(),work);await Promise.resolve();store.eraseOwner('a');release('hash');await assert.rejects(pending,/unavailable/);assert.equal(store.inspect().books.length,0);
});
