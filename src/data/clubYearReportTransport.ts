import {randomUUID} from 'expo-crypto';
import {File,Paths} from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {reportAssets} from './reportPdf';
import {createMaintenanceExportNativeTransport} from './maintenanceExportNativeTransport';
import {MAINTENANCE_EXPORT_CLEANUP} from '../domain/maintenanceExport';
import type {MaintenanceExportTransport} from './maintenanceExportController';

export function createTitledReportTransport(title:string):MaintenanceExportTransport {
 return createMaintenanceExportNativeTransport({
 assets:reportAssets,available:()=>Sharing.isAvailableAsync(),
 print:async html=>(await Print.printToFileAsync({html,width:595,height:842})).uri,
 rename:async(uri,name)=>{
  const file=new File(uri);const named=new File(Paths.cache,`${randomUUID()}-${name}`);
  try{await file.move(named);return named.uri;}
  catch(error){try{if(named.exists)named.delete();}catch{throw new Error(MAINTENANCE_EXPORT_CLEANUP);}throw error;}
 },
 remove:uri=>{const file=new File(uri);if(file.exists)file.delete();},
 share:uri=>Sharing.shareAsync(uri,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:`Share ${title}`}),
});
}
export const clubYearReportTransport=createTitledReportTransport('Club year report');
