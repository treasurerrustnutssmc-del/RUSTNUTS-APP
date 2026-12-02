import { createClient } from '@supabase/supabase-js';
import { MAINTENANCE_ACCOUNT, MaintenanceError } from '../domain/bikeMaintenance';
export type MaintenanceRpcResult = {data:unknown;error:{message:string;code?:string}|null};
interface Query extends PromiseLike<MaintenanceRpcResult>{setHeader(name:string,value:string):Query}
export interface MaintenanceClient {
 auth:{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};
 transport(token:string,current:()=>boolean):{rpc(name:string,args:Record<string,unknown>):Query};
}
const changed=()=>new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');
export function createMaintenanceAuthority(){
 let owner:string|null=null;let auth:string|null|undefined;let writable=false;let mode='';let epoch=0;
 return {
  update(id:string|null,write:boolean,source:string){if(owner!==id||writable!==write||mode!==source)epoch++;owner=id;writable=write;mode=source;},
  session(id:string|null){if(auth!==id){auth=id;epoch++;return true;}return false;},invalidate(){epoch++;},
  capture(){const started=epoch;const id=owner;return()=>id!==null&&owner===id&&epoch===started&&(mode==='demo'||auth===undefined||auth===id);},
 };
}
export function maintenanceTransport(url:string,key:string,token:string,current:()=>boolean,fetcher:typeof fetch=fetch){
 return createClient(url,key,{accessToken:async()=>token,global:{fetch:(input,init)=>{if(!current())throw changed();return fetcher(input,init);}}});
}
/** Pin the checked token; guard after SDK auth await at actual fetch and after response. */
export async function maintenanceRpc(db:MaintenanceClient,ownerId:string,current:()=>boolean,name:string,args:Record<string,unknown>):Promise<MaintenanceRpcResult>{
 if(!current())throw changed();const {data,error}=await db.auth.getSession();
 if(!current()||error||data.session?.user.id!==ownerId||!data.session.access_token)throw changed();
 const result=await db.transport(data.session.access_token,current).rpc(name,args).setHeader('Authorization',`Bearer ${data.session.access_token}`);
 if(!current())throw changed();return result;
}
