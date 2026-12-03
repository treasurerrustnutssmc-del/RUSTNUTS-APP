export interface AvailabilityReadState<T>{items:T;loading:boolean;error:string|null}
/** A reset is a barrier: neither late success nor error may revive earlier content. */
export function createAvailabilityRead<T extends unknown[]>(){
 let generation=0;let state:AvailabilityReadState<T>={items:[] as unknown as T,loading:false,error:null};const listeners=new Set<()=>void>();
 const emit=()=>listeners.forEach(fn=>fn());
 return {
  snapshot:()=>state,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  reset(){generation++;state={items:[] as unknown as T,loading:false,error:null};emit();},
  async load(read:()=>Promise<T>){const started=++generation;state={items:[] as unknown as T,loading:true,error:null};emit();
   try{const items=await read();if(started===generation){state={items,loading:false,error:null};emit();}}
   catch(e){if(started===generation){state={items:[] as unknown as T,loading:false,error:e instanceof Error?e.message:'Availability could not load. Try again.'};emit();}}
  },
 };
}
