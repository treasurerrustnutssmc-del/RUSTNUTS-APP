import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { createGuardedAuthStorage } from './guardedAuthStorage';
const key='sb-synthetic-auth-token';
const session=(id:string,token=`token-${id}`)=>({access_token:token,refresh_token:`refresh-${id}`,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id,aud:'authenticated',role:'authenticated',email:`${id}@synthetic.invalid`}});
const tick=()=>new Promise<void>(r=>setImmediate(r));
function fixture(){const data=new Map<string,string>([[key,JSON.stringify(session('a'))]]);const raw={getItem:async(k:string)=>data.get(k)??null,setItem:async(k:string,v:string)=>{data.set(k,v);},removeItem:async(k:string)=>{data.delete(k);}};return{data,raw,owned:createGuardedAuthStorage(raw,key)};}
test('confirmed erasure clears only A, blocks retained A bearers and future A writes, while SDK reads become signed out',async()=>{
  const f=fixture();const sdk=createClient('https://synthetic.invalid','sb_publishable_synthetic',{auth:{storage:f.owned.storage,storageKey:key,autoRefreshToken:false,detectSessionInUrl:false}});
  assert.equal((await sdk.auth.getSession()).data.session?.user.id,'a');const guard=f.owned.capture();f.owned.markErased('a');assert.equal(await f.owned.signOutErased('a',guard,sdk.auth,()=>{}),'cleared');
  assert.equal((await sdk.auth.getSession()).data.session,null);assert.throws(()=>f.owned.assertBearer(new Headers({Authorization:'Bearer token-a'})),/erased/);
  await assert.rejects(()=>f.owned.storage.setItem(key,JSON.stringify(session('a','late-a'))),/erased/);
});
test('B queued while conditional A removal awaits survives without a stale SIGNED_OUT',async()=>{
  const f=fixture();const sdk=createClient('https://synthetic.invalid','sb_publishable_synthetic',{auth:{storage:f.owned.storage,storageKey:key,autoRefreshToken:false,detectSessionInUrl:false}});await sdk.auth.getSession();const guard=f.owned.capture();let release!:()=>void;let entered!:()=>void;const started=new Promise<void>(r=>{entered=r;});
  f.raw.removeItem=async(k:string)=>{if(k===key){entered();await new Promise<void>(r=>{release=r;});}f.data.delete(k);};f.owned.markErased('a');const clearing=f.owned.signOutErased('a',guard,sdk.auth,()=>{});await started;
  const b=f.owned.storage.setItem(key,JSON.stringify(session('b')));release();assert.equal(await clearing,'cleared');await b;assert.equal(JSON.parse((await f.owned.storage.getItem(key))!).user.id,'b');await sdk.auth.dispose();
});
test('A to B to A invalidates the original cleanup even before queued storage writes finish',async()=>{
  const f=fixture();await f.owned.storage.getItem(key);const guard=f.owned.capture();await f.owned.storage.setItem(key,JSON.stringify(session('b')));await f.owned.storage.setItem(key,JSON.stringify(session('a')));assert.throws(guard,/changed/);
});
test('actual SDK late A token refresh cannot resurrect an erased session or overwrite replacement B',async()=>{
  const f=fixture();let release!:()=>void;let saving!:()=>void;const started=new Promise<void>(r=>{saving=r;});const original=f.raw.setItem;
  f.raw.setItem=async(k,v)=>{if(v.includes('rotated-a')){saving();await new Promise<void>(r=>{release=r;});}await original(k,v);};
  const events:string[]=[];const sdk=createClient('https://synthetic.invalid','sb_publishable_synthetic',{auth:{storage:f.owned.storage,storageKey:key,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async()=>new Response(JSON.stringify(session('a','rotated-a')),{headers:{'content-type':'application/json'}})}});
  await sdk.auth.getSession();sdk.auth.onAuthStateChange(event=>{events.push(event);});const refreshed=sdk.auth.refreshSession();await started;
  f.owned.markErased('a');const b=f.owned.storage.setItem(key,JSON.stringify(session('b')));release();await assert.rejects(refreshed,/erased/);await b;await tick();
  assert.equal((await sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(events.includes('SIGNED_OUT'),false);assert.equal(events.includes('TOKEN_REFRESHED'),false);
});
test('actual shared Supabase factory rejects erased bearer dispatch and never reuses A for later RPCs',async()=>{
  const f=fixture();const sent:string[]=[];let reviewing=false;
  const source=ts.transpileModule(readFileSync(new URL('./supabase.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports:any={};const real=createRequire(new URL('./supabase.ts',import.meta.url));
  new Function('require','exports','fetch',source)((name:string)=>name==='@react-native-async-storage/async-storage'?f.raw:name==='react-native'?{Platform:{OS:'ios'},AppState:{addEventListener:()=>({remove(){}})}}:
    name==='./config'?{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',USE_LIVE_DATA:true}:name==='./reviewMode'?{appMode:{reviewing:()=>reviewing}}:real(name),exports,
    async(_input:unknown,init:RequestInit)=>{sent.push(new Headers(init?.headers).get('Authorization')!);return new Response('null',{headers:{'content-type':'application/json'}});});
  const sdk=exports.supabase();try {
    assert.equal((await sdk.auth.getSession()).data.session?.user.id,'a');const storage=exports.accountAuthStorage();const guard=storage.capture();storage.markErased('a');await storage.signOutErased('a',guard,sdk.auth,()=>{});
    const retained=await sdk.rpc('synthetic').setHeader('Authorization','Bearer token-a');assert.match(retained.error?.message??'',/erased/);assert.deepEqual(sent,[]);
    await sdk.rpc('synthetic');assert.deepEqual(sent,['Bearer sb_publishable_synthetic']);
    await storage.storage.setItem(key,JSON.stringify(session('b')));await sdk.rpc('synthetic');assert.equal(sent.at(-1),'Bearer token-b');
    reviewing=true;assert.throws(()=>exports.supabase(),/off in the review demo/);
  }finally{await sdk.auth.stopAutoRefresh();}
});
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};};
const jwt=(id:string, sessionId?:string, iat=1)=>`${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600,session_id:sessionId,iat})).toString('base64url')}.eA`;
const firstSession = '00000000-0000-4000-8000-000000000001';
const nextSession = '00000000-0000-4000-8000-000000000002';

test('observing a non-string SDK access token retires the previous session capture', async () => {
  const f = fixture();
  f.data.set(key, JSON.stringify({ ...session('a'), access_token: { unexpected: true } }));
  const sdk = createClient('https://synthetic.invalid', 'sb_publishable_synthetic', {
    auth: { storage: f.owned.storage, storageKey: key, autoRefreshToken: false, detectSessionInUrl: false },
  });
  try {
    const { data, error } = await sdk.auth.getSession();
    assert.equal(error, null);
    assert.ok(data.session);
    assert.deepEqual(data.session.access_token, { unexpected: true });
    f.owned.observeAuthSession(session('a', jwt('a', firstSession)));
    const guard = f.owned.sessionIdentity.capture('a');
    assert.ok(guard());
    f.owned.observeAuthSession(data.session);
    assert.equal(guard(), false);
    assert.equal(f.owned.sessionIdentity.capture('a')(), false);
  } finally { await sdk.auth.dispose(); }
});

test('real SDK refresh retains identity, and same-actor sign-in invalidates before the storage write resolves', async () => {
  const f = fixture();
  f.data.set(key, JSON.stringify(session('a', jwt('a', firstSession))));
  let issued = jwt('a', firstSession, 2);
  const sdk = createClient('https://synthetic.invalid', 'sb_publishable_synthetic', {
    auth: { storage: f.owned.storage, storageKey: key, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async () => new Response(JSON.stringify(session('a', issued)), { headers: { 'content-type': 'application/json' } }) },
  });
  const release = deferred<void>();
  try {
    const old = (await sdk.auth.getSession()).data.session!;
    const identity = f.owned.sessionIdentity;
    const guard = identity.capture(old.user.id);
    assert.ok(guard());
    assert.equal((await sdk.auth.refreshSession()).error, null);
    assert.ok(guard(), 'ordinary token rotation keeps the pending command');
    const original = f.raw.setItem, writing = deferred<void>();
    f.raw.setItem = async (k, v) => {
      if (k === key) { writing.resolve(); await release.promise; }
      await original(k, v);
    };
    const notices: string[] = [];
    sdk.auth.onAuthStateChange(event => { notices.push(event); });
    issued = jwt('a', nextSession, 3);
    const replacement = sdk.auth.signInWithPassword({ email: 'a@synthetic.invalid', password: 'synthetic' });
    await writing.promise;
    assert.equal(guard(), false);
    assert.ok(identity.capture('a')());
    assert.equal(identity.matches('a', firstSession), false, 'a new capture rejects the earlier getSession token');
    assert.equal(notices.includes('SIGNED_IN'), false);
    release.resolve();
    assert.equal((await replacement).error, null);
    assert.ok(identity.matches('a', nextSession));
    assert.ok(notices.includes('SIGNED_IN'));
    const current = identity.capture('a');
    f.owned.markErased('a');
    assert.equal(current(), false);
    assert.equal(identity.capture('a')(), false);
  } finally { release.resolve(); await sdk.auth.dispose(); }
});

test('an earlier storage read cannot undo a later proposal, and a settled read reconciles a failed proposal', async () => {
  const f = fixture();
  await f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession))));
  const pause = deferred<void>(), started = deferred<void>();
  const read = f.raw.getItem;
  f.raw.getItem = async k => {
    const old = await read(k);
    started.resolve(); await pause.promise;
    return old;
  };
  const delayed = f.owned.storage.getItem(key);
  await started.promise;
  const identity = f.owned.sessionIdentity;
  const guard = identity.capture('a');
  f.raw.setItem = async () => { throw new Error('Storage unavailable'); };
  const write = f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', nextSession))));
  assert.equal(guard(), false);
  pause.resolve(); await delayed;
  assert.equal(identity.matches('a', firstSession), false);
  await assert.rejects(write, /Storage unavailable/);
  assert.equal(identity.capture('a')(), false, 'a failed unconfirmed proposal cannot start a command');
  await f.owned.storage.getItem(key);
  assert.ok(identity.matches('a', firstSession));
  assert.equal(guard(), false);
});

