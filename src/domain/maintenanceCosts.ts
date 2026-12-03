import {MaintenanceError,type MaintenanceBook,type MaintenanceEntry} from './bikeMaintenance';
export const MAINTENANCE_COST_MAX=99999999;
export const MAINTENANCE_COST_INPUT='Enter an AUD amount from 0 to 999999.99, with no more than two decimal places.';
export const MAINTENANCE_COST_LIMIT=10000;
export const maintenanceCostValid=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=MAINTENANCE_COST_MAX;
export function parseMaintenanceCost(value:string):number|null{
 if(value==='')return null;
 if(!/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(value))throw new MaintenanceError(MAINTENANCE_COST_INPUT,'invalid');
 const [dollars,cents='']=value.split('.');const result=Number(dollars)*100+Number(cents.padEnd(2,'0'));
 if(!maintenanceCostValid(result))throw new MaintenanceError(MAINTENANCE_COST_INPUT,'invalid');return result;
}
export const maintenanceCostInput=(cents:number|null)=>cents===null?'':`${Math.floor(cents/100)}.${String(cents%100).padStart(2,'0')}`;
export const formatMaintenanceCost=(cents:number|null)=>cents===null?'Not recorded':`$${Math.floor(cents/100).toLocaleString('en-AU')}.${String(cents%100).padStart(2,'0')} AUD`;
export type MaintenanceCostRow={entry:MaintenanceEntry;amountCents:number|null};
export type MaintenanceCostPage={items:MaintenanceCostRow[];nextCursor:string|null;bookRevision:number};
export type MaintenanceCostInput={bookId:string;entryId:string;revision:number;amountCents:number|null};
export type MaintenanceCostAttempt=MaintenanceCostInput&{requestId:string};
export type MaintenanceCostReceipt={requestId:string;outcome:'saved'|'removed';entryId:string|null;revision:number|null};
export interface MaintenanceCostsApi {page(bookId:string,cursor?:string,revision?:number):Promise<MaintenanceCostPage>;set(attempt:MaintenanceCostAttempt):Promise<MaintenanceCostReceipt>}
export function maintenanceCostsTotal(rows:readonly Pick<MaintenanceCostRow,'amountCents'>[]){
 let amountCents=0;let recorded=0;for(const row of rows){if(row.amountCents===null)continue;if(!maintenanceCostValid(row.amountCents))throw new MaintenanceError(MAINTENANCE_COST_INPUT,'uncertain');amountCents+=row.amountCents;recorded++;}
 if(!Number.isSafeInteger(amountCents))throw new MaintenanceError('The recorded total is too large to display safely.','uncertain');
 return{amountCents,recorded,unknown:rows.length-recorded};
}
export type MaintenanceCostReport={book:MaintenanceBook;rows:MaintenanceCostRow[];total:ReturnType<typeof maintenanceCostsTotal>};
