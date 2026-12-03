import type {MaintenanceExportAssets} from '../domain/maintenanceExport';
import type {MaintenanceExportTransport} from './maintenanceExportController';
export interface MaintenanceExportFrame {ready:Promise<void>;print():Promise<void>;remove():void}
export function createMaintenanceExportBrowserTransport(io:{assets():Promise<MaintenanceExportAssets>;frame(html:string):MaintenanceExportFrame}):MaintenanceExportTransport {
 return {assets:()=>io.assets(),prepare:async(html,_fileName,guard,authorize,signal)=>{
  guard();await authorize();guard();if(signal?.aborted)throw new Error('The report was closed. Refresh the preview.');const frame=io.frame(html);let disposed=false;
  const dispose=()=>{if(disposed)return;disposed=true;frame.remove();};
  let abort:()=>void=()=>{};
  const stopped=new Promise<never>((_resolve,reject)=>{abort=()=>{dispose();reject(new Error('The report was closed. Refresh the preview.'));};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});
  try{await Promise.race([frame.ready,stopped]);guard();return {dispose:()=>{signal?.removeEventListener('abort',abort);dispose();},share:async(current,authorize,handoff)=>{current();if(disposed)throw new Error('The report was closed. Refresh the preview.');await authorize();current();if(disposed)throw new Error('The report was closed. Refresh the preview.');handoff?.();current();await frame.print();current();}};}
  catch(error){signal?.removeEventListener('abort',abort);dispose();throw error;}
 }};
}
