import { createClient } from '@supabase/supabase-js';
import { AVAILABILITY_ACCOUNT } from '../domain/availability';
import type { AvailabilityRpcResult } from './availabilityApi';
interface Query extends PromiseLike<AvailabilityRpcResult>{setHeader(name:string,value:string):Query}
export interface AvailabilityClient {
 auth:{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};
 transport(token:string,current:()=>boolean):{rpc(name:string,args:Record<string,unknown>):Query};
}
const changed=()=>new Error(AVAILABILITY_ACCOUNT);
export function createAvailabilityAuthority(){
 let owner:string|null=null;let auth:string|null|undefined;let access='';let mode='';let epoch=0;
 return {
  update(id:string|null,key:string,source:string){if(owner!==id||access!==key||mode!==source)epoch++;owner=id;access=key;mode=source;},
  session(id:string|null){if(auth!==id){auth=id;epoch++;return true;}return false;},invalidate(){epoch++;},
  capture(){const started=epoch;const id=owner;return()=>id!==null&&owner===id&&epoch===started&&(mode==='demo'||auth===undefined||auth===id);},
 };
}
export function availabilityTransport(url:string,key:string,token:string,current:()=>boolean,fetcher:typeof fetch=fetch){
 return createClient(url,key,{accessToken:async()=>token,global:{fetch:(input,init)=>{if(!current())throw changed();return fetcher(input,init);}}});
}
export async function availabilityRpc(db:AvailabilityClient,ownerId:string,current:()=>boolean,name:string,args:Record<string,unknown>):Promise<AvailabilityRpcResult>{
 if(!current())throw changed();const {data,error}=await db.auth.getSession();
 if(!current()||error||data.session?.user.id!==ownerId||!data.session.access_token)throw changed();
 const result=await db.transport(data.session.access_token,current).rpc(name,args).setHeader('Authorization',`Bearer ${data.session.access_token}`);
 if(!current())throw changed();return result;
}
