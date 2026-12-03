import {RIDE_DAY_SHEET_ACCOUNT,RIDE_DAY_SHEET_CHANGED,rideDaySheetHtml,rideDaySheetKey,rideDaySheetText,type RideDaySheet} from '../domain/rideDaySheet';
import type {RideDaySheetSource} from './rideDaySheetSource';
import type {MaintenanceExportArtifact,MaintenanceExportTransport} from './maintenanceExportController';
import {MAINTENANCE_EXPORT_CLEANUP} from '../domain/maintenanceExport';
export interface RideDaySheetState {phase:'idle'|'loading'|'ready'|'exporting'|'sharing'|'text';report:RideDaySheet|null;text:string|null;error:string|null;message:string|null}
export function createRideDaySheetController(options:{source:RideDaySheetSource;current:()=>boolean;now:()=>string;transport:MaintenanceExportTransport}){
 const empty=(error:string|null=null):RideDaySheetState=>({phase:'idle',report:null,text:null,error,message:null});
 let state=empty(),epoch=0;let artifact:MaintenanceExportArtifact|null=null;let pending:AbortController|null=null;
 const listeners=new Set<()=>void>();
 const publish=(next:RideDaySheetState)=>{state=next;listeners.forEach(fn=>fn());};
 const current=(token:number)=>token===epoch&&options.current();
 const guard=(token:number)=>{if(!current(token))throw Error(RIDE_DAY_SHEET_ACCOUNT);};
 function cancel(){epoch++;pending?.abort();pending=null;let error:string|null=null;try{artifact?.dispose();}catch{error=MAINTENANCE_EXPORT_CLEANUP;}artifact=null;publish(empty(error));}
 function fail(token:number,error:unknown){if(token===epoch)publish(empty(options.current()?(error instanceof Error?error.message:'The day sheet could not be prepared. Refresh the preview.'):null));}
 async function load(rideId:string){
  cancel();const token=epoch;if(!options.current())return;publish({...empty(),phase:'loading'});
  try{const report=await options.source.read(rideId,options.now(),()=>guard(token));guard(token);publish({...empty(),phase:'ready',report});}catch(error){fail(token,error);}
 }
 async function authorize(preview:RideDaySheet,token:number){
  guard(token);const fresh=await options.source.read(preview.rideId,options.now(),()=>guard(token));guard(token);
  if(rideDaySheetKey(fresh)!==rideDaySheetKey(preview))throw Error(RIDE_DAY_SHEET_CHANGED);
 }
 async function showText(){
  if(state.phase!=='ready'||!state.report)return;const preview=state.report;const token=++epoch;publish({...state,phase:'exporting',text:null,error:null,message:null});
  try{await authorize(preview,token);guard(token);const generated={...preview,generatedAt:options.now()};publish({...empty(),phase:'text',report:generated,text:rideDaySheetText(generated)});}catch(error){fail(token,error);}
 }
 async function exportSheet(){
  if((state.phase!=='ready'&&state.phase!=='text')||!state.report)return;
  const preview=state.report;const token=++epoch;const abort=new AbortController();pending=abort;
  publish({...state,phase:'exporting',text:null,error:null,message:null});let file:MaintenanceExportArtifact|null=null;
  const recheck=()=>authorize(preview,token);
  try{
   await recheck();guard(token);const assets=await options.transport.assets();guard(token);await recheck();guard(token);
   const generated={...preview,generatedAt:options.now()};
   file=await options.transport.prepare(rideDaySheetHtml(generated,assets),'Ride-day-sheet.pdf',()=>guard(token),recheck,abort.signal);guard(token);artifact=file;
   await recheck();guard(token);await file.share(()=>guard(token),recheck,()=>{guard(token);publish({...state,phase:'sharing'});});guard(token);
   file.dispose();file=null;artifact=null;
   publish({...empty(),phase:'ready',report:generated,message:'The print or share window has closed. Check your chosen destination; saving or delivery is not confirmed here.'});
  }catch(error){fail(token,error);}finally{
   abort.abort();if(pending===abort)pending=null;
   if(file){try{file.dispose();}catch{if(current(token))publish(empty(MAINTENANCE_EXPORT_CLEANUP));}if(artifact===file)artifact=null;}
  }
 }
 return {snapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},load,export:exportSheet,showText,cancel};
}
