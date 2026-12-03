import {QUIET_CHAT_HOURS_OFF,quietChatHoursProblem,quietChatHoursOwnerProblem,type QuietChatHours} from '../domain/quietChatHours';
import type {Member} from '../domain/types';
import type {QuietChatHoursApi,QuietChatHoursGuard} from './quietChatHoursApi';
/** One mounted demo source owns this hub; no module-global account preferences. */
export function createQuietChatHoursDemo(clock=Date.now){
 const values=new Map<string,QuietChatHours>();
 return {erase:(id:string)=>{values.delete(id);},api:(member:()=>Member|null):QuietChatHoursApi=>{
  const owner=member()?.id;
  const check=(guard:QuietChatHoursGuard)=>{
   if(!guard()||member()?.id!==owner)throw Error('Your account changed. Open quiet chat hours again.');
   const denied=quietChatHoursOwnerProblem(member());if(denied)throw Error(denied);
  };
  const snapshot=()=>({memberId:owner!,serverNow:new Date(clock()).toISOString(),settings:{...(values.get(owner!)??QUIET_CHAT_HOURS_OFF)}});
  return {load:async guard=>{check(guard);return snapshot();},save:async(settings,guard)=>{
   check(guard);const denied=quietChatHoursProblem(member(),settings);if(denied)throw Error(denied);
   values.set(owner!,{...settings});return snapshot();
  }};
 }};
}
