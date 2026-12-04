import { cleanGalleryRemoval, type GalleryRemovalInput, type GalleryRemovalStatus } from '../domain/galleryRemoval';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { newClientRef } from '../domain/shopCart';
import { GalleryRemovalRequestError } from './galleryRemovalApi';

export interface GalleryRemovalIO {
 begin(ownerId: string): GalleryGuard;
 request(input: GalleryRemovalInput, guard: GalleryGuard): Promise<GalleryRemovalStatus>;
}
export interface GalleryRemovalState {
 targetId: string; reason: string; phase: 'draft' | 'busy' | 'uncertain' | 'confirmed';
 attempt: GalleryRemovalInput | null; status: GalleryRemovalStatus | null; error: string | null;
}
function createSession(ownerId: string, targetId: string, getIO: () => GalleryRemovalIO, newKey: () => string) {
 let state: GalleryRemovalState={targetId,reason:'',phase:'draft',attempt:null,status:null,error:null};
 let busy=false;let disposed=false;const listeners=new Set<()=>void>();
 const capture=():GalleryGuard=>{
  const access=getIO().begin(ownerId);
  const guard=()=>{access();if(disposed)throw new Error('This request is no longer available.');};
  guard();return guard;
 };
 const notify=()=>listeners.forEach(listener=>listener());
 const dispose=()=>{
  disposed=true;state={targetId:'',reason:'',phase:'draft',attempt:null,status:null,error:null};
  try{notify();}finally{listeners.clear();}
 };
 const snapshot=():GalleryRemovalState|null=>{
  try{capture();}catch{return null;}
  return {...state,attempt:state.attempt?{...state.attempt}:null,status:state.status?{...state.status}:null};
 };
 return {
  ownerId,capture,snapshot,
  subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
  edit(reason:string) {
   try{capture();}catch{return false;}
   if(busy || state.phase!=='draft')return false;
   state={...state,reason,error:null};notify();return true;
  },
  async submit():Promise<GalleryRemovalStatus|null> {
   if(busy)return null;
   let guard:GalleryGuard;
   try{guard=capture();}catch{return null;}
   if(state.phase==='confirmed')return state.status?{...state.status}:null;
   busy=true;
   const attempt=state.attempt ?? cleanGalleryRemoval({targetId,reason:state.reason,clientRef:newKey()});
   state={...state,attempt:{...attempt},phase:'busy',error:null};notify();
   try {
    const result=await getIO().request({...attempt},guard);guard();
    state={...state,reason:'',attempt:null,status:{...result},phase:'confirmed',error:null};notify();
    return {...result};
   }catch(error) {
    try{guard();}catch{
     // Retain only the immutable uncertain tuple privately. No old result/error can notify restored UI.
     if(!disposed)state={...state,phase:'uncertain',error:null};
     return null;
    }
    const refused=error instanceof GalleryRemovalRequestError && error.outcome==='refused';
    state={...state,phase:refused?'draft':'uncertain',attempt:refused?null:state.attempt,
     error:error instanceof Error?error.message:'Couldn’t confirm this request. Retry to check.'};
    notify();return null;
   }finally{busy=false;}
  },
  /** A replacement may retire a draft or settled session, never an outstanding exact request. */
  retire(){if(busy || state.phase==='uncertain')return false;dispose();return true;},
  /** Trusted confirmed account erasure, not navigation or temporary sign-out. */
  forget:dispose,
 };
}
export type GalleryRemovalSession=ReturnType<typeof createSession>;

/** Provider lifetime; separate account slots never expose another account's reason or receipt. */
export function createGalleryRemovalRegistry(getIO:()=>GalleryRemovalIO,newKey:()=>string=newClientRef) {
 const sessions=new Map<string,GalleryRemovalSession>();
 return {
  open(ownerId:string,targetId:string):GalleryRemovalSession {
   getIO().begin(ownerId)();
   const current=sessions.get(ownerId);const state=current?.snapshot();
   if(current && state && (state.phase==='busy' || state.phase==='uncertain' || state.phase==='draft' && state.targetId===targetId))return current;
   if(current && !current.retire())return current;
   const session=createSession(ownerId,targetId,getIO,newKey);sessions.set(ownerId,session);return session;
  },
  resume(ownerId:string):GalleryRemovalSession|null {
   const session=sessions.get(ownerId);const state=session?.snapshot();
   return session && state && (state.phase==='busy'||state.phase==='uncertain')?session:null;
  },
  forget(ownerId:string){sessions.get(ownerId)?.forget();sessions.delete(ownerId);},
 };
}
