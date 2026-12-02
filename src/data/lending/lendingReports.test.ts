import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDemoData } from '../demoData';
import { newLoan, type LendingContext, type LendingItem } from '../../domain/lending';
import { emptyLendingDemoState } from './lendingDemo';
import { reportLendingDemo, resolveLendingDemo } from './lendingReports';
const now='2026-12-03T01:00:00Z';
function fixture(){
  const club=buildDemoData(new Date(now));const owner=club.members.find(m=>m.id==='m-spanner')!;const borrower=club.members.find(m=>m.id==='m-torque')!;
  const ctx:LendingContext={me:borrower,members:club.members,authIds:club.members.map(m=>m.id),blocks:[],reports:[],today:'2026-12-03'};
  const item:LendingItem={id:'item',ownerId:owner.id,title:'Wrench',category:'tools',description:'Public description',area:'Sunshine',audienceChapterId:null,state:'listed',revision:1,createdAt:now,updatedAt:now,takenDownAt:null};
  const state=emptyLendingDemoState();state.items=[item];const loan=newLoan(ctx,item,{dueOn:'2026-12-10',expectedItemRevision:1},'loan',now);
  state.loans=[{...loan,state:'out',acceptedCondition:'Private owner note',returnCondition:'Private borrower note'}];
  return {ctx,club,state};
}
test('report snapshot contains only catalogue text, then borrower receives settlement',()=>{
  const f=fixture();const reports=reportLendingDemo(f.ctx,f.state,[],'item','Concern',now,'report');
  assert.equal(reports[0].snapshot,'Wrench\nPublic description\nSunshine');assert.doesNotMatch(JSON.stringify(reports),/Private|dueOn|borrowerId/);
  assert.throws(()=>reportLendingDemo({...f.ctx,blocks:[{blockerId:'m-spanner',blockedId:'m-torque'}]},f.state,[],'item','',now,'x'),/unavailable/);
});
test('moderation cancels uncollected loans, preserves physical custody and rejects non-board',()=>{
  const f=fixture();const reports=reportLendingDemo(f.ctx,f.state,[],'item','Concern',now,'report');
  f.state.loans.push({...f.state.loans[0],id:'reserved',state:'reserved'});
  assert.throws(()=>resolveLendingDemo(f.club.members.find(m=>m.id==='m-chook')!,f.club,reports,f.state,'report',true,now),/board/);
  const next=resolveLendingDemo(f.club.members.find(m=>m.id==='m-rusty')!,f.club,reports,f.state,'report',true,now);
  assert.equal(next[0].outcome,'removed');assert.equal(f.state.items[0].takenDownAt,now);
  assert.equal(f.state.loans[0].state,'out');assert.equal(f.state.loans[1].state,'cancelled');assert.equal(f.state.loans[1].endedReason,'Item removed');
});
