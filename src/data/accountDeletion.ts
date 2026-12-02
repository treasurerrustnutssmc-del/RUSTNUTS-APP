import { createClient } from '@supabase/supabase-js';
import type { CleanupAuth, ErasedCleanup } from './guardedAuthStorage';
type Guard=()=>void;
interface DeletionIO {
  actor:string;guard:Guard;url:string;key:string;fetcher?:typeof fetch;
  auth:CleanupAuth&{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};
  storage:{capture():Guard;captureActor(actor:string):Promise<Guard|null>;markErased(actor:string):void;trackAuthCleanup(actor:string,run:()=>Promise<ErasedCleanup>):Promise<ErasedCleanup>;trackCacheCleanup(actor:string,clear:()=>Promise<boolean>):Promise<boolean>;signOutErased(actor:string,guard:Guard,auth:CleanupAuth,onCleared:()=>void):Promise<ErasedCleanup>};
  erase(actor:string):void;clearCache(actor:string):Promise<boolean>;onCleared():void;
}
/** Delete with the initiating identity, then complete supported SDK cleanup inside its guarded storage boundary. */
export async function deleteBoundAccount(io:DeletionIO):Promise<{confirmed:true;cleanup:ErasedCleanup}> {
  io.guard();const {data,error}=await io.auth.getSession();io.guard();
  if(error||data.session?.user.id!==io.actor||!data.session.access_token)throw new Error('Your account changed. Open account settings again.');
  const session=data.session;const stored=io.storage.capture();const current=()=>{io.guard();stored();};current();
  const client=createClient(io.url,io.key,{accessToken:async()=>session.access_token,global:{fetch:(input,init)=>{current();return(io.fetcher??fetch)(input,init);}}});
  const result=await client.rpc('delete_my_account').setHeader('Authorization',`Bearer ${session.access_token}`);
  if(result.error)throw new Error(result.error.message);
  // A can be confirmed deleted even if B signed in while the reply was in flight.
  io.storage.markErased(session.user.id);io.erase(session.user.id);const cache=io.storage.trackCacheCleanup(session.user.id,()=>io.clearCache(session.user.id));
  // A new generation may still be the now-erased actor. Bind cleanup afresh; never revive the old UI callback.
  const cleanup=await io.storage.trackAuthCleanup(session.user.id,async()=>{
    const cleanupGuard=await io.storage.captureActor(session.user.id);
    return cleanupGuard?io.storage.signOutErased(session.user.id,cleanupGuard,io.auth,()=>{current();io.onCleared();}):'replaced';
  });
  const cacheComplete=await cache;
  return{confirmed:true,cleanup:cacheComplete?cleanup:'pending'};
}
