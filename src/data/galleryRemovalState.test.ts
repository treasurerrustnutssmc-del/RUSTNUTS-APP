import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import type { GalleryRemovalInput, GalleryRemovalStatus } from '../domain/galleryRemoval';
import { GalleryRemovalRequestError } from './galleryRemovalApi';
import { createGalleryRemovalRegistry } from './galleryRemovalState';

test('replacing a draft retires every old reference before it can create an undiscoverable uncertain request',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);const calls:GalleryRemovalInput[]=[];let keys=0;
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:async(input)=>{calls.push({...input});throw new Error('Lost response');}}),()=>String(++keys));
 const old=registry.open('A','photo1');old.edit('Private old reason');const oldGuard=old.capture();
 const replacement=registry.open('A','photo2');
 assert.notEqual(replacement,old);assert.equal(old.snapshot(),null);assert.throws(oldGuard,/no longer available/);
 assert.equal(old.edit('Changed'),false);assert.equal(await old.submit(),null);assert.equal(calls.length,0);assert.equal(keys,0);
 replacement.edit('Current reason');await replacement.submit();
 assert.equal(replacement.snapshot()?.phase,'uncertain');assert.equal(registry.resume('A'),replacement);
 assert.equal(registry.open('A','photo1'),replacement,'an uncertain request remains discoverable when revisiting an old target');
 assert.deepEqual(calls[0],{targetId:'photo2',clientRef:'1',reason:'Current reason'});
});
test('confirmed account erasure clears retained replaced draft and confirmed references as well as current session',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);let dispatches=0;
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:async(input)=>{dispatches++;return result(input);}}),()=> 'key');
 const draft=registry.open('A','photo1');draft.edit('Old private reason');const draftGuard=draft.capture();
 const confirmed=registry.open('A','photo2');confirmed.edit('Settled private reason');await confirmed.submit();const confirmedGuard=confirmed.capture();
 const current=registry.open('A','photo3');current.edit('Current private reason');const currentGuard=current.capture();
 registry.forget('A'); // Authority intentionally stays cached as A during the confirmed erasure callback.
 for(const session of [draft,confirmed,current]){
  assert.equal(session.snapshot(),null);assert.equal(session.edit('Should refuse'),false);assert.equal(await session.submit(),null);
 }
 for(const guard of [draftGuard,confirmedGuard,currentGuard])assert.throws(guard,/no longer available/);
 assert.equal(dispatches,1);assert.equal(registry.resume('A'),null);
});
test('replacement attempts during busy or uncertain phases keep the same retained session and exact retry key',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);const reply=deferred<GalleryRemovalStatus>();const calls:GalleryRemovalInput[]=[];
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:async(input)=>{calls.push({...input});return calls.length===1?reply.promise:result(input);}}),()=> 'retained-key');
 const original=registry.open('A','photo1');original.edit('Keep this reason');const pending=original.submit();
 assert.equal(registry.open('A','photo2'),original);assert.equal(registry.resume('A'),original);
 reply.reject(new Error('Lost response'));await pending;assert.equal(registry.open('A','photo2'),original);
 assert.equal(registry.resume('A'),original);await original.submit();assert.deepEqual(calls,[calls[0],calls[0]]);
 assert.equal(calls[0].clientRef,'retained-key');
});
const deferred=<T>()=>{let resolve!:(v:T)=>void;let reject!:(e:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const result=(input:GalleryRemovalInput):GalleryRemovalStatus=>({id:'report',targetId:input.targetId,reason:input.reason || null,createdAt:'2026-12-03T00:00:00Z',resolvedAt:null,outcome:null});
test('busy double tap dispatches once and uncertain exact tuple survives navigation and account restoration',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);const reply=deferred<GalleryRemovalStatus>();const calls:GalleryRemovalInput[]=[];let sequence=0;
 const registry=createGalleryRemovalRegistry(()=>({begin:(owner)=>authority.capture(owner),request:async(input)=>{calls.push({...input});return calls.length===1?reply.promise:{...result(input),resolvedAt:'2026-12-04T00:00:00Z',outcome:'removed'};}}),()=>String(++sequence));
 const session=registry.open('A','target');assert.equal(session.edit(' Private reason '),true);
 const pending=session.submit();assert.equal(await session.submit(),null);assert.equal(calls.length,1);assert.equal(session.edit('Changed'),false);
 reply.reject(new Error('Lost response'));assert.equal(await pending,null);assert.equal(session.snapshot()?.phase,'uncertain');
 assert.equal(registry.open('A','different'),session,'navigation cannot abandon uncertain request');
 const tuple={...calls[0]};session.snapshot()!.attempt!.reason='External mutation';
 authority.update('B',true);assert.equal(session.snapshot(),null);assert.equal(registry.resume('A'),null);
 authority.update('A',true);assert.equal(registry.resume('A'),session);assert.equal((await session.submit())?.outcome,'removed');
 assert.deepEqual(calls[1],tuple);assert.equal(sequence,1);assert.equal(session.snapshot()?.attempt,null);
 assert.equal(session.snapshot()?.reason,'');assert.equal('path' in session.snapshot()!,false);
});
test('A signs out then returns while response is pending: old result cannot confirm or navigate',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);const reply=deferred<GalleryRemovalStatus>();
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:()=>reply.promise}),()=> 'key');
 const session=registry.open('A','target');session.edit('Secret');const pending=session.submit();
 authority.update('A',false);authority.update('A',true);reply.resolve(result({targetId:'target',clientRef:'key',reason:'Secret'}));
 assert.equal(await pending,null);assert.equal(session.snapshot()?.phase,'uncertain');assert.equal(session.snapshot()?.status,null);
});
test('definite refusal unlocks a fresh edit and key; no invalid owner can edit, send or view',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);let count=0;
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:async()=>{throw new GalleryRemovalRequestError('Unavailable','refused');}}),()=>String(++count));
 const session=registry.open('A','target');await session.submit();assert.equal(session.snapshot()?.phase,'draft');assert.equal(session.edit('New'),true);
 await session.submit();assert.equal(count,2);authority.update('B',true);assert.equal(session.edit('Leak'),false);assert.equal(await session.submit(),null);
 assert.equal(session.snapshot(),null);assert.throws(()=>registry.open('A','other'));
});
test('same-account restored access cannot revive an old promise error; no state publication from old generation',async()=>{
 const authority=createGalleryAuthority();authority.update('A',true);const reply=deferred<GalleryRemovalStatus>();let notifications=0;
 const registry=createGalleryRemovalRegistry(()=>({begin:(id)=>authority.capture(id),request:()=>reply.promise}),()=> 'key');
 const session=registry.open('A','target');session.subscribe(()=>{notifications++;});const pending=session.submit();const before=notifications;
 authority.update('A',false);authority.update('A',true);reply.reject(new GalleryRemovalRequestError('OLD ERROR','refused'));
 await pending;assert.equal(notifications,before);assert.equal(session.snapshot()?.error,null);assert.equal(session.snapshot()?.phase,'uncertain');
});
