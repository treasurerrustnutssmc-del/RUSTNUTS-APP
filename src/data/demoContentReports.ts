import type { GalleryRemovalRecord } from '../domain/galleryRemoval';
const clone=(rows:GalleryRemovalRecord[])=>rows.map(row=>({...row}));
export interface DemoContentReportsStore {
 get():GalleryRemovalRecord[];
 update(fn:(rows:GalleryRemovalRecord[])=>GalleryRemovalRecord[]):void;
 /** Internal bridge only: install related source refs before any report subscriber can observe them. */
 updateTogether(fn:(rows:GalleryRemovalRecord[])=>GalleryRemovalRecord[],commitSource:()=>void):void;
 subscribe(listener:()=>void):()=>void;
}
/** The sole retained demo content-report collection, shared by legacy and gallery transitions. */
export function createDemoContentReportsStore(initial:GalleryRemovalRecord[]=[]):DemoContentReportsStore {
 let rows=clone(initial);let updating=false;const listeners=new Set<()=>void>();
 const updateTogether:DemoContentReportsStore['updateTogether']=(fn,commitSource)=>{
  if(updating)throw new Error('Nested report updates are not supported.');
  updating=true;const previous=rows;
  try {
   const next=clone(fn(clone(rows)));rows=next;
   // commitSource is a synchronous ref replacement, with no callbacks or async work.
   commitSource();
  }catch(error){rows=previous;throw error;}finally{updating=false;}
  listeners.forEach(listener=>listener());
 };
 return {get:()=>clone(rows),update:fn=>updateTogether(fn,()=>undefined),updateTogether,
  subscribe:listener=>{listeners.add(listener);return()=>{listeners.delete(listener);};}};
}
