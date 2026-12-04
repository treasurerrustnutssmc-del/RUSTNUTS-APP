import { createClient } from '@supabase/supabase-js';
import type { CleanupAuth, ErasedCleanup } from './guardedAuthStorage';
type Guard=()=>void;
export interface PreparedAccountDeletion {
  /** Neither outcome authorizes erasing saved files or receipts. */
  failed(outcome: 'refused' | 'uncertain'): Promise<void>;
  /** Invoked only after definitive server success; idempotent local cleanup, no network. */
  confirmed(): Promise<boolean>;
}
export interface AccountDeletionLocalState { prepare(guard: Guard): Promise<PreparedAccountDeletion> }
interface DeletionIO {
  actor:string;guard:Guard;url:string;key:string;fetcher?:typeof fetch;
  auth:CleanupAuth&{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};
  storage:{capture():Guard;captureActor(actor:string):Promise<Guard|null>;markErased(actor:string):void;trackAuthCleanup(actor:string,run:()=>Promise<ErasedCleanup>):Promise<ErasedCleanup>;trackCacheCleanup(actor:string,clear:()=>Promise<boolean>):Promise<boolean>;signOutErased(actor:string,guard:Guard,auth:CleanupAuth,onCleared:()=>void):Promise<ErasedCleanup>};
  erase(actor:string):void;clearCache(actor:string):Promise<boolean>;onCleared():void;
  localDeletion?: AccountDeletionLocalState;
}
/** Delete with the initiating identity, then complete supported SDK cleanup inside its guarded storage boundary. */
export async function deleteBoundAccount(io:DeletionIO):Promise<{confirmed:true;cleanup:ErasedCleanup}> {
  io.guard();const {data,error}=await io.auth.getSession();io.guard();
  if(error||data.session?.user.id!==io.actor||!data.session.access_token)throw new Error('Your account changed. Open account settings again.');
  const session=data.session;const stored=io.storage.capture();const current=()=>{io.guard();stored();};current();
  const local = io.localDeletion ? await io.localDeletion.prepare(current) : undefined;
  let failure: 'refused' | 'uncertain' = 'refused';
  let rawSuccess = false;
  const client=createClient(io.url,io.key,{accessToken:async()=>session.access_token,global:{fetch:async(input,init)=>{
    current();failure='uncertain';rawSuccess=false;
    const response=await(io.fetcher??fetch)(input,init);
    // PostgREST normalizes some empty/array error responses into error:null. Only an
    // actual successful HTTP response can authorize permanent local erasure.
    rawSuccess=response.status>=200&&response.status<300;return response;
  }}});
  try {
    current();
    const result=await client.rpc('delete_my_account').setHeader('Authorization',`Bearer ${session.access_token}`);
    if(result.error) {
      if (/^(?:P0001|42501|22|23|40|PGRST[123])/.test(result.error.code)) failure = 'refused';
      throw new Error(result.error.message);
    }
    if (!rawSuccess) throw new Error('Account deletion was not confirmed. Your saved files have been kept.');
  } catch (error) {
    // A failed local outcome save must retain the prepared intent, never disguise the server result.
    try { await local?.failed(failure); } catch { /* Retained unconfirmed state requires explicit recovery. */ }
    throw error;
  }
  // A can be confirmed deleted even if B signed in while the reply was in flight.
  io.storage.markErased(session.user.id);io.erase(session.user.id);
  const cache=io.storage.trackCacheCleanup(session.user.id,async()=>{
    const results = await Promise.allSettled([io.clearCache(session.user.id), local ? local.confirmed() : Promise.resolve(true)]);
    return results.every(result => result.status === 'fulfilled' && result.value);
  });
  // A new generation may still be the now-erased actor. Bind cleanup afresh; never revive the old UI callback.
  const cleanup=await io.storage.trackAuthCleanup(session.user.id,async()=>{
    const cleanupGuard=await io.storage.captureActor(session.user.id);
    return cleanupGuard?io.storage.signOutErased(session.user.id,cleanupGuard,io.auth,()=>{current();io.onCleared();}):'replaced';
  });
  const cacheComplete=await cache;
  return{confirmed:true,cleanup:cacheComplete?cleanup:'pending'};
}
