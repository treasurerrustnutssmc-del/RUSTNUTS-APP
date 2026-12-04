// Execute the real provider with a synchronous hook host. All lending stores, sessions and guards are real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import ts from 'typescript';
import type { Member } from '../../domain/types';
import { newLoan, type LendingContext, type LendingItem } from '../../domain/lending';
import { createLendingDemoStore, emptyLendingDemoState } from './lendingDemo';
import { createLendingSessions } from './lendingSession';
import { createLendingRead } from './lendingLifecycle';
import { deleteBoundAccount } from '../accountDeletion';
import { createVoteSnooze } from '../voteSnooze';

const now='2026-12-03T01:00:00Z';
const member=(id:string):Member=>({id,fullName:id,roadName:null,chapterId:'west',status:'full',approval:'approved',joinedOn:null,patchedOn:null,fngStartedOn:null,bio:null,sharePhone:false,appliedOn:null,onHiatus:false});
function harness(){
  const members=['owner','borrower'].map(member);let club:any={me:members[0],isDemo:true,data:{members},today:'2026-12-03',loading:false,loadError:null,refreshError:null};
  let blocks:any[]=[];let reports:any[]=[];let context:LendingContext={me:club.me,members,authIds:members.map(m=>m.id),blocks,reports,today:club.today};
  const state=emptyLendingDemoState();let ids=0,revision=0;const sessions=createLendingSessions();
  const store=createLendingDemoStore({context:()=>context,now:()=>now,newId:()=>`id-${++ids}`,sha256:async value=>createHash('sha256').update(value).digest('hex')},state);
  const hub={state,store,sessions,decisionInstant:()=>({at:now,day:'2026-12-03'}),changed:()=>{revision++;},setContext:(c:LendingContext)=>{context=c;}};
  let index=0;const slots:any[]=[];let auth:((e:string,s:any)=>void)|undefined;const effects:(()=>void)[]=[];
  const hooks={createContext:()=>({Provider:'Provider'}),createElement:(_t:unknown,props:any)=>props.value,
    useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useRef(initial:any){return hooks.useState(()=>({current:initial}))[0];},
    useContext(c:any){return c==='blocks'?blocks:reports;},useSyncExternalStore(_s:any,s:any){return s();},
    useEffect(fn:()=>any,deps:any[]){const i=index++;const old=slots[i];if(!old||deps.some((d,j)=>!Object.is(old.deps[j],d))){effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});}},
  };
  const source=readFileSync(new URL('./LendingProvider.tsx',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const real=createRequire(new URL('./LendingProvider.tsx',import.meta.url));const exports:any={};
  const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='expo-crypto'?{randomUUID:()=>`key-${++ids}`}:
    name==='react-native'?{AppState:{addEventListener:()=>({remove(){}})}}:
    name==='../clubContext'?{useClub:()=>club}:name==='../chat/ChatProvider'?{useChat:()=>({blocks,openDirect:async()=> 'chat'})}:
    name==='../chat/demoBlockContext'?{DemoBlockContext:'blocks'}:name==='../social/SocialProvider'?{useSocial:()=>({ready:true,myOpenReports:reports})}:
    name==='./LendingHub'?{useLendingHub:()=>hub,useLendingRevision:()=>revision,DemoLendingReportsContext:'reports'}:
    name==='../supabase'?{supabase:()=>({auth:{onAuthStateChange:(fn:any)=>{auth=fn;return{data:{subscription:{unsubscribe(){}}}};},getSession:async()=>({data:{session:null},error:null})}})}:
    name==='../config'?{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'}:real(name);
  new Function('require','exports','setTimeout','clearTimeout',compiled)(require,exports,()=>1,()=>{});
  return {state,store,hub,render:()=>{index=0;const value=exports.LendingProvider({children:null});effects.splice(0).forEach(f=>f());return value;},
    club:()=>club,set:(patch:any)=>{club={...club,...patch};},actor:(id:string)=>{club={...club,me:members.find(m=>m.id===id)};},
    blocks:(next:any[])=>{blocks=next;},auth:(id:string|null)=>auth?.('SIGNED_IN',id?{user:{id}}:null),context:()=>context};
}
const input={title:'Wrench',description:'One kit',area:'',category:'tools',audienceChapterId:null,state:'listed'};
test('actual provider binds every method to its caller even when invoked only after persona replacement',async()=>{
  const h=harness();const owner=h.render();h.actor('borrower');h.render();
  await assert.rejects(()=>owner.api.listItems({scope:'mine'}),/changed/);
  await assert.rejects(()=>owner.submit({operation:'create_item',input}),/changed/);assert.equal(h.state.items.length,0);
});
test('actual provider retains original uncertain request through loss, restoration and fresh wrapper renders',async()=>{
  const h=harness();const execute=h.store.execute;let lost=true;
  h.store.execute=async(c,g)=>{const result=await execute(c,g);if(lost){lost=false;throw new Error('Lost reply');}return result;};
  await h.render().submit({operation:'create_item',input});const original=h.hub.sessions.get('owner','demo').snapshot().command!.requestId;
  h.set({me:{...h.club().me,approval:'suspended'}});assert.equal(h.render().allowed,false);h.set({me:{...h.club().me,approval:'approved'}});
  const restored=h.render();assert.equal(restored.session.snapshot().command.requestId,original);await restored.submit();
  assert.equal(h.state.items.length,1);assert.equal(restored.session.snapshot().phase,'complete');assert.equal(restored.session.snapshot().command,null);
});
test('actual provider tolerates harmless member replacement but hides old private facts on pair access loss',async()=>{
  const h=harness();const first=h.render();const guard=first.capture();h.set({me:{...h.club().me,bio:'new bio'}});h.render();assert.doesNotThrow(guard);
  const item:LendingItem={...input,category:'tools',state:'listed',id:'item',ownerId:'owner',revision:1,createdAt:now,updatedAt:now,takenDownAt:null};h.state.items=[item];
  h.actor('borrower');h.render();h.state.loans=[{...newLoan(h.context(),item,{dueOn:'2026-12-10',expectedItemRevision:1},'loan',now),state:'out',acceptedCondition:'Owner secret'}];
  const before=h.render();const read=createLendingRead<any>();await read.load(before.scope,before.capture(),()=>before.api.getLoan('loan'));assert.equal(read.snapshot(before.scope).data.acceptedCondition,'Owner secret');
  h.blocks([{blockerId:'owner',blockedId:'borrower'}]);const after=h.render();assert.equal(read.snapshot(before.scope).data,null);
  const settlement=await after.api.getLoan('loan');assert.equal(settlement.visibility,'settlement');assert.equal(settlement.counterparty,null);assert.equal(settlement.acceptedCondition,'');
});
test('actual auth callback hides the UI and disables new calls before confirmed original identity returns',()=>{
  const h=harness();h.set({isDemo:false});const first=h.render();h.auth('other');assert.throws(()=>first.capture(),/changed/);
  assert.equal(h.render().allowed,false);h.auth('owner');const restored=h.render();assert.equal(restored.allowed,true);assert.doesNotThrow(()=>restored.capture());assert.throws(()=>first.capture(),/changed/);
});
test('actual same-user token refresh preserves the source scope and already captured caller',()=>{
  const h=harness();h.set({isDemo:false});const first=h.render();const guard=first.capture();h.auth('owner');const refreshed=h.render();
  assert.equal(refreshed.scope,first.scope);assert.doesNotThrow(guard);
});
test('actual demo deletion erases lending only after successful account validation',async()=>{
  const source=readFileSync(new URL('../DemoClubProvider.tsx',import.meta.url),'utf8');const body=source.match(/deleteMyAccount: async \(\) => \{([\s\S]*?)\n    \},/)![1];
  const compiled=ts.transpileModule(`async function run(){${body}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const execute=new Function('act','fresh','maintenance','lending','keep','value','lostProperty',`${compiled};return run();`);const calls:string[]=[];
  const invoke=(fail:boolean)=>execute({deleteMyAccount:()=>{if(fail)throw new Error('Step down first');calls.push('validated');return{};}},()=>({me:{id:'owner'}}),{eraseOwner:()=>calls.push('maintenance')},{eraseAccount:(id:string)=>calls.push(`lending:${id}`)},()=>calls.push('published'),{signOut:async()=>calls.push('signout')},{eraseAccount() {}});
  await assert.rejects(invoke(true),/Step down/);assert.deepEqual(calls,[]);await invoke(false);assert.deepEqual(calls,['validated','maintenance','lending:owner','published','signout']);
});
function liveDeletionFixture() {
  const source = readFileSync(new URL('../LiveClubProvider.tsx', import.meta.url), 'utf8');
  const body = source.match(/deleteMyAccount: async \(\) => \{([\s\S]*?)\n    \},/)![1];
  const compiled = ts.transpileModule(`async function run(){${body}}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls: string[] = [];
  const currentUser = { current: 'owner' as string | null };
  const authGeneration = { current: 0 };
  let saved: string | null = null;
  const io = {
    getItem: async () => saved,
    setItem: async (_key: string, value: string) => { saved = value; },
    removeItem: async () => { saved = null; },
  };
  const liveVoteSnooze = createVoteSnooze(io);
  const invoke = (fail: boolean, beforeReply?: () => Promise<void>) => {
    const values = {
      requireUser: () => 'owner', currentUser, authGeneration, liveVoteSnooze,
      // Native upload deletion has its own real-file/provider tests; this fixture is web-only.
      galleryUploadRuntime: () => ({ deletion: () => undefined }), createGalleryUploadNamespace: () => ({}),
      deleteBoundAccount: (options: Parameters<typeof deleteBoundAccount>[0]) => deleteBoundAccount({ ...options, fetcher: async () => {
        calls.push('rpc');
        await beforeReply?.();
        return new Response(fail ? JSON.stringify({ message: 'connection lost' }) : 'null',
          { status: fail ? 400 : 200, headers: { 'content-type': 'application/json' } });
      } }),
      supabase: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: 'owner' }, access_token: 'token-owner' } }, error: null }) } }),
      SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic',
      accountAuthStorage: () => ({
        capture: () => () => {}, captureActor: async (id: string) => currentUser.current === id ? () => {} : null,
        trackAuthCleanup: (_actor: string, run: () => Promise<unknown>) => run(),
        trackCacheCleanup: (_actor: string, clear: () => Promise<boolean>) => clear(), markErased: () => calls.push('confirmed'),
        signOutErased: async (_actor: string, guard: () => void, _auth: unknown, done: () => void) => { guard(); done(); return 'cleared'; },
      }),
      lending: { eraseAccount: (id: string) => calls.push(`erased:${id}`) },
      lostProperty: { eraseAccount() {} },
      homeSafe: { erase: (id: string) => calls.push(`lifetime-erased:${id}`) },
      clubCache: { clearFor: async (id: string) => { calls.push(`cache:${id}`); return true; } },
      latest: { current: 0 }, knownPrefs: { current: null }, showing: { current: 'owner' }, onSavedCopy: { current: false },
      setData: () => {}, EMPTY_DATA: {}, setLoadedFor: () => {}, setSavedAt: () => {}, setUserId: () => calls.push('left-owner'),
      setAuthEmail: () => {}, setJustApplied: () => {},
    };
    return new Function(...Object.keys(values), `${compiled};return run();`)(...Object.values(values)) as Promise<void>;
  };
  const snoozeFor = async (id: string) => {
    await liveVoteSnooze.setOwner(id);
    await liveVoteSnooze.dismiss(liveVoteSnooze.snapshot().owner, '2026-12-03', ['vote-' + id]);
  };
  return { calls, currentUser, authGeneration, invoke, snoozeFor, io, liveVoteSnooze };
}