test('an observer-triggered replacement preserves the order of the accepted SDK writes', async () => {
  const f = fixture();
  let replacement: Promise<void> | undefined;
  f.owned.sessionIdentity.subscribe(() => {
    if (f.owned.sessionIdentity.matches('a', firstSession)) {
      replacement = f.owned.storage.setItem(key, JSON.stringify(session('b', jwt('b', nextSession))));
    }
  });
  await f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession))));
  await replacement;
  assert.equal(JSON.parse(f.data.get(key)!).user.id, 'b');
  assert.ok(f.owned.sessionIdentity.matches('b', nextSession));
});

test('an authoritative sign-out during an ordinary pending rotation invalidates the captured session', async () => {
  const f = fixture();
  await f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession))));
  const guard = f.owned.sessionIdentity.capture('a');
  const writing = f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession, 2))));
  f.owned.observeAuthSession(null);
  assert.equal(guard(), false);
  await writing;
});

test('a contradictory auth event during a pending write cannot leave either credential usable', async () => {
  const f = fixture();
  await f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession))));
  const guard = f.owned.sessionIdentity.capture('a');
  const writing = f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession, 2))));
  f.owned.observeAuthSession(session('a', jwt('a', nextSession)));
  assert.equal(guard(), false);
  assert.equal(f.owned.sessionIdentity.capture('a')(), false);
  await writing;
  f.owned.observeAuthSession(session('a', jwt('a', nextSession)));
  assert.ok(f.owned.sessionIdentity.matches('a', nextSession));
});

