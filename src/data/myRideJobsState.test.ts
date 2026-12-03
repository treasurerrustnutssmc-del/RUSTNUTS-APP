import assert from 'node:assert/strict';import test from 'node:test';
import { createMyRideJobsRead } from './myRideJobsState';
import type { MyRideJobsPage } from '../domain/myRideJobs';
const cursor={ownerId:'a',createdAt:'2026-12-03T00:00:00Z',id:'77000000-0000-0000-0000-000000000001'};
const page=(id:string,next=true)=>({items:[{id}],nextCursor:next?cursor:null}) as MyRideJobsPage;
test('page change re-reads and replaces rows; refresh discovers new assignments from first page',async()=>{
 const read=createMyRideJobsRead();let jobs=page('old');const calls:unknown[]=[];const load=async(c:unknown)=>{calls.push(c);return jobs;};
 await read.first(load);jobs=page('new',false);await read.next(load);assert.deepEqual(read.snapshot().items,[{id:'new'}]);assert.equal(read.snapshot().previous.length,1);
 jobs={items:[],nextCursor:null};await read.previous(load);assert.deepEqual(read.snapshot().items,[]);assert.equal(read.snapshot().previous.length,0);
 jobs=page('new assignment');await read.first(load);assert.deepEqual(read.snapshot().items,[{id:'new assignment'}]);assert.deepEqual(calls,[null,cursor,null,null]);
});
test('late prior-page, account and hidden responses cannot restore private jobs',async()=>{
 const read=createMyRideJobsRead();await read.first(async()=>page('first'));let finish!:(page:MyRideJobsPage)=>void;
 const old=read.next(()=>new Promise(r=>{finish=r;}));assert.deepEqual(read.snapshot().items,[]);
 await read.first(async()=>page('new account'));finish(page('stale second'));await old;assert.equal(read.snapshot().items[0].id,'new account');
 const hidden=read.recheck(()=>new Promise(r=>{finish=r;}));read.invalidate();finish(page('hidden'));await hidden;assert.deepEqual(read.snapshot().items,[]);
 await read.first(async()=>{throw new Error('revoked');});assert.deepEqual(read.snapshot().items,[]);assert.equal(read.snapshot().phase,'error');
});
