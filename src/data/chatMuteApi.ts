import { isChatMuteDuration, CHAT_MUTE_DURATION_ERROR, type ChatMuteDuration, type ChatMuteSnapshot } from '../domain/chatMute';
import type { GuardedAuthStorage } from './guardedAuthStorage';
export type ChatMuteGuard=()=>boolean;
export interface ChatMuteApi {load(guard:ChatMuteGuard):Promise<ChatMuteSnapshot>;save(chatId:string,duration:ChatMuteDuration,guard:ChatMuteGuard):Promise<ChatMuteSnapshot>}
type Options={url:string;key:string;memberId:string;auth:{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};storage:Pick<GuardedAuthStorage,'capture'|'assertBearer'>;fetcher?:typeof fetch};
const unconfirmed=()=>new Error('Couldn’t confirm chat notifications. Refresh to check the saved setting.');
const changed=()=>new Error('Your account changed. Open the chat again.');
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const timestamp=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
export function parseChatMuteSnapshot(raw:unknown,memberId:string):ChatMuteSnapshot {
  if(!record(raw)||raw.memberId!==memberId||!timestamp(raw.serverNow)||!Array.isArray(raw.mutes))throw unconfirmed();
  const seen=new Set<string>();
  const mutes=raw.mutes.map(value=>{
    if(!record(value)||typeof value.chatId!=='string'||!value.chatId.trim()||seen.has(value.chatId)||typeof value.forever!=='boolean'||
      value.mutedUntil!==null&&!timestamp(value.mutedUntil)||value.forever&&value.mutedUntil!==null)throw unconfirmed();
    seen.add(value.chatId);return {chatId:value.chatId,mutedUntil:value.mutedUntil as string|null,forever:value.forever};
  });
  return {memberId,serverNow:raw.serverNow,mutes};
}
/** Fixed initiating-account bearer: an SDK account change cannot redirect a pending write. */
export function createChatMuteApi({url,key,memberId,auth,storage,fetcher=fetch}:Options):ChatMuteApi {
  async function invoke(name:string,args:Record<string,unknown>,current:ChatMuteGuard) {
    const storageCurrent=storage.capture();
    const guard=()=>{if(!current())throw changed();try{storageCurrent();}catch{throw changed();}};
    guard();const checked=await auth.getSession();guard();
    const session=checked.data.session;
    if(checked.error||session?.user.id!==memberId||!session.access_token?.trim())throw changed();
    const headers=new Headers({apikey:key,Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'});
    const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),15000);
    try {
      guard();storage.assertBearer(headers);
      const response=await fetcher(`${url.replace(/\/$/,'')}/rest/v1/rpc/${name}`,{method:'POST',headers,body:JSON.stringify(args),signal:abort.signal});
      guard();const raw:unknown=await response.json();guard();
      if(!response.ok){
        if(record(raw)&&['PGRST202','42883'].includes(String(raw.code)))throw new Error('Chat mute isn’t switched on yet. Try again after the next update.');
        throw unconfirmed();
      }
      return parseChatMuteSnapshot(raw,memberId);
    }finally{clearTimeout(timeout);}
  }
  return {load:guard=>invoke('my_chat_mutes',{},guard),save:(chatId,duration,guard)=>{
    if(!isChatMuteDuration(duration))return Promise.reject(new Error(CHAT_MUTE_DURATION_ERROR));
    return invoke('set_chat_mute',{p_chat:chatId,p_duration:duration},guard);
  }};
}