test('actual live deletion waits for confirmed owner snooze cleanup and preserves uncertain failures', async () => {
  const h = liveDeletionFixture();
  await h.snoozeFor('owner');
  const journal = await h.io.getItem();
  assert.ok(journal);
  await assert.rejects(h.invoke(true), /connection lost/);
  assert.deepEqual(h.calls, ['rpc']);
  assert.equal(h.currentUser.current, 'owner');
  assert.equal(await h.io.getItem(), journal);
  h.calls.length = 0;

  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const remove = h.io.removeItem;
  h.io.removeItem = async () => { enter(); await delayed; await remove(); };
  let completed = false;
  const deletion = h.invoke(false).then(() => { completed = true; });
  try {
    await entered;
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(completed, false, 'deletion is pending until the confirmed journal cleanup finishes');
    assert.equal(await h.io.getItem(), journal);
  } finally {
    release();
    await deletion;
  }
  assert.deepEqual(h.calls, ['rpc', 'confirmed', 'erased:owner', 'lifetime-erased:owner', 'cache:owner', 'left-owner']);
  assert.equal(h.currentUser.current, null);
  assert.equal(h.liveVoteSnooze.snapshot().owner, null);
  assert.equal(await h.io.getItem(), null);
});

test('a delayed confirmed deletion preserves the replacement account’s persisted snooze', async () => {
  const h = liveDeletionFixture();
  await h.snoozeFor('owner');
  let replacement: string | null = null;
  await h.invoke(false, async () => {
    h.currentUser.current = 'replacement';
    h.authGeneration.current++;
    await h.snoozeFor('replacement');
    replacement = await h.io.getItem();
  });
  assert.ok(replacement);
  assert.deepEqual(h.calls, ['rpc', 'confirmed', 'erased:owner', 'lifetime-erased:owner', 'cache:owner']);
  assert.equal(h.currentUser.current, 'replacement');
  assert.equal(h.liveVoteSnooze.snapshot().owner?.id, 'replacement');
  assert.equal(await h.io.getItem(), replacement);
});

