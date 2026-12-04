import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClubCache } from './offlineCache';
import { EMPTY_DATA } from './clubContext';
test('conditional erasure preserves the current B cache and a B save queued while A cleanup awaits',async()=>{
  let raw:string|null=null;let release!:(v:string|null)=>void;let slow=false;let readStarted!:()=>void;const started=new Promise<void>(r=>{readStarted=r;});
  const store={getItem:async()=>{if(slow){readStarted();return new Promise<string|null>(r=>{release=r;});}return raw;},setItem:async(_k:string,v:string)=>{raw=v;},removeItem:async()=>{raw=null;}};
  const cache=createClubCache(store);await cache.save('b',EMPTY_DATA,'now');await cache.clearFor('a');assert.equal((await cache.lastUser()),'b');
  const other=createClubCache(store);await other.save('a',EMPTY_DATA,'now');slow=true;const clearing=other.clearFor('a');await started;const b=other.save('b',EMPTY_DATA,'later');slow=false;release(raw);await clearing;await b;assert.equal(await other.lastUser(),'b');
});
test('conditional erasure removes A while normal save, load and clear keep their contracts',async()=>{
  let raw:string|null=null;const store={getItem:async()=>raw,setItem:async(_k:string,v:string)=>{raw=v;},removeItem:async()=>{raw=null;}};const cache=createClubCache(store);
  await cache.save('a',EMPTY_DATA,'now');await cache.clearFor('a');assert.equal(await cache.load('a'),null);
  await cache.save('b',EMPTY_DATA,'later');assert.equal((await cache.load('b'))?.savedAt,'later');await cache.clear();assert.equal(await cache.lastUser(),null);
});
test('failed replacement save cannot preserve erased A bytes or expose A through cache readers',async()=>{
  let raw:string|null=null;let release!:(value:string|null)=>void;let entered!:()=>void;let slow=false;const started=new Promise<void>(r=>{entered=r;});
  const store={getItem:async()=>{if(slow){entered();return new Promise<string|null>(r=>{release=r;});}return raw;},setItem:async(_k:string,v:string)=>{if(JSON.parse(v).userId==='b')throw new Error('Disk full');raw=v;},removeItem:async()=>{raw=null;}};
  const cache=createClubCache(store);await cache.save('a',EMPTY_DATA,'now');slow=true;const clearing=cache.clearFor('a');await started;const pendingB=cache.save('b',EMPTY_DATA,'later');slow=false;release(raw);await clearing;await pendingB;
  assert.equal(raw,null);assert.equal(await cache.lastUser(),null);assert.equal(await cache.load('a'),null);
});
test('erased cache readers stay closed even when disk removal fails',async()=>{
  let raw:string|null=null;const cache=createClubCache({getItem:async()=>raw,setItem:async(_k,v)=>{raw=v;},removeItem:async()=>{throw new Error('Storage unavailable');}});
  await cache.save('a',EMPTY_DATA,'now');await cache.clearFor('a');assert.equal(await cache.lastUser(),null);assert.equal(await cache.load('a'),null);
});
