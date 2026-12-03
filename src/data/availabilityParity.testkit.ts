// Shared-case adapters execute the production demo store and RPCs, never a second rule model.
import { createAvailabilityDemo,type AvailabilityDemoContext } from './availabilityDemo';
import type { AvailabilityInput } from '../domain/availability';
import type { Member } from '../domain/types';
import type { ParityCase } from './parityFixture.testkit';

export async function availabilityParityAnswer(c:ParityCase,data:{members:Member[]},today:string):Promise<string|null>{
 const owner=data.members.find(m=>m.id===String(c.owner??'spanner'))!;
 let actor=data.members.find(m=>m.id===c.as)??null;
 if(actor&&c.actorApproval)actor={...actor,approval:c.actorApproval as Member['approval']};
 if(actor&&c.rulesNotAgreed)actor={...actor,postingRulesAcceptedOn:null};
 const store=createAvailabilityDemo();
 let context:AvailabilityDemoContext={me:{...owner,approval:'approved',status:'full'},members:data.members,blocks:[],now:`${today}T00:00:00.000Z`};
 const seed=store.api(()=>context,()=>{});
 if(c.action!=='availabilitySave'||c.seedActive){
  await seed.save({kind:'ride',note:'A short ride',audienceChapterId:c.audience==='club'?null:owner.chapterId,durationHours:1},0);
  if(c.ended)await seed.end(1);
 }
 const members=data.members.map(m=>m.id===owner.id?{...m,...(c.ownerApproval?{approval:c.ownerApproval as Member['approval']}:{ }),...(c.ownerChapter?{chapterId:String(c.ownerChapter)}:{})}:m);
 context={me:actor,members,now:`${today}T${c.expired?'01':'00'}:00:00.000Z`,blocks:c.blocked&&actor?[c.blocked==='owner'?{blockerId:owner.id,blockedId:actor.id}:{blockerId:actor.id,blockedId:owner.id}]:[]};
 const api=store.api(()=>context,()=>{});
 try{
  if(c.action==='availabilityRead'){if(!(await api.list()).some(n=>n.ownerId===owner.id))return 'That availability is unavailable.';}
  else if(c.action==='availabilityEnd')await api.end(Number(c.expectedRevision??(c.ended?2:1)));
  else if(c.action==='availabilitySave')await api.save({kind:'ride',note:String(c.note??'A short ride'),audienceChapterId:c.audience==='club'?null:c.audience==='missing'?undefined:String(c.audience??actor?.chapterId),durationHours:Number(c.durationHours??1)} as AvailabilityInput,Number(c.expectedRevision??0));
  else throw new Error('Unknown availability parity action');
  return null;
 }catch(e){return (e as Error).message;}
}

type SqlContext={id:(namespace:string,key:string)=>string;q:(value:unknown)=>string};
export function availabilityCaseSetup(c:ParityCase,{id,q}:SqlContext):string[]{
 const owner=String(c.owner??'spanner');const statements:string[]=[];
 if(c.action!=='availabilitySave'||c.seedActive)statements.push(`insert into public.member_availability(owner_id,kind,note,audience_chapter_id,started_at,expires_at,ended_at,revision) values(${id('m',owner)},'ride','A short ride',${c.audience==='club'?'null':`(select chapter_id from public.members where id=${id('m',owner)})`},now()-interval '${c.expired?'2 hours':'1 minute'}',now()+interval '${c.expired?'-1 hour':'59 minutes'}',${c.ended?'now()':'null'},${c.ended?2:1});`);
 if(c.ownerApproval)statements.push(`update public.members set approval=${q(c.ownerApproval)} where id=${id('m',owner)};`);
 if(c.ownerChapter)statements.push(`update public.members set chapter_id=(select id from public.chapters where slug=${q(c.ownerChapter)}) where id=${id('m',owner)};`);
 if(c.actorApproval&&c.as)statements.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`);
 if(c.blocked&&c.as)statements.push(`insert into public.member_blocks(blocker_id,blocked_id) values(${id('m',c.blocked==='owner'?owner:c.as)},${id('m',c.blocked==='owner'?c.as:owner)}) on conflict do nothing;`);
 return statements;
}
export function availabilityCaseCall(c:ParityCase,{id,q}:SqlContext):string{
 if(c.action==='availabilityRead')return `pg_temp.availability_read(${id('m',String(c.owner??'spanner'))})`;
 if(c.action==='availabilityEnd')return `public.member_availability_end(${Number(c.expectedRevision??(c.ended?2:1))})`;
 const audience=c.audience==='club'?'null':c.audience?`(select id from public.chapters where slug=${q(c.audience)})`:c.as?`(select chapter_id from public.members where id=${id('m',c.as)})`:'null';
 return `public.member_availability_save(jsonb_build_object('kind','ride','note',${q(c.note??'A short ride')},'duration_hours',${Number(c.durationHours??1)})${c.audience==='missing'?'':`||jsonb_build_object('audience_chapter_id',${audience})`},${Number(c.expectedRevision??0)})`;
}
export const availabilityParityFunctions=`
create function pg_temp.availability_read(p_owner uuid) returns void language plpgsql as $$begin
 if not exists(select 1 from jsonb_array_elements(public.member_availability_list()) r where r->>'owner_id'=p_owner::text) then raise exception 'That availability is unavailable.';end if;
end$$;
grant execute on function pg_temp.availability_read(uuid) to authenticated;
`;
