import {canReadLostProperty,type LostPropertyContext,type LostPropertyNotice} from '../domain/lostProperty';
import {reportContentProblem,resolveContentReportProblem,type ContentReport} from '../domain/reports';
import type {ClubData,Member} from '../domain/types';
import {createLostPropertyApi} from './lostPropertyApi';
import type {LostPropertyDemoState} from './lostPropertyDemo';
import {myRideJobsRpc} from './myRideJobsLive';
import {myRideJobsDemoContext} from './myRideJobsDemoContext';
const target=(n:LostPropertyNotice|null,rideTitle:string)=>n?{kind:'lost_property' as const,id:n.id,authorId:n.ownerId,gone:n.state!=='open'||!!n.takenDownAt,snapshot:[n.kind,n.description,`Ride: ${rideTitle}`].join('\n')}:undefined;
export function reportLostPropertyDemo(ctx:LostPropertyContext,state:LostPropertyDemoState,reports:ContentReport[],id:string,reason:string,now:string,newId:string):ContentReport[]{
 ctx={...ctx,data:myRideJobsDemoContext(ctx,new Date(ctx.now)).data};
 const notice=state.notices.find(n=>n.id===id);const visible=notice&&canReadLostProperty(ctx,notice,false)?notice:null;
 const t=target(visible,ctx.data.rides.find(r=>r.id===visible?.rideId)?.title??'');
 const problem=reportContentProblem(ctx.me,'lost_property',t,reason);if(problem)throw new Error(problem);
 const previous=reports.find(r=>r.kind==='lost_property'&&r.targetId===id&&r.reporterId===ctx.me!.id&&!r.resolvedAt);
 const record:ContentReport={id:previous?.id??newId,kind:'lost_property',targetId:id,authorId:t!.authorId,reporterId:ctx.me!.id,reason:reason.trim()||null,snapshot:t!.snapshot,createdAt:previous?.createdAt??now,resolvedAt:null,resolvedBy:null,outcome:null};
 return previous?reports.map(r=>r.id===previous.id?record:r):[...reports,record];
}
export function resolveLostPropertyDemo(me:Member|null,club:Pick<ClubData,'members'|'positions'>,reports:ContentReport[],state:LostPropertyDemoState,id:string,remove:boolean,now:string):ContentReport[]{
 const report=reports.find(r=>r.id===id&&r.kind==='lost_property');const problem=resolveContentReportProblem(me,report,club.members.find(m=>m.id===report?.authorId),club.positions);if(problem)throw new Error(problem);
 if(remove)state.notices=state.notices.map(n=>n.id===report!.targetId&&!n.takenDownAt?{...n,takenDownAt:now,revision:n.revision+1,updatedAt:now}:n);
 return reports.map(r=>r.kind==='lost_property'&&r.targetId===report!.targetId&&!r.resolvedAt?{...r,resolvedAt:now,resolvedBy:me!.id,outcome:remove?'removed':'dismissed'}:r);
}
export async function reportLostPropertyLive(db:Parameters<typeof myRideJobsRpc>[0],me:Member,current:()=>boolean,id:string,reason:string):Promise<void>{
 const rpc=(name:string,args:Record<string,unknown>)=>myRideJobsRpc(db,me.id,current,name,args);
 const notice=await createLostPropertyApi(rpc,me.id).get(id);
 const problem=reportContentProblem(me,'lost_property',target(notice,''),reason);if(problem)throw new Error(problem);
 const result=await rpc('report_content',{p_kind:'lost_property',p_target:id,p_reason:reason});
 if(result.error||typeof result.data!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(result.data))throw new Error('The report could not be confirmed. Refresh and try again.');
}
