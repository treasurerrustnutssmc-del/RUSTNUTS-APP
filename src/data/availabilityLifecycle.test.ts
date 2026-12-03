import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityLifecycle,AVAILABILITY_REFRESH_MS } from './availabilityLifecycle';
import { createAvailabilityRead } from './availabilityState';
import { createAvailabilityDemo,type AvailabilityDemoContext } from './availabilityDemo';
import type { AvailabilityNote } from '../domain/availability';
import type { Member } from '../domain/types';

const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function clock(){let callback:(()=>void)|null=null;let delay=0;return {
 schedule(fn:()=>void,ms:number){callback=fn;delay=ms;return 1;},cancel(){callback=null;},
 tick(){const fn=callback;callback=null;fn?.();},pending:()=>callback!==null,delay:()=>delay,
};}
const owner={id:'a',chapterId:'west',status:'full',approval:'approved',postingRulesAcceptedOn:'2026-11-01'} as Member;
const reader={...owner,id:'b'};
for(const revoked of ['withdrawn','incoming block','suspended'] as const)test(`background resume requires an authoritative read after ${revoked}`,async()=>{
 const store=createAvailabilityDemo();let c:AvailabilityDemoContext={me:owner,members:[owner,reader],blocks:[],now:'2026-12-03T00:00:00.000Z'};
 const ownerApi=store.api(()=>({...c,me:owner}),()=>{});await ownerApi.save({kind:'ride',note:'A ride today',audienceChapterId:null,durationHours:24},0);c={...c,me:reader};
 const api=store.api(()=>c,()=>{});const state=createAvailabilityRead<AvailabilityNote[]>();const timer=clock();let reads=0;let invalidations=0;
 const life=createAvailabilityLifecycle({read:()=>{reads++;return state.load(()=>api.list());},reset:state.reset,invalidate:()=>{invalidations++;},schedule:timer.schedule,cancel:timer.cancel},true);
 assert.equal(reads,0);life.focus(true);await flush();assert.equal(state.snapshot().items.length,1);
 life.appActive(false);assert.deepEqual(state.snapshot().items,[]);assert.equal(life.snapshot().visible,false);assert.equal(timer.pending(),false);
 if(revoked==='withdrawn')await ownerApi.end(1);
 else if(revoked==='incoming block')c={...c,blocks:[{blockerId:'a',blockedId:'b'}]};
 else c={...c,members:[{...owner,approval:'suspended'},reader]};
 timer.tick();await flush();assert.equal(reads,1);
 life.appActive(true);assert.deepEqual(state.snapshot().items,[]);await flush();assert.equal(reads,2);assert.deepEqual(state.snapshot().items,[]);assert.ok(invalidations>=2);
 life.focus(false);
});
test('visible refresh discovers incoming blocks without local keys, and hidden screens do not poll',async()=>{
 const store=createAvailabilityDemo();let c:AvailabilityDemoContext={me:owner,members:[owner,reader],blocks:[],now:'2026-12-03T00:00:00.000Z'};
 await store.api(()=>c,()=>{}).save({kind:'social',note:'Coffee',audienceChapterId:null,durationHours:24},0);c={...c,me:reader};
 const state=createAvailabilityRead<AvailabilityNote[]>();const timer=clock();let reads=0;
 const life=createAvailabilityLifecycle({read:()=>{reads++;return state.load(()=>store.api(()=>c,()=>{}).list());},reset:state.reset,invalidate:()=>{},schedule:timer.schedule,cancel:timer.cancel},true);
 life.focus(true);await flush();assert.equal(state.snapshot().items.length,1);assert.equal(timer.delay(),AVAILABILITY_REFRESH_MS);
 c={...c,blocks:[{blockerId:'a',blockedId:'b'}]};timer.tick();await flush();assert.deepEqual(state.snapshot().items,[]);assert.equal(reads,2);
 life.focus(false);await life.refresh();timer.tick();assert.equal(reads,2);assert.equal(timer.pending(),false);
 life.appActive(false);life.appActive(true);assert.equal(reads,2);
});
test('late pre-background response and timer cannot repopulate or schedule a hidden screen',async()=>{
 const state=createAvailabilityRead<number[]>();const timer=clock();let finish!:(rows:number[])=>void;let reads=0;
 const life=createAvailabilityLifecycle({read:()=>{reads++;return state.load(()=>new Promise(r=>{finish=r;}));},reset:state.reset,invalidate:()=>{},schedule:timer.schedule,cancel:timer.cancel},true);
 life.focus(true);life.appActive(false);finish([1]);await flush();assert.deepEqual(state.snapshot().items,[]);assert.equal(timer.pending(),false);
 life.appActive(true);assert.equal(reads,2);life.focus(false);finish([2]);await flush();assert.deepEqual(state.snapshot().items,[]);assert.equal(timer.pending(),false);
});
