import assert from 'node:assert/strict';import test from 'node:test';
import {createLostPropertyRequests} from './lostPropertyState';
const a={requestId:'same',id:'notice',rideId:'ride',revision:0,action:'post' as const,kind:'found' as const,description:'Glove'};
test('uncertain request stays immutable and an empty receipt never enables a fresh duplicate',async()=>{
 const state=createLostPropertyRequests();await assert.rejects(state.submit(a,()=>true,async()=>{throw new Error('offline');}));
 assert.equal(state.pending()?.requestId,'same');await assert.rejects(state.submit({...a,requestId:'different'},()=>true,async()=>{throw new Error('must not run');}));
 assert.equal(await state.check(()=>true,async()=>null),null);assert.equal(state.pending()?.requestId,'same');
 await state.submit(a,()=>true,async attempt=>({requestId:attempt.requestId,id:attempt.id,revision:1,state:'open',outcome:'saved'}));assert.equal(state.pending(),null);
});
test('account/foreground invalidation cannot confirm a late result or erase its original pending tuple',async()=>{
 const state=createLostPropertyRequests();let current=true;let finish!:(r:any)=>void;
 const pending=state.submit(a,()=>current,()=>new Promise(resolve=>{finish=resolve;}));current=false;finish({requestId:'same',id:'notice',revision:1,state:'open',outcome:'saved'});await assert.rejects(pending);assert.equal(state.pending()?.id,'notice');
});
test('erasing an old request cannot let its late finally clear a newer in-flight request',async()=>{
 const state=createLostPropertyRequests();let finish!:(r:any)=>void;let freshFinish!:(r:any)=>void;
 const old=state.submit(a,()=>true,()=>new Promise(resolve=>{finish=resolve;}));state.clear();
 const fresh=state.submit({...a,requestId:'new'},()=>true,()=>new Promise(resolve=>{freshFinish=resolve;}));
 finish({requestId:'same',id:'notice',revision:1,state:'open',outcome:'saved'});await assert.rejects(old);assert.equal(state.busy(),true);
 freshFinish({requestId:'new',id:'notice',revision:1,state:'open',outcome:'saved'});await fresh;assert.equal(state.busy(),false);
});