test('successive failed proposals for the same replacement never establish it on disk', async () => {
  const f = fixture();
  await f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', firstSession))));
  f.raw.setItem = async () => { throw new Error('Write failed'); };
  const attempts = [1, 2].map(iat => f.owned.storage.setItem(key, JSON.stringify(session('a', jwt('a', nextSession, iat)))));
  await Promise.all(attempts.map(attempt => assert.rejects(attempt, /Write failed/)));
  assert.equal(f.owned.sessionIdentity.matches('a', nextSession), false);
});
async function sdkBoundary(locked=false){
  const bToken = jwt('b');
  const f=fixture();const events:string[]=[];let userWait:Promise<void>|null=null;let userStarted=false;let lockTail=Promise.resolve();
  const sdk=createClient('https://synthetic.invalid','sb_publishable_synthetic',{auth:{storage:f.owned.storage,storageKey:key,autoRefreshToken:false,detectSessionInUrl:false,
    ...(locked?{lock:async(_name:string,_timeout:number,fn:()=>Promise<any>)=>{const p=lockTail.then(fn);lockTail=p.then(()=>{},()=>{});return p;}}:{})},global:{fetch:async(url,init)=>{
      f.owned.assertBearer(new Headers(init?.headers));if(String(url).endsWith('/user')){userStarted=true;if(userWait)await userWait;return new Response(JSON.stringify(session('b',bToken).user),{headers:{'content-type':'application/json'}});}
      return new Response(JSON.stringify(session('b',bToken)),{headers:{'content-type':'application/json'}});
    }}});
  await sdk.auth.getSession();await tick();sdk.auth.onAuthStateChange(event=>{events.push(event);});await tick();
  return {...f,sdk,events,bToken,waitUser:(p:Promise<void>)=>{userWait=p;},userStarted:()=>userStarted};
}
async function bounded<T>(promise:Promise<T>){let timer:NodeJS.Timeout;try{return await Promise.race([promise,new Promise<never>((_r,reject)=>{timer=setTimeout(()=>reject(new Error('SDK cleanup deadlocked')),1000);})]);}finally{clearTimeout(timer!);}}
test('actual SDK B sign-in queued during A removal survives with final B auth notification and Realtime',async()=>{
  const f=await sdkBoundary();const original=f.raw.removeItem;const entered=deferred<void>(),release=deferred<void>();
  f.raw.removeItem=async k=>{if(k===key){entered.resolve();await release.promise;}await original(k);};const guard=f.owned.capture();f.owned.markErased('a');
  try{const clearing=f.owned.signOutErased('a',guard,f.sdk.auth,()=>{});await entered.promise;
    const b=f.sdk.auth.signInWithPassword({email:'b@synthetic.invalid',password:'synthetic'});await tick();release.resolve();
    const [cleanup,result]=await bounded(Promise.all([clearing,b]));assert.equal(cleanup,'cleared');assert.equal(result.error,null);await tick();
    assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.events.at(-1),'SIGNED_IN');assert.equal(f.sdk.realtime.accessTokenValue,f.bToken);
  }finally{await f.sdk.auth.dispose();}
});
test('B holding the actual SDK auth lock before its write neither deadlocks nor receives A SIGNED_OUT',async()=>{
  const f=await sdkBoundary(true);const user=deferred<void>();f.waitUser(user.promise);const guard=f.owned.capture();
  try{const setting=f.sdk.auth.setSession({access_token:f.bToken,refresh_token:'refresh-b'});while(!f.userStarted())await tick();
    f.owned.markErased('a');const clearing=f.owned.signOutErased('a',guard,f.sdk.auth,()=>{});user.resolve();const [result,cleanup]=await bounded(Promise.all([setting,clearing]));
    assert.equal(result.error,null);assert.equal(cleanup,'replaced');await tick();assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.events.includes('SIGNED_OUT'),false);assert.equal(f.sdk.realtime.accessTokenValue,f.bToken);
  }finally{await f.sdk.auth.dispose();}
});
test('already installed B is preserved, and retrying old A device cleanup keeps B auth and Realtime',async()=>{
  const f=await sdkBoundary();const guard=f.owned.capture();f.owned.markErased('a');
  try{await f.sdk.auth.setSession({access_token:f.bToken,refresh_token:'refresh-b'});await tick();assert.equal(await f.owned.signOutErased('a',guard,f.sdk.auth,()=>{}),'replaced');await f.owned.retryCleanup();await tick();assert.equal(f.events.includes('SIGNED_OUT'),false);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.sdk.realtime.accessTokenValue,f.bToken);}finally{await f.sdk.auth.dispose();}
});
test('B sign-in started by a real SIGNED_OUT subscriber is not rejected by the completed cleanup guard', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await sdkBoundary();
  let replacement: ReturnType<typeof f.sdk.auth.signInWithPassword> | undefined;
  f.sdk.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') {
      replacement = f.sdk.auth.signInWithPassword({email: 'b@synthetic.invalid', password: 'synthetic'});
    }
  });
  const guard = f.owned.capture();
  f.owned.markErased('a');
  try {
    assert.equal(await f.owned.signOutErased('a', guard, f.sdk.auth, () => {}), 'cleared');
    assert.ok(replacement);
    assert.equal((await replacement).error, null);
    await tick();
    // The issued credential stays the same across a wall-clock second boundary.
    now += 1000;
    assert.equal(f.sdk.realtime.accessTokenValue, f.bToken);
  } finally {
    await f.sdk.auth.dispose();
  }
});
test('failed durable cleanup can be retried after B signs in without clearing B or issuing another sign-out',async()=>{
  const f=await sdkBoundary();const set=f.raw.setItem,remove=f.raw.removeItem;f.raw.setItem=async()=>{throw new Error('Storage unavailable');};f.raw.removeItem=async()=>{throw new Error('Storage unavailable');};const guard=f.owned.capture();f.owned.markErased('a');
  try{assert.equal(await f.owned.signOutErased('a',guard,f.sdk.auth,()=>{}),'pending');assert.equal(f.owned.cleanupPending(),true);f.raw.setItem=set;f.raw.removeItem=remove;
    assert.equal((await f.sdk.auth.signInWithPassword({email:'b@synthetic.invalid',password:'synthetic'})).error,null);await tick();const signedOut=f.events.filter(x=>x==='SIGNED_OUT').length;
    await f.owned.retryCleanup();assert.equal(f.owned.cleanupPending(),false);assert.equal((await f.sdk.auth.getSession()).data.session?.user.id,'b');assert.equal(f.sdk.realtime.accessTokenValue,f.bToken);assert.equal(f.events.filter(x=>x==='SIGNED_OUT').length,signedOut);
  }finally{await f.sdk.auth.dispose();}
});
