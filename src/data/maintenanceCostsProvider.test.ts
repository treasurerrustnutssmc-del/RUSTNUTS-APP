// Run the actual TSX providers with a deterministic synchronous React hook host.
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import test from 'node:test';import ts from 'typescript';
import {createMaintenanceAuthority} from './bikeMaintenanceLive';import {createDemoHomeSafeLifetime,createLiveHomeSafeLifetime,DemoHomeSafeLifetime,LiveHomeSafeLifetime} from './homeSafeLifetime';
import type {Member} from '../domain/types';
const input={bookId:'d2800000-0000-4000-8000-000000000010',entryId:'d2800000-0000-4000-8000-000000000011',revision:1,amountCents:0};
const member=(id:string)=>({id,approval:'approved',status:'family'} as Member);
const A='d2800000-0000-4000-8000-000000000001',B='d2800000-0000-4000-8000-000000000002';
function fixture(isDemo=false){
 let club:any={me:member(A),isDemo,loading:false,loadError:null,data:{bikes:[],members:[member(A),member(B)]}};
 const authListeners=new Set<(event:string,session:any)=>void>();let completeSession!:(v:any)=>void;const sessionRead=new Promise<any>(r=>{completeSession=r;});
 const live=createLiveHomeSafeLifetime(),demo=createDemoHomeSafeLifetime(member(A),[member(A),member(B)]);const authority=createMaintenanceAuthority();authority.update(A,true,isDemo?'demo':'live');
 let index=0;let slots:any[]=[];const outer:any[]=[];let inner:any[]=[];let ids=20;const effects:(()=>void)[]=[];const contexts=new Map<any,any>();let lost=true;const sent:string[]=[];
 const hooks={
  createContext(){const context:any={};context.Provider=context;return context;},
  createElement(type:any,props:any){if(type?.Provider===type)contexts.set(type,props.value);return props?.value;},
  useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef(initial:any){return hooks.useState(()=>({current:initial}))[0];},
  useContext(c:any){if(c===LiveHomeSafeLifetime)return isDemo?null:live;if(c===DemoHomeSafeLifetime)return isDemo?demo:null;return contexts.get(c)??null;},
  useMemo(fn:()=>any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))slots[i]={deps,value:fn()};return slots[i].value;},
  useCallback(fn:any,deps:any[]){return hooks.useMemo(()=>fn,deps);},
  useLayoutEffect(fn:()=>any,deps:any[]){const i=index++;const old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j]))){const activeSlots=slots;effects.push(()=>{old?.cleanup?.();activeSlots[i]={deps,cleanup:fn()};});}},
  useEffect(fn:()=>any,deps:any[]){hooks.useLayoutEffect(fn,deps);},
 };
 const real=createRequire(new URL('./maintenanceCostsProvider.tsx',import.meta.url));const exports:any={};
 const auth={getSession:()=>sessionRead,onAuthStateChange:(fn:any)=>{authListeners.add(fn);return{data:{subscription:{unsubscribe:()=>authListeners.delete(fn)}}};}};
 const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='expo-crypto'?{randomUUID:()=>`d2800000-0000-4000-8000-${String(++ids).padStart(12,'0')}`}:
  name==='./clubContext'?{useClub:()=>club}:name==='./BikeMaintenanceProvider'?{useBikeMaintenance:()=>({capture:authority.capture})}:
  name==='./supabase'?{supabase:()=>({auth})}:name==='./config'?{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'synthetic'}:
  name==='./bikeMaintenanceLive'?{maintenanceRpc:async(_db:any,_owner:any,current:()=>boolean,_name:any,args:any)=>{assert.equal(current(),true);sent.push(args.p_request);if(lost)throw new Error('Unconfirmed reply');return{data:{request_id:args.p_request,entry_id:args.p_entry,revision:2,outcome:'saved'},error:null};},maintenanceTransport:()=>{throw new Error('No transport expected');}}:real(name);
 const source=readFileSync(new URL('./maintenanceCostsProvider.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;new Function('require','exports',compiled)(require,exports);
 const renderOne=(target:any[],fn:()=>any)=>{slots=target;index=0;const result=fn();effects.splice(0).forEach(e=>e());return result;};
 const render=()=>{const life=renderOne(outer,()=>exports.MaintenanceCostsLifetimeProvider({children:null}));const value=renderOne(inner,()=>exports.MaintenanceCostsProvider({children:null}));return{life,value};};
 return{render,sent,live,demo,confirmed:()=>{lost=false;},
  change(id:string|null,loading=false,error:string|null=null){club={...club,me:id?member(id):null,loading,loadError:error};authority.update(id,!!id,isDemo?'demo':'live');for(const slot of inner)slot?.cleanup?.();inner=[];return render();},
  auth(event:string,id:string|null){authority.session(id);for(const fn of authListeners)fn(event,id?{user:{id}}:null);},
  session(id:string|null,error:unknown=null){completeSession({data:{session:id?{user:{id}}:null},error});},
  dispose(){for(const slot of [...inner,...outer])slot?.cleanup?.();},
 };
}
test('actual lifetime retains original A tuple through A loading B B loading A A and profile failure',async()=>{
 const h=fixture();try{let view=h.render();await assert.rejects(view.value.submit(input),/Unconfirmed/);const key=h.sent[0];
  h.auth('SIGNED_IN',B);view=h.change(null,true);assert.equal(view.value.submissions.pending(input.bookId),null);view=h.change(B);assert.equal(view.value.submissions.pending(input.bookId),null);
  h.auth('SIGNED_IN',A);h.change(null,true);view=h.change(null,false,'Network failed');assert.equal(view.value.submissions.pending(input.bookId),null);view=h.change(A);assert.equal(view.value.submissions.pending(input.bookId)?.requestId,key);
  h.session(null);await Promise.resolve();assert.equal(view.value.submissions.pending(input.bookId)?.requestId,key,'stale initial auth read must not clear current tuple');
  h.confirmed();await view.value.submit(input);assert.deepEqual(h.sent,[key,key]);
 }finally{h.dispose();}
});
test('actual lifetime clears confirmed sign-out and ignores late initial session',async()=>{
 const h=fixture();try{const view=h.render();await assert.rejects(view.value.submit(input));h.auth('SIGNED_OUT',null);assert.equal(view.value.submissions.pending(input.bookId),null);h.auth('SIGNED_IN',A);let next=h.change(A);await assert.rejects(next.value.submit(input));const newKey=h.sent.at(-1);h.session(A);h.auth('INITIAL_SESSION',null);await Promise.resolve();next=h.render();assert.equal(next.value.submissions.pending(input.bookId)?.requestId,newKey); }finally{h.dispose();}
});
test('actual lifetime ignores failed auth bootstrap but clears a confirmed null session',async()=>{
 const failed=fixture();try{const view=failed.render();await assert.rejects(view.value.submit(input));failed.change(null,false,'Profile unavailable');failed.session(null,new Error('Offline'));await Promise.resolve();assert.equal(view.value.submissions.pending(input.bookId)?.requestId,failed.sent[0]);}finally{failed.dispose();}
 const signedOut=fixture();try{const view=signedOut.render();await assert.rejects(view.value.submit(input));signedOut.session(null);await Promise.resolve();assert.equal(view.value.submissions.pending(input.bookId),null);}finally{signedOut.dispose();}
});
test('actual lifetime erases only confirmed deleted live owner, including deletion after switch',async()=>{
 const h=fixture();try{const a=h.render();await assert.rejects(a.value.submit(input));h.auth('SIGNED_IN',B);const b=h.change(B);await assert.rejects(b.value.submit(input));const bKey=h.sent.at(-1);h.live.erase(A);assert.equal(a.value.submissions.pending(input.bookId),null);assert.equal(b.value.submissions.pending(input.bookId)?.requestId,bKey);}finally{h.dispose();}
});
test('actual demo lifetime uses explicit persona and erasure signals',async()=>{
 const h=fixture(true);try{const view=h.render();const a=view.life.forOwner('demo',A);await assert.rejects(a.submit(input,()=> 'original',()=>true,async()=>{throw new Error('lost');}));h.demo.select(B);h.change(B);h.demo.erase(A);assert.equal(a.pending(input.bookId),null);const b=view.life.forOwner('demo',B);await assert.rejects(b.submit(input,()=> 'b',()=>true,async()=>{throw new Error('lost');}));h.demo.select(null);assert.equal(b.pending(input.bookId),null);}finally{h.dispose();}
});
