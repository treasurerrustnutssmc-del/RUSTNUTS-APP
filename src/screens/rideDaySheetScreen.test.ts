// Execute the production TSX with only platform, context and transport ports replaced.
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import test from 'node:test';import ts from 'typescript';
import {buildRideDaySheet} from '../domain/rideDaySheet';import {sheetRows} from '../domain/rideDaySheet.testkit';
const flatten=(tree:any):any[]=>!tree||typeof tree!=='object'?[]:Array.isArray(tree)?tree.flatMap(flatten):[tree,...flatten(tree.props?.children)];
const text=(tree:any):string=>tree==null||typeof tree==='boolean'?'':typeof tree==='string'||typeof tree==='number'?String(tree):Array.isArray(tree)?tree.map(text).join(''):text(tree.props?.children);
const tick=async()=>{for(let i=0;i<3;i++)await new Promise(r=>setImmediate(r));};
function fixture(mode:'live'|'demo'='live'){
 let index=0;const slots:any[]=[];const effects:(()=>void)[]=[];let auth:(event:string,session:any)=>void=()=>{};let app:(state:string)=>void=()=>{};let generation=0;let reads=0;const listeners=new Set<()=>void>();
 const member:any={id:'a',approval:'approved',status:'full'};const club:any={mode,isDemo:mode==='demo',me:member,data:{},loading:false,loadError:null,refreshError:null};
 const demoContext={},liveContext={};const demo={capturePersona:()=>{const started=generation;return()=>started===generation;},currentMember:()=>club.me,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const report=buildRideDaySheet(sheetRows(),'2026-12-03T00:00:00Z');let releaseAssets!:()=>void;let delayAssets=false;const assetsWait=new Promise<void>(r=>{releaseAssets=r;});let prepared=0,shared=0;
 const source={read:async(_id:string,_now:string,guard:()=>void)=>{guard();reads++;return report;}};
 const hooks={Fragment:'Fragment',createElement:(type:any,props:any,...children:any[])=>({type,props:{...props,children}}),useContext:(context:any)=>context===demoContext?(mode==='demo'?demo:null):null,
  useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useCallback(fn:any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))slots[i]={deps,value:fn};return slots[i].value;},
  useLayoutEffect(fn:()=>any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  useSyncExternalStore(_sub:any,snapshot:any){return snapshot();},
 };
 const focus=(fn:()=>any)=>hooks.useLayoutEffect(fn,[fn]);const primitives=Object.fromEntries(['Body','Button','H2','Notice','Screen','Small'].map(n=>[n,n]));const real=createRequire(new URL('./rideDaySheetScreen.tsx',import.meta.url));const exports:any={};
 const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='react-native'?{Platform:{OS:'web'},AppState:{addEventListener:(_event:string,fn:typeof app)=>{app=fn;return{remove(){}};}}}:name==='@react-navigation/native'?{useFocusEffect:focus}:
  name==='../data/ClubStore'?{useClub:()=>club}:name==='../data/homeSafeLifetime'?{DemoHomeSafeLifetime:demoContext,LiveHomeSafeLifetime:liveContext}:name==='../data/supabase'?{supabase:()=>({auth:{onAuthStateChange:(fn:typeof auth)=>{auth=fn;return{data:{subscription:{unsubscribe(){}}}};}}})}:
  name==='../data/rideDaySheetDemoSource'?{createRideDaySheetDemoSource:()=>source}:name==='../data/rideDaySheetLiveSource'?{createRideDaySheetLiveSource:()=>source}:name==='../data/rideDaySheetTransport'?{rideDaySheetTransport:{assets:async()=>{if(delayAssets)await assetsWait;return{logoSrc:null,fontSrc:null};},prepare:async()=>{prepared++;return{dispose(){},share:async(guard:()=>void,authorize:()=>Promise<void>,handoff:()=>void)=>{guard();await authorize();guard();handoff();shared++;}};}}}:name==='../ui/primitives'?primitives:real(name);
 const compiled=ts.transpileModule(readFileSync(new URL('./rideDaySheetScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;new Function('require','exports',compiled)(require,exports);
 const render=()=>{index=0;const outer=exports.RideDaySheetScreen({route:{params:{rideId:'ride-a'}}});const tree=typeof outer.type==='function'?outer.type(outer.props):outer;effects.splice(0).forEach(f=>f());return tree;};
 return {club,render,auth:(id:string|null)=>auth('SIGNED_IN',id?{user:{id}}:null),app:(state:string)=>app(state),selectDemo:()=>{generation++;listeners.forEach(f=>f());},delay:()=>{delayAssets=true;},releaseAssets,counts:()=>({reads,prepared,shared}),press:(label:string)=>{const button=flatten(render()).find(e=>e.type==='Button'&&e.props.label===label);assert.ok(button,label);button.props.onPress();},dispose:()=>{releaseAssets();for(const slot of slots)slot?.cleanup?.();}};
}
test('actual member screen previews without export; copyable text requires its own action',async()=>{
 const h=fixture();try{h.render();await tick();assert.match(text(h.render()),/Sunday run/);assert.equal(h.counts().prepared,0);assert.ok(!flatten(h.render()).some(e=>e.type==='Body'&&e.props.selectable));h.press('View copyable text');await tick();assert.ok(flatten(h.render()).some(e=>e.type==='Body'&&e.props.selectable));assert.equal(h.counts().reads,2);}finally{h.dispose();}
});
test('actual screen refuses Family and hides profile-loading content',()=>{
 const h=fixture();try{h.club.me={...h.club.me,status:'family'};assert.doesNotMatch(text(h.render()),/Sunday run/);h.club.me=null;h.club.loading=true;assert.doesNotMatch(text(h.render()),/Sunday run/);assert.equal(h.counts().reads,0);}finally{h.dispose();}
});
test('actual live screen account A→B→A prevents old pending export',async()=>{
 const h=fixture();try{h.render();await tick();h.delay();h.press('Print / save PDF');await tick();h.auth('b');h.auth('a');h.releaseAssets();await tick();assert.equal(h.counts().prepared,0);assert.match(text(h.render()),/account changed/);assert.doesNotMatch(text(h.render()),/Sunday run/);}finally{h.dispose();}
});
test('actual demo persona generation prevents A→B→A without a React account render',async()=>{
 const h=fixture('demo');try{h.render();await tick();h.delay();h.press('Print / save PDF');await tick();h.selectDemo();h.selectDemo();h.releaseAssets();await tick();assert.equal(h.counts().prepared,0);assert.doesNotMatch(text(h.render()),/Sunday run/);}finally{h.dispose();}
});
test('background before handoff cancels export and hides copyable instructions',async()=>{
 const h=fixture();try{h.render();await tick();h.delay();h.press('Print / save PDF');await tick();h.app('background');h.releaseAssets();await tick();assert.equal(h.counts().prepared,0);assert.doesNotMatch(text(h.render()),/Sunday run/);}finally{h.dispose();}
});
