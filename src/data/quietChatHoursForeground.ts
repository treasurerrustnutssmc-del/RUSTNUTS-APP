import {isQuietChatTime,type QuietChatHours} from '../domain/quietChatHours';
type Rule=(data:Record<string,unknown>)=>boolean;
let rule:Rule|null=null;
export function registerQuietChatFilter(filter:Rule):()=>void {rule=filter;return()=>{if(rule===filter)rule=null;};}
export function suppressQuietChat(data:Record<string,unknown>):boolean {return rule?.(data)??false;}
export function quietChatHoursSuppresses(data:Record<string,unknown>,settings:QuietChatHours|undefined,now:number):boolean {
 return ['chat','tag'].includes(String(data.kind))&&!!settings&&isQuietChatTime(settings,now);
}
