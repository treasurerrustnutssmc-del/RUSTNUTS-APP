import { canWritePrivateBikeHistory } from '../domain/access';
import type { Bike, Member } from '../domain/types';
import { assertMaintenanceAttachmentMutation, type MaintenanceAttachmentRevisions } from '../domain/maintenanceAttachments';
import { canonicalMaintenanceInput, cleanMaintenanceTask, cleanMaintenanceWork, maintenanceDueState, maintenanceReadingProblem, maintenanceTaskProblem, maintenanceWorkProblem,
  MAINTENANCE_ACCOUNT, MAINTENANCE_ARCHIVED, MAINTENANCE_CHANGED, MAINTENANCE_CONFLICT, MAINTENANCE_CURSOR, MAINTENANCE_GONE, MAINTENANCE_WRITE, MaintenanceError,
  type MaintenanceApi, type MaintenanceBook, type MaintenanceEntry, type MaintenancePage, type MaintenanceReceipt, type MaintenanceTask, type MaintenanceTaskInput, type MaintenanceWorkInput } from '../domain/bikeMaintenance';

export interface MaintenanceDemoSource { me: Member|null; bikes: Bike[] }
interface Receipt extends MaintenanceReceipt { ownerId: string; operation: 'work'|'task'; bookId: string|null; hash: string|null }
const copy = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const refuse = (problem: string|null, code: ConstructorParameters<typeof MaintenanceError>[1] = 'invalid') => { if (problem) throw new MaintenanceError(problem,code); };
const snapshot = (bike: Bike) => ({make:bike.make,model:bike.model,year:bike.year,nickname:bike.nickname});
function page<T extends {id:string}>(rows:T[], sort:(item:T)=>string, cursor?:string):MaintenancePage<T> {
  let at:string[]|null=null;
  if(cursor){try{const parsed:unknown=JSON.parse(cursor);if(!Array.isArray(parsed)||parsed.length!==2||!parsed.every(x=>typeof x==='string'&&x.length>0))throw new Error();at=parsed;}catch{throw new MaintenanceError(MAINTENANCE_CURSOR,'invalid');}}
  const ordered=[...rows].sort((a,b)=>sort(b).localeCompare(sort(a))||b.id.localeCompare(a.id));
  const found=ordered.filter(r=>!at||sort(r)<at[0]||sort(r)===at[0]&&r.id<at[1]);const items=found.slice(0,30);const last=items.at(-1);
  return copy({items,nextCursor:found.length>30&&last?JSON.stringify([sort(last),last.id]):null});
}

