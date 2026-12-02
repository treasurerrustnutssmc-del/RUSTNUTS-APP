import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGuestMeetupReviewParts } from './guestMeetupReviewLoad';
import { purgeAll } from '../../supabase/functions/_shared/purgeFiles';
test('optional photo review failure keeps text and attendee-bearing meetups usable',async()=>{
 const result=await loadGuestMeetupReviewParts(async()=>[{id:'publication'}],async()=>[{id:'offer'}],async()=>{throw new Error('photo RPC unavailable');});
 assert.deepEqual(result.reviews,[{id:'publication'}]);assert.deepEqual(result.meetings,[{id:'offer'}]);assert.deepEqual(result.pictures,[]);assert.equal(result.photosFailed,true);
});
test('failed optional recognition sweep does not stop existing account file purge',async()=>{
 let took=false,removed=false,done=false;
 const result=await purgeAll({sweep:async()=>{throw new Error('migration unavailable');},take:async()=>took?[]:(took=true,[{id:1,bucket:'chat-media',path:'account.jpg'}]),remove:async()=>{removed=true;},done:async()=>{done=true;}});
 assert.equal(removed,true);assert.equal(done,true);assert.equal(result.removed,1);assert.equal(result.sweepFailed,true);
});
