import type { GalleryItem } from '../domain/gallery';
import type { GalleryRemovalCursor, GalleryRemovalInput } from '../domain/galleryRemoval';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { newClientRef } from '../domain/shopCart';
import { galleryFeedItem } from './chat/chatList';
import type { DemoContentReportsStore } from './demoContentReports';
import {
 eraseGalleryAccount, galleryRemovalHistory, galleryRemovalReviewMedia, requestGalleryRemoval,
 resolveGalleryRemoval, takeDownGalleryItem, type GalleryRemovalContext, type GalleryRemovalDemoState,
} from './galleryRemovalDemo';
export interface DemoGalleryModerationOptions {
 reports:DemoContentReportsStore;
 getContext():GalleryRemovalContext;
 getGallery():GalleryItem[];
 /** Replace the current gallery ref synchronously. Do not notify/call user code until reports publishes. */
 replaceGallery(gallery:GalleryItem[]):void;
 now?:()=>string;newId?:()=>string;
}
/** Internal demo bridge only; no live/client authority to mutate arbitrary source rows. */
export function createDemoGalleryModeration(options:DemoGalleryModerationOptions) {
 const now=options.now ?? (()=>new Date().toISOString());const newId=options.newId ?? newClientRef;
 const current=():GalleryRemovalDemoState=>({gallery:options.getGallery(),reports:options.reports.get()});
 function commit<T>(transition:(state:GalleryRemovalDemoState)=>{state:GalleryRemovalDemoState;value:T}):T {
  let next:GalleryRemovalDemoState;let value:T;
  options.reports.updateTogether(reports=>{
   const result=transition({gallery:options.getGallery(),reports});
   next=result.state;value=result.value;return next.reports;
  },()=>options.replaceGallery(next.gallery));
  return value!;
 }
 const unchanged=()=>undefined;
 return {
  request(input:GalleryRemovalInput,guard:GalleryGuard=unchanged) {
   guard();const ctx=options.getContext();
   return commit(state=>{const result=requestGalleryRemoval(ctx,state,input,newId(),now());return {state:result.state,value:result.status};});
  },
  mine(cursor?:GalleryRemovalCursor,guard:GalleryGuard=unchanged) {
   guard();return galleryRemovalHistory(options.getContext(),current(),cursor);
  },
  reviewMedia(reportId:string,guard:GalleryGuard=unchanged) {
   guard();const source=galleryRemovalReviewMedia(options.getContext(),current(),reportId);
   return source?galleryFeedItem(source):null;
  },
  resolve(reportId:string,remove:boolean,guard:GalleryGuard=unchanged) {
   guard();const ctx=options.getContext();
   return commit(state=>{const result=resolveGalleryRemoval(ctx,state,reportId,remove,now());return {state:result.state,value:result.status};});
  },
  takeDown(targetId:string,guard:GalleryGuard=unchanged) {
   guard();const ctx=options.getContext();
   commit(state=>({state:takeDownGalleryItem(ctx,state,targetId,now()),value:undefined}));
  },
  /** Trusted confirmed account-erasure event; temporary sign-out never calls this. */
  eraseAccount(accountId:string) {
   commit(state=>({state:eraseGalleryAccount(state,accountId,now()),value:undefined}));
  },
 };
}
