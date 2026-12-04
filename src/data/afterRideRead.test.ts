import assert from 'node:assert/strict';
import test from 'node:test';
import { createAfterRideRead } from './afterRideRead';

test('a new load hides facts immediately, failure never becomes an empty successful result',async()=>{
  const read=createAfterRideRead<string>(); const source={};
  await read.load(source,async()=> 'private ride'); assert.equal(read.snapshot().value,'private ride');
  const next=read.load(source,async()=>{throw new Error('sensitive server detail');});
  assert.equal(read.snapshot().value,null);await next;
  assert.equal(read.snapshot().phase,'error');assert.equal(read.snapshot().value,null);
  assert.equal(read.snapshot().error,'After-ride details couldn’t be refreshed. Connect and try again.');
});
test('blur, background or account invalidation rejects late replies and older requests',async()=>{
  const read=createAfterRideRead<string>();const source={};let finish!:(x:string)=>void;
  const old=read.load(source,()=>new Promise(resolve=>{finish=resolve;}));
  read.invalidate();await read.load({},async()=> 'new owner');finish('old owner');await old;
  assert.equal(read.snapshot().value,'new owner');assert.notEqual(read.snapshot().source,source);
  read.invalidate();assert.equal(read.snapshot().value,null);
});
