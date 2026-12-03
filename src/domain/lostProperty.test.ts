import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who } from './planning.testkit';
import { canReadLostProperty, lostPropertyProblem, lostPropertyPage, type LostPropertyNotice } from './lostProperty';
const data=planningClub();const ctx={me:who(data,'rider'),data,blocks:[],reports:[],now:'2026-12-03T00:00:00Z'};
const row:LostPropertyNotice={id:'n',ownerId:'sec',rideId:'r-west',kind:'found',description:'Black glove',state:'open',revision:1,createdAt:ctx.now,updatedAt:ctx.now,takenDownAt:null};
test('current membership, ride source, both blocks and reporter hide precede notice visibility',()=>{
 assert.equal(canReadLostProperty(ctx,row),true);
 for(const next of [{...ctx,me:null},{...ctx,data:{...data,rides:[]}},{...ctx,data:{...data,members:data.members.map(m=>m.id==='sec'?{...m,approval:'suspended' as const}:m)}},{...ctx,blocks:[{blockerId:'sec',blockedId:'rider'}]},{...ctx,blocks:[{blockerId:'rider',blockedId:'sec'}]},{...ctx,reports:[{targetId:'n',reporterId:'rider'}]}])assert.equal(canReadLostProperty(next,row),false);
 assert.equal(canReadLostProperty(ctx,{...row,state:'resolved'}),false);
 assert.equal(canReadLostProperty({...ctx,me:who(data,'sec')},{...row,state:'withdrawn'}),true);
});
test('posting rules and content limits apply to create; only owner can resolve/withdraw current revision',()=>{
 const create={requestId:'req',id:'n',rideId:'r-west',revision:0,action:'post' as const,kind:'lost' as const,description:'Glove'};
 assert.equal(lostPropertyProblem(ctx,create),null);
 for(const description of ['', 'x'.repeat(161),'private\nline'])assert.ok(lostPropertyProblem(ctx,{...create,description}));
 assert.ok(lostPropertyProblem({...ctx,data:{...data,members:data.members.map(m=>m.id==='rider'?{...m,postingRulesAcceptedOn:null}:m)}},create));
 const resolve={requestId:'req',id:'n',rideId:'r-west',revision:1,action:'resolve' as const};
 assert.ok(lostPropertyProblem(ctx,resolve,row));
 const owner={...ctx,me:who(data,'sec')};assert.equal(lostPropertyProblem(owner,resolve,row),null);
 assert.ok(lostPropertyProblem(owner,{...resolve,revision:0},row));
 assert.ok(lostPropertyProblem(owner,resolve,{...row,takenDownAt:ctx.now}));
 assert.equal(lostPropertyProblem(owner,{...resolve,action:'withdraw'},{...row,state:'resolved'}),null);
});
test('page boundaries are explicit and owner history never leaks into Open',()=>{
 const rows=[row,{...row,id:'z'},{...row,id:'old',state:'resolved' as const}];
 const first=lostPropertyPage(ctx,'r-west',rows,{scope:'open',limit:1});assert.deepEqual(first.items.map(r=>r.id),['z']);assert.ok(first.nextCursor);
 const next=lostPropertyPage(ctx,'r-west',rows,{scope:'open',limit:1,cursor:first.nextCursor});assert.deepEqual(next.items.map(r=>r.id),['n']);assert.equal(next.nextCursor,null);
 assert.equal(lostPropertyPage({...ctx,me:who(data,'sec')},'r-west',rows,{scope:'mine'}).items.length,3);
});
