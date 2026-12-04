import test from 'node:test';
import assert from 'node:assert/strict';
import {createClubYearReportController} from './clubYearReportController';
import type {ClubYearReportSource} from './clubYearReportSource';
import type {MaintenanceExportTransport} from './maintenanceExportController';
import {createMaintenanceExportNativeTransport} from './maintenanceExportNativeTransport';
import {createMaintenanceExportBrowserTransport} from './maintenanceExportBrowserTransport';
import {buildClubYearReport} from '../domain/clubYearReport';
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};};
function setup(){
 let current=true,authorized=true,reads=0,prepared=0,shares=0,disposed=0;
 let report=buildClubYearReport(2025,'2026-12-03',[],[],[]);
 const source:ClubYearReportSource={read:async()=>{reads++;if(!authorized)throw new Error('Lost history access');return structuredClone(report);}};
 const transport:MaintenanceExportTransport={assets:async()=>({logoSrc:null,fontSrc:null}),prepare:async()=>{prepared++;return {share:async()=>{shares++;},dispose:()=>{disposed++;}};}};
 const controller=createClubYearReportController({source,current:()=>current,today:()=> '2026-12-03',transport});
 return {source,transport,controller,revoke:()=>{authorized=false;},switchAccount:()=>{current=false;},change:()=>{report={...report,entries:[{id:'new',date:'2025',title:'New record',story:null,recordedBy:null}]};},counts:()=>({reads,prepared,shares,disposed})};
}
test('preview is required and fresh records are checked before a deliberate handoff',async()=>{
 const s=setup();await s.controller.export();assert.equal(s.counts().prepared,0);
 await s.controller.load(2025);assert.equal(s.controller.snapshot().phase,'ready');
 await s.controller.export();assert.equal(s.counts().shares,1);assert.equal(s.counts().disposed,1);assert.ok(s.counts().reads>=3);
 assert.match(s.controller.snapshot().message??'',/not confirmed/);
});
test('changed records invalidate preview and never create a file',async()=>{
 const s=setup();await s.controller.load(2025);s.change();await s.controller.export();
 assert.match(s.controller.snapshot().error??'',/changed/);assert.equal(s.controller.snapshot().report,null);assert.equal(s.counts().prepared,0);
});
test('account switch during assets suppresses all content and handoff',async()=>{
 const s=setup();await s.controller.load(2025);assert.equal(s.controller.snapshot().phase,'ready');s.transport.assets=async()=>{s.switchAccount();return {logoSrc:null,fontSrc:null};};await s.controller.export();
 assert.equal(s.controller.snapshot().report,null);assert.equal(s.counts().prepared,0);assert.equal(s.controller.snapshot().message,null);
});
test('late preview completion after cancellation cannot restore content',async()=>{
 const s=setup();const pending=deferred<ReturnType<typeof buildClubYearReport>>();s.source.read=()=>pending.promise;
 const work=s.controller.load(2025);assert.equal(s.controller.snapshot().phase,'loading');s.controller.cancel();pending.resolve(buildClubYearReport(2025,'2026-12-03',[],[],[]));await work;
 assert.equal(s.controller.snapshot().report,null);assert.equal(s.controller.snapshot().phase,'idle');
});
test('native authority loss during platform availability blocks file creation',async()=>{
 const s=setup();let printed=0;s.transport.prepare=createMaintenanceExportNativeTransport({assets:s.transport.assets,available:async()=>{s.revoke();return true;},print:async()=>{printed++;return 'temp';},rename:async()=> 'named',remove:()=>{},share:async()=>{}}).prepare;
 await s.controller.load(2025);await s.controller.export();assert.equal(printed,0);assert.match(s.controller.snapshot().error??'',/history access/);
});
test('native content change before sharing blocks handoff and removes both temporary paths',async()=>{
 const s=setup();let available=0,shares=0;const files=new Set<string>();s.transport.prepare=createMaintenanceExportNativeTransport({assets:s.transport.assets,available:async()=>{if(++available===2)s.change();return true;},print:async()=>{files.add('temp');return 'temp';},rename:async()=>{files.delete('temp');files.add('named');return 'named';},remove:uri=>{files.delete(uri);},share:async()=>{shares++;}}).prepare;
 await s.controller.load(2025);await s.controller.export();assert.equal(shares,0);assert.equal(files.size,0);assert.match(s.controller.snapshot().error??'',/changed/);
});
test('browser ready await followed by revocation removes the frame without printing',async()=>{
 const s=setup();let prints=0,removed=0;s.transport.prepare=createMaintenanceExportBrowserTransport({assets:s.transport.assets,frame:()=>({ready:Promise.resolve().then(()=>{s.revoke();}),print:async()=>{prints++;},remove:()=>{removed++;}})}).prepare;
 await s.controller.load(2025);await s.controller.export();assert.equal(prints,0);assert.equal(removed,1);assert.match(s.controller.snapshot().error??'',/history access/);
});
test('read failures clear an old preview rather than exporting cached text',async()=>{
 const s=setup();await s.controller.load(2025);s.source.read=async()=>{throw new Error('Offline');};await s.controller.load(2025);
 assert.equal(s.controller.snapshot().report,null);assert.equal(s.controller.snapshot().error,'Offline');
});
