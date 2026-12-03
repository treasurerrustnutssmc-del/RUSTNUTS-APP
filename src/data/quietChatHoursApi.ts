import {validQuietChatHours,QUIET_CHAT_HOURS_INVALID,QUIET_CHAT_HOURS_UNCONFIRMED,type QuietChatHours,type QuietChatHoursSnapshot} from '../domain/quietChatHours';
import type {GuardedAuthStorage} from './guardedAuthStorage';
export type QuietChatHoursGuard=()=>boolean;
export interface QuietChatHoursApi {load(guard:QuietChatHoursGuard):Promise<QuietChatHoursSnapshot>;save(settings:QuietChatHours,guard:QuietChatHoursGuard):Promise<QuietChatHoursSnapshot>}
type Options={url:string;key:string;memberId:string;auth:{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};storage:Pick<GuardedAuthStorage,'capture'|'assertBearer'>;fetcher?:typeof fetch};
const changed=()=>new Error('Your account changed. Open quiet chat hours again.');
const unconfirmed=()=>new Error(QUIET_CHAT_HOURS_UNCONFIRMED);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function parseQuietChatHoursSnapshot(raw:unknown,memberId:string):QuietChatHoursSnapshot {
 if(!record(raw)||raw.memberId!==memberId||typeof raw.serverNow!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(raw.serverNow)||!Number.isFinite(Date.parse(raw.serverNow))||!validQuietChatHours(raw.settings))throw unconfirmed();
 return {memberId,serverNow:raw.serverNow,settings:{...raw.settings}};
}
/** Uses a fixed initiating-account token; an SDK session change cannot redirect a pending write. */
export function createQuietChatHoursApi({url,key,memberId,auth,storage,fetcher=fetch}:Options):QuietChatHoursApi {
 async function invoke(name:string,args:Record<string,unknown>,current:QuietChatHoursGuard){
  const storageCurrent=storage.capture();
  const guard=()=>{if(!current())throw changed();try{storageCurrent();}catch{throw changed();}};
  guard();const checked=await auth.getSession();guard();const session=checked.data.session;
  if(checked.error||session?.user.id!==memberId||!session.access_token?.trim())throw changed();
  const headers=new Headers({apikey:key,Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'});
  const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),15000);
  try{
   guard();storage.assertBearer(headers);
   const response=await fetcher(`${url.replace(/\/$/,'')}/rest/v1/rpc/${name}`,{method:'POST',headers,body:JSON.stringify(args),signal:abort.signal});
   guard();const raw:unknown=await response.json();guard();
   if(!response.ok){if(record(raw)&&['PGRST202','42883'].includes(String(raw.code)))throw new Error('Quiet chat hours aren’t switched on yet. Try again after the next update.');throw unconfirmed();}
   return parseQuietChatHoursSnapshot(raw,memberId);
  }finally{clearTimeout(timeout);}
 }
 return {load:guard=>invoke('my_quiet_chat_hours',{},guard),save:async(settings,guard)=>{
  if(!validQuietChatHours(settings))throw new Error(QUIET_CHAT_HOURS_INVALID);
  const input={...settings};
  const result=await invoke('set_quiet_chat_hours',{p_enabled:input.enabled,p_start:input.start,p_end:input.end},guard);
  if(result.settings.enabled!==input.enabled||result.settings.start!==input.start||result.settings.end!==input.end)throw unconfirmed();
  return result;
 }};
}
