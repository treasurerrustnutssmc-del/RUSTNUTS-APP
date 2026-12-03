import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityApi,availabilityFromRow } from './availabilityApi';
const row={owner_id:'owner',kind:'ride',note:'Short ride',audience_chapter_id:null,started_at:'2026-12-03T00:00:00Z',expires_at:'2026-12-03T01:00:00Z',ended_at:null,revision:1};
test('RPC parser rejects malformed data and returns no extra private fields',()=>{
 assert.equal(availabilityFromRow({...row,email:'hidden'}).ownerId,'owner');
 assert.equal('email' in availabilityFromRow({...row,email:'hidden'}),false);
 for(const patch of [{revision:0},{revision:1.1},{kind:'nearby'},{expires_at:'bad'},{expires_at:row.started_at},{audience_chapter_id:undefined},{ended_at:3},{note:'🐱'.repeat(161)}])assert.throws(()=>availabilityFromRow({...row,...patch}),/could not be read/);
});
test('actual live API formats save/end and fails closed on bad rows or transport failures',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 const api=createAvailabilityApi(async(name,args)=>{calls.push({name,args});return {data:name.endsWith('_list')?[row]:row,error:null};},'owner');
 assert.equal((await api.list()).length,1);
 await api.save({kind:'ride',note:'Short ride',audienceChapterId:null,durationHours:1},0);await api.end(1);
 assert.deepEqual(calls[1],{name:'member_availability_save',args:{p_input:{kind:'ride',note:'Short ride',audience_chapter_id:null,duration_hours:1},p_expected_revision:0}});
 assert.deepEqual(calls[2],{name:'member_availability_end',args:{p_expected_revision:1}});
 await assert.rejects(createAvailabilityApi(async()=>({data:{...row,owner_id:'someone-else'},error:null}),'owner').end(1),/could not be read/);
 await assert.rejects(createAvailabilityApi(async()=>({data:[row,{}],error:null}),'owner').list(),/could not be read/);
 await assert.rejects(createAvailabilityApi(async()=>{throw new Error('network');},'owner').end(1),/Refresh/);
 await assert.rejects(createAvailabilityApi(async()=>({data:null,error:{message:'Failed to fetch',code:''}}),'owner').save({kind:'ride',note:'Ride',audienceChapterId:null,durationHours:1},0),/Refresh/);
});
