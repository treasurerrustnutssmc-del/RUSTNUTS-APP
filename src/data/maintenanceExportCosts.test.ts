import test from 'node:test';import assert from 'node:assert/strict';
import {createMaintenanceExportController,readMaintenanceExport,type MaintenanceExportTransport} from './maintenanceExportController';
import type {MaintenanceApi} from '../domain/bikeMaintenance';import type {MaintenanceCostsApi} from '../domain/maintenanceCosts';
import {exportFixture,deferred} from '../domain/maintenanceExport.testkit';import {createMaintenanceExportNativeTransport} from './maintenanceExportNativeTransport';
import {createMaintenanceAuthority} from './bikeMaintenanceLive';
import {createMaintenanceDemoStore} from './bikeMaintenanceDemo';import {createMaintenanceCostsDemoStore} from './maintenanceCostsDemo';
import {createHash} from 'node:crypto';import type {Member,Bike} from '../domain/types';import {maintenanceExportCosts} from '../domain/maintenanceExport';
function setup(){
 const source=exportFixture();let active=true,amount:number|null=0,pages=0,created=0,shared=0,disposed=0;let html='';
 const journal={book:async()=>source.book,entries:async()=>({items:source.entries,nextCursor:null}),tasks:async()=>({items:source.tasks,nextCursor:null})} as MaintenanceApi;
 const costs={page:async()=>{pages++;return{items:source.entries.map(entry=>({entry,amountCents:amount})),nextCursor:null,bookRevision:source.book.revision};}} as MaintenanceCostsApi;
 const transport:MaintenanceExportTransport={assets:async()=>({logoSrc:null,fontSrc:null}),prepare:async value=>{created++;html=value;return{dispose:()=>{disposed++;},share:async(guard,authorize,handoff)=>{guard();await authorize();guard();handoff?.();shared++;}};}};
 const controller=createMaintenanceExportController({api:()=>journal,costsApi:()=>costs,capture:()=>()=>active,ownerId:'owner-a',bookId:'book-a',today:()=> '2026-12-03',transport});
 return{source,journal,costs,transport,controller,change:()=>{amount=500;source.book.revision++;source.entries[0].revision++;},stop:()=>{active=false;},counts:()=>({pages,created,shared,disposed,html})};
}
test('default preview/export never reads costs; explicit choice includes them; fresh visit defaults off',async()=>{
 const f=setup();await f.controller.load();await f.controller.export();assert.equal(f.counts().pages,0);assert.match(f.counts().html,/Costs and receipts are not included/);
 await f.controller.load(true);assert.equal(f.controller.snapshot().report?.recordedCosts?.[0].amountCents,0);await f.controller.export();assert.match(f.counts().html,/Recorded-cost subtotal/);await f.controller.load();assert.equal(f.controller.snapshot().report?.recordedCosts,undefined);
});
test('opt-in requires every cost page and exact service-entry content/revision match',async()=>{
 const f=setup();f.source.entries.push({...f.source.entries[0],id:'entry-b'});let calls=0;f.costs.page=async(_book,cursor,revision)=>{calls++;assert.equal(revision,1);return{bookRevision:1,items:[{entry:f.source.entries[cursor?1:0],amountCents:cursor?null:0}],nextCursor:cursor?null:'page2'};};
 const report=await readMaintenanceExport(f.journal,'book-a','owner-a',()=>true,'2026-12-03',f.costs);assert.equal(report.recordedCosts?.length,2);assert.equal(calls,2);
 f.costs.page=async()=>({bookRevision:1,items:[{entry:{...f.source.entries[0],revision:2},amountCents:0},{entry:f.source.entries[1],amountCents:null}],nextCursor:null});await assert.rejects(readMaintenanceExport(f.journal,'book-a','owner-a',()=>true,'2026-12-03',f.costs),/changed|complete/);
 f.costs.page=async()=>({bookRevision:1,items:[{entry:f.source.entries[0],amountCents:0}],nextCursor:null});await assert.rejects(readMaintenanceExport(f.journal,'book-a','owner-a',()=>true,'2026-12-03',f.costs),/changed|complete/);
});
test('cost read refusal clears old output and switching off recovers without reading costs',async()=>{
 const f=setup();await f.controller.load(true);f.costs.page=async()=>{throw Error('Costs unavailable');};await f.controller.load(true);assert.equal(f.controller.snapshot().report,null);assert.match(f.controller.snapshot().error!,/Costs unavailable/);await f.controller.load(false);assert.ok(f.controller.snapshot().report);assert.equal(f.controller.snapshot().report?.recordedCosts,undefined);
});
test('account loss during cost pagination suppresses late private output',async()=>{
 const f=setup();const page=deferred<Awaited<ReturnType<MaintenanceCostsApi['page']>>>();f.costs.page=()=>page.promise;const loading=f.controller.load(true);await new Promise(r=>setImmediate(r));f.stop();page.resolve({items:[{entry:f.source.entries[0],amountCents:0}],nextCursor:null,bookRevision:1});await loading;assert.equal(f.controller.snapshot().report,null);
});
test('real authority A→B→A during pending cost pagination cannot publish or dispatch a resumed old controller',async()=>{
 const f=setup();const authority=createMaintenanceAuthority();authority.update('owner-a',true,'live');authority.session('owner-a');const page=deferred<Awaited<ReturnType<MaintenanceCostsApi['page']>>>();f.costs.page=()=>page.promise;
 const controller=createMaintenanceExportController({api:()=>f.journal,costsApi:()=>f.costs,capture:authority.capture,ownerId:'owner-a',bookId:'book-a',today:()=> '2026-12-03',transport:f.transport});const pending=controller.load(true);await new Promise(r=>setImmediate(r));authority.session('owner-b');authority.session('owner-a');page.resolve({items:[{entry:f.source.entries[0],amountCents:0}],nextCursor:null,bookRevision:1});await pending;assert.equal(controller.snapshot().report,null);await controller.export();assert.equal(f.counts().created,0);
});
test('real demo Family owner retains complete optional costs for an archived book; foreign owner cannot read it',async()=>{
 let n=0;let me={id:'owner',approval:'approved',status:'family'} as Member;const bike={id:'bike',memberId:'owner',make:'Honda',model:'CB',year:2000,nickname:null} as Bike;let bikes=[bike];
 const journal=createMaintenanceDemoStore({sha256:async s=>createHash('sha256').update(s).digest('hex'),newId:()=>`id-${++n}`,now:()=> '2026-12-03T00:00:00Z',today:()=> '2026-12-03'});const current=()=>({me,bikes});const api=journal.api(current);const book=await api.openBike(bike.id);const costs=createMaintenanceCostsDemoStore(journal).api(current);
 for(let i=0;i<35;i++){const entry=await api.recordWork(book.id,`work-${i}`,{performedOn:'2026-12-01',kind:'service',summary:`Work ${i}`,odometerKm:null,parts:'',notes:''});if(i<2)await costs.set({bookId:book.id,entryId:entry.entryId!,revision:1,requestId:`cost-${i}`,amountCents:i===0?0:99999999});}
 journal.archiveBike(bike);bikes=[];const report=await readMaintenanceExport(api,book.id,'owner',()=>true,'2026-12-03',costs);assert.equal(report.entries.length,35);assert.ok(report.book.archivedAt);assert.equal(report.recordedCosts?.length,35);const total=maintenanceExportCosts(report)!;assert.equal(total.amountCents,99999999);assert.equal(total.recorded,2);assert.equal(total.unknown,33);
 me={...me,id:'foreign'};await assert.rejects(readMaintenanceExport(journal.api(current),book.id,'foreign',()=>true,'2026-12-03',costs));
});
test('a cost change during asset loading prevents PDF preparation',async()=>{
 const f=setup();await f.controller.load(true);f.transport.assets=async()=>{f.change();return{logoSrc:null,fontSrc:null};};await f.controller.export();assert.equal(f.counts().created,0);assert.equal(f.controller.snapshot().report,null);
});
test('a cost change in final native availability check cleans artifacts and never shares stale amount',async()=>{
 const f=setup();let available=0,shared=0;const paths=new Set<string>();const native=createMaintenanceExportNativeTransport({assets:f.transport.assets,available:async()=>{if(++available===2)f.change();return true;},print:async()=>{paths.add('raw');return'raw';},rename:async()=>{paths.delete('raw');paths.add('named');return'named';},remove:path=>{paths.delete(path);},share:async()=>{shared++;}});f.transport.prepare=native.prepare;await f.controller.load(true);await f.controller.export();assert.equal(shared,0);assert.equal(paths.size,0);assert.equal(f.controller.snapshot().report,null);
});
