import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityRead } from './availabilityState';
test('late reads and failures cannot repaint a reset or newer screen',async()=>{
 const read=createAvailabilityRead<number[]>();let finish!:(value:number[])=>void;
 const old=read.load(()=>new Promise(r=>{finish=r;}));await read.load(async()=>[2]);finish([1]);await old;assert.deepEqual(read.snapshot().items,[2]);
 const pending=read.load(()=>new Promise(r=>{finish=r;}));read.reset();finish([3]);await pending;assert.deepEqual(read.snapshot().items,[]);
 await read.load(async()=>{throw new Error('offline');});assert.deepEqual(read.snapshot().items,[]);assert.equal(read.snapshot().error,'offline');
});
test('source authority loss clears old content and suppresses its late error',async()=>{
 const read=createAvailabilityRead<number[]>();await read.load(async()=>[1]);let fail!:(error:Error)=>void;
 const old=read.load(()=>new Promise((_resolve,reject)=>{fail=reject;}));read.reset();await read.load(async()=>[2]);fail(new Error('old member error'));await old;
 assert.deepEqual(read.snapshot(),{items:[2],loading:false,error:null});
});
