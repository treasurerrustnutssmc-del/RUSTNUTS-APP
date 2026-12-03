import assert from 'node:assert/strict';
import type {ClubData,Member} from '../domain/types';
import type {ParityCase} from './parityFixture.testkit';
import {createLostPropertyDemo} from './lostPropertyDemo';
const notice='29000000-0000-4000-8000-000000000031',request='29000000-0000-4000-8000-000000000032',seedRequest='29000000-0000-4000-8000-000000000033';
const now='2026-12-03T00:00:00.000Z';
export async function lostPropertyParityAnswer(c:ParityCase,data:ClubData):Promise<string|null>{
 const store=createLostPropertyDemo();const owner=String(c.owner??'spanner'),ride=String(c.ride??'future-west');
 const seed={me:data.members.find(m=>m.id===owner)!,data,blocks:[],reports:[],now};
 const attempt={id:notice,requestId:seedRequest,rideId:ride,revision:0,action:'post' as const,kind:'found' as const,description:'Glove'};
 if(c.action!=='lostPropertyPost'&&c.action!=='lostPropertyRetry')await store.api(()=>seed,()=>true).change(attempt);
 const changed={...data,members:data.members.map(m=>({...m,...(m.id===c.as&&c.actorApproval?{approval:c.actorApproval as Member['approval']}:{}),...(m.id===c.as&&c.actorStatus?{status:c.actorStatus as Member['status']}:{}),...(m.id===owner&&c.ownerApproval?{approval:c.ownerApproval as Member['approval']}:{}),...(m.id===c.as&&c.rulesNotAgreed?{postingRulesAcceptedOn:null}:{})})),rides:data.rides.filter(r=>!c.rideMissing||r.id!==ride)};
 const ctx={me:changed.members.find(m=>m.id===c.as)??null,data:changed,now,reports:[],blocks:c.blocked?[{blockerId:owner,blockedId:String(c.as)}]:[]};const api=store.api(()=>ctx,()=>true);
 try{
  if(c.action==='lostPropertyRead'){assert.equal((await api.page(ride,{scope:'open'})).items.length,Number(c.expectedCount??1));return null;}
  const action=c.action==='lostPropertyResolve'?'resolve':c.action==='lostPropertyWithdraw'?'withdraw':'post';
  const a={...attempt,requestId:request,action,revision:Number(c.expectedRevision??(action==='post'?0:1)),description:String(c.description??'Glove')} as typeof attempt&{action:'post'|'resolve'|'withdraw'};
  const saved=await api.change(a);
  if(c.action==='lostPropertyRetry')assert.deepEqual(await api.change({...a,...(c.changedPayload?{description:'Helmet'}:{})}),saved);
  return null;
 }catch(e){return (e as Error).message;}
}
type Ports={id:(kind:string,key:string)=>string;q:(v:unknown)=>string};
export function lostPropertyCaseSetup(c:ParityCase,{id,q}:Ports):string[]{
 const owner=String(c.owner??'spanner'),ride=String(c.ride??'future-west');const rows:string[]=[];
 if(c.action!=='lostPropertyPost'&&c.action!=='lostPropertyRetry')rows.push(`insert into public.lost_property_notices(id,ride_id,owner_id,kind,description) values('${notice}',${id('r',ride)},${id('m',owner)},'found','Glove');`);
 if(c.actorApproval&&c.as)rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.actorStatus&&c.as)rows.push(`update public.members set status=${q(c.actorStatus)} where id=${id('m',c.as)};`);
 if(c.ownerApproval)rows.push(`update public.members set approval=${q(c.ownerApproval)} where id=${id('m',owner)};`);
 if(c.blocked&&c.as)rows.push(`insert into public.member_blocks(blocker_id,blocked_id) values(${id('m',owner)},${id('m',c.as)});`);
 if(c.rideMissing)rows.push(`delete from public.rides where id=${id('r',ride)};`);return rows;
}
export function lostPropertyCaseCall(c:ParityCase,{id,q}:Ports){return `pg_temp.lost_property_case(${q(JSON.stringify(c))}::jsonb,${id('r',String(c.ride??'future-west'))})`;}
export const lostPropertyParityFunctions=`
create function pg_temp.lost_property_case(c jsonb,ride uuid) returns void language plpgsql as $$
declare a jsonb;r jsonb;action text:=case c->>'action' when 'lostPropertyResolve' then 'resolve' when 'lostPropertyWithdraw' then 'withdraw' else 'post' end;begin
 if c->>'action'='lostPropertyRead' then r:=public.lost_property_page(ride);assert jsonb_array_length(r->'items')=coalesce((c->>'expectedCount')::int,1),'Notice visibility differs';return;end if;
 a:=jsonb_build_object('id','${notice}','requestId','${request}','rideId',ride,'revision',coalesce((c->>'expectedRevision')::int,case when action='post' then 0 else 1 end),'action',action,'kind','found','description',coalesce(c->>'description','Glove'));
 r:=public.lost_property_change(a);
 if c->>'action'='lostPropertyRetry' then assert public.lost_property_change(case when coalesce((c->>'changedPayload')::boolean,false) then a||'{"description":"Helmet"}'::jsonb else a end)=r,'Request replay differs';end if;
end$$;
grant execute on function pg_temp.lost_property_case(jsonb,uuid) to authenticated;
`;
