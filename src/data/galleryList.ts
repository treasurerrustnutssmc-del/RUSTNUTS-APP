import { photoItemKey } from './chat/photoCursor';
type SourceItem={id:string;gallery?:unknown};

interface AndroidWindowEvents {
  addEventListener(name: 'focus' | 'blur', listener: () => void): unknown;
}
interface GalleryWindowFocus {
  focused(): boolean;
  subscribe(listener: () => void): () => void;
}
const windows = new WeakMap<AndroidWindowEvents, GalleryWindowFocus>();

/** Android can keep AppState active while the window is blurred. Observe it through stack replacements. */
export function observeGalleryWindowFocus(events: AndroidWindowEvents): GalleryWindowFocus {
  const existing = windows.get(events);
  if (existing) return existing;
  let focused = true;
  const listeners = new Set<() => void>();
  const update = (next: boolean) => {
    if (focused === next) return;
    focused = next;
    for (const listener of [...listeners]) listener();
  };
  // These two listeners follow the native emitter for its lifetime. Screen subscribers detach on unmount.
  events.addEventListener('blur', () => update(false));
  events.addEventListener('focus', () => update(true));
  const observer = {
    focused: () => focused,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  windows.set(events, observer);
  return observer;
}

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
