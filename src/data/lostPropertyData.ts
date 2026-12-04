import type {LostPropertyContext} from '../domain/lostProperty';
import {createLostPropertyApi} from './lostPropertyApi';
import {createMyRideJobsSelectedSource} from './myRideJobsSelectedData';
import {myRideJobsRpc,myRideJobsTransport} from './myRideJobsLive';
import {SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL} from './config';
import {supabase} from './supabase';
export async function lostPropertySelectedContext(isDemo:boolean,ownerId:string,rideId:string,ctx:LostPropertyContext,current:()=>boolean):Promise<LostPropertyContext>{
 const selected=await createMyRideJobsSelectedSource(isDemo,ownerId,rideId,()=>current).context(ctx);return{...ctx,...selected};
}
export function lostPropertyLiveApi(ownerId:string,current:()=>boolean){return createLostPropertyApi((name,args)=>myRideJobsRpc({auth:supabase().auth,transport:(token,valid)=>myRideJobsTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},ownerId,current,name,args),ownerId);}
