import {MAINTENANCE_ACCOUNT,MaintenanceError} from '../domain/bikeMaintenance';
import type {MaintenanceCostAttempt,MaintenanceCostInput,MaintenanceCostReceipt} from '../domain/maintenanceCosts';
const same=(a:MaintenanceCostInput,b:MaintenanceCostInput)=>a.bookId===b.bookId&&a.entryId===b.entryId&&a.revision===b.revision&&a.amountCents===b.amountCents;
export function createMaintenanceCostSubmissions(){
 const pending=new Map<string,MaintenanceCostAttempt>();const running=new Map<string,Promise<MaintenanceCostReceipt>>();const listeners=new Set<()=>void>();let version=0;let generation=0;
 const changed=()=>{version++;listeners.forEach(f=>f());};
 return{subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f);};},version:()=>version,pending:(book:string)=>pending.get(book)??null,
  clear(){generation++;pending.clear();running.clear();changed();},
  submit(input:MaintenanceCostInput,newId:()=>string,current:()=>boolean,write:(attempt:MaintenanceCostAttempt)=>Promise<MaintenanceCostReceipt>):Promise<MaintenanceCostReceipt>{
   if(!current())return Promise.reject(new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed'));
   const old=pending.get(input.bookId);if(old&&!same(old,input))return Promise.reject(new MaintenanceError('Check the pending cost request before changing any costs.','uncertain'));
   const active=running.get(input.bookId);if(active)return active;const attempt=old??{...input,requestId:newId()};pending.set(input.bookId,attempt);changed();
   const started=generation;const valid=()=>started===generation&&current();
   const promise=(async()=>{try{const result=await write({...attempt});if(!valid())throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');pending.delete(input.bookId);changed();return result;}catch(e){if(valid()&&e instanceof MaintenanceError&&['invalid','changed'].includes(e.code)){pending.delete(input.bookId);changed();}throw e;}})();
   running.set(input.bookId,promise);void promise.finally(()=>{if(running.get(input.bookId)===promise)running.delete(input.bookId);}).catch(()=>{});return promise;
  },
 };
}
/** App-session only. Account/source switches never hand another account its payload. */
export function createMaintenanceCostsLifetime(){
 const owners=new Map<string,ReturnType<typeof createMaintenanceCostSubmissions>>();
 return{forOwner(source:'demo'|'live',ownerId:string){const key=`${source}:${ownerId}`;let store=owners.get(key);if(!store){store=createMaintenanceCostSubmissions();owners.set(key,store);}return store;},erase(source:'demo'|'live',ownerId:string){const key=`${source}:${ownerId}`;owners.get(key)?.clear();owners.delete(key);},clear(){for(const store of owners.values())store.clear();owners.clear();}};
}