function mountedLending() {
  const path=(name:string)=>new URL(name,import.meta.url);
  const real=createRequire(path('./LendingProvider.tsx'));
  const React=real('react') as typeof import('react');
  const {flushSync}=real('react-dom');
  const {createRoot}=real('react-dom/client');
  const win={HTMLIFrameElement:class {}};
  const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
  const container=Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
  Object.assign(doc,{documentElement:container});
  const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.assign(globalThis,{window:win});
  let at='2026-12-03T12:59:59.900Z', seeds=0, keys=0;
  const seed='2026-12-02T14:30:00.000Z';
  const members=['m-torque','m-spanner','m-chook'].map(id=>({...member(id),chapterId:'ch-west',postingRulesAcceptedOn:'2026-12-03'}));
  let club={me:members[1],isDemo:true,data:{members},today:'2026-12-03',loading:false,loadError:null,refreshError:null};
  const appListeners=new Set<(state:string)=>void>();
  let timerId=0;
  const timers=new Map<number,{cb:()=>void;delay:number}>();
  const requests:{rpc:string;body:Record<string,unknown>;auth:string|null}[]=[];
  let reply:()=>Response|Promise<Response>=()=>new Response('null');
  let waitAuth=async()=>{};
  class WallClock extends Date {constructor(){super(at);}}
  const crypto={randomUUID:()=> 'key-'+ ++keys,CryptoDigestAlgorithm:{SHA256:'sha256'},digestStringAsync:async(alg:string,s:string)=>createHash(alg).update(s).digest('hex')};
  const fetcher:typeof fetch=async(url,init)=>{
    requests.push({rpc:String(url).split('/').at(-1)!,body:JSON.parse(String(init?.body)),auth:new Headers(init?.headers).get('Authorization')});
    return reply();
  };
  const inject=(name:string,dependencies:Record<string,unknown>,bindings:Record<string,unknown>={})=>{
    const compiled=ts.transpileModule(readFileSync(path(name),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React},
    }).outputText;
    const exports:Record<string,any>={};
    new Function('require','exports',...Object.keys(bindings),compiled)(
      (key:string)=>Object.hasOwn(dependencies,key)?dependencies[key]:real(key),exports,...Object.values(bindings));
    return exports;
  };
  const hubModule=inject('./LendingHub.tsx',{'expo-crypto':crypto,'../reviewMode':{demoSession:{now:()=>{seeds++;return new Date(seed);}}}},{Date:WallClock});
  const auth={
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
    getSession:async()=>{const id=club.me.id;await waitAuth();return {data:{session:{user:{id},access_token:'pinned-'+id}},error:null};},
  };
  const provider=inject('./LendingProvider.tsx',{
    './LendingHub':hubModule,'expo-crypto':crypto,'../clubContext':{useClub:()=>club},
    '../chat/ChatProvider':{useChat:()=>({blocks:[],openDirect:async()=> 'synthetic-chat'})},
    '../chat/demoBlockContext':{DemoBlockContext:React.createContext([])},
    '../social/SocialProvider':{useSocial:()=>({ready:true,myOpenReports:[]})},
    '../supabase':{supabase:()=>({auth})},'../config':{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'},
    './lendingLive':inject('./lendingLive.ts',{},{fetch:fetcher}),
    'react-native':{AppState:{addEventListener:(event:string,fn:(state:string)=>void)=>{
      assert.equal(event,'change');appListeners.add(fn);return {remove:()=>appListeners.delete(fn)};
    }}},
  },{
    setTimeout:(cb:()=>void,delay:number)=>{const id=++timerId;timers.set(id,{cb,delay});return id;},
    clearTimeout:(id:number)=>timers.delete(id),
  });
  const root=createRoot(container);
  const el=React.createElement;
  let value!:ReturnType<typeof import('./LendingProvider').useLending>;
  let hub!:ReturnType<typeof import('./LendingHub').useLendingHub>;
  function Probe(){value=provider.useLending();hub=hubModule.useLendingHub();return null;}
  const render=()=>flushSync(()=>root.render(el(hubModule.LendingHubProvider,null,el(provider.LendingProvider,{key:club.isDemo?'demo':'live'},el(Probe)))));
  return {
    render,value:()=>value,hub:()=>hub,seed,seedCount:()=>seeds,requests,
    reply:(value:unknown)=>{reply=()=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});},
    waitAuth:(wait:typeof waitAuth)=>{waitAuth=wait;},
    clock:(next:string)=>{at=next;},
    delays:()=>[...timers.values()].map(t=>t.delay),listeners:()=>appListeners.size,
    fire:()=>{const entry=[...timers][0];assert.ok(entry);timers.delete(entry[0]);flushSync(entry[1].cb);},
    foreground:()=>flushSync(()=>appListeners.forEach(fn=>fn('active'))),
    change:(patch:Partial<typeof club>)=>{club={...club,...patch};render();},
    actor:(id:string)=>{club={...club,me:members.find(m=>m.id===id)!};render();},
    unmount:async()=>{flushSync(()=>root.unmount());await new Promise<void>(resolve=>setImmediate(resolve));if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else Reflect.deleteProperty(globalThis,'window');},
  };
}

