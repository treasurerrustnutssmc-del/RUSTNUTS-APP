import { effectiveChatMute, type ChatMute } from '../domain/chatMute';
import type { Conversation } from '../domain/chat';
type Rule=(data:Record<string,unknown>)=>boolean;
let rule:Rule|null=null;
export function registerChatMuteFilter(filter:Rule):()=>void {rule=filter;return()=>{if(rule===filter)rule=null;};}
export function suppressMutedChat(data:Record<string,unknown>):boolean {return rule?.(data)??false;}
export function chatMuteSuppresses(data:Record<string,unknown>,mutes:readonly ChatMute[],conversations:readonly Conversation[],now:number):boolean {
  if(!['chat','tag'].includes(String(data.kind))||typeof data.chatId!=='string')return false;
  const conversation=conversations.find(c=>c.id===data.chatId)??{id:data.chatId};
  return !!effectiveChatMute(mutes,conversation,now);
}
