import test from 'node:test';
import assert from 'node:assert/strict';
import type {MaintenanceApi,MaintenanceBook} from '../domain/bikeMaintenance';
import {deferred,exportFixture} from '../domain/maintenanceExport.testkit';
import {createMaintenanceExportController,readMaintenanceExport,type MaintenanceExportTransport} from './maintenanceExportController';
import {createMaintenanceExportNativeTransport} from './maintenanceExportNativeTransport';
import {createMaintenanceExportBrowserTransport} from './maintenanceExportBrowserTransport';

function setup(){
 const source=exportFixture();let active=true;let calls=0;let prepared=0;let shares=0;let disposed=0;
 const api={book:async()=>{calls++;return source.book;},entries:async()=>({items:source.entries,nextCursor:null}),tasks:async()=>({items:source.tasks,nextCursor:null})} as MaintenanceApi;
 const transport:MaintenanceExportTransport={assets:async()=>({logoSrc:null,fontSrc:null}),prepare:async()=>{prepared++;return{share:async guard=>{guard();shares++;},dispose:()=>{disposed++;}};}};
 const controller=createMaintenanceExportController({api:()=>api,capture:()=>()=>active,ownerId:'owner-a',bookId:'book-a',today:()=> '2026-12-03',transport});
 return {source,api,transport,controller,stop:()=>{active=false;},counts:()=>({calls,prepared,shares,disposed})};
}
test('every entry and task page is read, and the initiating owner is checked',async()=>{
 const s=setup();let pages=0;s.api.entries=async(_id,cursor)=>{pages++;return cursor?{items:[{...s.source.entries[0],id:'entry-b'}],nextCursor:null}:{items:s.source.entries,nextCursor:'next'};};
 const report=await readMaintenanceExport(s.api,'book-a','owner-a',()=>true,'2026-12-03');assert.equal(report.entries.length,2);assert.equal(pages,2);assert.equal(s.counts().calls,2);
 s.source.book.ownerId='another';await assert.rejects(()=>readMaintenanceExport(s.api,'book-a','owner-a',()=>true,'2026-12-03'));
});
test('repeated cursors, duplicate items and wrong-bike items refuse partial reports',async()=>{
 for(const mode of ['cursor','duplicate','foreign']){const s=setup();let page=0;s.api.entries=async()=>({items:[{...s.source.entries[0],id:mode==='duplicate'?'same':`entry-${page++}`,bookId:mode==='foreign'?'other':'book-a'}],nextCursor:'again'});await assert.rejects(()=>readMaintenanceExport(s.api,'book-a','owner-a',()=>true,'2026-12-03'));}
});
test('account switch during a page read clears the preview without publishing late data',async()=>{
 const s=setup();const pending=deferred<{items:typeof s.source.entries;nextCursor:null}>();s.api.entries=()=>pending.promise;const loading=s.controller.load();s.stop();pending.resolve({items:s.source.entries,nextCursor:null});await loading;assert.equal(s.controller.snapshot().report,null);assert.equal(s.counts().prepared,0);
});
test('cancelled load cannot replace a newer preview',async()=>{
 const s=setup();const pending=deferred<MaintenanceBook|null>();const old=s.api.book;s.api.book=()=>pending.promise;const first=s.controller.load();s.controller.cancel();s.api.book=old;await s.controller.load();const latest=s.controller.snapshot().report;pending.resolve(s.source.book);await first;assert.equal(s.controller.snapshot().report,latest);
});
test('deliberate export rechecks access, shares and disposes without claiming delivery',async()=>{
 const s=setup();await s.controller.load();assert.equal(s.counts().prepared,0);await s.controller.export();assert.equal(s.counts().shares,1);assert.equal(s.counts().disposed,1);assert.ok(s.counts().calls>=6);assert.match(s.controller.snapshot().message??'',/closed|opened/);
});
test('changed data must be previewed again instead of silently exported',async()=>{
 const s=setup();await s.controller.load();s.source.entries[0].summary='Changed work';await s.controller.export();assert.equal(s.counts().prepared,0);assert.equal(s.controller.snapshot().report,null);assert.match(s.controller.snapshot().error??'',/changed|Refresh/);
});
test('revoked owner access before preparation prevents creating a PDF',async()=>{
 const s=setup();await s.controller.load();s.api.book=async()=>null;await s.controller.export();assert.equal(s.counts().prepared,0);assert.equal(s.controller.snapshot().report,null);
});
test('revoked owner access after preparation prevents sharing and removes the artifact',async()=>{
 const s=setup();await s.controller.load();const original=s.transport.prepare;s.transport.prepare=async(...args)=>{const file=await original(...args);s.api.book=async()=>null;return file;};await s.controller.export();assert.equal(s.counts().shares,0);assert.equal(s.counts().disposed,1);
});
test('identity loss during asset loading never creates a file',async()=>{
 const s=setup();await s.controller.load();s.transport.assets=async()=>{s.stop();return {logoSrc:null,fontSrc:null};};await s.controller.export();assert.equal(s.counts().prepared,0);assert.equal(s.controller.snapshot().report,null);
});
test('cancelled late PDF result is disposed and never shared',async()=>{
 const s=setup();await s.controller.load();const pending=deferred<Awaited<ReturnType<MaintenanceExportTransport['prepare']>>>();s.transport.prepare=()=>pending.promise;const work=s.controller.export();await new Promise(resolve=>setTimeout(resolve,0));s.controller.cancel();let removed=0;pending.resolve({share:async()=>{throw new Error('must not share');},dispose:()=>{removed++;}});await work;assert.equal(removed,1);assert.equal(s.controller.snapshot().report,null);
});
test('share errors dispose temporary data and never produce a success message',async()=>{
 const s=setup();await s.controller.load();let removed=0;s.transport.prepare=async()=>({share:async()=>{throw new Error('share failed');},dispose:()=>{removed++;}});await s.controller.export();assert.equal(removed,1);assert.equal(s.controller.snapshot().message,null);assert.match(s.controller.snapshot().error??'',/share failed/);
});
test('identity change while the system handoff closes cannot publish old success',async()=>{
 const s=setup();await s.controller.load();s.transport.prepare=async()=>({share:async()=>{s.stop();},dispose:()=>{}});await s.controller.export();assert.equal(s.controller.snapshot().report,null);assert.equal(s.controller.snapshot().message,null);
});
test('system handoff has a distinct state so foreground events do not create a second export',async()=>{
 const s=setup();await s.controller.load();const pending=deferred<void>();s.transport.prepare=async()=>({share:(_guard,_authorize,handoff)=>{handoff?.();return pending.promise;},dispose:()=>{}});const work=s.controller.export();await new Promise(r=>setTimeout(r,0));assert.equal(s.controller.snapshot().phase,'sharing');await s.controller.export();pending.resolve();await work;assert.equal(s.controller.snapshot().phase,'ready');
});
test('oversized histories refuse the report rather than silently truncate its records',async()=>{
 const s=setup();s.api.entries=async()=>({items:Array.from({length:10001},(_,i)=>({...s.source.entries[0],id:`e${i}`})),nextCursor:null});await assert.rejects(()=>readMaintenanceExport(s.api,'book-a','owner-a',()=>true,'2026-12-03'),/too large/);
});
test('native book revocation during the final availability await prevents actual sharing',async()=>{
 const s=setup();let availableCalls=0,shareCalls=0;const files=new Set<string>();
 const native=createMaintenanceExportNativeTransport({assets:s.transport.assets,available:async()=>{if(++availableCalls===2)s.api.book=async()=>null;return true;},print:async()=>{files.add('temporary');return 'temporary';},rename:async(uri,name)=>{files.delete(uri);files.add(name);return name;},remove:uri=>{files.delete(uri);},share:async()=>{shareCalls++;}});
 s.transport.prepare=native.prepare;await s.controller.load();await s.controller.export();
 assert.equal(availableCalls,2);assert.equal(shareCalls,0);assert.equal(files.size,0);assert.equal(s.controller.snapshot().report,null);assert.match(s.controller.snapshot().error??'',/unavailable/);assert.equal(s.controller.snapshot().message,null);
});
test('preparation cleanup failure reaches the screen as an explicit private cache warning',async()=>{
 const s=setup();let shared=0;const native=createMaintenanceExportNativeTransport({assets:s.transport.assets,available:async()=>true,print:async()=> 'private-cache.pdf',rename:async()=>{throw new Error('Rename failed');},remove:()=>{throw new Error('File delete failed');},share:async()=>{shared++;}});
 s.transport.prepare=native.prepare;await s.controller.load();await s.controller.export();assert.equal(shared,0);assert.equal(s.controller.snapshot().report,null);assert.equal(s.controller.snapshot().message,null);assert.match(s.controller.snapshot().error??'',/Temporary report cleanup failed\. A copy may remain in the app cache\./);
});
test('native book revocation during the first availability await prevents PDF creation',async()=>{
 const s=setup();let printed=0;const native=createMaintenanceExportNativeTransport({assets:s.transport.assets,available:async()=>{s.api.book=async()=>null;return true;},print:async()=>{printed++;return 'private-cache.pdf';},rename:async(_uri,name)=>name,remove:()=>{},share:async()=>{throw new Error('must not share');}});
 s.transport.prepare=native.prepare;await s.controller.load();await s.controller.export();assert.equal(printed,0);assert.equal(s.controller.snapshot().report,null);assert.match(s.controller.snapshot().error??'',/unavailable/);
});
test('browser authorizes ownership before creating its private report frame',async()=>{
 const s=setup();let reads=0,frames=0;s.api.book=async()=>++reads>=6?null:s.source.book;const browser=createMaintenanceExportBrowserTransport({assets:s.transport.assets,frame:()=>{frames++;return {ready:Promise.resolve(),print:async()=>{},remove:()=>{}};}});
 s.transport.prepare=browser.prepare;await s.controller.load();await s.controller.export();assert.equal(frames,0);assert.equal(s.controller.snapshot().report,null);assert.match(s.controller.snapshot().error??'',/unavailable/);
});