test('mounted hub uses a fixed demo seed and a moving Melbourne clock across midnight and foreground',async()=>{
  const f=mountedLending();
  try{
    f.render();
    const initial=f.value(),hub=f.hub();
    assert.equal(initial.mode,'demo');
    assert.equal(initial.decisionDay,'2026-12-03');
    const seedRows=(await initial.api.listItems({scope:'available'})).items.map(({id,createdAt})=>[id,createdAt]);
    assert.deepEqual(seedRows,[
      ['lending-demo-wrench',f.seed],['lending-demo-camping',f.seed],
    ]);
    assert.equal(f.seedCount(),1);
    assert.deepEqual(f.delays(),[100]);
    const dates={pickupOn:'2026-12-05',dueOn:'2026-12-07'};
    const page=createLendingRead<Awaited<ReturnType<typeof initial.api.listDateItems>>>();
    await page.load(initial.scope,initial.capture(),()=>initial.api.listDateItems(dates));
    assert.ok(page.snapshot(initial.scope).data?.items.length);
    f.clock('2026-12-03T13:00:00.000Z');
    f.fire();
    assert.equal(f.hub(),hub);
    assert.notEqual(f.value().scope,initial.scope);
    assert.equal(page.snapshot(f.value().scope).data,null);
    assert.equal(f.value().decisionDay,'2026-12-04');
    assert.equal(f.value().decisionInstant,initial.decisionInstant);
    assert.deepEqual(initial.decisionInstant(),{at:'2026-12-03T13:00:00.000Z',day:'2026-12-04'});
    assert.deepEqual((await f.value().api.listItems({scope:'available'})).items.map(({id,createdAt})=>[id,createdAt]),seedRows);
    f.clock('2026-12-04T13:01:00.000Z');
    f.foreground();
    assert.equal(f.value().decisionDay,'2026-12-05');
    assert.deepEqual(f.delays(),[86_340_000]);
    assert.equal(f.seedCount(),1);
    assert.equal(f.listeners(),1);
  }finally{await f.unmount();}
  assert.equal(f.listeners(),0);
  assert.deepEqual(f.delays(),[]);
});

