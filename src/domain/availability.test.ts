import assert from 'node:assert/strict';
import test from 'node:test';
import { availabilityProblem, canReadAvailability, availabilityActive, type AvailabilityInput, type AvailabilityNote } from './availability';
import type { Member } from './types';

const me = { id:'a', chapterId:'west', approval:'approved', status:'full', postingRulesAcceptedOn:'2026-11-01' } as Member;
const now='2026-12-03T00:00:00.000Z';
const input:AvailabilityInput={kind:'ride',note:'A short ride today',audienceChapterId:'west',durationHours:1};
const note:AvailabilityNote={...input,ownerId:'a',startedAt:now,expiresAt:'2026-12-03T01:00:00.000Z',endedAt:null,revision:1};
test('availability requires explicit bounded choices and accepted posting rules',()=>{
 assert.equal(availabilityProblem(me,input),null);
 for(const status of ['introduced','fng','nomad','supporter','legacy'] as const) assert.equal(availabilityProblem({...me,status},input),null);
 for(const patch of [{kind:undefined},{durationHours:0},{durationHours:25},{durationHours:2},{audienceChapterId:undefined},{audienceChapterId:'north'},{note:' '},{note:'🐱'.repeat(161)}]) assert.ok(availabilityProblem(me,{...input,...patch} as AvailabilityInput));
 assert.equal(availabilityProblem(me,{...input,note:'🐱'.repeat(160),audienceChapterId:null,durationHours:24}),null);
 for(const viewer of [null,{...me,status:'family' as const},{...me,approval:'suspended' as const}]) assert.ok(availabilityProblem(viewer,input));
 assert.match(availabilityProblem({...me,postingRulesAcceptedOn:null},input)!,/club rules/);
});
test('availability exact expiry, end, audience, current owner and bilateral blocks fail closed',()=>{
 const reader={...me,id:'b'};
 assert.equal(availabilityActive(note,now),true);
 assert.equal(availabilityActive(note,note.expiresAt),false);
 assert.equal(availabilityActive({...note,endedAt:now},now),false);
 assert.equal(canReadAvailability(reader,note,me,[],now),true);
 for(const [viewer,owner,blocks,when] of [
  [null,me,[],now],[{...reader,status:'family'},me,[],now],[{...reader,chapterId:'north'},me,[],now],
  [reader,{...me,approval:'suspended'},[],now],[reader,undefined,[],now],[reader,{...me,chapterId:'north'},[],now],
  [reader,me,[{blockerId:'a',blockedId:'b'}],now],[reader,me,[{blockerId:'b',blockedId:'a'}],now],[reader,me,[],note.expiresAt],
 ] as const) assert.equal(canReadAvailability(viewer as Member|null,note,owner as Member|undefined,blocks,when),false);
 assert.equal(canReadAvailability(me,note,me,[],note.expiresAt),true);
});
