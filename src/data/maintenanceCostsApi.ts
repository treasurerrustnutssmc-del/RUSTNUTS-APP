import {isRealIsoDate} from '../domain/dates';
import {MAINTENANCE_ARCHIVED,MAINTENANCE_CHANGED,MAINTENANCE_CONFLICT,MAINTENANCE_GONE,MAINTENANCE_WRITE,MaintenanceError} from '../domain/bikeMaintenance';
import {MAINTENANCE_COST_INPUT,maintenanceCostValid,type MaintenanceCostsApi,type MaintenanceCostReceipt} from '../domain/maintenanceCosts';
import {maintenanceEntryFromJson} from './bikeMaintenanceApi';
import type {MaintenanceRpcResult} from './bikeMaintenanceLive';
const bad=()=>new MaintenanceError('The recorded costs could not be read. Refresh and try again.','uncertain');
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v as Record<string,unknown>;};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const revision=(v:unknown):v is number=>Number.isInteger(v)&&Number(v)>0&&Number(v)<=2147483647;
export function createMaintenanceCostsApi(rpc:(name:string,args:Record<string,unknown>)=>Promise<MaintenanceRpcResult>,ownerId:string):MaintenanceCostsApi{
 const call=async(name:string,args:Record<string,unknown>)=>{const result=await rpc(name,args);if(result.error){const m=result.error.message;throw new MaintenanceError(m,m===MAINTENANCE_COST_INPUT?'invalid':m===MAINTENANCE_CHANGED||name==='set_bike_maintenance_cost'&&[MAINTENANCE_ARCHIVED,MAINTENANCE_GONE,MAINTENANCE_WRITE].includes(m)?'changed':m===MAINTENANCE_CONFLICT?'retry_conflict':m===MAINTENANCE_GONE?'unavailable':'uncertain');}return result.data;};
 return{
  async page(bookId,cursor,expected){
   const r=record(await call('bike_maintenance_costs',{p_book:bookId,p_cursor:cursor??null,p_revision:expected??null,p_limit:30}));
   if(r.owner_id!==ownerId||!revision(r.book_revision)||expected!==undefined&&r.book_revision!==expected||!Array.isArray(r.items)||r.items.length>100)throw bad();
   if(r.next_cursor!==null){try{const c:unknown=JSON.parse(String(r.next_cursor));if(typeof r.next_cursor!=='string'||!Array.isArray(c)||c.length!==2||typeof c[0]!=='string'||!isRealIsoDate(c[0])||!uuid(c[1]))throw bad();}catch{throw bad();}}
   const items=r.items.map(raw=>{const item=record(raw);const entry=maintenanceEntryFromJson(item);if(entry.bookId!==bookId||item.amount_cents!==null&&!maintenanceCostValid(item.amount_cents))throw bad();return{entry,amountCents:item.amount_cents as number|null};});
   if(new Set(items.map(x=>x.entry.id)).size!==items.length||r.next_cursor!==null&&!items.length)throw bad();
   if(r.next_cursor!==null){const cursor=JSON.parse(r.next_cursor as string) as string[];const last=items.at(-1)!.entry;if(cursor[0]!==last.performedOn||cursor[1]!==last.id)throw bad();}
   return{items,nextCursor:r.next_cursor as string|null,bookRevision:r.book_revision};
  },
  async set(a){
   if(a.amountCents!==null&&!maintenanceCostValid(a.amountCents))throw new MaintenanceError(MAINTENANCE_COST_INPUT,'invalid');
   if(!revision(a.revision))throw new MaintenanceError(MAINTENANCE_CHANGED,'changed');
   const r=record(await call('set_bike_maintenance_cost',{p_book:a.bookId,p_entry:a.entryId,p_revision:a.revision,p_request:a.requestId,p_amount:a.amountCents}));
   if(r.request_id!==a.requestId||!uuid(r.request_id)||!['saved','removed'].includes(String(r.outcome)))throw bad();
   if(r.outcome==='saved'&&(r.entry_id!==a.entryId||!revision(r.revision)||r.revision<a.revision||r.revision>a.revision+1)||r.outcome==='removed'&&(r.entry_id!==null||r.revision!==null))throw bad();
   return{requestId:r.request_id,outcome:r.outcome,entryId:r.entry_id,revision:r.revision} as MaintenanceCostReceipt;
  },
 };
}
