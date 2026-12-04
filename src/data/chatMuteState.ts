import type { ChatMuteDuration,ChatMuteSnapshot } from '../domain/chatMute';
import type { ChatMuteApi,ChatMuteGuard } from './chatMuteApi';
export interface ChatMuteState {data:ChatMuteSnapshot|null;lastKnown:ChatMuteSnapshot|null;offset:number;loading:boolean;busy:boolean;error:string|null}
export function createChatMuteState(api:ChatMuteApi,current:ChatMuteGuard,clock=Date.now){
  let state:ChatMuteState={data:null,lastKnown:null,offset:0,loading:false,busy:false,error:null};
  let serial=0,active=true;const listeners=new Set<()=>void>();
  const valid=()=>active&&current();
  const publish=(patch:Partial<ChatMuteState>)=>{state={...state,...patch};listeners.forEach(fn=>fn());};
  async function run(write?:{id:string;duration:ChatMuteDuration}){
    if(!valid())throw new Error('Your account changed. Open the chat again.');
    if(state.busy){if(write)throw new Error('Wait for the current change to finish.');return;}
    const ticket=++serial;publish({loading:!write,busy:!!write,error:null});
    const guard=()=>valid()&&ticket===serial;
    try{
      const data=await (write?api.save(write.id,write.duration,guard):api.load(guard));
      if(!guard())return;
      publish({data,lastKnown:data,offset:Date.parse(data.serverNow)-clock(),loading:false,busy:false,error:null});
    }catch(error){
      if(guard())publish({data:null,loading:false,busy:false,error:error instanceof Error?error.message:'Couldn’t check chat notifications. Try again.'});
      if(write)throw error;
    }
  }
  return {get:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},
    activate:()=>{active=true;},
    load:()=>run(),save:(id:string,duration:ChatMuteDuration)=>run({id,duration}),
    dispose:()=>{active=false;serial++;state={data:null,lastKnown:null,offset:0,loading:false,busy:false,error:null};listeners.clear();}};
}
