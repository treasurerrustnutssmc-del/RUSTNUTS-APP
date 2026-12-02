import { isRealIsoDate } from '../domain/dates';
import { cleanMaintenanceTask,cleanMaintenanceWork,maintenanceKm,maintenanceTaskProblem,maintenanceWorkProblem,
 MAINTENANCE_ARCHIVED,MAINTENANCE_CHANGED,MAINTENANCE_CONFLICT,MAINTENANCE_GONE,MAINTENANCE_WRITE,MaintenanceError,type MaintenanceApi,type MaintenanceBook,type MaintenanceEntry,type MaintenancePage,type MaintenanceReceipt,type MaintenanceTask,type MaintenanceWorkInput,type MaintenanceTaskInput } from '../domain/bikeMaintenance';
import type { MaintenanceRpcResult } from './bikeMaintenanceLive';
const bad=()=>new MaintenanceError('The service history could not be read. Refresh and try again.','uncertain');
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v as Record<string,unknown>;};
const stamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v));
const day=(v:unknown):v is string=>typeof v==='string'&&isRealIsoDate(v);
const rev=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
const text=(v:unknown):v is string=>typeof v==='string';
const optional=<T>(v:unknown,valid:(v:unknown)=>v is T):v is T|null=>v===null||valid(v);
const iso=(v:unknown)=>new Date(v as string).toISOString();
const base=(r:Record<string,unknown>)=>{if(!uuid(r.id)||!rev(r.revision)||!stamp(r.created_at)||!stamp(r.updated_at))throw bad();return{id:r.id,revision:r.revision,createdAt:iso(r.created_at),updatedAt:iso(r.updated_at)};};
export function maintenanceBookFromJson(raw:unknown,ownerId:string):MaintenanceBook|null{
 if(raw===null)return null;const r=record(raw);const common=base(r);const counts=record(r.task_summary);
 if(r.owner_id!==ownerId||!uuid(r.owner_id)||!optional(r.bike_id,uuid)||!text(r.make)||!text(r.model)||!optional(r.nickname,text)||r.year!==null&&(!Number.isInteger(r.year)||Number(r.year)<1885||Number(r.year)>2100)||!optional(r.archived_at,stamp)||!optional(r.odometer_km,maintenanceKm)||!optional(r.odometer_on,day)||(r.bike_id===null)!==(r.archived_at!==null)||(r.odometer_km===null)!==(r.odometer_on===null))throw bad();
 for(const k of ['open','due','reading_needed'])if(!Number.isSafeInteger(counts[k])||Number(counts[k])<0)throw bad();
 if(Number(counts.due)+Number(counts.reading_needed)>Number(counts.open))throw bad();
 return{...common,ownerId:r.owner_id,bikeId:r.bike_id,make:r.make,model:r.model,year:r.year as number|null,nickname:r.nickname,archivedAt:r.archived_at===null?null:iso(r.archived_at),odometerKm:r.odometer_km,odometerOn:r.odometer_on,taskSummary:{open:Number(counts.open),due:Number(counts.due),readingNeeded:Number(counts.reading_needed)}};
}
export function maintenanceEntryFromJson(raw:unknown):MaintenanceEntry{
 const r=record(raw);const common=base(r);
 if(!uuid(r.book_id)||!day(r.performed_on)||!text(r.kind)||!text(r.summary)||!optional(r.odometer_km,maintenanceKm)||!text(r.parts)||!text(r.notes))throw bad();
 const input:MaintenanceWorkInput={performedOn:r.performed_on,kind:r.kind as MaintenanceWorkInput['kind'],summary:r.summary,odometerKm:r.odometer_km,parts:r.parts,notes:r.notes};
 if(maintenanceWorkProblem(input,'9999-12-31'))throw bad();return{...common,...input,bookId:r.book_id};
}
export function maintenanceTaskFromJson(raw:unknown):MaintenanceTask{
 const r=record(raw);const common=base(r);if(!uuid(r.book_id)||!text(r.title)||!optional(r.due_on,day)||!optional(r.due_km,maintenanceKm)||!optional(r.completed_at,stamp))throw bad();
 const input:MaintenanceTaskInput={title:r.title,dueOn:r.due_on,dueKm:r.due_km};if(maintenanceTaskProblem(input))throw bad();return{...common,...input,bookId:r.book_id,completedAt:r.completed_at===null?null:iso(r.completed_at)};
}
function page<T extends {id:string;bookId:string}>(raw:unknown,bookId:string,kind:'work'|'task',map:(r:unknown)=>T):MaintenancePage<T>{
 const r=record(raw);if(!Array.isArray(r.items)||r.items.length>100||r.next_cursor!==null&&!text(r.next_cursor))throw bad();
 if(r.next_cursor!==null){try{const c:unknown=JSON.parse(r.next_cursor as string);if(!Array.isArray(c)||c.length!==2||!uuid(c[1])||!(kind==='work'?day(c[0]):stamp(c[0])))throw bad();}catch{throw bad();}}
 const items=r.items.map(map);if(items.some(x=>x.bookId!==bookId)||new Set(items.map(x=>x.id)).size!==items.length)throw bad();return{items,nextCursor:r.next_cursor as string|null};
}
function receipt(raw:unknown,requestId:string):MaintenanceReceipt{
 const r=record(raw);if(r.request_id!==requestId||!uuid(r.request_id)||!optional(r.entry_id,uuid)||!optional(r.task_id,uuid)||!['saved','removed'].includes(r.outcome as string)||r.outcome==='removed'&&(r.entry_id!==null||r.task_id!==null)||r.outcome==='saved'&&r.entry_id===null&&r.task_id===null)throw bad();
 return{requestId:r.request_id,outcome:r.outcome as MaintenanceReceipt['outcome'],entryId:r.entry_id,taskId:r.task_id};
}
const workJson=(raw:MaintenanceWorkInput)=>{const i=cleanMaintenanceWork(raw);return{performed_on:i.performedOn,kind:i.kind,summary:i.summary,odometer_km:i.odometerKm,parts:i.parts,notes:i.notes};};
const taskJson=(raw:MaintenanceTaskInput)=>{const i=cleanMaintenanceTask(raw);return{title:i.title,due_on:i.dueOn,due_km:i.dueKm};};
const invalidMessages=new Set(['Choose a work date today or earlier.','Choose a kind of work.','Describe the work in 1 to 120 characters.','Enter whole kilometres from 0 to 2,000,000.','Keep the parts to 1,000 characters at most.','Keep the notes to 2,000 characters at most.','Name the task in 1 to 120 characters.','Choose a due date, kilometres, or both.','Choose a real due date.','Choose a reading date today or earlier.','Confirm that you are correcting the current reading.']);
export function createMaintenanceApi(rpc:(name:string,args:Record<string,unknown>)=>Promise<MaintenanceRpcResult>,ownerId:string):MaintenanceApi{
 const call=async(name:string,args:Record<string,unknown>)=>{const r=await rpc(name,args);if(r.error){const m=r.error.message;
  // Exact create refusals mean no saved receipt exists, or the owner account is gone.
  const noCreate=['record_bike_maintenance','create_bike_maintenance_task'].includes(name)&&[MAINTENANCE_GONE,MAINTENANCE_ARCHIVED,MAINTENANCE_WRITE,'This task is already completed.'].includes(m);
  throw new MaintenanceError(m,invalidMessages.has(m)?'invalid':m===MAINTENANCE_CHANGED||noCreate||m==='This task is already completed.'?'changed':m===MAINTENANCE_CONFLICT?'retry_conflict':m===MAINTENANCE_GONE||m===MAINTENANCE_ARCHIVED||m===MAINTENANCE_WRITE?'unavailable':'uncertain');}return r.data;};
 const book=(raw:unknown,id?:string)=>{const b=maintenanceBookFromJson(raw,ownerId);if(b&&id&&b.id!==id)throw bad();return b;};
 return{
  listBooks:async()=>{const raw=await call('bike_maintenance_books',{});if(!Array.isArray(raw))throw bad();return raw.map(r=>{const b=book(r);if(!b)throw bad();return b;});},
  openBike:async(id)=>{const b=book(await call('open_bike_maintenance',{p_bike:id}));if(!b||b.bikeId!==id)throw bad();return b;},
  book:async(id)=>book(await call('bike_maintenance_book',{p_book:id}),id),
  entries:async(id,cursor)=>page(await call('bike_maintenance_entries',{p_book:id,p_cursor:cursor??null,p_limit:30}),id,'work',maintenanceEntryFromJson),
  tasks:async(id,cursor)=>page(await call('bike_maintenance_tasks',{p_book:id,p_cursor:cursor??null,p_limit:30}),id,'task',maintenanceTaskFromJson),
  recordWork:async(id,key,input,complete)=>receipt(await call('record_bike_maintenance',{p_book:id,p_request:key,p_input:workJson(input),p_complete_task:complete?.taskId??null,p_task_revision:complete?.revision??null}),key),
  createTask:async(id,key,input)=>receipt(await call('create_bike_maintenance_task',{p_book:id,p_request:key,p_input:taskJson(input)}),key),
  editWork:async(id,revision,input)=>{const row=maintenanceEntryFromJson(await call('edit_bike_maintenance_entry',{p_entry:id,p_revision:revision,p_input:workJson(input)}));if(row.id!==id)throw bad();return row;},
  editTask:async(id,revision,input)=>{const row=maintenanceTaskFromJson(await call('edit_bike_maintenance_task',{p_task:id,p_revision:revision,p_input:taskJson(input)}));if(row.id!==id)throw bad();return row;},
  setReading:async(id,revision,input)=>{const b=book(await call('set_bike_maintenance_reading',{p_book:id,p_revision:revision,p_input:{odometer_km:input.odometerKm,observed_on:input.observedOn,correction:input.correction}}),id);if(!b)throw bad();return b;},
  removeEntry:async(id,revision)=>{await call('remove_bike_maintenance_entry',{p_entry:id,p_revision:revision});},
  removeTask:async(id,revision)=>{await call('remove_bike_maintenance_task',{p_task:id,p_revision:revision});},
  eraseBook:async(id,revision)=>{await call('erase_bike_maintenance',{p_book:id,p_revision:revision});},
 };
}
