import {MAINTENANCE_ACCOUNT,MAINTENANCE_GONE,type MaintenanceApi,type MaintenancePage,type MaintenanceBook} from '../domain/bikeMaintenance';
import {MAINTENANCE_EXPORT_CLEANUP,maintenanceExportHtml,maintenanceExportKey,type MaintenanceExportAssets,type MaintenanceExportSnapshot} from '../domain/maintenanceExport';
import type {MaintenanceCostsApi} from '../domain/maintenanceCosts';
import {loadMaintenanceCosts} from './maintenanceCostsController';

export type MaintenanceExportGuard=()=>void;
/** Run authorization after platform preparation awaits and immediately before handing off private content. */
export interface MaintenanceExportArtifact {share(guard:MaintenanceExportGuard,authorize:()=>Promise<void>,handoff?:()=>void):Promise<void>;dispose():void}
export interface MaintenanceExportTransport {assets():Promise<MaintenanceExportAssets>;prepare(html:string,fileName:string,guard:MaintenanceExportGuard,authorize:()=>Promise<void>,signal?:AbortSignal):Promise<MaintenanceExportArtifact>}
export interface MaintenanceExportState {phase:'idle'|'loading'|'ready'|'exporting'|'sharing';report:MaintenanceExportSnapshot|null;error:string|null;message:string|null}
const unreadable=()=>new Error('The complete service history could not be read. Refresh the preview and try again.');
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
async function ownerBook(api:MaintenanceApi,bookId:string,ownerId:string,guard:MaintenanceExportGuard):Promise<MaintenanceBook>{
 guard();const book=await api.book(bookId);guard();if(!book||book.id!==bookId||book.ownerId!==ownerId)throw new Error(MAINTENANCE_GONE);return clone(book);
}
export async function readMaintenanceExport(api:MaintenanceApi,bookId:string,ownerId:string,current:()=>boolean,preparedOn:string,costsApi?:MaintenanceCostsApi):Promise<MaintenanceExportSnapshot>{
 const guard=()=>{if(!current())throw new Error(MAINTENANCE_ACCOUNT);};
 const book=await ownerBook(api,bookId,ownerId,guard);
 async function all<T extends {id:string;bookId:string}>(read:(cursor?:string)=>Promise<MaintenancePage<T>>):Promise<T[]>{
  const result:T[]=[];const ids=new Set<string>();const cursors=new Set<string>();let cursor:string|undefined;
  do{guard();const page=await read(cursor);guard();for(const row of page.items){if(row.bookId!==bookId||ids.has(row.id))throw unreadable();ids.add(row.id);result.push(clone(row));if(result.length>10000)throw new Error('This history is too large for one report. No report was exported.');}
   if(page.nextCursor===null)return result;if(!page.nextCursor||cursors.has(page.nextCursor)||cursors.size>=10000)throw unreadable();cursors.add(page.nextCursor);cursor=page.nextCursor;
  }while(cursor);throw unreadable();
 }
 const entries=await all(cursor=>api.entries(bookId,cursor));const tasks=await all(cursor=>api.tasks(bookId,cursor));
 const final=await ownerBook(api,bookId,ownerId,guard);if(JSON.stringify(book)!==JSON.stringify(final))throw new Error('This bike changed while the report was loading. Refresh the preview.');
 const snapshot:MaintenanceExportSnapshot={book,entries,tasks,preparedOn};
 if(costsApi){
  const costs=await loadMaintenanceCosts(api,costsApi,ownerId,bookId,current);guard();
  if(maintenanceExportKey(snapshot)!==maintenanceExportKey({book:costs.book,entries:costs.rows.map(row=>row.entry),tasks,preparedOn}))throw new Error('This service history changed while its recorded costs were loading. Refresh the preview.');
  snapshot.recordedCosts=costs.rows.map(row=>({entryId:row.entry.id,amountCents:row.amountCents}));
 }
 return snapshot;
}
export function createMaintenanceExportController(options:{api:()=>MaintenanceApi;costsApi?:()=>MaintenanceCostsApi;capture:()=>()=>boolean;ownerId:string;bookId:string;today:()=>string;transport:MaintenanceExportTransport}){
 const identity=options.capture();let epoch=0;let artifact:MaintenanceExportArtifact|null=null;let pending:AbortController|null=null;
 let state:MaintenanceExportState={phase:'idle',report:null,error:null,message:null};const listeners=new Set<()=>void>();
 const publish=(next:MaintenanceExportState)=>{state=next;listeners.forEach(fn=>fn());};
 const empty=(error:string|null=null):MaintenanceExportState=>({phase:'idle',report:null,error,message:null});
 function cancel(){epoch++;pending?.abort();pending=null;let error:string|null=null;try{artifact?.dispose();}catch{error=MAINTENANCE_EXPORT_CLEANUP;}artifact=null;publish(empty(error));}
 const current=(token:number)=>epoch===token&&identity();
 const guard=(token:number)=>{if(!current(token))throw new Error(MAINTENANCE_ACCOUNT);};
 const fail=(token:number,error:unknown)=>{if(epoch===token)publish(empty(identity()?(error instanceof Error?error.message:'The report could not be prepared. Try again.'):null));};
 const selectedCosts=(include:boolean)=>{if(!include)return undefined;if(!options.costsApi)throw new Error('Recorded costs are unavailable. Turn off costs or refresh the preview.');return options.costsApi();};
 async function load(includeRecordedCosts=false){cancel();const token=epoch;if(!identity())return;publish({...empty(),phase:'loading'});try{const report=await readMaintenanceExport(options.api(),options.bookId,options.ownerId,()=>current(token),options.today(),selectedCosts(includeRecordedCosts));guard(token);publish({phase:'ready',report,error:null,message:null});}catch(error){fail(token,error);}}
 async function exportReport(){
  if(state.phase!=='ready'||!state.report)return;const preview=state.report;const token=++epoch;if(!identity()){publish(empty());return;}const abort=new AbortController();pending=abort;publish({...state,phase:'exporting',error:null,message:null});let file:MaintenanceExportArtifact|null=null;
  try{
   const api=options.api();const fresh=await readMaintenanceExport(api,options.bookId,options.ownerId,()=>current(token),options.today(),selectedCosts(preview.recordedCosts!==undefined));guard(token);
   if(maintenanceExportKey(fresh)!==maintenanceExportKey(preview))throw new Error('Your service history changed. Refresh the preview before exporting.');
   const assets=await options.transport.assets();guard(token);
   const authorize=async()=>{const currentBook=await ownerBook(api,options.bookId,options.ownerId,()=>guard(token));if(JSON.stringify(currentBook)!==JSON.stringify(preview.book))throw new Error('Your service history changed. Refresh the preview before exporting.');};
   await authorize();guard(token);
   const html=maintenanceExportHtml(preview,assets);const fileName=`Service-history-${preview.preparedOn}.pdf`;
   file=await options.transport.prepare(html,fileName,()=>guard(token),authorize,abort.signal);guard(token);artifact=file;
   await authorize();guard(token);
   await file.share(()=>guard(token),authorize,()=>{guard(token);publish({...state,phase:'sharing'});});guard(token);
   file.dispose();file=null;artifact=null;
   publish({phase:'ready',report:preview,error:null,message:'The print or share window has closed. Check the destination you chose; saving or delivery is not confirmed here.'});
  }catch(error){fail(token,error);}finally{abort.abort();if(pending===abort)pending=null;if(file){try{file.dispose();}catch{if(current(token))publish(empty(MAINTENANCE_EXPORT_CLEANUP));}if(artifact===file)artifact=null;}}
 }
 return {snapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},load,export:exportReport,cancel};
}
