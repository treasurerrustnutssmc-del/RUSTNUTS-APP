export const AVAILABILITY_REFRESH_MS=30_000;
interface AvailabilityLifecycleEffects {
 read():Promise<void>;reset():void;invalidate():void;
 schedule(callback:()=>void,delay:number):unknown;cancel(timer:unknown):void;
}
/** Visibility is a privacy boundary. Only current visible reads may schedule another read. */
export function createAvailabilityLifecycle(effects:AvailabilityLifecycleEffects,initialActive:boolean){
 let focused=false;let active=initialActive;let request=0;let timer:unknown=null;let read=effects.read;
 let state={visible:false,epoch:0};const listeners=new Set<()=>void>();
 const cancel=()=>{if(timer!==null){effects.cancel(timer);timer=null;}};
 async function refresh(){
  cancel();if(!state.visible)return;
  const token=++request;
  try{await read();}catch{if(token===request)effects.reset();}finally{
   if(token===request&&state.visible)timer=effects.schedule(()=>{timer=null;void refresh();},AVAILABILITY_REFRESH_MS);
  }
 }
 function reconcile(){
  const visible=focused&&active;if(visible===state.visible)return;
  request++;cancel();effects.invalidate();effects.reset();state={visible,epoch:state.epoch+1};listeners.forEach(fn=>fn());
  if(visible)void refresh();
 }
 return {
  snapshot:()=>state,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},refresh,setRead(next:()=>Promise<void>){read=next;},
  focus(value:boolean){focused=value;reconcile();},appActive(value:boolean){active=value;reconcile();},
 };
}
