import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteBoundAccount } from './accountDeletion';
import { createClient } from '@supabase/supabase-js';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { createClubCache } from './offlineCache';
import { EMPTY_DATA } from './clubContext';
const tick=()=>new Promise<void>(r=>setImmediate(r));
function fixture(){let epoch=0;const start=epoch;const erased:string[]=[];const cleared:string[]=[];const cache:string[]=[];let local=0;const guards=()=>{if(epoch!==start)throw new Error('Account changed');};
  const io={actor:'a',guard:guards,auth:{getSession:async()=>({data:{session:{user:{id:'a'},access_token:'token-a'}},error:null})},url:'https://synthetic.invalid',key:'sb_publishable_synthetic',
    storage:{capture:()=>guards,captureActor:async()=>{try{guards();return guards;}catch{return null;}},trackAuthCleanup:(_id:string,run:()=>Promise<any>)=>run(),trackCacheCleanup:(_id:string,clear:()=>Promise<boolean>)=>clear(),markErased:(id:string)=>erased.push(id),signOutErased:async(id:string,g:()=>void,_auth:unknown,finish:()=>void)=>{g();cleared.push(id);finish();return'cleared' as const;}},erase:(id:string)=>erased.push(`hub:${id}`),clearCache:async(id:string)=>{cache.push(id);return true;},onCleared:()=>{local++;}};
  return{io,erased,cleared,cache,local:()=>local,switch:()=>{epoch++;}};}
