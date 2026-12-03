import {QUIET_CHAT_HOURS_UNCONFIRMED,type QuietChatHours,type QuietChatHoursSnapshot} from '../domain/quietChatHours';
import type {QuietChatHoursApi,QuietChatHoursGuard} from './quietChatHoursApi';
export interface QuietChatHoursState {data:QuietChatHoursSnapshot|null;lastKnown:QuietChatHoursSnapshot|null;offset:number;loading:boolean;busy:boolean;error:string|null}
export function createQuietChatHoursState(api:QuietChatHoursApi,current:QuietChatHoursGuard,clock=Date.now){
 const blank=():QuietChatHoursState=>({data:null,lastKnown:null,offset:0,loading:false,busy:false,error:null});
 let state=blank(),serial=0,active=true;const listeners=new Set<()=>void>();
 const valid=()=>active&&current();
 const publish=(patch:Partial<QuietChatHoursState>)=>{state={...state,...patch};listeners.forEach(fn=>fn());};
 async function run(settings?:QuietChatHours){
  if(!valid())throw Error('Your account changed. Open quiet chat hours again.');
  if(state.busy){if(settings)throw Error('Wait for the current change to finish.');return;}
  const ticket=++serial;publish({data:null,loading:!settings,busy:!!settings,error:null});
  const guard=()=>valid()&&ticket===serial;
  try{
   const data=await(settings?api.save({...settings},guard):api.load(guard));if(!guard())return;
   publish({data,lastKnown:data,offset:Date.parse(data.serverNow)-clock(),loading:false,busy:false,error:null});
  }catch(e){
   if(guard())publish({data:null,loading:false,busy:false,error:settings?QUIET_CHAT_HOURS_UNCONFIRMED:e instanceof Error?e.message:QUIET_CHAT_HOURS_UNCONFIRMED});
   if(settings)throw e;
  }
 }
 return {get:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},activate:()=>{active=true;},load:()=>run(),save:(settings:QuietChatHours)=>run(settings),dispose:()=>{active=false;serial++;state=blank();listeners.clear();}};
}