/** One synthetic store per DemoClubProvider; never included in ClubData or persistent caches. */
export function createMaintenanceDemoStore(io:{sha256:(input:string)=>Promise<string>;newId:()=>string;now:()=>string;today:()=>string}) {
  let books:MaintenanceBook[]=[];let entries:MaintenanceEntry[]=[];let tasks:MaintenanceTask[]=[];let receipts:Receipt[]=[];
  const erased=new Set<string>();const listeners=new Set<()=>void>();let version=0;let tail:Promise<unknown>=Promise.resolve();
  const changed=()=>{version++;listeners.forEach(fn=>fn());};
  const bump=(b:MaintenanceBook)=>{b.revision++;b.updatedAt=io.now();};
  const tombstone=(match:(r:Receipt)=>boolean)=>{for(const r of receipts)if(match(r)){r.bookId=null;r.hash=null;r.entryId=null;r.taskId=null;r.outcome='removed';}};
  const active=(source:MaintenanceDemoSource)=>{if(!source.me||erased.has(source.me.id))throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');return source.me;};
  const owned=(id:string,source:MaintenanceDemoSource)=>{const me=active(source);const b=books.find(x=>x.id===id&&x.ownerId===me.id);if(!b||b.bikeId!==null&&!source.bikes.some(x=>x.id===b.bikeId&&x.memberId===me.id))throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');return b;};
  const writable=(id:string,source:MaintenanceDemoSource)=>{const b=owned(id,source);if(!canWritePrivateBikeHistory(source.me))throw new MaintenanceError(MAINTENANCE_WRITE,'changed');if(b.archivedAt)throw new MaintenanceError(MAINTENANCE_ARCHIVED,'changed');return b;};
  const revision=(value:{revision:number},expected:number)=>refuse(value.revision!==expected?MAINTENANCE_CHANGED:null,'changed');
  const publicBook=(b:MaintenanceBook,source:MaintenanceDemoSource):MaintenanceBook=>{
    const bike=source.bikes.find(x=>x.id===b.bikeId&&x.memberId===b.ownerId);const open=tasks.filter(x=>x.bookId===b.id&&!x.completedAt);
    return copy({...b,...(bike?snapshot(bike):{}),taskSummary:{open:open.length,due:open.filter(t=>maintenanceDueState(t,b,io.today()).state==='due').length,readingNeeded:open.filter(t=>maintenanceDueState(t,b,io.today()).state==='reading_needed').length}});
  };
  return {
    subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},version:()=>version,
    inspect:()=>copy({books,entries,tasks,receipts}),
    /** Attachment reservations/finalization/removal serialize with canonical journal mutations. */
    mutateAttachment(getSource:()=>MaintenanceDemoSource,guard:()=>void,bookId:string,entryId:string,
      expected:MaintenanceAttachmentRevisions,add:boolean,commit:()=>boolean):Promise<MaintenanceAttachmentRevisions>{
      guard();const owner=active(getSource()).id, captured={...expected};
      const job=tail.then(()=>{
        guard();const source=getSource();if(active(source).id!==owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');
        const b=owned(bookId,source),e=entries.find(row=>row.id===entryId&&row.bookId===b.id);
        if(!e)throw new MaintenanceError(MAINTENANCE_GONE,'changed');
        assertMaintenanceAttachmentMutation({member:source.me,book:b,entry:e,bike:source.bikes.find(row=>row.id===b.bikeId)??null,erased:erased.has(owner)},add?'add':'remove',captured);
        if(commit()){e.revision++;e.updatedAt=io.now();bump(b);changed();}
        return{bookRevision:b.revision,entryRevision:e.revision};
      });tail=job.catch(()=>{});return job;
    },
    /** Costs share the entry CAS. The synchronous callback runs only after all authority checks. */
    mutateCost(getSource:()=>MaintenanceDemoSource,guard:()=>void,bookId:string,entryId:string,expected:number,clear:boolean,commit:()=>boolean):Promise<number>{
      guard();const owner=active(getSource()).id;
      const job=tail.then(()=>{
        guard();const source=getSource();if(active(source).id!==owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');
        const b=clear?owned(bookId,source):writable(bookId,source);const e=entries.find(row=>row.id===entryId&&row.bookId===b.id);
        if(!e)throw new MaintenanceError(MAINTENANCE_GONE,'changed');revision(e,expected);
        if(commit()){e.revision++;e.updatedAt=io.now();bump(b);changed();}return e.revision;
      });tail=job.catch(()=>{});return job;
    },
    archiveBike(bike:Bike){for(const b of books)if(b.bikeId===bike.id&&b.ownerId===bike.memberId){Object.assign(b,snapshot(bike),{bikeId:null,archivedAt:io.now()});bump(b);}changed();},
    eraseOwner(ownerId:string){erased.add(ownerId);const ids=new Set(books.filter(b=>b.ownerId===ownerId).map(b=>b.id));books=books.filter(b=>b.ownerId!==ownerId);entries=entries.filter(e=>!ids.has(e.bookId));tasks=tasks.filter(t=>!ids.has(t.bookId));receipts=receipts.filter(r=>r.ownerId!==ownerId);changed();},
    api(getSource:()=>MaintenanceDemoSource,guard:()=>void=()=>{}):MaintenanceApi {
      const run=async<T>(action:(source:MaintenanceDemoSource,recheck:()=>MaintenanceDemoSource)=>T|Promise<T>):Promise<T>=>{
        guard();const owner=active(getSource()).id;
        const recheck=()=>{guard();const s=getSource();if(active(s).id!==owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');return s;};
        const pending=tail.then(()=>action(recheck(),recheck));tail=pending.catch(()=>{});const result=await pending;recheck();return copy(result);
      };
      const receiptView=(r:Receipt):MaintenanceReceipt=>({requestId:r.requestId,outcome:r.outcome,entryId:r.entryId,taskId:r.taskId});
      const create=(operation:'work'|'task',bookId:string,key:string,input:MaintenanceWorkInput|MaintenanceTaskInput,complete?:{taskId:string;revision:number})=>run(async(source,recheck)=>{
        const me=active(source);if(!key)throw new MaintenanceError(MAINTENANCE_CONFLICT,'retry_conflict');
        let prior=receipts.find(r=>r.ownerId===me.id&&r.requestId===key);if(prior?.outcome==='removed')return receiptView(prior);
        const hash=await io.sha256(canonicalMaintenanceInput(operation,bookId,input,complete));source=recheck();
        prior=receipts.find(r=>r.ownerId===me.id&&r.requestId===key);
        if(prior){if(prior.operation!==operation||prior.hash!==hash)throw new MaintenanceError(MAINTENANCE_CONFLICT,'retry_conflict');return receiptView(prior);}
        const b=writable(bookId,source);const now=io.now();let entryId:string|null=null;let taskId:string|null=null;
        if(operation==='work'){
          const value=cleanMaintenanceWork(input as MaintenanceWorkInput);refuse(maintenanceWorkProblem(value,io.today()));
          const task=complete?tasks.find(t=>t.id===complete.taskId&&t.bookId===b.id):undefined;
          if(complete){if(!task)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');if(task.completedAt)throw new MaintenanceError('This task is already completed.','changed');revision(task,complete.revision);}
          entryId=io.newId();entries.push({...value,id:entryId,bookId:b.id,revision:1,createdAt:now,updatedAt:now});
          if(task){task.completedAt=now;task.updatedAt=now;task.revision++;taskId=task.id;}
        }else{
          const value=cleanMaintenanceTask(input as MaintenanceTaskInput);refuse(maintenanceTaskProblem(value));taskId=io.newId();tasks.push({...value,id:taskId,bookId:b.id,completedAt:null,revision:1,createdAt:now,updatedAt:now});
        }
        const result:Receipt={ownerId:me.id,operation,bookId,hash,requestId:key,outcome:'saved',entryId,taskId};receipts.push(result);bump(b);changed();return receiptView(result);
      }).catch((error:unknown)=>{if(error instanceof MaintenanceError&&error.message===MAINTENANCE_GONE)throw new MaintenanceError(error.message,'changed');throw error;});
      return {
        listBooks:()=>run(s=>books.filter(b=>b.ownerId===active(s).id&&(b.bikeId===null||s.bikes.some(x=>x.id===b.bikeId&&x.memberId===b.ownerId))).map(b=>publicBook(b,s)).sort((a,b)=>Number(!!a.archivedAt)-Number(!!b.archivedAt)||(a.nickname||a.make+' '+a.model).localeCompare(b.nickname||b.make+' '+b.model)||a.id.localeCompare(b.id))),
        openBike:(bikeId)=>run(s=>{
          const me=active(s);if(!canWritePrivateBikeHistory(me))throw new MaintenanceError(MAINTENANCE_WRITE,'unavailable');const bike=s.bikes.find(b=>b.id===bikeId&&b.memberId===me.id);if(!bike)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');
          let b=books.find(x=>x.bikeId===bikeId&&x.ownerId===me.id);if(!b){const now=io.now();b={id:io.newId(),ownerId:me.id,bikeId,...snapshot(bike),archivedAt:null,odometerKm:null,odometerOn:null,revision:1,createdAt:now,updatedAt:now,taskSummary:{open:0,due:0,readingNeeded:0}};books.push(b);changed();}return publicBook(b,s);
        }),
        book:(id)=>run(s=>{try{return publicBook(owned(id,s),s);}catch(e){if(e instanceof MaintenanceError&&e.code==='unavailable')return null;throw e;}}),
        entries:(id,cursor)=>run(s=>{owned(id,s);return page(entries.filter(e=>e.bookId===id),e=>e.performedOn,cursor);}),
        tasks:(id,cursor)=>run(s=>{owned(id,s);return page(tasks.filter(t=>t.bookId===id),t=>t.createdAt,cursor);}),
        recordWork:(b,key,input,complete)=>create('work',b,key,input,complete),
        createTask:(b,key,input)=>create('task',b,key,input),
        editWork:(id,rev,input)=>run(s=>{const e=entries.find(x=>x.id===id);if(!e)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');const b=writable(e.bookId,s);revision(e,rev);refuse(maintenanceWorkProblem(input,io.today()));Object.assign(e,cleanMaintenanceWork(input),{revision:e.revision+1,updatedAt:io.now()});bump(b);changed();return e;}),
        editTask:(id,rev,input)=>run(s=>{const t=tasks.find(x=>x.id===id);if(!t)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');const b=writable(t.bookId,s);revision(t,rev);if(t.completedAt)throw new MaintenanceError('This task is already completed.','changed');refuse(maintenanceTaskProblem(input));Object.assign(t,cleanMaintenanceTask(input),{revision:t.revision+1,updatedAt:io.now()});bump(b);changed();return t;}),
        setReading:(id,rev,input)=>run(s=>{const b=writable(id,s);revision(b,rev);refuse(maintenanceReadingProblem(input,b,io.today()));b.odometerKm=input.odometerKm;b.odometerOn=input.observedOn;bump(b);changed();return publicBook(b,s);}),
        removeEntry:(id,rev)=>run(s=>{const e=entries.find(x=>x.id===id&&books.some(b=>b.id===x.bookId&&b.ownerId===active(s).id));if(!e)return;const b=owned(e.bookId,s);revision(e,rev);entries=entries.filter(x=>x!==e);tombstone(r=>r.entryId===id);bump(b);changed();}),
        removeTask:(id,rev)=>run(s=>{const t=tasks.find(x=>x.id===id&&books.some(b=>b.id===x.bookId&&b.ownerId===active(s).id));if(!t)return;const b=owned(t.bookId,s);revision(t,rev);tasks=tasks.filter(x=>x!==t);tombstone(r=>r.taskId===id);bump(b);changed();}),
        eraseBook:(id,rev)=>run(s=>{if(!books.some(b=>b.id===id&&b.ownerId===active(s).id))return;const b=owned(id,s);revision(b,rev);books=books.filter(x=>x!==b);entries=entries.filter(x=>x.bookId!==id);tasks=tasks.filter(x=>x.bookId!==id);tombstone(r=>r.bookId===id);changed();}),
      };
    },
  };
}
export type MaintenanceDemoStore = ReturnType<typeof createMaintenanceDemoStore>;
