import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityDemo, type AvailabilityDemoContext } from './availabilityDemo';
import type { AvailabilityInput } from '../domain/availability';
import type { Member } from '../domain/types';
const me={id:'a',chapterId:'west',status:'full',approval:'approved',postingRulesAcceptedOn:'2026-11-01'} as Member;
const input:AvailabilityInput={kind:'social',note:' Coffee? ',audienceChapterId:null,durationHours:4};
test('real demo API persists one note, enforces revision and ends early without changing newer work',async()=>{
 const store=createAvailabilityDemo();let context:AvailabilityDemoContext={me,members:[me,{...me,id:'b'}],blocks:[],now:'2026-12-03T00:00:00.000Z'};
 const api=store.api(()=>context,()=>{});
 const saved=await api.save(input,0);assert.equal(saved.note,'Coffee?');assert.equal(saved.expiresAt,'2026-12-03T04:00:00.000Z');
 await assert.rejects(api.save(input,0),/changed/);await assert.rejects(api.save(input,1),/End your current/);
 const ended=await api.end(1);assert.equal(ended.revision,2);
 const fresh=await api.save(input,2);assert.equal(fresh.revision,3);
 await assert.rejects(api.end(1),/changed/);assert.equal((await api.list()).length,1);
 context={...context,me:context.members[1],blocks:[{blockerId:'a',blockedId:'b'}]};assert.deepEqual(await api.list(),[]);
 await assert.rejects(api.end(3),/changed/);
 context={...context,me:{...me,approval:'suspended'}};await assert.rejects(api.save(input,3),/approved/);assert.deepEqual(await api.list(),[]);
});
test('demo account guard runs before mutation and expired note can only deliberately republish',async()=>{
 const store=createAvailabilityDemo();let valid=true;let now='2026-12-03T00:00:00Z';
 const api=store.api(()=>({me,members:[me],blocks:[],now}),()=>{if(!valid)throw new Error('account changed');});
 await api.save(input,0);now='2026-12-03T04:00:00Z';valid=false;await assert.rejects(api.save(input,1),/account changed/);
 valid=true;const next=await api.save({...input,durationHours:1},1);assert.equal(next.revision,2);assert.equal(next.expiresAt,'2026-12-03T05:00:00.000Z');
});
