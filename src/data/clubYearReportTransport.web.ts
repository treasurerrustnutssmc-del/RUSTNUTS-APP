import {reportAssets} from './reportPdf';
import {createMaintenanceExportBrowserTransport,type MaintenanceExportFrame} from './maintenanceExportBrowserTransport';

import type {MaintenanceExportTransport} from './maintenanceExportController';

function frameForReport(html:string,title:string):MaintenanceExportFrame {
 const frame=document.createElement('iframe');
 frame.setAttribute('aria-hidden','true');frame.setAttribute('title',`${title} print preview`);
 frame.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
 let removed=false;let timeout:ReturnType<typeof setTimeout>|undefined;let printTimeout:ReturnType<typeof setTimeout>|undefined;let printed:(()=>void)|undefined;
 const ready=new Promise<void>((resolve,reject)=>{
  timeout=setTimeout(()=>reject(new Error('The print preview took too long to load. Refresh the preview.')),15000);
  frame.onload=async()=>{
   try{
    const doc=frame.contentDocument;if(!doc)throw new Error('The browser could not open this report.');
    await doc.fonts?.ready;
    await Promise.all(Array.from(doc.images).map(img=>img.complete?Promise.resolve():new Promise<void>(done=>{img.onload=img.onerror=()=>done();})));
    if(!removed)resolve();
   }catch(error){reject(error);}finally{clearTimeout(timeout);}
  };
  frame.srcdoc=html;document.body.appendChild(frame);
 });
 const remove=()=>{if(removed)return;removed=true;clearTimeout(timeout);clearTimeout(printTimeout);frame.onload=null;frame.remove();printed?.();};
 return {ready,remove,print:()=>new Promise<void>((resolve,reject)=>{
  try{
   const win=frame.contentWindow;if(!win||removed)throw new Error('The report was closed. Refresh the preview.');
   printed=resolve;win.addEventListener('afterprint',()=>resolve(),{once:true});win.focus();win.print();
   printTimeout=setTimeout(resolve,60000);
  }catch(error){reject(error);}
 })};
}
export function createTitledReportTransport(title:string):MaintenanceExportTransport {
 return createMaintenanceExportBrowserTransport({assets:reportAssets,frame:html=>frameForReport(html,title)});
}
export const clubYearReportTransport=createTitledReportTransport('Club year report');
