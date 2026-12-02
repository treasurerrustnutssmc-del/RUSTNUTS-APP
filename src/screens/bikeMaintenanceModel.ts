import {formatAuDate,parseAuDate} from '../domain/dates';
import {melbourneDate} from '../domain/rides';
import {maintenanceKm,type MaintenancePage,type MaintenanceTaskInput,type MaintenanceWorkInput} from '../domain/bikeMaintenance';
import type {MaintenanceAttempt} from '../data/bikeMaintenanceState';
export const maintenanceCompletedDate=(instant:string)=>formatAuDate(melbourneDate(instant));
export const maintenanceWorkAttempt=(attempts:MaintenanceAttempt[],bookId:string,entryId?:string,completeTaskId?:string)=>entryId?undefined:attempts.find((a):a is Extract<MaintenanceAttempt,{kind:'work'}>=>a.kind==='work'&&a.bookId===bookId&&a.complete?.taskId===completeTaskId);
export const maintenanceTaskAttempt=(attempts:MaintenanceAttempt[],bookId:string,taskId?:string)=>taskId?undefined:attempts.find((a):a is Extract<MaintenanceAttempt,{kind:'task'}>=>a.kind==='task'&&a.bookId===bookId);
export function maintenanceBookSource(params:{bookId?:string;bikeId?:string},writable:boolean):{bookId:string}|{bikeId:string}|null{
 if(params.bookId&&!params.bikeId)return{bookId:params.bookId};
 if(params.bikeId&&!params.bookId&&writable)return{bikeId:params.bikeId};return null;
}
export function maintenanceKmInput(value:string):number|null{
 const text=value.trim();if(!text)return null;if(!/^\d+$/.test(text))return NaN;const n=Number(text);return maintenanceKm(n)?n:NaN;
}
export async function findMaintenanceItem<T extends {id:string}>(read:(cursor?:string)=>Promise<MaintenancePage<T>>,id:string):Promise<T|null>{
 const seen=new Set<string>();let cursor:string|undefined;
 do{const page=await read(cursor);const item=page.items.find(x=>x.id===id);if(item)return item;if(!page.nextCursor)return null;if(seen.has(page.nextCursor))throw new Error('The service history could not be read. Refresh and try again.');seen.add(page.nextCursor);cursor=page.nextCursor;}while(cursor);
 return null;
}
export interface MaintenanceWorkForm {date:string;kind:MaintenanceWorkInput['kind'];summary:string;km:string;parts:string;notes:string}
export const workFromForm=(f:MaintenanceWorkForm):MaintenanceWorkInput=>({performedOn:parseAuDate(f.date)??'',kind:f.kind,summary:f.summary,odometerKm:maintenanceKmInput(f.km),parts:f.parts,notes:f.notes});
export const taskFromForm=(f:{title:string;date:string;km:string}):MaintenanceTaskInput=>({title:f.title,dueOn:f.date.trim()?parseAuDate(f.date)??'':null,dueKm:maintenanceKmInput(f.km)});
