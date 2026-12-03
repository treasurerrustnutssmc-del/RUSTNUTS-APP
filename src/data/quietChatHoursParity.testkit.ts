import {createQuietChatHoursDemo} from './quietChatHoursDemo';
import type {Member} from '../domain/types';
import type {ParityCase} from './parityFixture.testkit';
export async function quietChatHoursParityAnswer(c:ParityCase,data:{members:Member[]}):Promise<string|null>{
 let actor=data.members.find(m=>m.id===c.as)??null;
 if(actor&&c.actorApproval)actor={...actor,approval:c.actorApproval as Member['approval']};
 const api=createQuietChatHoursDemo().api(()=>actor);
 try{
  if(c.action==='quietHoursRead')await api.load(()=>true);
  else await api.save({enabled:c.enabled!==false,start:String(c.start??'22:00'),end:String(c.end??'07:00')},()=>true);
  return null;
 }catch(e){return (e as Error).message;}
}
type SqlContext={id:(namespace:string,key:string)=>string;q:(value:unknown)=>string};
export function quietChatHoursCaseSetup(c:ParityCase,{id,q}:SqlContext):string[]{
 return c.actorApproval&&c.as?[`update public.members set approval=${q(c.actorApproval)} where id=${id('m',c.as)};`]:[];
}
export function quietChatHoursCaseCall(c:ParityCase,{q}:SqlContext):string {
 return c.action==='quietHoursRead'?'public.my_quiet_chat_hours()':`public.set_quiet_chat_hours(${c.enabled!==false},${q(c.start??'22:00')},${q(c.end??'07:00')})`;
}
