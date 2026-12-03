import { readProblem, type Conversation } from './chat';
import type { ClubData, Member } from './types';
export type ChatMuteDuration='hour'|'eight_hours'|'week'|'forever'|'off';
export interface ChatMute {chatId:string;mutedUntil:string|null;forever:boolean}
export interface ChatMuteSnapshot {memberId:string;serverNow:string;mutes:ChatMute[]}
export const CHAT_MUTE_DURATION_ERROR='Choose 1 hour, 8 hours, 1 week, until unmuted or Unmute.';
export const CHAT_MUTE_CHOICES=[{value:'hour',label:'1 hour'},{value:'eight_hours',label:'8 hours'},{value:'week',label:'1 week'},{value:'forever',label:'Until unmuted'}] as const;
export const isChatMuteDuration=(duration:unknown):duration is ChatMuteDuration=>typeof duration==='string'&&['hour','eight_hours','week','forever','off'].includes(duration);
export function chatMuteProblem(me:Member|null,conversation:Conversation|undefined,data:ClubData,duration:unknown):string|null {
  return readProblem(me,conversation,data)??(isChatMuteDuration(duration)?null:CHAT_MUTE_DURATION_ERROR);
}
export function mutePreference(chatId:string,duration:ChatMuteDuration,now:number):ChatMute {
  if(!isChatMuteDuration(duration)||!Number.isFinite(now))throw new Error(CHAT_MUTE_DURATION_ERROR);
  const hours=duration==='hour'?1:duration==='eight_hours'?8:duration==='week'?168:0;
  return {chatId,mutedUntil:hours?new Date(now+hours*3600000).toISOString():null,forever:duration==='forever'};
}
export function activeChatMute(mute:ChatMute,now:number):boolean {return mute.forever||!!mute.mutedUntil&&Date.parse(mute.mutedUntil)>now;}
export function effectiveChatMute(mutes:readonly ChatMute[],conversation:Pick<Conversation,'id'|'parentId'>|undefined,now:number):ChatMute|null {
  if(!conversation)return null;
  return mutes.filter(m=>[conversation.id,conversation.parentId].includes(m.chatId)&&activeChatMute(m,now))
    .sort((a,b)=>(a.forever?-1:b.forever?1:Date.parse(b.mutedUntil!)-Date.parse(a.mutedUntil!)))[0]??null;
}
