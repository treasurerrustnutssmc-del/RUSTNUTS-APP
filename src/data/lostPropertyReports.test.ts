import assert from 'node:assert/strict';import test from 'node:test';
import {buildDemoData} from './demoData';import {myRideJobsDemoContext} from './myRideJobsDemoContext';
import {createLostPropertyDemo} from './lostPropertyDemo';import {reportLostPropertyDemo,resolveLostPropertyDemo} from './lostPropertyReports';
import {canReadLostProperty} from '../domain/lostProperty';
const now=new Date('2026-12-03T02:00:00Z');const data=buildDemoData(now);const owner=data.members.find(m=>m.id==='m-rusty')!,reader=data.members.find(m=>m.id==='m-spanner')!;
test('actual historical Lorne notice reports preserve evidence and reuse current board authority',async()=>{
 const base={me:owner,data,blocks:[],reports:[],now:now.toISOString()};const ctx={...base,...myRideJobsDemoContext(base,now)};
 assert.equal(data.rides.some(r=>r.id==='r-past-1'),false);const demo=createLostPropertyDemo();
 await demo.api(()=>ctx,()=>true).change({requestId:'request',id:'notice',rideId:'r-past-1',revision:0,action:'post',kind:'found',description:'Glove'});
 const view={...base,me:reader};const reports=reportLostPropertyDemo(view,demo.state,[],'notice','Check this',base.now,'report');
 assert.match(reports[0].snapshot,/Ride: Run to Lorne/);assert.match(reports[0].snapshot,/Glove/);
 assert.equal(canReadLostProperty({...ctx,me:reader,reports},demo.state.notices[0]),false);
 assert.throws(()=>resolveLostPropertyDemo(reader,{...data,positions:[]},reports,demo.state,'report',true,base.now),/board/);
 const resolved=resolveLostPropertyDemo(owner,data,reports,demo.state,'report',true,base.now);
 assert.equal(resolved[0].outcome,'removed');assert.equal(demo.state.notices[0].revision,2);
 assert.equal(canReadLostProperty({...ctx,me:reader},demo.state.notices[0]),false);
});
test('blocked or no longer approved posters cannot disclose evidence to a reporter',async()=>{
 const base={me:owner,data:myRideJobsDemoContext({me:owner,data},now).data,blocks:[],reports:[],now:now.toISOString()};const demo=createLostPropertyDemo();
 await demo.api(()=>base,()=>true).change({requestId:'request',id:'notice',rideId:'r-past-1',revision:0,action:'post',kind:'lost',description:'Helmet'});
 assert.throws(()=>reportLostPropertyDemo({...base,me:reader,blocks:[{blockerId:owner.id,blockedId:reader.id,createdAt:base.now}]},demo.state,[],'notice','',base.now,'r'),/unavailable/);
 assert.throws(()=>reportLostPropertyDemo({...base,me:reader,data:{...base.data,members:base.data.members.map(m=>m.id===owner.id?{...m,approval:'suspended'}:m)}},demo.state,[],'notice','',base.now,'r'),/unavailable/);
});
