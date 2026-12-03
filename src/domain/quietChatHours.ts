import type {Member} from './types';

export interface QuietChatHours {enabled:boolean;start:string;end:string}
export interface QuietChatHoursSnapshot {memberId:string;serverNow:string;settings:QuietChatHours}
export const QUIET_CHAT_HOURS_OFF:QuietChatHours={enabled:false,start:'',end:''};
export const QUIET_CHAT_HOURS_INVALID='Choose different start and end times in HH:mm format (00:00 to 23:59).';
export const QUIET_CHAT_HOURS_UNCONFIRMED='Couldn’t confirm quiet chat hours. Check saved settings before making another change.';
export function quietChatHoursOwnerProblem(me:Member|null):string|null {
 if(!me)return 'Sign in first.';
 return me.approval==='approved'?null:'Only approved members can do that.';
}
export function validQuietChatHours(value:unknown):value is QuietChatHours {
 if(!value||typeof value!=='object')return false;
 const v=value as QuietChatHours;
 if(typeof v.enabled!=='boolean'||typeof v.start!=='string'||typeof v.end!=='string')return false;
 if(!v.enabled&&v.start===''&&v.end==='')return true;
 return /^([01]\d|2[0-3]):[0-5]\d$/.test(v.start)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v.end)&&v.start!==v.end;
}
export function quietChatHoursProblem(me:Member|null,settings:unknown):string|null {
 return quietChatHoursOwnerProblem(me)??(validQuietChatHours(settings)?null:QUIET_CHAT_HOURS_INVALID);
}
const melbourneClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Australia/Melbourne',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function isQuietChatTime(settings:QuietChatHours,at:number):boolean {
 if(!settings.enabled||!validQuietChatHours(settings)||!Number.isFinite(at))return false;
 const time=melbourneClock.format(new Date(at));
 return settings.start<settings.end?time>=settings.start&&time<settings.end:time>=settings.start||time<settings.end;
}
