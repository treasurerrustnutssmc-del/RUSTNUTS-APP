import { catalogueItem, type LendingContext, type LendingItemView } from '../../domain/lending';
import { reportContentProblem, resolveContentReportProblem, type ContentReport } from '../../domain/reports';
import type { ClubData, Member } from '../../domain/types';
import type { LendingDemoState } from './lendingDemo';
import { lendingItemFromJson } from './lendingApi';
import { lendingRpc, type LendingClient } from './lendingLive';
import type { LendingGuard } from './lendingSession';

const target=(item:LendingItemView|null)=>item?{kind:'lending_item' as const,id:item.id,authorId:item.ownerId!,gone:item.state==='archived'||!!item.takenDownAt,snapshot:[item.title,item.description,item.area].join('\n')}:undefined;
/** Report projection contains catalogue text only. The social provider never receives custody records. */
export function reportLendingDemo(ctx:LendingContext,state:LendingDemoState,reports:ContentReport[],id:string,reason:string,now:string,newId:string):ContentReport[] {
  const item=state.items.find(i=>i.id===id);const t=target(item?catalogueItem({...ctx,reports:[]},item,state.loans):null);
  const problem=reportContentProblem(ctx.me,'lending_item',t,reason);if(problem)throw new Error(problem);
  const previous=reports.find(r=>r.kind==='lending_item' && r.targetId===id && r.reporterId===ctx.me!.id && !r.resolvedAt);
  const record:ContentReport={id:previous?.id??newId,kind:'lending_item',targetId:id,authorId:t!.authorId,reporterId:ctx.me!.id,reason:reason.trim()||null,
    snapshot:t!.snapshot,createdAt:previous?.createdAt??now,resolvedAt:null,resolvedBy:null,outcome:null};
  return previous?reports.map(r=>r.id===previous.id?record:r):[...reports,record];
}
export function resolveLendingDemo(me:Member|null,club:Pick<ClubData,'members'|'positions'>,reports:ContentReport[],state:LendingDemoState,id:string,remove:boolean,now:string):ContentReport[] {
  const report=reports.find(r=>r.id===id && r.kind==='lending_item');
  const problem=resolveContentReportProblem(me,report,club.members.find(m=>m.id===report?.authorId),club.positions);if(problem)throw new Error(problem);
  if(remove) {
    state.items=state.items.map(i=>i.id===report!.targetId?{...i,takenDownAt:i.takenDownAt??now,revision:i.revision+1,updatedAt:now}:i);
    state.loans=state.loans.map(l=>l.itemId===report!.targetId && ['requested','reserved'].includes(l.state)?{...l,state:'cancelled',endedAt:now,endedReason:'Item removed',revision:l.revision+1,updatedAt:now}:l);
  }
  return reports.map(r=>r.kind==='lending_item' && r.targetId===report!.targetId && !r.resolvedAt?{...r,resolvedAt:now,resolvedBy:me!.id,outcome:remove?'removed':'dismissed'}:r);
}
export async function reportLendingLive(db:LendingClient,me:Member,guard:LendingGuard,id:string,reason:string):Promise<void> {
  const raw=await lendingRpc(db,me.id,guard,'lending_item',{p_item:id});guard();const item=lendingItemFromJson(raw);
  const problem=reportContentProblem(me,'lending_item',item?.id===id?target(item):undefined,reason);if(problem)throw new Error(problem);
  guard();await lendingRpc(db,me.id,guard,'report_content',{p_kind:'lending_item',p_target:id,p_reason:reason});guard();
}
