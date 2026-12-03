import {MAINTENANCE_ACCOUNT,MAINTENANCE_CHANGED,MAINTENANCE_GONE,MaintenanceError,type MaintenanceApi} from '../domain/bikeMaintenance';
import {MAINTENANCE_COST_LIMIT,maintenanceCostsTotal,type MaintenanceCostRow,type MaintenanceCostsApi,type MaintenanceCostReport} from '../domain/maintenanceCosts';
export async function loadMaintenanceCosts(journal:MaintenanceApi,costs:MaintenanceCostsApi,ownerId:string,bookId:string,current:()=>boolean):Promise<MaintenanceCostReport>{
 const guard=()=>{if(!current())throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');};guard();
 const book=await journal.book(bookId);guard();if(!book||book.id!==bookId||book.ownerId!==ownerId)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');
 const rows:MaintenanceCostRow[]=[];const seen=new Set<string>();const cursors=new Set<string>();let cursor:string|undefined;
 do{const page=await costs.page(bookId,cursor,book.revision);guard();if(page.bookRevision!==book.revision)throw new MaintenanceError(MAINTENANCE_CHANGED,'changed');
  for(const row of page.items){if(row.entry.bookId!==bookId||seen.has(row.entry.id))throw new MaintenanceError('Refresh to load the complete recorded costs.','uncertain');seen.add(row.entry.id);rows.push(row);}
  if(rows.length>MAINTENANCE_COST_LIMIT)throw new MaintenanceError('This history is too large to total here. No partial total is shown.','uncertain');
  if(page.nextCursor!==null){if(!page.items.length||cursors.has(page.nextCursor))throw new MaintenanceError('Refresh to load the complete recorded costs.','uncertain');cursors.add(page.nextCursor);}cursor=page.nextCursor??undefined;
 }while(cursor);
 const after=await journal.book(bookId);guard();if(!after||after.ownerId!==ownerId||after.id!==bookId)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');if(after.revision!==book.revision)throw new MaintenanceError(MAINTENANCE_CHANGED,'changed');
 return{book:after,rows,total:maintenanceCostsTotal(rows)};
}
