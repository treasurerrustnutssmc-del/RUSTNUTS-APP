import { photoItemKey } from './chat/photoCursor';
type SourceItem={id:string;gallery?:unknown};

/** Visibility changes reset a local gallery snapshot; provider rules still decide what is readable. */
export function galleryListScope(mode:string,member:{id:string;approval:string;status:string;chapterId:string|null}|null,ready:boolean,blockedIds:string[],reportedIds:string[]){
 return JSON.stringify([mode,member?.id,member?.approval,member?.status,member?.chapterId,ready,[...blockedIds].sort(),[...reportedIds].sort()]);
}

/** A recycled cell never opens a different item because its previous numeric index moved. */
export function createGalleryListSelection<T extends SourceItem>(initialScope:string,initialItems:T[]){
 let scope=initialScope;let items=initialItems;let generation=0;
 return {
  update(nextScope:string,nextItems:T[]){if(nextScope!==scope)generation++;scope=nextScope;items=nextItems;},
  invalidate(){generation++;items=[];},
  guard(){const token=generation;return()=>token===generation;},
  capture(key:string){const token=generation;return()=>{
   if(token!==generation)return null;
   const index=items.findIndex(item=>photoItemKey(item)===key);
   return index<0?null:{items,index};
  };},
 };
}
