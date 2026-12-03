import { AVAILABILITY_ACTIVE,AVAILABILITY_CHANGED,availabilityActive,availabilityProblem,canReadAvailability,type AvailabilityApi,type AvailabilityNote } from '../domain/availability';
import { memberProblem,trimWords,type Block } from '../domain/chat';
import type { Member } from '../domain/types';
export interface AvailabilityDemoContext {me:Member|null;members:Member[];blocks:readonly Block[];now:string}
export function createAvailabilityDemo(){
 const notes=new Map<string,AvailabilityNote>();
 return {api(context:()=>AvailabilityDemoContext,guard:()=>void):AvailabilityApi{return {
  async list(){guard();const c=context();return [...notes.values()].filter(n=>canReadAvailability(c.me,n,c.members.find(m=>m.id===n.ownerId),c.blocks,c.now)).sort((a,b)=>b.startedAt.localeCompare(a.startedAt)||a.ownerId.localeCompare(b.ownerId)).map(n=>({...n}));},
  async save(input,expectedRevision){
   guard();const c=context();const problem=availabilityProblem(c.me,input);if(problem||!c.me)throw new Error(problem??'Sign in first.');
   const old=notes.get(c.me.id);if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==(old?.revision??0))throw new Error(AVAILABILITY_CHANGED);
   if(old&&availabilityActive(old,c.now))throw new Error(AVAILABILITY_ACTIVE);
   const note:AvailabilityNote={ownerId:c.me.id,kind:input.kind,note:trimWords(input.note),audienceChapterId:input.audienceChapterId,startedAt:c.now,expiresAt:new Date(Date.parse(c.now)+input.durationHours*3_600_000).toISOString(),endedAt:null,revision:expectedRevision+1};
   guard();notes.set(c.me.id,note);return {...note};
  },
  async end(expectedRevision){
   guard();const c=context();const problem=memberProblem(c.me);if(problem||!c.me)throw new Error(problem??'Sign in first.');
   const old=notes.get(c.me.id);if(!old||expectedRevision!==old.revision)throw new Error(AVAILABILITY_CHANGED);
   const note={...old,endedAt:old.endedAt??c.now,revision:old.revision+1};guard();notes.set(c.me.id,note);return {...note};
  },
 };}};
}
