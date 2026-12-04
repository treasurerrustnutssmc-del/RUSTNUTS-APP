import assert from 'node:assert/strict';import test from 'node:test';
import {planningClub,who} from '../domain/planning.testkit';
import {createLostPropertyDemo} from './lostPropertyDemo';
const data=planningClub();const ctx={me:who(data,'rider'),data,blocks:[],reports:[],now:'2026-12-03T00:00:00Z'};
const a={requestId:'29000000-0000-4000-8000-000000000001',id:'29000000-0000-4000-8000-000000000011',rideId:'r-west',revision:0,action:'post' as const,kind:'found' as const,description:'Glove'};
test('same request replays once, changed payload conflicts and stale revisions cannot overwrite',async()=>{
 const store=createLostPropertyDemo();const api=store.api(()=>ctx,()=>true);const saved=await api.change(a);assert.deepEqual(await api.change(a),saved);
 assert.equal((await api.page('r-west',{scope:'open'})).items.length,1);
 await assert.rejects(api.change({...a,description:'Helmet'}),/already used/);
 await api.change({requestId:'29000000-0000-4000-8000-000000000002',id:a.id,rideId:a.rideId,revision:1,action:'resolve'});
 await assert.rejects(api.change({requestId:'29000000-0000-4000-8000-000000000003',id:a.id,rideId:a.rideId,revision:1,action:'withdraw'}),/changed/);
 assert.deepEqual(await api.change(a),saved);assert.equal((await api.page('r-west',{scope:'mine'})).items[0].state,'resolved');
});
test('receipt check never writes, removed source tombstones prevent recreation, denied actors get no receipts',async()=>{
 const store=createLostPropertyDemo();let context=ctx;const api=store.api(()=>context,()=>true);assert.equal(await api.receipt(a.requestId),null);await api.change(a);
 context={...ctx,data:{...data,rides:[]}};assert.equal((await api.receipt(a.requestId))?.outcome,'removed');await assert.rejects(api.change(a));
 context={...ctx,me:{...ctx.me,approval:'suspended'}};await assert.rejects(api.receipt(a.requestId));
});
