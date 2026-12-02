import { isApprovedMember } from '../domain/access';
import { recognitionInputProblem, recognitionApprovalProblem, type GuestRecognition, type RecognitionLink, type RecognitionPhoto, type RecognitionReview } from '../domain/guestHostRecognition';
import type { Member } from '../domain/types';
import { RECOGNITION_UNAVAILABLE, recognitionFields } from '../../supabase/functions/_shared/guestRecognition';
import { sanitiseRecognitionJpeg } from '../../supabase/functions/_shared/guestRecognitionJpeg';
import { recognitionBase64 } from './guestHostRecognitionApi';
interface Parent { id:string;rideId:string;hostId:string;current:boolean;approved:boolean }
interface Ports {now():number;parent(id:string):Promise<Parent|null>;parents():{id:string;rideId:string}[];organiser(me:Member|null,rideId:string):boolean;memberExists(id:string):boolean;approveParent?(id:string,approver:string):void}
interface Media extends RecognitionPhoto {publication:string;host:string;kind:'portrait'|'bike';uri:string;created:number;revoked:boolean}
interface Row extends GuestRecognition {publicationId:string;approved:boolean;approvedBy:string|null;withdrawn:boolean}
export function createDemoRecognition(ports:Ports) {
 const media=new Map<string,Media>(),rows=new Map<string,Row>();
 const unavailable=():never=>{throw new Error(RECOGNITION_UNAVAILABLE);};
 function invalidate(id:string){for(const r of rows.values())if(r.publicationId===id)withdraw(r);for(const m of media.values())if(m.publication===id){m.revoked=true;m.uri='';}}
 function invalidateMissingApprovers(){for(const r of rows.values())if(r.approvedBy&&!ports.memberExists(r.approvedBy))withdraw(r);}
 async function parent(id:string){invalidateMissingApprovers();const p=await ports.parent(id);if(!p?.current)invalidate(id);return p;}
 function withdraw(row:Row){row.withdrawn=true;for(const id of [row.portrait.id,row.bike.id]){const m=media.get(id);if(m){m.revoked=true;m.uri='';}}}
 function allowed(me:Member|null,p:Parent|null){return !!p&&isApprovedMember(me)&&(p.hostId===me.id||ports.organiser(me,p.rideId));}
 const current=(p:Parent|null,r:Row|undefined):r is Row=>!!p?.current&&!!r&&!r.withdrawn&&[r.portrait.id,r.bike.id].every(id=>{const m=media.get(id);return !!m&&!m.revoked;});
 async function photo(publication:string,recognition:string,id:string,me?:Member|null):Promise<RecognitionLink>{
  const p=await parent(publication),r=rows.get(recognition);
  if(!current(p,r)||r.publicationId!==publication||![r.portrait.id,r.bike.id].includes(id)||(me===undefined? !p!.approved||!r.approved:!allowed(me,p)))return unavailable();
  return {url:media.get(id)!.uri,expiresAt:new Date(ports.now()+60_000).toISOString()};
 }
 return {
  invalidate,
  invalidateMissingApprovers,
  prepare:async(me:Member|null,publication:string,request:string,kind:'portrait'|'bike',bytes:Uint8Array):Promise<RecognitionPhoto>=>{
   const p=await parent(publication);if(!p?.current||!isApprovedMember(me)||me.id!==p.hostId)return unavailable();
   const clean=sanitiseRecognitionJpeg(bytes),uri='data:image/jpeg;base64,'+recognitionBase64(clean.bytes),old=media.get(request);
   if(old){if(old.publication!==publication||old.host!==me.id||old.kind!==kind||old.uri!==uri||old.revoked)throw new Error('That photo request cannot be reused.');return {id:old.id,width:old.width,height:old.height};}
   media.set(request,{id:request,publication,host:me.id,kind,uri,width:clean.width,height:clean.height,created:ports.now(),revoked:false});
   return {id:request,width:clean.width,height:clean.height};
  },
  propose:async(me:Member|null,publication:string,request:string,portrait:string,bike:string,description:string,consent:boolean)=>{
   const p=await parent(publication);if(!p?.current||!isApprovedMember(me)||me.id!==p.hostId)return unavailable();
   const problem=recognitionInputProblem(portrait,bike,description,consent);if(problem)throw new Error(problem);
   const old=rows.get(request);
   if(old){if(old.publicationId===publication&&old.portrait.id===portrait&&old.bike.id===bike&&old.description===description.trim()&&!old.withdrawn)return;
    throw new Error('That photo request cannot be reused.');}
   const a=media.get(portrait),b=media.get(bike);
   if(!a||!b||a.kind!=='portrait'||b.kind!=='bike'||[a,b].some(m=>m.publication!==publication||m.host!==me.id||m.revoked||m.created<=ports.now()-86_400_000||[...rows.values()].some(r=>[r.portrait.id,r.bike.id].includes(m.id))))return unavailable();
   for(const row of rows.values())if(row.publicationId===publication&&!row.withdrawn)withdraw(row);
   rows.set(request,{id:request,publicationId:publication,description:description.trim(),portrait:{id:a.id,width:a.width,height:a.height},bike:{id:b.id,width:b.width,height:b.height},approved:false,approvedBy:null,withdrawn:false});
  },
  approve:async(me:Member|null,publication:string,id:string)=>{
   const p=await parent(publication),r=rows.get(id);
   const problem=recognitionApprovalProblem(isApprovedMember(me)&&!!p&&ports.organiser(me,p.rideId),!!p?.current,current(p,r)&&r.publicationId===publication);
   if(problem)throw new Error(problem);
   if(!r)return unavailable();
   ports.approveParent?.(publication,me!.id);if(!r.approved){r.approved=true;r.approvedBy=me!.id;}
  },
  withdraw:async(me:Member|null,publication:string,id:string)=>{
   const p=await parent(publication),r=rows.get(id);if(!allowed(me,p)||!r||r.publicationId!==publication)return unavailable();withdraw(r);
  },
  review:async(me:Member|null,rideId:string):Promise<RecognitionReview[]>=>{
   if(!isApprovedMember(me))return unavailable();
   const result:RecognitionReview[]=[];
   for(const item of ports.parents().filter(p=>p.rideId===rideId)){
    const p=await parent(item.id);if(!allowed(me,p))continue;
    for(const r of rows.values())if(r.publicationId===item.id&&!r.withdrawn)result.push({...recognitionFields(r),publicationId:r.publicationId,status:!current(p,r)?'unavailable':r.approved?'approved':'pending'});
   }return result;
  },
  published:async(publication:string):Promise<GuestRecognition|undefined>=>{
   const p=await parent(publication),r=[...rows.values()].find(r=>r.publicationId===publication&&!r.withdrawn);
   return current(p,r)&&p!.approved&&r.approved?recognitionFields(r):undefined;
  },
  guestPhoto:(publication:string,recognition:string,id:string)=>photo(publication,recognition,id),
  memberPhoto:(me:Member|null,publication:string,recognition:string,id:string)=>photo(publication,recognition,id,me),
 };
}