test('mounted provider retains dated attempts during stale access and reconciles across midnight',async()=>{
  const f=mountedLending();
  try{
    f.render();
    const itemId='lending-demo-camping', pickupOn='2026-12-05', dueOn='2026-12-07';
    const draft={operation:'request_dates' as const,itemId,input:{pickupOn,dueOn,expectedItemRevision:1,expectedDay:'2026-12-03'}};
    assert.deepEqual((await f.value().api.listDateItems({pickupOn,dueOn,itemId})).items.map(r=>r.id),[itemId]);
    const store=f.hub().store;
    const execute=store.execute;
    let lose='before';
    store.execute=async(c,g)=>{
      if(lose==='before'){lose='';throw new Error('lost before dispatch');}
      const result=await execute(c,g);
      if(lose==='after'){lose='';throw new Error('lost after commit');}
      return result;
    };
    const stale=f.value();
    await stale.submit(draft);
    const lost=stale.session.snapshot().command;
    assert.equal(lost?.input.expectedDay,'2026-12-03');
    f.clock('2026-12-03T13:00:00.000Z');
    const original=f.value().actor!;
    f.actor('m-chook');
    assert.equal(f.value().session.snapshot().command,null);
    assert.deepEqual(await f.value().api.listMyReservations({scope:'current'}),{items:[],nextCursor:null});
    await assert.rejects(()=>stale.submit(),/changed/);
    assert.equal(f.hub().state.receipts.size,0);
    assert.equal(stale.session.snapshot().command,lost);
    f.actor(original);
    f.change({isDemo:false});
    assert.equal(f.value().session.snapshot().command,null);
    f.change({isDemo:true});
    const restored=f.value();
    assert.equal(restored.session.snapshot().command,lost);
    await restored.submit();
    assert.equal(restored.session.snapshot().phase,'refused');
    assert.equal(restored.session.snapshot().command,null);
    assert.equal(f.hub().state.receipts.size,1);
    assert.equal(f.hub().state.loans.length,0);

    lose='after';
    await f.value().submit({...draft,input:{...draft.input,expectedDay:'2026-12-04'}});
    const committed=f.value().session.snapshot().command;
    assert.ok(committed);
    assert.equal(f.hub().state.loans.length,1);
    const loanId=f.hub().state.loans[0].id;
    const revisionBefore=f.hub().snapshot();
    f.clock('2026-12-04T13:00:00.000Z');
    f.foreground();
    assert.equal(f.value().session.snapshot().command,committed);
    assert.deepEqual(await f.value().submit(),{reservationId:loanId,itemId,revision:1,state:'date_requested'});
    assert.ok(f.hub().snapshot()>revisionBefore);
    assert.equal(f.hub().state.loans.length,1);
    assert.deepEqual((await f.value().api.listMyReservations({scope:'current'})).items.map(r=>r.id),[loanId]);
    assert.equal((await f.value().api.getReservation(loanId))?.pickupOn,pickupOn);
    f.actor('m-chook');
    assert.equal(await f.value().api.getReservation(loanId),null);
    assert.equal(f.value().session.snapshot().result,null);
  }finally{await f.unmount();}
});

