import { LENDING_ACCOUNT_CHANGED, type LendingGuard } from './lendingSession';

export interface LendingAccess {actor:string|null;allowed:boolean;mode:string;source:string}
/** Primitive authority, independent of React object replacement. Auth events close the gate immediately. */
export function createLendingLifecycle() {
  let access:LendingAccess={actor:null,allowed:false,mode:'',source:''};let generation=0;
  let sessionActor:string|null|undefined;
  return {
    update(next:LendingAccess) {
      if(access.actor!==next.actor || access.allowed!==next.allowed || access.mode!==next.mode || access.source!==next.source)generation++;
      if(access.mode!==next.mode)sessionActor=next.mode==='live'?next.actor:undefined;
      access={...next};
    },
    auth(actor:string|null) {if(sessionActor===actor)return false;generation++;sessionActor=actor;return true;},
    invalidate(){generation++;},
    capture():LendingGuard {
      const started=generation;const owner=access.actor;
      const guard=()=>{if(!owner || !access.allowed || generation!==started || access.actor!==owner || access.mode==='live' && sessionActor!==undefined && sessionActor!==owner)throw new Error(LENDING_ACCOUNT_CHANGED);};
      guard();return guard;
    },
  };
}
export interface LendingReadState<T> {data:T|null;loading:boolean;error:string|null}
/** Source-keyed, latest-wins read state. A guard is checked again by snapshot, before React effects run. */
export function createLendingRead<T>() {
  const hidden:LendingReadState<T>={data:null,loading:true,error:null};
  let state:LendingReadState<T>=hidden;let key='';let guard:LendingGuard=()=>{throw new Error();};let sequence=0;
  const listeners=new Set<()=>void>();
  const emit=()=>listeners.forEach(fn=>fn());
  return {
    subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
    snapshot(wanted:string):LendingReadState<T>{try{guard();return key===wanted?state:hidden;}catch{return hidden;}},
    invalidate(){sequence++;state=hidden;key='';emit();},
    async load(wanted:string,current:LendingGuard,read:()=>Promise<T>) {
      const run=++sequence;key=wanted;guard=current;state=hidden;emit();
      try {current();const data=await read();current();if(sequence===run){state={data,loading:false,error:null};emit();}}
      catch(error){if(sequence!==run)return;try{current();}catch{return;}state={data:null,loading:false,error:error instanceof Error?error.message:'Could not load. Try again.'};emit();}
    },
  };
}
