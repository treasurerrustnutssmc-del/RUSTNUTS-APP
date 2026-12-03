import test from 'node:test';
import assert from 'node:assert/strict';
import {createRideDaySheetController} from './rideDaySheetController';
import {buildRideDaySheet} from '../domain/rideDaySheet';
import {sheetRows} from '../domain/rideDaySheet.testkit';
import {createMaintenanceExportNativeTransport} from './maintenanceExportNativeTransport';
import {createMaintenanceExportBrowserTransport} from './maintenanceExportBrowserTransport';
import {createPlanAuthority} from './social/informalPlansLive';
const now='2026-12-03T00:00:00Z';
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
function setup(){
 let report=buildRideDaySheet(sheetRows(),now),allowed=true;const authority=createPlanAuthority('a');const current=authority.capture(()=>allowed);let reads=0;const calls:string[]=[];
 const io={assets:async()=>({logoSrc:null,fontSrc:null}),available:async()=>true,print:async()=>{calls.push('print');return 'raw';},rename:async()=>{calls.push('rename');return 'named';},remove:(path:string)=>{calls.push(`remove:${path}`);},share:async()=>{calls.push('share');}};
 const source={read:async(_id:string,_time:string,guard:()=>void)=>{guard();reads++;if(!allowed)throw Error('Access denied');return report;}};
 const make=(transport=createMaintenanceExportNativeTransport(io))=>createRideDaySheetController({source,current,now:()=>now,transport});
 return {io,calls,source,authority,make,get reads(){return reads;},setReport:(r:typeof report)=>{report=r;},deny:()=>{allowed=false;}};
}
test('preview has no file side effects; copyable text is explicit and freshly reauthorized',async()=>{
 const f=setup();const c=f.make();await c.load('ride-a');assert.deepEqual(f.calls,[]);assert.equal(c.snapshot().text,null);assert.equal(f.reads,1);
 await c.showText();assert.match(c.snapshot().text!,/Sunday run/);assert.equal(f.reads,2);assert.deepEqual(f.calls,[]);c.cancel();assert.equal(c.snapshot().text,null);
});
test('explicit text and PDF use their creation time, not an older unchanged preview time',async()=>{
 const f=setup();let time=now;let html='';const transport={assets:f.io.assets,prepare:async(value:string)=>{html=value;return{dispose(){},share:async(guard:()=>void,authorize:()=>Promise<void>,handoff?:()=>void)=>{guard();await authorize();handoff?.();}};}};
 const c=createRideDaySheetController({source:f.source,current:()=>true,now:()=>time,transport});await c.load('ride-a');time='2026-12-03T01:00:00Z';await c.showText();assert.match(c.snapshot().text!,/Generated 03\/12\/2026 12:00/);
 time='2026-12-03T02:00:00Z';await c.export();assert.match(html,/Generated 03\/12\/2026 13:00/);assert.equal(c.snapshot().report?.generatedAt,time);
});
test('a changed or inaccessible preview cannot become copyable text',async()=>{
 const f=setup();const c=f.make();await c.load('ride-a');f.setReport(buildRideDaySheet({...sheetRows(),call:null},now));await c.showText();assert.equal(c.snapshot().report,null);assert.equal(c.snapshot().text,null);assert.match(c.snapshot().error!,/changed/);
 await c.load('ride-a');f.deny();await c.showText();assert.equal(c.snapshot().text,null);
});
test('source changes while assets load prevents printing and clears stale preview',async()=>{
 const f=setup();const assets=deferred<{logoSrc:null;fontSrc:null}>();let started!:()=>void;const reached=new Promise<void>(resolve=>{started=resolve;});f.io.assets=()=>{started();return assets.promise;};const c=f.make();await c.load('ride-a');const exporting=c.export();await reached;f.setReport(buildRideDaySheet({...sheetRows(),call:null},now));assets.resolve({logoSrc:null,fontSrc:null});await exporting;assert.deepEqual(f.calls,[]);assert.equal(c.snapshot().report,null);
});
test('account ABA during native print removes created file before any handoff',async()=>{
 const f=setup();const print=deferred<string>();let started!:()=>void;const reached=new Promise<void>(resolve=>{started=resolve;});f.io.print=()=>{started();return print.promise;};const c=f.make();await c.load('ride-a');const exporting=c.export();await reached;f.authority.session('b');f.authority.session('a');print.resolve('raw');await exporting;assert.deepEqual(f.calls,['remove:raw']);assert.equal(c.snapshot().report,null);
});
test('revocation in the final availability await cleans both paths and never opens share sheet',async()=>{
 const f=setup();let checks=0;f.io.available=async()=>{if(++checks===2)f.deny();return true;};const c=f.make();await c.load('ride-a');await c.export();assert.deepEqual(f.calls,['print','rename','remove:raw','remove:named']);assert.equal(c.snapshot().report,null);
});
test('browser cancellation while frame loads removes artifact and suppresses late print',async()=>{
 const f=setup();const frameReady=deferred<void>();let made!:()=>void;const reached=new Promise<void>(resolve=>{made=resolve;});let removed=0,printed=0;
 const c=f.make(createMaintenanceExportBrowserTransport({assets:f.io.assets,frame:()=>{made();return {ready:frameReady.promise,remove:()=>{removed++;},print:async()=>{printed++;}};}}));await c.load('ride-a');const exporting=c.export();await reached;c.cancel();await exporting;frameReady.resolve();assert.equal(removed,1);assert.equal(printed,0);assert.equal(c.snapshot().report,null);
});
test('sharing phase starts only at actual handoff; successful return cleans artifacts and makes no delivery claim',async()=>{
 const f=setup();const available=deferred<boolean>();const share=deferred<void>();let checks=0;let reached!:()=>void;const waiting=new Promise<void>(resolve=>{reached=resolve;});let handoff!:()=>void;const handed=new Promise<void>(resolve=>{handoff=resolve;});f.io.available=()=>++checks===2?(reached(),available.promise):Promise.resolve(true);f.io.share=()=>{handoff();return share.promise;};
 const c=f.make();await c.load('ride-a');const exporting=c.export();await waiting;assert.equal(c.snapshot().phase,'exporting');available.resolve(true);await handed;assert.equal(c.snapshot().phase,'sharing');share.resolve();await exporting;assert.equal(c.snapshot().phase,'ready');assert.match(c.snapshot().message!,/not confirmed/);assert.ok(f.calls.includes('remove:named'));
});
