import { addProblem, BAD_GALLERY_UPLOAD, canAddToGallery, type GalleryItem } from '../../domain/gallery';
import { GallerySubmissionError, type GalleryAttempt, type GalleryReceipt } from '../../domain/gallerySubmission';
import { newClientRef } from '../../domain/shopCart';
import type { Member } from '../../domain/types';
import { galleryPayload } from './gallerySubmissionApi';

/** In-memory mirror of the per-member SQL receipt, owned by the demo provider. */
export function createDemoGalleryReceipts() {
  const receipts=new Map<string,{payload:string;receipt:GalleryReceipt}>();
  const refuse=(message:string):never=>{throw new GallerySubmissionError(message,'refused');};
  return { publish:(me:Member|null,rides:{id:string}[],gallery:GalleryItem[],storage:ReadonlySet<string>,attempt:GalleryAttempt,now:string)=>{
    if(!me)refuse('Sign in first.');
    if(!canAddToGallery(me))refuse('Only approved members can do that.');
    if(me!.id!==attempt.ownerId)refuse('Your account or access changed.');
    const payload=JSON.stringify(galleryPayload(attempt)); const key=`${me!.id}:${attempt.requestId}`;
    const previous=receipts.get(key);
    if(previous){if(previous.payload!==payload)refuse('That upload request has changed. Open a new batch.');return {gallery,receipt:previous.receipt};}
    const problem=addProblem(me,{...attempt,count:attempt.items.length},rides);if(problem)refuse(problem);
    const paths=new Set<string>(); const folder=`gallery/${me!.id}/`;
    for(const item of attempt.items){
      if(!['photo','video'].includes(item.kind)||!item.path.startsWith(folder)||!storage.has(item.path)||paths.has(item.path)||gallery.some(g=>g.path===item.path)||
        (item.poster_path!==null&&(item.kind!=='video'||!item.poster_path.startsWith(folder)||!storage.has(item.poster_path))))refuse(BAD_GALLERY_UPLOAD);
      paths.add(item.path);
    }
    const added:GalleryItem[]=attempt.items.map(item=>({id:newClientRef(),uploadedBy:me!.id,rideId:attempt.rideId,kind:item.kind,path:item.path,posterPath:item.poster_path,
      width:item.width,height:item.height,durationMs:item.kind==='video'?item.duration_ms:null,caption:attempt.caption.trim()||null,
      websiteOk:attempt.websiteOk,websiteDeclinedAt:null,onWebsite:false,createdAt:now,removedAt:null}));
    const receipt={count:added.length};receipts.set(key,{payload,receipt});return {gallery:[...gallery,...added],receipt};
  }};
}
