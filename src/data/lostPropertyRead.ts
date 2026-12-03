export function createLostPropertyRead<T>(){
 const hidden={value:null as T|null,loading:true,error:null as string|null};let state=hidden;let key='';let source:object|null=null;let valid=()=>false;let generation=0;const listeners=new Set<()=>void>();
 const emit=()=>listeners.forEach(fn=>fn());
 return {subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},snapshot(wanted:string,data:object){return key===wanted&&source===data&&valid()?state:hidden;},
  invalidate(){generation++;state=hidden;emit();},
  async load(wanted:string,data:object,current:()=>boolean,loader:()=>Promise<T>){const token=++generation;key=wanted;source=data;valid=current;state=hidden;emit();try{if(!current())return;const value=await loader();if(token===generation&&current()){state={value,loading:false,error:null};emit();}}catch{if(token===generation&&current()){state={value:null,loading:false,error:'Lost property could not be refreshed. Connect and try again.'};emit();}}},
 };
}
