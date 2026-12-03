import type {MaintenanceBook, MaintenanceEntry, MaintenanceTask} from './bikeMaintenance';
import {maintenanceBikeLabel, maintenanceDueState} from './bikeMaintenance';
import {formatAuDate} from './dates';
import {melbourneDate} from './rides';
import {formatMaintenanceCost,maintenanceCostsTotal} from './maintenanceCosts';

export interface MaintenanceExportSnapshot {book:MaintenanceBook;entries:MaintenanceEntry[];tasks:MaintenanceTask[];preparedOn:string;recordedCosts?:{entryId:string;amountCents:number|null}[]}
export const MAINTENANCE_EXPORT_COST_SCOPE='Unrecorded work is excluded from the subtotal. This is not the full cost of ownership, a tax statement or a valuation. Receipts are not included.';
export function maintenanceExportCosts(s:MaintenanceExportSnapshot){
 if(s.recordedCosts===undefined)return null;
 const ids=new Set(s.entries.map(entry=>entry.id));const amounts=new Map(s.recordedCosts.map(row=>[row.entryId,row.amountCents]));
 if(ids.size!==s.entries.length||amounts.size!==s.recordedCosts.length||amounts.size!==ids.size||[...amounts.keys()].some(id=>!ids.has(id)))throw new Error('The complete recorded costs could not be matched to this service history. Refresh the preview.');
 return {amounts,...maintenanceCostsTotal(s.recordedCosts)};
}
export const maintenanceExportUnknownCosts=(count:number)=>`${count} work ${count===1?'record':'records'} without a recorded cost`;
export interface MaintenanceExportAssets {logoSrc:string|null;fontSrc:string|null}
export const MAINTENANCE_EXPORT_CLEANUP='Temporary report cleanup failed. A copy may remain in the app cache.';
export const maintenanceExportKm=(value:number|null)=>value===null?'Not recorded':`${value.toLocaleString('en-AU')} km`;
export const maintenanceExportText=(value:string|null)=>value?.trim()||'Not recorded';
export const maintenanceExportDate=(value:string|null)=>value?formatAuDate(value):'Not recorded';
export const maintenanceExportCompleted=(value:string)=>formatAuDate(melbourneDate(value));
export function maintenanceExportTaskStatus(task:MaintenanceTask,book:MaintenanceBook,today:string):string {
 return {completed:'Completed',paused:'Paused — removed bike',due:'Due',reading_needed:'Reading needed',upcoming:'Upcoming'}[maintenanceDueState(task,book,today).state];
}
export function maintenanceExportKey(s:MaintenanceExportSnapshot):string {
 const byId=<T extends {id:string}>(values:T[])=>[...values].sort((a,b)=>a.id.localeCompare(b.id));
 return JSON.stringify({book:s.book,entries:byId(s.entries),tasks:byId(s.tasks),recordedCosts:s.recordedCosts?[...s.recordedCosts].sort((a,b)=>a.entryId.localeCompare(b.entryId)):undefined});
}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
// Only the bundled reportAssets helper supplies these; keep the renderer safe if it is misused.
const safeAsset=(value:string|null,mime:'image/png'|'font/ttf')=>value&&(new RegExp(`^data:${mime};base64,[A-Za-z0-9+/=]+$`).test(value)||/^https?:\/\/[A-Za-z0-9.:/_%?&=+#~-]+$/.test(value))?value:null;
export function maintenanceExportHtml(s:MaintenanceExportSnapshot,assets:MaintenanceExportAssets):string {
 const costs=maintenanceExportCosts(s);
 const logo=safeAsset(assets.logoSrc,'image/png');const font=safeAsset(assets.fontSrc,'font/ttf');
 const field=(label:string,value:string)=>`<p><strong>${label}:</strong> ${escape(value)}</p>`;
 const work=[...s.entries].sort((a,b)=>b.performedOn.localeCompare(a.performedOn)||b.id.localeCompare(a.id));
 const entries=work.map(e=>`<article><h3>${escape(e.summary)}</h3>${field('Work date',maintenanceExportDate(e.performedOn))}${field('Kind of work',e.kind)}${field('Odometer at the time',maintenanceExportKm(e.odometerKm))}${field('Parts',maintenanceExportText(e.parts))}${field('Notes',maintenanceExportText(e.notes))}${costs?field('Recorded cost',formatMaintenanceCost(costs.amounts.get(e.id)!)):''}</article>`).join('');
 const tasks=s.tasks.map(t=>`<article><h3>${escape(t.title)}</h3>${field('Status',maintenanceExportTaskStatus(t,s.book,s.preparedOn))}${field('Due date',maintenanceExportDate(t.dueOn))}${field('Due odometer',maintenanceExportKm(t.dueKm))}${t.completedAt?field('Task marked completed',maintenanceExportCompleted(t.completedAt)):''}</article>`).join('');
 return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(`Service history — ${maintenanceBikeLabel(s.book)}`)}</title><style>
 ${font?`@font-face{font-family:RustnutsStencil;src:url('${font}') format('truetype');}`:''}
 @page{size:A4;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111010;font-size:11pt;line-height:1.5;margin:0}h1,h2,h3,strong{${font?'font-family:RustnutsStencil,Arial,sans-serif;':''}font-weight:normal}h1{font-size:24pt;margin:0 0 8pt}h2{font-size:18pt;margin:24pt 0 8pt;border-bottom:1px solid #96928a;padding-bottom:4pt;break-after:avoid}h3{font-size:14pt;margin:0 0 8pt;break-after:avoid}p{margin:4pt 0;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;orphans:3;widows:3}article{border-bottom:1px solid #d8d3c7;padding:12pt 0;break-inside:avoid-page;page-break-inside:avoid}img{width:110pt;height:auto;margin-bottom:14pt}.scope{font-size:10pt;color:#353437;margin-top:10pt}footer{font-size:9pt;margin-top:24pt;border-top:1px solid #96928a;padding-top:8pt}
 </style></head><body>${logo?`<img src="${escape(logo)}" alt="Rustnuts SMC logo">`:''}<h1>Service history</h1><h2>${escape(maintenanceBikeLabel(s.book))}</h2>${field('Bike',[s.book.year,s.book.make,s.book.model].filter(Boolean).join(' '))}${s.book.archivedAt?'<p>Removed bike — retained service history. Open tasks are paused.</p>':''}<p class="scope">One bike · Owner-entered records · Prepared ${escape(formatAuDate(s.preparedOn))}</p><p class="scope">This report contains the recorded work, parts, notes and tasks below. Missing details are marked Not recorded. ${costs?'Recorded costs are included by the owner’s choice. Receipts are not included.':'Costs and receipts are not included.'} This is a record of what was entered, not a mechanical inspection or a guarantee of condition.</p><h2>Current odometer</h2>${field('Reading',maintenanceExportKm(s.book.odometerKm))}${field('Reading date',maintenanceExportDate(s.book.odometerOn))}<p class="scope">Entered by the owner. Historical work readings do not change the current reading.</p>${costs?`<h2>Recorded costs (AUD)</h2>${field('Recorded-cost subtotal',costs.recorded?formatMaintenanceCost(costs.amountCents):'No costs recorded')}<p>${costs.recorded} work ${costs.recorded===1?'record':'records'} with a recorded cost · ${maintenanceExportUnknownCosts(costs.unknown)}</p><p class="scope">${MAINTENANCE_EXPORT_COST_SCOPE}</p>`:''}<h2>Work history (${s.entries.length})</h2>${entries||'<p>No work recorded.</p>'}<h2>Tasks (${s.tasks.length})</h2>${tasks||'<p>No tasks recorded.</p>'}<footer>Snapshot assembled from the owner’s accessible records on ${escape(formatAuDate(s.preparedOn))}. Task completion dates show when a task was marked completed; the work date is recorded separately. Share only with the people you choose.</footer></body></html>`;
}
