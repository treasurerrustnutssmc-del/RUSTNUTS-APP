import {MAINTENANCE_ACCOUNT,MAINTENANCE_CHANGED,MAINTENANCE_CONFLICT,MAINTENANCE_GONE,MaintenanceError} from '../domain/bikeMaintenance';
import {MAINTENANCE_COST_INPUT,maintenanceCostValid,type MaintenanceCostAttempt,type MaintenanceCostReceipt,type MaintenanceCostsApi} from '../domain/maintenanceCosts';
import type {MaintenanceDemoSource,MaintenanceDemoStore} from './bikeMaintenanceDemo';
type Receipt={ownerId:string;attempt:MaintenanceCostAttempt|null;result:MaintenanceCostReceipt};
export function createMaintenanceCostsDemoStore(journal:MaintenanceDemoStore){
 const values=new Map<string,number>();const receipts=new Map<string,Receipt>();let tail:Promise<unknown>=Promise.resolve();
 const sync=()=>{const state=journal.inspect();const ids=new Set(state.entries.map(e=>e.id));const owners=new Set([...state.books.map(b=>b.ownerId),...state.receipts.map(r=>r.ownerId)]);
  for(const id of values.keys())if(!ids.has(id))values.delete(id);
  for(const [key,r] of receipts){if(!owners.has(r.ownerId)){receipts.delete(key);continue;}if(r.result.entryId&&!ids.has(r.result.entryId)){r.attempt=null;r.result={requestId:r.result.requestId,outcome:'removed',entryId:null,revision:null};}}
 };journal.subscribe(sync);
 return{inspect:()=>({values:[...values.entries()],receipts:[...receipts.values()].map(r=>({...r}))}),
  api(getSource:()=>MaintenanceDemoSource,guard:()=>void=()=>{}):MaintenanceCostsApi{
   const source=getSource();const owner=source.me?.id;
   const check=()=>{guard();if(!owner||getSource().me?.id!==owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');};
   const base=()=>{check();return journal.api(getSource,check);};
   return{
    async page(bookId,cursor,revision){check();const api=base();const book=await api.book(bookId);check();if(!book||book.ownerId!==owner)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');if(revision!==undefined&&book.revision!==revision)throw new MaintenanceError(MAINTENANCE_CHANGED,'changed');
     const page=await api.entries(bookId,cursor);check();const items=page.items.map(entry=>({entry,amountCents:values.get(entry.id)??null}));const after=await api.book(bookId);check();if(!after||after.revision!==book.revision)throw new MaintenanceError(MAINTENANCE_CHANGED,'changed');return{items,nextCursor:page.nextCursor,bookRevision:book.revision};
    },
    set(input){const a={...input};check();const job=tail.then(async()=>{check();await base().listBooks();check();sync();const key=`${owner}:${a.requestId}`;const prior=receipts.get(key);
     if(prior?.result.outcome==='removed')return{...prior.result};
     if(a.amountCents!==null&&!maintenanceCostValid(a.amountCents))throw new MaintenanceError(MAINTENANCE_COST_INPUT,'invalid');
     if(prior){const old=prior.attempt;if(!old||old.bookId!==a.bookId||old.entryId!==a.entryId||old.revision!==a.revision||old.amountCents!==a.amountCents)throw new MaintenanceError(MAINTENANCE_CONFLICT,'retry_conflict');return{...prior.result};}
     let result:MaintenanceCostReceipt|undefined;
     await journal.mutateCost(getSource,check,a.bookId,a.entryId,a.revision,a.amountCents===null,()=>{
      const change=(values.get(a.entryId)??null)!==a.amountCents;
      if(a.amountCents===null)values.delete(a.entryId);else values.set(a.entryId,a.amountCents);
      result={requestId:a.requestId,outcome:'saved',entryId:a.entryId,revision:a.revision+Number(change)};receipts.set(key,{ownerId:owner!,attempt:a,result});return change;
     });check();return{...result!};
    });tail=job.catch(()=>{});return job;},
   };
  },
 };
}
