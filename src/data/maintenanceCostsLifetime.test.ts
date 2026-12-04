import test from 'node:test';import assert from 'node:assert/strict';
import {createMaintenanceCostsLifetime} from './maintenanceCostsState';import {createMaintenanceAuthority} from './bikeMaintenanceLive';
const input={bookId:'book',entryId:'entry',revision:1,amountCents:0};
test('A to B to A and access changes retain only the original owner tuple',async()=>{
 const life=createMaintenanceCostsLifetime();const a=life.forOwner('live','a');const authority=createMaintenanceAuthority();authority.update('a',true,'live');const lease=authority.capture();let finish!:(x:any)=>void;
 const writing=a.submit(input,()=> 'original',lease,()=>new Promise(r=>{finish=r;}));authority.update('b',true,'live');const b=life.forOwner('live','b');assert.equal(b.pending('book'),null);assert.equal(life.forOwner('demo','a').pending('book'),null);
 authority.update('a',false,'live');finish({requestId:'original',entryId:'entry',revision:2,outcome:'saved'});await assert.rejects(writing,/account changed/);assert.equal(life.forOwner('live','a').pending('book')?.requestId,'original');assert.equal(b.pending('book'),null);
 authority.update('a',true,'live');const receipt=await a.submit(input,()=> 'wrong',authority.capture(),async attempt=>({requestId:attempt.requestId,entryId:'entry',revision:2,outcome:'saved'}));assert.equal(receipt.requestId,'original');
});
test('logout, account erasure or app lifetime disposal clears tuples and invalidates late completions',async()=>{
 const life=createMaintenanceCostsLifetime();const old=life.forOwner('live','a');let finish!:(x:any)=>void;const writing=old.submit(input,()=> 'old',()=>true,()=>new Promise(r=>{finish=r;}));life.clear();
 const fresh=life.forOwner('live','a');await assert.rejects(fresh.submit(input,()=> 'new',()=>true,async()=>{throw new Error('offline');}));finish({requestId:'old',entryId:'entry',revision:2,outcome:'saved'});await assert.rejects(writing,/account changed/);assert.equal(old.pending('book'),null);assert.equal(fresh.pending('book')?.requestId,'new');
});
