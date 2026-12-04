import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingLifecycle, createLendingRead } from './lendingLifecycle';
import { createLendingSessions } from './lendingSession';

const access={actor:'a',allowed:true,mode:'demo',source:'chapter-west'};
const deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};};
test('replacement profile objects preserve work; loss and restoration invalidate old callers',()=>{
  const life=createLendingLifecycle();life.update({...access});const first=life.capture();
  life.update({...access});assert.doesNotThrow(first);
  life.update({...access,allowed:false});life.update({...access});assert.throws(first,/changed/);
  assert.doesNotThrow(life.capture());
});
test('auth event disables new captures immediately and coalesced original account restoration recovers only new work',()=>{
  const life=createLendingLifecycle();life.update({...access,mode:'live'});const old=life.capture();
  life.auth('b');assert.throws(()=>life.capture(),/changed/);life.auth('a');
  assert.throws(old,/changed/);assert.doesNotThrow(life.capture());
});
test('private reads hide synchronously on block/report/chapter change and ignore late old pages',async()=>{
  const life=createLendingLifecycle();life.update(access);const read=createLendingRead<string>();
  await read.load('full',life.capture(),async()=> 'private condition');assert.equal(read.snapshot('full').data,'private condition');
  const slow=deferred<string>();const pending=read.load('full',life.capture(),()=>slow.promise);
  life.update({...access,source:'blocked'});assert.equal(read.snapshot('full').data,null);
  await read.load('settlement',life.capture(),async()=> 'own note only');slow.resolve('other party secret');await pending;
  assert.equal(read.snapshot('settlement').data,'own note only');assert.equal(read.snapshot('full').data,null);
});
test('loading and failed refresh clear old facts, not only the outer object reference',async()=>{
  const life=createLendingLifecycle();life.update(access);const read=createLendingRead<string>();
  await read.load('x',life.capture(),async()=> 'old');const slow=deferred<string>();const pending=read.load('x',life.capture(),()=>slow.promise);
  assert.equal(read.snapshot('x').data,null);slow.resolve('new');await pending;
  await read.load('x',life.capture(),async()=>{throw new Error('offline');});assert.equal(read.snapshot('x').data,null);assert.equal(read.snapshot('x').error,'offline');
});
test('provider lifetime sessions reconcile original receipt after navigation and permission loss',async()=>{
  const hub=createLendingSessions();const life=createLendingLifecycle();life.update(access);let commits=0;const receipts=new Map();
  const write=async(c:{requestId:string})=>{if(!receipts.has(c.requestId)){commits++;receipts.set(c.requestId,{itemId:'item',revision:1,state:'paused'});throw new Error('reply lost');}return receipts.get(c.requestId);};
  await hub.get('a','demo').submit({operation:'create_item',input:{title:'one'}},()=> 'original',life.capture(),write);
  life.update({...access,allowed:false});assert.equal(hub.get('a','demo').snapshot().command?.requestId,'original');
  life.update(access);const remounted=hub.get('a','demo');assert.equal((await remounted.submit(undefined,()=> 'must-not-use',life.capture(),write))?.itemId,'item');
  assert.equal(commits,1);assert.equal(remounted.snapshot().command,null);assert.equal(hub.get('b','demo').snapshot().phase,'idle');
});
