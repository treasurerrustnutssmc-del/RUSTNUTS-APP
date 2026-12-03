import {CLUB_YEAR_REPORT_ACCOUNT,CLUB_YEAR_REPORT_CHANGED,clubYearReportHtml,clubYearReportKey,type ClubYearReport} from '../domain/clubYearReport';
import type {ClubYearReportSource} from './clubYearReportSource';
import type {MaintenanceExportArtifact,MaintenanceExportTransport} from './maintenanceExportController';
import {MAINTENANCE_EXPORT_CLEANUP} from '../domain/maintenanceExport';
export interface ClubYearReportState {phase:'idle'|'loading'|'ready'|'exporting'|'sharing';report:ClubYearReport|null;error:string|null;message:string|null}
export function createClubYearReportController(options:{source:ClubYearReportSource;current:()=>boolean;today:()=>string;transport:MaintenanceExportTransport}){
 const empty=(error:string|null=null):ClubYearReportState=>({phase:'idle',report:null,error,message:null});
 let state=empty(),epoch=0;let artifact:MaintenanceExportArtifact|null=null;let pending:AbortController|null=null;
 const listeners=new Set<()=>void>();
 const publish=(next:ClubYearReportState)=>{state=next;listeners.forEach(fn=>fn());};
 const current=(token:number)=>token===epoch&&options.current();
 const guard=(token:number)=>{if(!current(token))throw new Error(CLUB_YEAR_REPORT_ACCOUNT);};
 function cancel(){epoch++;pending?.abort();pending=null;let error:string|null=null;try{artifact?.dispose();}catch{error=MAINTENANCE_EXPORT_CLEANUP;}artifact=null;publish(empty(error));}
 function fail(token:number,error:unknown){if(token===epoch)publish(empty(options.current()?(error instanceof Error?error.message:'The report could not be prepared. Refresh the preview.'):null));}
 async function load(year:number){
  cancel();const token=epoch;if(!options.current())return;publish({...empty(),phase:'loading'});
  try{const report=await options.source.read(year,options.today(),()=>guard(token));guard(token);publish({phase:'ready',report,error:null,message:null});}catch(error){fail(token,error);}
 }
 async function exportReport(){
  if(state.phase!=='ready'||!state.report)return;
  const preview=state.report;const token=++epoch;const abort=new AbortController();pending=abort;
  publish({...state,phase:'exporting',error:null,message:null});let file:MaintenanceExportArtifact|null=null;
  // Re-read authority AND content after platform awaits; no stale archived text may be handed off.
  async function authorize(){
   guard(token);const fresh=await options.source.read(preview.year,options.today(),()=>guard(token));guard(token);
   if(clubYearReportKey(fresh)!==clubYearReportKey(preview))throw new Error(CLUB_YEAR_REPORT_CHANGED);
  }
  try{
   await authorize();guard(token);const assets=await options.transport.assets();guard(token);await authorize();guard(token);
   file=await options.transport.prepare(clubYearReportHtml(preview,assets),`Club-year-report-${preview.year}.pdf`,()=>guard(token),authorize,abort.signal);guard(token);artifact=file;
   await authorize();guard(token);
   await file.share(()=>guard(token),authorize,()=>{guard(token);publish({...state,phase:'sharing'});});guard(token);
   file.dispose();file=null;artifact=null;
   publish({phase:'ready',report:preview,error:null,message:'The print or share window has closed. Check your chosen destination; saving or delivery is not confirmed here.'});
  }catch(error){fail(token,error);}finally{
   abort.abort();if(pending===abort)pending=null;
   if(file){try{file.dispose();}catch{if(current(token))publish(empty(MAINTENANCE_EXPORT_CLEANUP));}if(artifact===file)artifact=null;}
  }
 }
 return {snapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},load,export:exportReport,cancel};
}
