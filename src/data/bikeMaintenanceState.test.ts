import assert from 'node:assert/strict';
import test from 'node:test';
import { MaintenanceError } from '../domain/bikeMaintenance';
import { createMaintenanceRead,createMaintenanceSubmissions } from './bikeMaintenanceState';
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
const attempt={kind:'work' as const,bookId:'b',input:{performedOn:'2026-01-01',kind:'service' as const,summary:'Oil',odometerKm:null,parts:'',notes:''}};
const receipt={requestId:'key',outcome:'saved' as const,entryId:'e',taskId:null};
test('reset and a newer read reject old private content; failures clear prior data',async()=>{
 const read=createMaintenanceRead<string[]>([]);const first=deferred<string[]>();const pending=read.load(()=>first.promise);read.reset();first.resolve(['old private']);await pending;assert.deepEqual(read.snapshot().data,[]);
 await read.load(async()=>['current']);await read.load(async()=>{throw new Error('offline');});assert.deepEqual(read.snapshot().data,[]);assert.equal(read.snapshot().error,'offline');
 const slow=deferred<string[]>();const old=read.load(()=>slow.promise);await read.load(async()=>['new']);slow.resolve(['stale']);await old;assert.deepEqual(read.snapshot().data,['new']);
});
test('navigation retains an uncertain exact key; changed input cannot silently duplicate it',async()=>{
 const s=createMaintenanceSubmissions();let keys=0;const send=async()=>{throw new Error('lost response');};
 await assert.rejects(s.submit(attempt,()=>`key${++keys}`,()=>true,send),/lost response/);
 assert.equal(s.pending('b','work')?.requestId,'key1');
 await assert.rejects(s.submit({...attempt,input:{...attempt.input,notes:'changed'}},()=>`key${++keys}`,()=>true,send),/pending/);
 const seen:string[]=[];await s.submit(attempt,()=>`key${++keys}`,()=>true,async(key:string)=>{seen.push(key);return receipt;});assert.deepEqual(seen,['key1']);assert.equal(keys,1);assert.equal(s.pending('b','work'),null);
});
test('coalesced submissions share one promise and clear refuses old callbacks',async()=>{
 const s=createMaintenanceSubmissions();const d=deferred<typeof receipt>();let calls=0;let current=true;
 const a=s.submit(attempt,()=> 'key',()=>current,()=>{calls++;return d.promise;});const b=s.submit(attempt,()=> 'other',()=>current,()=>d.promise);
 s.clear();current=false;d.resolve(receipt);await assert.rejects(a,/account changed/);await assert.rejects(b,/account changed/);assert.equal(calls,1);assert.equal(s.pending('b','work'),null);
});
test('authoritative invalid refusal permits correction; removed receipt is never called a save',async()=>{
 const s=createMaintenanceSubmissions();await assert.rejects(s.submit(attempt,()=> 'key',()=>true,async()=>{throw new MaintenanceError('Bad date','invalid');}),/Bad date/);assert.equal(s.pending('b','work'),null);
 await assert.rejects(s.submit(attempt,()=> 'key',()=>true,async()=>({...receipt,outcome:'removed',entryId:null})),/removed/);assert.equal(s.pending('b','work'),null);
});
test('receipt recovery only replays a stored immutable tuple and cannot allocate a new operation',async()=>{
 const s=createMaintenanceSubmissions();const complete={taskId:'task',revision:3};
 await assert.rejects(s.submit({...attempt,complete},()=> 'original-key',()=>true,async()=>{throw new Error('lost response');}));
 complete.taskId='changed';complete.revision=99;
 let calls=0;
 await s.retry('original-key',()=>true,async(saved)=>{calls++;assert.deepEqual(saved.kind==='work'?saved.complete:undefined,{taskId:'task',revision:3});assert.equal(saved.requestId,'original-key');assert.deepEqual(saved.input,attempt.input);return{...receipt,requestId:'original-key'};});
 await assert.rejects(s.retry('original-key',()=>true,async()=>{calls++;return receipt;}),/no longer needs checking/);
 assert.equal(calls,1);
 await assert.rejects(s.retry('missing',()=>false,async()=>{calls++;return receipt;}),/account changed/);assert.equal(calls,1);
});