test('mounted live lending registers all dated adapters and never releases a stale completed read',async()=>{
  const f=mountedLending();
  try{
    f.render();
    f.change({isDemo:false});
    const current=f.value();
    assert.equal(current.mode,'live');
    const item='00000000-0000-4000-8000-000000000001',loan='00000000-0000-4000-8000-000000000002';
    const pickupOn='2026-12-05',dueOn='2026-12-07';
    f.reply({items:[],nextCursor:null});
    assert.deepEqual(await current.api.listDateItems({pickupOn,dueOn,itemId:item}),{items:[],nextCursor:null});
    assert.deepEqual(await current.api.listMyReservations({scope:'history'}),{items:[],nextCursor:null});
    f.reply({kind:'loan',loanId:loan,pickupOn,dueOn});
    assert.deepEqual(await current.api.getReservation(loan),{kind:'loan',loanId:loan,pickupOn,dueOn});
    const finished={reservationId:loan,itemId:item,revision:4,state:'out'};
    f.reply(finished);
    assert.deepEqual(await current.submit({operation:'handover_dates',loanId:loan,expectedRevision:3,input:{expectedDay:'2026-12-03'}}),finished);
    assert.deepEqual(f.requests.map(({rpc,auth})=>[rpc,auth]),[
      ['lending_date_items_page','Bearer pinned-m-spanner'],['my_lending_reservations_page','Bearer pinned-m-spanner'],
      ['lending_reservation','Bearer pinned-m-spanner'],['act_on_lending_dates','Bearer pinned-m-spanner'],
    ]);
    let release!:()=>void;
    const started=new Promise<void>(resolve=>{
      f.waitAuth(async()=>{resolve();await new Promise<void>(done=>{release=done;});});
    });
    const pending=f.value().api.getReservation(loan);
    await started;
    f.actor('m-chook');
    release();
    await assert.rejects(pending,/changed/);
    assert.equal(f.requests.length,4);
    assert.equal(f.value().session.snapshot().result,null);
  }finally{await f.unmount();}
});
