import {MAINTENANCE_EXPORT_CLEANUP,type MaintenanceExportAssets} from '../domain/maintenanceExport';
import type {MaintenanceExportTransport} from './maintenanceExportController';
export interface MaintenanceExportNativeIO {
 assets():Promise<MaintenanceExportAssets>;available():Promise<boolean>;print(html:string):Promise<string>;
 rename(uri:string,fileName:string):Promise<string>;remove(uri:string):void;share(uri:string):Promise<void>;
}
/** Keep native SDK effects at this boundary so races and file disposal are executable tests. */
export function createMaintenanceExportNativeTransport(io:MaintenanceExportNativeIO):MaintenanceExportTransport {
 return {assets:()=>io.assets(),prepare:async(html,fileName,guard,authorize)=>{
  const paths=new Set<string>();let disposed=false;
  const dispose=()=>{if(disposed)return;for(const uri of paths){io.remove(uri);paths.delete(uri);}disposed=true;};
  try{
   guard();const available=await io.available();guard();if(!available)throw new Error('This phone cannot share PDF files with other apps.');await authorize();guard();
   let uri=await io.print(html);paths.add(uri);guard();uri=await io.rename(uri,fileName);paths.add(uri);guard();
   return {dispose,share:async(current,authorize,handoff)=>{current();if(disposed)throw new Error('This report was closed. Refresh the preview.');const supported=await io.available();current();if(!supported)throw new Error('This phone cannot share PDF files with other apps.');await authorize();current();if(disposed)throw new Error('This report was closed. Refresh the preview.');handoff?.();current();await io.share(uri);current();}};
  }catch(error){try{dispose();}catch{throw new Error(MAINTENANCE_EXPORT_CLEANUP);}throw error;}
 }};
}