test('deletion pins subject and bearer without requiring a member row, then cleans only its confirmed subject',async()=>{
  const f=fixture();let bearer='';await deleteBoundAccount({...f.io,fetcher:async(_url,init)=>{bearer=new Headers(init?.headers).get('Authorization')!;return new Response('null',{headers:{'content-type':'application/json'}});}});
  assert.equal(bearer,'Bearer token-a');assert.deepEqual(f.erased,['a','hub:a']);assert.deepEqual(f.cleared,['a']);assert.deepEqual(f.cache,['a']);assert.equal(f.local(),1);
});
test('replacement before the SDK final fetch prevents irreversible deletion',async()=>{
  const f=fixture();let calls=0;const pending=deleteBoundAccount({...f.io,fetcher:async()=>{calls++;return new Response('null');}});queueMicrotask(f.switch);
  await assert.rejects(pending,/changed/);assert.equal(calls,0);assert.deepEqual(f.erased,[]);
});
test('replacement after dispatch still erases confirmed A but cannot sign out or clear B',async()=>{
  const f=fixture();let resolve!:(v:Response)=>void;let entered=false;const pending=deleteBoundAccount({...f.io,fetcher:async()=>{entered=true;return new Promise<Response>(r=>{resolve=r;});}});
  while(!entered)await tick();f.switch();resolve(new Response('null',{headers:{'content-type':'application/json'}}));await pending;
  assert.deepEqual(f.erased,['a','hub:a']);assert.deepEqual(f.cache,['a']);assert.deepEqual(f.cleared,[]);assert.equal(f.local(),0);
});
test('refused or uncertain deletion preserves local session and pending receipt state',async()=>{
  const f=fixture();await assert.rejects(deleteBoundAccount({...f.io,fetcher:async()=>new Response(JSON.stringify({message:'Step down first'}),{status:400,headers:{'content-type':'application/json'}})}),/Step down/);
  assert.deepEqual(f.erased,[]);assert.equal(f.local(),0);assert.deepEqual(f.cache,[]);
  await assert.rejects(deleteBoundAccount({...f.io,fetcher:async()=>{throw new Error('Connection lost after dispatch');}}),/Connection lost/);
  assert.deepEqual(f.erased,[]);assert.equal(f.local(),0);assert.deepEqual(f.cache,[]);
});
async function actualCleanupFixture(failing=false){
 const storageKey='sb-deletion-auth-token';const a={access_token:'synthetic-a',refresh_token:'synthetic-refresh',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'a'}};
 let raw:string|null=JSON.stringify(a);let fail=failing;let cleared=0;const events:string[]=[];
 const storage=createGuardedAuthStorage({getItem:async(k)=>k===storageKey?raw:null,setItem:async(k,v)=>{if(fail)throw new Error('Storage unavailable');if(k===storageKey)raw=v;},removeItem:async(k)=>{if(fail)throw new Error('Storage unavailable');if(k===storageKey)raw=null;}},storageKey);
 const sdk=createClient('https://deletion.invalid','sb_publishable_synthetic',{auth:{storage:storage.storage,storageKey,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async()=>new Response('null',{headers:{'content-type':'application/json'}})}});
 await sdk.auth.getSession();await tick();sdk.auth.onAuthStateChange(event=>{events.push(event);});
 return{sdk,storage,events,raw:()=>raw,recover:()=>{fail=false;},cleared:()=>cleared,io:{actor:'a',guard:()=>{},auth:sdk.auth,url:'https://deletion.invalid',key:'sb_publishable_synthetic',storage,erase:()=>{},clearCache:async()=>true,onCleared:()=>{cleared++;},fetcher:async()=>new Response('null',{headers:{'content-type':'application/json'}})}};
}
test('confirmed deletion notifies actual SDK subscribers and removes A from Realtime',async()=>{
 const f=await actualCleanupFixture();try{await deleteBoundAccount(f.io);await tick();assert.equal(f.cleared(),1);assert.ok(f.events.includes('SIGNED_OUT'));assert.notEqual(f.sdk.realtime.accessTokenValue,'synthetic-a');assert.equal((await f.sdk.auth.getSession()).data.session,null);}finally{await f.sdk.auth.dispose();}
});
test('confirmed deletion clears matching UI even if device storage fails, with cleanup distinct from deletion',async()=>{
 const f=await actualCleanupFixture(true);try{const result=await deleteBoundAccount(f.io);await tick();assert.equal(f.cleared(),1);assert.ok(f.events.includes('SIGNED_OUT'));assert.notEqual(f.sdk.realtime.accessTokenValue,'synthetic-a');assert.deepEqual(result,{confirmed:true,cleanup:'pending'});
   assert.equal(f.storage.cleanupPending(),true);await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),true);assert.equal((await f.sdk.auth.getSession()).data.session,null);
   f.recover();await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),false);assert.equal(f.raw(),null);
 }finally{await f.sdk.auth.dispose();}
});
test('a slow offline-cache cleanup cannot delay the confirmed actor signed-out notification',async()=>{
  const f=await actualCleanupFixture();let finish!:(done:boolean)=>void;const cache=new Promise<boolean>(r=>{finish=r;});const pending=deleteBoundAccount({...f.io,clearCache:()=>cache});
  try{await tick();await tick();assert.ok(f.events.includes('SIGNED_OUT'));}finally{finish(true);await pending;await f.sdk.auth.dispose();}
});
for (const loss of ['before sign-out', 'during sign-out'] as const) {
  test(`a binding lost ${loss} keeps confirmed deletion pending until local SDK cleanup succeeds`, async () => {
    const f = await actualCleanupFixture(true);
    let injectFailure = true;
    let deletions = 0;
    const proposeReplacement = () => assert.rejects(
      f.storage.storage.setItem('sb-deletion-auth-token', JSON.stringify({user: {id: 'b'}})),
      /Storage unavailable/,
    );
    const storage = {
      ...f.storage,
      async captureActor(actor: string) {
        const binding = await f.storage.captureActor(actor);
        if (binding && injectFailure && loss === 'before sign-out') await proposeReplacement();
        return binding;
      },
    };
    const auth = {
      getSession: () => f.sdk.auth.getSession(),
      onAuthStateChange: f.sdk.auth.onAuthStateChange.bind(f.sdk.auth),
      async signOut(options: {scope: 'local'}) {
        if (injectFailure && loss === 'during sign-out') await proposeReplacement();
        return f.sdk.auth.signOut(options);
      },
    };
    try {
      const outcome = await deleteBoundAccount({...f.io, storage, auth, fetcher: () => {
        deletions++;
        return f.io.fetcher();
      }});
      assert.deepEqual(outcome, {confirmed: true, cleanup: 'pending'});
      await f.storage.retryCleanup();
      assert.equal(f.storage.cleanupPending(), true);
      assert.equal(JSON.parse(f.raw()!).user.id, 'a');
      assert.equal(f.events.includes('SIGNED_OUT'), false);
      injectFailure = false;
      f.recover();
      await f.storage.retryCleanup();
      await tick();
      assert.equal(f.raw(), null);
      assert.equal((await f.sdk.auth.getSession()).data.session, null);
      assert.equal(f.events.filter(event => event === 'SIGNED_OUT').length, 1);
      assert.notEqual(f.sdk.realtime.accessTokenValue, 'synthetic-a');
      assert.equal(f.storage.cleanupPending(), false);
      assert.equal(deletions, 1);
    } finally {
      await f.sdk.auth.dispose();
    }
  });
}
test('retiring the initiating screen after dispatch still clears the same SDK actor without using its stale UI callback',async()=>{
  const f=await actualCleanupFixture();let alive=true;let resolve!:(response:Response)=>void;let dispatched=false;
  const pending=deleteBoundAccount({...f.io,guard:()=>{if(!alive)throw new Error('Screen retired');},fetcher:async()=>{dispatched=true;return new Promise<Response>(r=>{resolve=r;});}});
  try{while(!dispatched)await tick();alive=false;resolve(new Response('null',{headers:{'content-type':'application/json'}}));await pending;await tick();assert.ok(f.events.includes('SIGNED_OUT'));assert.equal(f.cleared(),0);assert.equal((await f.sdk.auth.getSession()).data.session,null);}finally{await f.sdk.auth.dispose();}
});
async function switchedDeletionFixture(){
  const key='sb-switched-auth-token';let n=0;const session=(id:string)=>({access_token:`synthetic-${id}-${++n}`,refresh_token:`refresh-${id}`,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id,aud:'authenticated',role:'authenticated'}});
  const disk=new Map<string,string>([[key,JSON.stringify(session('a'))]]);const base={getItem:async(k:string)=>disk.get(k)??null,setItem:async(k:string,v:string)=>{disk.set(k,v);},removeItem:async(k:string)=>{disk.delete(k);}};
  const storage=createGuardedAuthStorage(base,key);let generation=0;let oldUi=0;let deletes=0;const events:string[]=[];
  const sdk=createClient('https://switched.invalid','sb_publishable_synthetic',{auth:{storage:storage.storage,storageKey:key,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(_url,init)=>{
    storage.assertBearer(new Headers(init?.headers));const id=JSON.parse(String(init?.body)).email.startsWith('a@')?'a':'b';return new Response(JSON.stringify(session(id)),{headers:{'content-type':'application/json'}});
  }}});
  await sdk.auth.getSession();await tick();sdk.auth.onAuthStateChange((event,s)=>{events.push(`${event}:${s?.user.id??''}`);if(event!=='INITIAL_SESSION')generation++;});await tick();
  const started=generation;const guard=()=>{if(generation!==started)throw new Error('Old caller');};let reply!:(r:Response)=>void;let dispatched=false;
  const io={actor:'a',guard,auth:sdk.auth,url:'https://switched.invalid',key:'sb_publishable_synthetic',storage,erase:()=>{},clearCache:async()=>true,onCleared:()=>{oldUi++;},fetcher:async()=>{deletes++;dispatched=true;return new Promise<Response>(r=>{reply=r;});}};
  return{sdk,storage,base,disk,key,io,events,guard,oldUi:()=>oldUi,deletes:()=>deletes,dispatched:()=>dispatched,release:()=>reply(new Response('null',{headers:{'content-type':'application/json'}})),signIn:(id:string)=>sdk.auth.signInWithPassword({email:`${id}@synthetic.invalid`,password:'synthetic'})};
}
for(const finalActor of ['a','b'])test(`pinned deletion rebinds current erased A after A→B→${finalActor} while preserving a true B`,async()=>{
  const f=await switchedDeletionFixture();const pending=deleteBoundAccount(f.io);
  try{while(!f.dispatched())await tick();assert.equal((await f.signIn('b')).error,null);if(finalActor==='a')assert.equal((await f.signIn('a')).error,null);assert.throws(f.guard,/Old caller/);f.release();const result=await pending;await tick();
    assert.equal(result.cleanup,finalActor==='a'?'cleared':'replaced');assert.equal(f.oldUi(),0);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,finalActor==='a'?undefined:'b');
    if(finalActor==='a'){assert.equal(f.events.at(-1),'SIGNED_OUT:');assert.equal(f.disk.get(f.key),undefined);assert.equal(f.sdk.realtime.accessTokenValue,'sb_publishable_synthetic');}
    else{assert.equal(f.events.at(-1),'SIGNED_IN:b');assert.match(f.sdk.realtime.accessTokenValue!,/^synthetic-b-/);}assert.equal(f.deletes(),1);
  }finally{await f.sdk.auth.dispose();}
});
for(const replacementCache of [false,true])test(`device retry completes both auth and failed club-cache cleanup with B cache ${replacementCache?'present':'absent'}`,async()=>{
  const f=await switchedDeletionFixture();let failed=true;let cacheRaw:string|null=null;
  const cacheDisk={getItem:async()=>cacheRaw,setItem:async(_k:string,v:string)=>{cacheRaw=v;},removeItem:async()=>{if(failed)throw new Error('Cache storage unavailable');cacheRaw=null;}};
  const cache=createClubCache(cacheDisk);await cache.save('a',EMPTY_DATA,'now');const pending=deleteBoundAccount({...f.io,clearCache:(actor:string)=>cache.clearFor(actor)});
  try{while(!f.dispatched())await tick();f.release();const result=await pending;assert.equal(result.cleanup,'pending');assert.equal(f.storage.cleanupPending(),true);
    await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),true);failed=false;
    if(replacementCache){await f.signIn('b');await cache.save('b',EMPTY_DATA,'later');}
    await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),false);const fresh=createClubCache(cacheDisk);assert.equal(await fresh.load('a'),null);assert.equal(await fresh.lastUser(),replacementCache?'b':null);assert.equal(f.deletes(),1);
    if(replacementCache){assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.match(f.sdk.realtime.accessTokenValue!,/^synthetic-b-/);assert.equal((await fresh.load('b'))?.savedAt,'later');}
  }finally{await f.sdk.auth.dispose();}
});
test('B replacing freshly rebound erased A during cleanup survives with final SDK and Realtime identity',async()=>{
  const f=await switchedDeletionFixture();const remove=f.base.removeItem;let reached!:()=>void,release!:()=>void;const entered=new Promise<void>(r=>{reached=r;});const waiting=new Promise<void>(r=>{release=r;});
  f.base.removeItem=async key=>{if(key===f.key){reached();await waiting;}await remove(key);};const pending=deleteBoundAccount(f.io);
  try{while(!f.dispatched())await tick();await f.signIn('b');await f.signIn('a');f.release();await entered;const replacement=f.signIn('b');await tick();release();const [result,signin]=await Promise.all([pending,replacement]);await tick();
    assert.equal(result.cleanup,'cleared');assert.equal(signin.error,null);assert.equal(f.oldUi(),0);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.events.at(-1),'SIGNED_IN:b');assert.match(f.sdk.realtime.accessTokenValue!,/^synthetic-b-/);assert.equal(f.deletes(),1);
  }finally{release();await f.sdk.auth.dispose();}
});
test('device warning survives auth recovery until the separately failed club cache also clears',async()=>{
  const f=await switchedDeletionFixture();const remove=f.base.removeItem,set=f.base.setItem;f.base.removeItem=async()=>{throw new Error('Auth disk unavailable');};f.base.setItem=async()=>{throw new Error('Auth disk unavailable');};
  let cacheFailed=true;let raw:string|null=null;const disk={getItem:async()=>raw,setItem:async(_k:string,v:string)=>{raw=v;},removeItem:async()=>{if(cacheFailed)throw new Error('Cache disk unavailable');raw=null;}};const cache=createClubCache(disk);await cache.save('a',EMPTY_DATA,'now');
  const pending=deleteBoundAccount({...f.io,clearCache:(actor:string)=>cache.clearFor(actor)});
  try{while(!f.dispatched())await tick();f.release();assert.equal((await pending).cleanup,'pending');assert.equal(f.storage.cleanupPending(),true);
    f.base.removeItem=remove;f.base.setItem=set;await f.storage.retryCleanup();assert.equal(f.disk.get(f.key),undefined);assert.equal(f.storage.cleanupPending(),true);assert.notEqual(raw,null);
    cacheFailed=false;await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),false);assert.equal(await createClubCache(disk).load('a'),null);assert.equal(f.deletes(),1);
  }finally{await f.sdk.auth.dispose();}
});
test('failed public A sign-in cannot make the confirmed A deletion erase B credentials that actually remain stored',async()=>{
  const f=await switchedDeletionFixture();const set=f.base.setItem;const pending=deleteBoundAccount(f.io);
  try{while(!f.dispatched())await tick();await f.signIn('b');f.base.setItem=async(k,v)=>{if(k===f.key&&JSON.parse(v)?.user?.id==='a')throw new Error('A write failed');await set(k,v);};
    await assert.rejects(()=>f.signIn('a'),/A write failed/);assert.equal(JSON.parse(f.disk.get(f.key)!).user.id,'b');f.release();const result=await pending;await tick();
    assert.equal(result.cleanup,'replaced');assert.equal(JSON.parse(f.disk.get(f.key)!).user.id,'b');assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.events.at(-1),'SIGNED_IN:b');assert.match(f.sdk.realtime.accessTokenValue!,/^synthetic-b-/);assert.equal(f.oldUi(),0);
  }finally{await f.sdk.auth.dispose();}
});
test('replacement during the settled ownership read preserves B and retries only local verification',async()=>{
  const f=await switchedDeletionFixture();const get=f.base.getItem;const pending=deleteBoundAccount(f.io);let entered!:()=>void,finish!:(raw:string|null)=>void;const reading=new Promise<void>(r=>{entered=r;});let held=false;
  try{while(!f.dispatched())await tick();f.base.getItem=async key=>{if(key===f.key&&!held){held=true;entered();return new Promise<string|null>(r=>{finish=r;});}return get(key);};f.release();await reading;const old=f.disk.get(f.key)!;
    const replacement=f.signIn('b');await tick();finish(old);await replacement;assert.equal((await pending).cleanup,'pending');await tick();assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.events.at(-1),'SIGNED_IN:b');assert.match(f.sdk.realtime.accessTokenValue!,/^synthetic-b-/);
    await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),false);assert.equal(f.deletes(),1);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');
  }finally{await f.sdk.auth.dispose();}
});
test('read failure after a failed A proposal stays pending instead of treating that proposal as committed ownership',async()=>{
  const f=await switchedDeletionFixture();const get=f.base.getItem,set=f.base.setItem;const pending=deleteBoundAccount(f.io);
  try{while(!f.dispatched())await tick();await f.signIn('b');f.base.setItem=async(k,v)=>{if(k===f.key&&JSON.parse(v)?.user?.id==='a')throw new Error('A write failed');await set(k,v);};await assert.rejects(()=>f.signIn('a'),/A write failed/);
    f.base.getItem=async()=>{throw new Error('Cannot verify storage');};f.release();assert.equal((await pending).cleanup,'pending');assert.equal(JSON.parse(f.disk.get(f.key)!).user.id,'b');assert.equal(f.events.at(-1),'SIGNED_IN:b');
    f.base.getItem=get;await f.storage.retryCleanup();assert.equal(f.storage.cleanupPending(),false);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.deletes(),1);
  }finally{await f.sdk.auth.dispose();}
});
test('a failed ownership read may use only the last proven committed actor, never an uncommitted proposal',async()=>{
  const f=await switchedDeletionFixture();const get=f.base.getItem;const pending=deleteBoundAccount(f.io);
  try{while(!f.dispatched())await tick();f.base.getItem=async()=>{throw new Error('Read unavailable');};f.release();assert.equal((await pending).cleanup,'cleared');await tick();assert.equal(f.events.at(-1),'SIGNED_OUT:');assert.equal(f.disk.get(f.key),undefined);assert.doesNotMatch(f.sdk.realtime.accessTokenValue??'',/^synthetic-a-/);
    f.base.getItem=get;assert.equal((await f.sdk.auth.getSession()).data.session,null);
  }finally{await f.sdk.auth.dispose();}
});
